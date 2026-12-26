// Cores ANSI.
const C: Readonly<Record<string, [string, string]>> = Object.freeze({
  reset:['\x1B[0m','\x1B[0m'], bold:['\x1B[1m','\x1B[22m'], dim:['\x1B[2m','\x1B[22m'],
  italic:['\x1B[3m','\x1B[23m'], underline:['\x1B[4m','\x1B[24m'], strikethrough:['\x1B[9m','\x1B[29m'],
  black:['\x1B[30m','\x1B[39m'], red:['\x1B[31m','\x1B[39m'], green:['\x1B[32m','\x1B[39m'],
  yellow:['\x1B[33m','\x1B[39m'], blue:['\x1B[34m','\x1B[39m'], magenta:['\x1B[35m','\x1B[39m'],
  cyan:['\x1B[36m','\x1B[39m'], white:['\x1B[37m','\x1B[39m'], gray:['\x1B[90m','\x1B[39m'],
  brightRed:['\x1B[91m','\x1B[39m'], brightGreen:['\x1B[92m','\x1B[39m'],
  brightYellow:['\x1B[93m','\x1B[39m'], brightBlue:['\x1B[94m','\x1B[39m'],
  brightMagenta:['\x1B[95m','\x1B[39m'], brightCyan:['\x1B[96m','\x1B[39m'],
  bgRed:['\x1B[41m','\x1B[49m'], bgGreen:['\x1B[42m','\x1B[49m'], bgYellow:['\x1B[43m','\x1B[49m'],
  bgBlue:['\x1B[44m','\x1B[49m'], bgCyan:['\x1B[46m','\x1B[49m'],
});
const RE_STRIP = /\x1B\[[0-9;]*m/g;
export interface ColorResult { readonly value: string; readonly success: boolean; }
export interface ColorsModule {
  echo(text: string, color?: string): ColorResult;
  strip(text: string): string;
  isValid(color: string): boolean;
  list(): string[];
  bold(t: string): string;
  italic(t: string): string;
  underline(t: string): string;
  dim(t: string): string;
}
const colors: ColorsModule = {
  echo(text, color='reset'){ const c=C[color]; return c != null?{value:`${c[0]}${text}${c[1]}`,success:true}:{value:text,success:false}; },
  strip(text){ return text.replace(RE_STRIP,''); },
  isValid(c){ return Object.prototype.hasOwnProperty.call(C,c); },
  list(){ return Object.keys(C).sort(); },
  bold(t){ return `${C['bold']![0]}${t}${C['bold']![1]}`; },
  italic(t){ return `${C['italic']![0]}${t}${C['italic']![1]}`; },
  underline(t){ return `${C['underline']![0]}${t}${C['underline']![1]}`; },
  dim(t){ return `${C['dim']![0]}${t}${C['dim']![1]}`; },
};
export default colors;
