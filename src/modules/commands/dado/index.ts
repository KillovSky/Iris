// Rola dados com a sintaxe de RPG de mesa.
//
//   !dado                   → 1d6
//   !dado 20                → 1d20 (só o número = 1dN)
//   !dado 2d6+3             → vários dados com modificador
//   !dado 4d6kh3            → mantém os 3 maiores (kl = menores, dl/dh = descarta)
//   !dado 2d8+1d4-1         → vários termos somados
//   !dado adv +5            → vantagem: rola 2d20 e fica com o maior (dis = desvantagem)
//   !dado 3x 1d20           → repete a rolagem 3 vezes
//   !d20 | !d6 | !d100      → atalhos; aceitam adv, dis, 3x e modificador (!d20 adv +5)
import type { CommandModule, CommandContext } from '../contracts.js';
import { getDialogue } from '../../../utils/dialogue.js';
import {
  describeExpression, parseDiceExpression, rollExpression,
  type DiceExpression, type RollOutcome,
} from '../../../utils/dice.js';
import { orElse } from '../../../utils/or-else.js';

const MAX_REPEAT = 10;

const ADVANTAGE    = new Set(['adv', 'vantagem', 'vant']);
const DISADVANTAGE = new Set(['dis', 'desv', 'desvantagem']);

/** Detecta o dado pelo alias do comando invocado (ex: !d20 → 1d20). */
function parseCmdAlias(cmdName: string): number | null {
  const m = /^d(\d+)$/.exec(cmdName.replace(/^[!/]/, '').toLowerCase());
  if (m == null) return null;
  const sides = Number(m[1]);
  return sides >= 2 && sides <= 10_000 ? sides : null;
}

interface Request {
  readonly expression: DiceExpression | null;
  readonly text:       string;
  readonly repeat:     number;
  readonly mode:       'normal' | 'adv' | 'dis';
  readonly needsD20:   boolean;
}

function readRequest(args: readonly string[], aliasSides: number | null): Request {
  let repeat = 1;
  let mode: Request['mode'] = 'normal';
  const words: string[] = [];
  for (const raw of args) {
    const word = raw.toLowerCase();
    const times = /^(\d+)x$/.exec(word);
    if (times != null) { repeat = Math.min(MAX_REPEAT, Math.max(1, Number(times[1]))); continue; }
    if (ADVANTAGE.has(word))    { mode = 'adv'; continue; }
    if (DISADVANTAGE.has(word)) { mode = 'dis'; continue; }
    words.push(raw);
  }

  let text = words.join(' ').trim().replace(/\s*([+-])\s*/g, '$1');
  if (aliasSides != null) text = `1d${String(aliasSides)}${/^[+-]\d+$/.test(text) ? text : ''}`;
  else if (mode !== 'normal') text = text === '' ? '1d20' : /^[+-]/.test(text) ? `1d20${text}` : text;
  else if (text === '') text = '1d6';

  let expression = parseDiceExpression(text);
  let needsD20 = false;
  if (expression != null && mode !== 'normal') {
    const [first, ...others] = expression.terms;
    if (first?.sides === 20 && first.dice === 1 && first.keep == null && first.sign === 1) {
      expression = { ...expression, terms: [{ sign: 1, dice: 2, sides: 20, keep: { mode: mode === 'adv' ? 'h' : 'l', count: 1 } }, ...others] };
    } else {
      needsD20 = true;
    }
  }
  return { expression, text, repeat, mode, needsD20 };
}

const UNICODE_FACES = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

/** Aplica a skin cosmética escolhida (`!shop skin-dado`) na renderização de uma rolagem. */
function styleRoll(value: number, sides: number, skin: string): string {
  if (skin === 'unicode' && sides === 6) return UNICODE_FACES[value - 1] ?? String(value);
  if (skin === 'fogo') return `🔥${value}🔥`;
  if (skin === 'gelo') return `❄️${value}❄️`;
  return String(value);
}

/** Valor de um dado na tela, riscando os que ficaram de fora. */
function showRoll(value: number, kept: boolean, sides: number, skin: string): string {
  const text = styleRoll(value, sides, skin);
  return kept ? text : `~${text}~`;
}

function renderLine(outcome: RollOutcome, skin: string): string {
  const parts = outcome.terms.map((t) => {
    const dice = t.rolls.map((value, i) => showRoll(value, t.kept[i] === true, t.term.sides, skin)).join(', ');
    return `${t.term.sign === -1 ? '- ' : ''}[${dice}]`;
  });
  const mod = outcome.modifier === 0 ? '' : ` ${outcome.modifier > 0 ? '+' : '-'} ${String(Math.abs(outcome.modifier))}`;
  return `${parts.join(' + ').replace(/ \+ - /g, ' - ')}${mod} = *${String(outcome.total)}*`;
}

