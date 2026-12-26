/** MinhaFuncao - template de utilitário puro para a Íris. */

// TIPOS
// Declare os tipos que suas funções usam. Tipos claros = código mais fácil
// de ler e sem bugs.

/** Resultado de uma operação de formatação. */
export interface FormatoResultado {
  /** Texto formatado. */
  readonly texto: string;
  /** Se a operação foi bem-sucedida. */
  readonly ok: boolean;
}

/** Configuração para geração de texto aleatório. */
export interface ConfigAleatorio {
  /** Comprimento mínimo. */
  readonly min?: number;
  /** Comprimento máximo. */
  readonly max?: number;
  /** Se deve incluir números. */
  readonly numeros?: boolean;
}

// FUNÇÕES
// Cada função deve fazer UMA coisa e fazer bem.
// Documente o que entra, o que sai, e edge cases importantes.

/** Formata um número de telefone brasileiro para exibição. */
export function formatarTelefone(telefone: string): FormatoResultado {
  // Remover sufixo do WhatsApp se presente
  const numero = telefone.replace(/@.*$/, '').replace(/\D/g, '');

  // Validar comprimento (Brasil: 12-13 dígitos com código do país 55)
  if (numero.length < 10 || numero.length > 13) {
    return { texto: telefone, ok: false };
  }

  // Extrair partes (remover o código do país 55 se presente)
  const local = numero.startsWith('55') ? numero.slice(2) : numero;
  const ddd   = local.slice(0, 2);
  const resto = local.slice(2);

  // Celular (9 dígitos) ou fixo (8 dígitos)
  const formatado = resto.length === 9
    ? `(${ddd}) ${resto.slice(0, 5)}-${resto.slice(5)}`
    : `(${ddd}) ${resto.slice(0, 4)}-${resto.slice(4)}`;

  return { texto: formatado, ok: true };
}

/** Gera um código aleatório com letras e opcionalmente números. */
export function gerarCodigo(config: ConfigAleatorio = {}): string {
  const { min = 4, max = 12, numeros = true } = config;

  const letras  = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz';
  const digitos = '23456789'; // sem 0, 1, O, I para evitar confusão visual
  const chars   = numeros ? letras + digitos : letras;

  // Comprimento aleatório entre min e max
  const comprimento = Math.floor(Math.random() * (max - min + 1)) + min;

  return Array.from(
    { length: comprimento },
    () => chars[Math.floor(Math.random() * chars.length)] ?? 'x',
  ).join('');
}

/** Trunca um texto para o comprimento máximo, adicionando reticências se necessário. */
export function truncar(texto: string, max = 100): string {
  if (texto.length <= max) return texto;
  return texto.slice(0, max - 1) + '…';
}

/** Converte milissegundos em texto legível por humanos. */
export function duracaoLegivel(ms: number): string {
  if (ms < 0) return '0s';

  const segundos = Math.floor(ms / 1000);
  const minutos  = Math.floor(segundos / 60);
  const horas    = Math.floor(minutos / 60);
  const dias     = Math.floor(horas / 24);

  if (dias > 0)    return `${dias}d ${horas % 24}h`;
  if (horas > 0)   return `${horas}h ${minutos % 60}min`;
  if (minutos > 0) return `${minutos}min ${segundos % 60}s`;
  return `${segundos}s`;
}

/** Verifica se um JID do WhatsApp é válido. */
export function isJidValido(jid: string): boolean {
  return /^\d+@(s\.whatsapp\.net|g\.us|lid)$/.test(jid);
}

// PRÓXIMOS PASSOS:
//
//  1. Copie para src/utils/modules/minha-funcao.ts
//
//  2. Registre em src/utils/modules/index.ts:
//     export * from './minha-funcao.js';
//
//  3. Use em qualquer comando ou plugin:
//     import type { MinhaFuncaoModule } from '../../utils/modules/index.js';
//     const utils = ctx.indexer.util<MinhaFuncaoModule>('minha-funcao');
//     const codigo = utils.gerarCodigo({ min: 6, max: 6 });
//
//  4. Rode: npm run typecheck
