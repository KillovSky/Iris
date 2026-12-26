// Utilitários diversos. blurImage usa sharp, se disponível.
export interface OtherResult<T=unknown>{readonly value:T;readonly success:boolean;}
export type PatentMap=Record<string,string>;
export interface OthersModule{
  deepMerge<T extends object>(t:T,s:Partial<T>):OtherResult<T>;
  isValidDate(v:unknown):boolean;
  urlExists(url:string):Promise<boolean>;
  getPatent(level:number,patents:PatentMap):OtherResult<string>;
  replaceVars(tpl:string,vars:Record<string,unknown>):string;
  findProperty(obj:unknown,key:string,depth?:number):unknown;
  sleep(ms:number):Promise<OtherResult<number>>;
  getBuffer(url:string):Promise<OtherResult<Buffer>>;
  blurImage(buf:Buffer,blur?:number,brightness?:number):Promise<OtherResult<Buffer>>;
  createList(jids:string[]):OtherResult<Record<number,string>>;
}
const others:OthersModule={
  deepMerge<T extends object>(target:T,source:Partial<T>):OtherResult<T>{
    try{const r:T={...target};for(const k of Object.keys(source) as Array<keyof T>){const sv=source[k],tv=target[k];(r as Record<keyof T,unknown>)[k]=(sv!==null&&typeof sv==='object'&&!Array.isArray(sv)&&tv!==null&&typeof tv==='object'&&!Array.isArray(tv))?others.deepMerge(tv,sv).value:sv;}return{value:r,success:true};}catch{return{value:target,success:false};}},
  isValidDate(v){if(v instanceof Date)return!isNaN(v.getTime());if(typeof v==='string'||typeof v==='number')return!isNaN(new Date(v).getTime());return false;},
  async urlExists(url){try{return(await fetch(url,{method:'HEAD'})).ok;}catch{return false;}},
  getPatent(level,patents){try{const ks=Object.keys(patents).map(Number).sort((a,b)=>a-b);const cl=Math.min(level,ks[ks.length-1]??500);const mk=ks.find(k=>cl<=k);return{value:patents[String(mk??ks[0]!)]??'',success:true};}catch{return{value:'',success:false};}},
  replaceVars(tpl,vars){return tpl.replace(/\{([^}]+)\}/g,(_,kp:string)=>{let c:unknown=vars;for(const p of kp.split('.')){if(c===null||typeof c!=='object')return'?';c=(c as Record<string,unknown>)[p];}return c==null?'?':(typeof c==='object'?JSON.stringify(c):(c as {toString():string}).toString());});},
  findProperty(obj,key,depth=0):unknown{if(depth>20||obj===null||typeof obj!=='object')return undefined;const r=obj as Record<string,unknown>;if(Object.prototype.hasOwnProperty.call(r,key))return r[key];for(const v of Object.values(r)){const f=others.findProperty(v,key,depth+1);if(f!==undefined)return f;}return undefined;},
  async sleep(ms){try{const d=Math.max(0,Number.isNaN(ms)?0:ms);await new Promise<void>(res=>setTimeout(res,d));return{value:d,success:true};}catch{return{value:ms,success:false};}},
  async getBuffer(url){try{const r=await fetch(url);if(!r.ok)return{value:Buffer.alloc(0),success:false};return{value:Buffer.from(await r.arrayBuffer()),success:true};}catch{return{value:Buffer.alloc(0),success:false};}},
  async blurImage(buf,blur=5,brightness=0.5){try{if(!Buffer.isBuffer(buf))return{value:buf,success:false};const sharp=await import('sharp').then((m: {default: (buf: Buffer) => {blur(r: number): {modulate(o: {brightness: number}): {toBuffer(): Promise<Buffer>}}}})=>m.default).catch(()=>null);if(sharp==null)return{value:buf,success:false};return{value:await sharp(buf).blur(Math.max(0.3,blur)).modulate({brightness:Math.max(0,brightness)}).toBuffer(),success:true};}catch{return{value:buf,success:false};}},
  createList(jids){try{const m:Record<number,string>={};jids.forEach((j,i)=>{m[i+1]=j;});return{value:m,success:true};}catch{return{value:{},success:false};}},
};
export default others;
