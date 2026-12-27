// Utilitários.
import { randomBytes } from 'node:crypto';
export interface StringResult{readonly value:string;readonly success:boolean;}
export interface StringsModule{
  capitalize(t:string,every?:boolean):StringResult;
  random(size?:number):StringResult;
  toDataURI(mime:string,buf:Buffer):StringResult;
  count(t:string,w:string):{value:number;success:boolean};
  findPosition(t:string,w:string,at?:number):{value:number;success:boolean};
  shuffle(t:string):StringResult;
  stripAccents(t:string):StringResult;
  truncate(t:string,max?:number,suffix?:string):StringResult;
  escapeRegex(t:string):string;
  toKebab(t:string):string;
  toCamel(t:string):string;
}
const RE_D=/\p{M}/gu, RE_NW=/[^a-zA-Z0-9]+/g, RE_RE=/[.*+?^${}()|[\]\\]/g;
const strings:StringsModule={
  capitalize(t,e=false){try{if(typeof t!=='string')return{value:'',success:false};return{value:e?t.split(' ').map(w=>`${w.charAt(0).toUpperCase()}${w.slice(1)}`).join(' '):`${t.charAt(0).toUpperCase()}${t.slice(1)}`,success:true};}catch{return{value:t,success:false};}},
  random(size=16){try{return{value:randomBytes(Math.ceil(size/2)).toString('hex').slice(0,size),success:true};}catch{return{value:'',success:false};}},
  toDataURI(mime,buf){try{if(!Buffer.isBuffer(buf))return{value:'',success:false};return{value:`data:${mime};base64,${buf.toString('base64')}`,success:true};}catch{return{value:'',success:false};}},
  count(t,w){try{return{value:w===''?0:t.split(w).length-1,success:true};}catch{return{value:0,success:false};}},
  findPosition(t,w,at=0){try{return{value:t.indexOf(w,at),success:true};}catch{return{value:-1,success:false};}},
  shuffle(t){try{const c=Array.from(t);for(let i=c.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[c[i],c[j]]=[c[j]!,c[i]!];}return{value:c.join(''),success:true};}catch{return{value:t,success:false};}},
  stripAccents(t){try{return{value:t.normalize('NFD').replace(RE_D,''),success:true};}catch{return{value:t,success:false};}},
  truncate(t,max=100,suf='...'){try{return{value:t.length<=max?t:t.slice(0,max-suf.length)+suf,success:true};}catch{return{value:t,success:false};}},
  escapeRegex(t){return t.replace(RE_RE,'\\$&');},
  toKebab(t){return t.normalize('NFD').replace(RE_D,'').replace(RE_NW,'-').toLowerCase().replace(/^-+|-+$/g,'');},
  toCamel(t){return t.toLowerCase().replace(/[^a-zA-Z0-9]+(.)/g,(_,c:string)=>c.toUpperCase());},
};
export default strings;
