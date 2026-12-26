// Utilitários de números.
export interface NumberResult{readonly value:number|string;readonly success:boolean;}
export interface TimeResult{readonly days:number;readonly hours:number;readonly minutes:number;readonly seconds:number;readonly overall:string;readonly success:boolean;}
export interface NumbersModule{
  formatTime(ms:number):TimeResult;
  remaining(targetMs:number):NumberResult;
  random(min:number,max:number):NumberResult;
  isInt(v:unknown):{value:boolean;success:boolean};
  compact(n:number):string;
  expand(s:string):number;
  clamp(v:number,min:number,max:number):number;
  percent(part:number,total:number):number;
}
const SFX:[number,string][]=[[1_000_000_000,'B'],[1_000_000,'M'],[1_000,'K']];
const numbers:NumbersModule={
  formatTime(ms){try{const t=Math.abs(ms)/1e3,d=Math.floor(t/86400),h=Math.floor((t%86400)/3600),m=Math.floor((t%3600)/60),s=Math.floor(t%60),p:string[]=[];if(d>0)p.push(`${d}d`);if(h>0)p.push(`${h}h`);if(m>0)p.push(`${m}m`);p.push(`${s}s`);return{days:d,hours:h,minutes:m,seconds:s,overall:p.join(' '),success:true};}catch{return{days:0,hours:0,minutes:0,seconds:0,overall:'0s',success:false};}},
  remaining(t){try{return{value:Math.max(0,t-Date.now()),success:true};}catch{return{value:0,success:false};}},
  random(min,max){try{const lo=Math.min(min,max),hi=Math.max(min,max);return{value:Math.floor(Math.random()*(hi-lo+1))+lo,success:true};}catch{return{value:0,success:false};}},
  isInt(v){try{const n=Number(v);return{value:!Number.isNaN(n)&&Number.isFinite(n)&&Number.isInteger(n),success:true};}catch{return{value:false,success:false};}},
  compact(n){for(const[th,sf]of SFX)if(Math.abs(n)>=th)return`${(n/th).toFixed(1).replace(/\.0$/,'')}${sf}`;return String(n);},
  expand(s){const m=s.match(/^([0-9.]+)([KMB]?)$/i);if(m == null)return NaN;const b=parseFloat(m[1]??'0');return m[2]?.toUpperCase()==='K'?b*1e3:m[2]?.toUpperCase()==='M'?b*1e6:m[2]?.toUpperCase()==='B'?b*1e9:b;},
  clamp(v,min,max){return Math.min(Math.max(v,min),max);},
  percent(part,total){return total===0?0:Math.round((part/total)*10000)/100;},
};
export default numbers;
