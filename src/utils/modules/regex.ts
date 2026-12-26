// Expressões regulares.
export interface RegexResult<T=boolean>{readonly value:T;readonly success:boolean;}
export interface UrlAnalysis{readonly isURL:boolean;readonly isInvite:boolean;readonly isIP:boolean;readonly urls:string[];readonly invites:string[];}
export interface RegexModule{
  urls(t:string):RegexResult<UrlAnalysis>;
  isInvite(t:string):RegexResult;
  isFolder(p:string):RegexResult;
  isWhatsAppId(id:string,type?:'user'|'group'|'any'):RegexResult;
  create(v:string|RegExp,flags?:string):RegExp;
  isNumeric(t:string):boolean;
  extractJids(t:string):string[];
}

// Fontes de padrão (sem instanciar com /g) - usadas para criar regexes frescas por chamada
const SRC_URL = 'https?:\\/\\/\\S+|www\\.\\S+';
const SRC_INV = 'chat\\.whatsapp\\.(?:com|net)\\/\\S+';
const SRC_IP  = '\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b';
const SRC_JID = '\\d+@(?:s\\.whatsapp\\.net|g\\.us|lid)';

// Regexes sem /g para .test() - seguros para reutilização (lastIndex não se aplica)
const R_WU  = /@s\.whatsapp\.net|@lid/i;
const R_WG  = /@g\.us/i;
const R_WA  = /@s\.whatsapp\.net|@g\.us|@lid/i;
const R_NUM = /^[0-9]+$/;
const R_PAT = /^\/(.+)\/([gimsuy]*)$/;

const EMPTY_URL_RESULT: UrlAnalysis = Object.freeze({isURL:false,isInvite:false,isIP:false,urls:[],invites:[]});

const regex: RegexModule = {
  urls(t) {
    try {
      if (typeof t !== 'string') return { value: EMPTY_URL_RESULT, success: false };
      const u  = t.match(new RegExp(SRC_URL, 'gi')) ?? [];
      const v  = t.match(new RegExp(SRC_INV, 'gi')) ?? [];
      const ip = t.match(new RegExp(SRC_IP,  'g'))  ?? [];
      return { value: { isURL: u.length > 0, isInvite: v.length > 0, isIP: ip.length > 0, urls: u, invites: v }, success: true };
    } catch { return { value: EMPTY_URL_RESULT, success: false }; }
  },
  isInvite(t) {
    try { return { value: new RegExp(SRC_INV, 'i').test(t), success: true }; }
    catch { return { value: false, success: false }; }
  },
  isFolder(p) {
    try { return { value: !(p.split(/[/\\]/).pop() ?? '').includes('.'), success: true }; }
    catch { return { value: false, success: false }; }
  },
  isWhatsAppId(id, type = 'any') {
    try { const p = type === 'user' ? R_WU : type === 'group' ? R_WG : R_WA; return { value: p.test(id), success: true }; }
    catch { return { value: false, success: false }; }
  },
  create(v, flags?) {
    try {
      if (v instanceof RegExp) return flags !== undefined ? new RegExp(v.source, flags) : v;
      const m = R_PAT.exec(v);
      return m != null ? new RegExp(m[1] ?? '', flags ?? m[2] ?? '') : new RegExp(v, flags ?? '');
    } catch { return new RegExp(''); }
  },
  isNumeric(t) { return R_NUM.test(t); },
  extractJids(t) { return t.match(new RegExp(SRC_JID, 'g')) ?? []; },
};
export default regex;
