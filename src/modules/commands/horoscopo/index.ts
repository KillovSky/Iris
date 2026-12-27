// Horóscopo diário com previsões carregadas do banco de diálogos.
//
// Subcomandos:
//   !horoscopo <signo>     → previsão diária do signo
//   !horoscopo hoje        → lista todos os signos do dia
//   !horoscopo --help      → ajuda

import type { CommandContext }             from '../contracts.js';
import { getDialogue, getAllDialogues } from '../../../utils/dialogue.js';
import { randomFloat } from '../../../utils/numbers.js';
import type { ISqlPlugin } from '../../../plugins/sql/index.js';

interface Signo {
  readonly name:      string;
  readonly emoji:     string;
  readonly element:   string;
  readonly elementKey: string;
  readonly period:    string;
  readonly aliases:   readonly string[];
}

const SIGNOS: readonly Signo[] = [
  { name:'Áries',       emoji:'♈', element:'Fogo',  elementKey:'fogo',  period:'21/03–19/04', aliases:['aries','áries','áriez'] },
  { name:'Touro',       emoji:'♉', element:'Terra', elementKey:'terra', period:'20/04–20/05', aliases:['touro','taurus'] },
  { name:'Gêmeos',      emoji:'♊', element:'Ar',    elementKey:'ar',    period:'21/05–20/06', aliases:['gemeos','gêmeos','gemini'] },
  { name:'Câncer',      emoji:'♋', element:'Água',  elementKey:'agua',  period:'21/06–22/07', aliases:['cancer','câncer'] },
  { name:'Leão',        emoji:'♌', element:'Fogo',  elementKey:'fogo',  period:'23/07–22/08', aliases:['leao','leão','leo'] },
  { name:'Virgem',      emoji:'♍', element:'Terra', elementKey:'terra', period:'23/08–22/09', aliases:['virgem','virgo'] },
  { name:'Libra',       emoji:'♎', element:'Ar',    elementKey:'ar',    period:'23/09–22/10', aliases:['libra'] },
  { name:'Escorpião',   emoji:'♏', element:'Água',  elementKey:'agua',  period:'23/10–21/11', aliases:['escorpiao','escorpião','scorpio','scorpion'] },
  { name:'Sagitário',   emoji:'♐', element:'Fogo',  elementKey:'fogo',  period:'22/11–21/12', aliases:['sagitario','sagitário','sagittarius'] },
  { name:'Capricórnio', emoji:'♑', element:'Terra', elementKey:'terra', period:'22/12–19/01', aliases:['capricornio','capricórnio','capricorn'] },
  { name:'Aquário',     emoji:'♒', element:'Ar',    elementKey:'ar',    period:'20/01–18/02', aliases:['aquario','aquário','aquarius'] },
  { name:'Peixes',      emoji:'♓', element:'Água',  elementKey:'agua',  period:'19/02–20/03', aliases:['peixes','pisces'] },
];

function dayIndex(): number {
  const d = new Date();
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}

function seededPick<T>(arr: T[], seed: number): T {
  return arr[Math.abs(seed) % arr.length] as T;
}

function findSigno(input: string): Signo | undefined {
  const lower = input.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return SIGNOS.find((s) =>
    s.aliases.some((a) => a.normalize('NFD').replace(/[\u0300-\u036f]/g,'').includes(lower))
  );
}

function genNums(): string {
  return Array.from({ length: 3 }, () => Math.floor(randomFloat() * 99) + 1).join(', ');
}

async function buildReading(signo: Signo, sql: ISqlPlugin, lang: string): Promise<string> {
  const seed = dayIndex() + signo.name.charCodeAt(0);

  const readings  = await getAllDialogues(sql, 'horoscopo', signo.elementKey, lang);
  const colors    = await getAllDialogues(sql, 'horoscopo', 'cor_sorte', lang);
  const states    = await getAllDialogues(sql, 'horoscopo', 'estado_dia', lang);

  const pred  = readings.length !== 0 && !Number.isNaN(readings.length) ? seededPick(readings, seed).response : '✨ Dia especial à frente!';
  const color = colors.length !== 0 && !Number.isNaN(colors.length)   ? seededPick(colors, seed + 1).response : 'Azul';
  const mood  = states.length !== 0 && !Number.isNaN(states.length)   ? seededPick(states, seed + 2).response : 'Bom';
  const nums  = genNums();

  return (
    `${signo.emoji} *${signo.name}* (${signo.period})\n` +
    `🔥 Elemento: ${signo.element}\n\n` +
    `📖 *Previsão de hoje:*\n${pred}\n\n` +
    `🎨 Cor da sorte: *${color}*\n` +
    `🔢 Números da sorte: *${nums}*\n` +
    `⭐ Dia: *${mood}*`
  );
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, i18n, argl, sql } = ctx;
  const lang = ctx.i18n.defaultLocale;

  if (argl.includes('--help')) {
    await session.reply(message, i18n.t('command.horoscopo.help'));
    return;
  }

  if (argl.includes('hoje') || argl.includes('today') || argl.includes('all')) {
    const states = await getAllDialogues(sql, 'horoscopo', 'estado_dia', lang);
    const seed   = dayIndex();
    const lines  = SIGNOS.map((s) => {
      const mood = states.length !== 0 && !Number.isNaN(states.length) ? seededPick(states, seed + s.name.charCodeAt(0)).response : '✨';
      return `${s.emoji} *${s.name}*: ${mood}`;
    });
    const intro = await getDialogue(sql, i18n, 'extras', 'wait', 'command.horoscopo.today_intro');
    await session.reply(message, i18n.t('command.horoscopo.reading', { intro, details: lines.join('\n') }));
    return;
  }

  const query = argl[0] ?? '';
  if (query === "") {
    await session.reply(message, i18n.t('command.horoscopo.no_sign'));
    return;
  }

  const signo = findSigno(query);
  if (signo == null) {
    await session.reply(message, i18n.t('command.horoscopo.invalid', {
      sign: query,
      list: SIGNOS.map((s) => s.name).join(', '),
    }));
    return;
  }

  const reading = await buildReading(signo, sql, lang);
  await session.reply(message, reading);
}

export { handler };
export const meta = {
  name:        'Horóscopo',
  aliases:     ['horoscopo','horóscopo','signo','zodiac','zodiaco'],
  description: 'Horóscopo diário por signo com previsões únicas para cada dia.',
  usage:       '!horoscopo <signo> | !horoscopo hoje',
  requiredLevel: 'user' as const,
  category:    'fun',
} as const;

export default { handler, meta };