/** Resultado do único d20 que conta, para destacar crítico e falha crítica. */
function d20Face(outcome: RollOutcome): number | null {
  const kept = outcome.terms.flatMap((t) => t.rolls.filter((_v, i) => t.kept[i] === true && t.term.sides === 20 && t.term.sign === 1));
  const d20Terms = outcome.terms.filter((t) => t.term.sides === 20);
  return kept.length === 1 && d20Terms.length === 1 ? (kept[0] ?? null) : null;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, i18n, args, sql } = ctx;

  // Verifica se o comando foi invocado como !d20, !d6, etc.
  const cmdUsed   = message.command ?? message.body?.split(' ')[0]?.replace(/^[!/]/, '') ?? '';
  const request   = readRequest(args, parseCmdAlias(cmdUsed));

  if (request.expression == null) {
    await session.reply(message, i18n.t('command.dado.invalid', { input: args.join(' ').slice(0, 40) }) + '\n\n' + i18n.t('command.dado.usage'));
    return;
  }
  if (request.needsD20) {
    await session.reply(message, i18n.t('command.dado.adv_needs_d20'));
    return;
  }

  const expression = request.expression;
  const skin     = orElse((await sql.users.getMeta(message.sender.id, 'default').catch((): Record<string, unknown> => ({}))).diceSkin as string | undefined, 'classico');
  const intro    = await getDialogue(sql, i18n, 'extras', 'wait', 'extras.wait');
  const outcomes = Array.from({ length: request.repeat }, () => rollExpression(expression));

  // Rolagem simples (um termo, sem manter/descartar): mantém o formato clássico.
  const [only] = expression.terms;
  if (request.repeat === 1 && request.mode === 'normal' && expression.terms.length === 1 && only?.keep == null && only?.sign === 1) {
    const result  = outcomes[0] as RollOutcome;
    const mod     = expression.modifier;
    const rolls   = result.terms[0]?.rolls ?? [];
    const rollStr = rolls.map((r, i) => `  D${String(i + 1)}: *${styleRoll(r, only.sides, skin)}*`).join('\n');
    const modStr  = mod !== 0 ? i18n.t('command.dado.modifier', { sign: mod > 0 ? '+' : '', mod }) : '';
    const totalStr = rolls.length > 1 || mod !== 0 ? i18n.t('command.dado.total', { total: result.total }) : '';
    const face = only.sides === 20 && rolls.length === 1 ? d20Face(result) : null;
    await session.reply(message, i18n.t('command.dado.result', {
      intro, dice: only.dice, sides: only.sides, mod_str: mod !== 0 ? (mod > 0 ? `+${String(mod)}` : String(mod)) : '',
      rolls: rollStr, modifier: modStr, total: totalStr,
    }) + (face === 20 ? `\n${i18n.t('command.dado.crit')}` : face === 1 ? `\n${i18n.t('command.dado.fumble')}` : ''));
    return;
  }

  const lines = outcomes.map((outcome, i) => {
    const face = d20Face(outcome);
    const tag  = face === 20 ? ` ${i18n.t('command.dado.crit')}` : face === 1 ? ` ${i18n.t('command.dado.fumble')}` : '';
    return `${request.repeat > 1 ? `${String(i + 1)}) ` : ''}${renderLine(outcome, skin)}${tag}`;
  });
  await session.reply(message, i18n.t('command.dado.result_expr', {
    intro, expr: describeExpression(expression),
    mode: request.mode === 'adv' ? i18n.t('command.dado.mode_adv') : request.mode === 'dis' ? i18n.t('command.dado.mode_dis') : '',
    repeat: request.repeat > 1 ? ` ×${String(request.repeat)}` : '', lines: lines.join('\n'),
  }));
}

export const meta = {
  name:        'Dado',
  aliases:     ['dado','dice','rolar','roll','d4','d6','d8','d10','d12','d20','d100'],
  description: 'Rola dados de RPG: 2d6+3, 4d6kh3, vantagem/desvantagem, repetição. Sem args = 1d6',
  usage:       '!dado [expressão] [adv|dis] [3x] | !d20 [adv] [+mod]',
  requiredLevel: 'user' as const,
  category:    'fun',
} as const;

export default { handler, meta } satisfies CommandModule;
