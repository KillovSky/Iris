// Utilitários de arrays.
export interface ArrayResult<T=unknown>{ readonly value:T; readonly success:boolean; }
export interface ArraysModule {
  make(v:unknown):ArrayResult<unknown[]>;
  extract(v:unknown):ArrayResult;
  shuffle(v:unknown):ArrayResult<unknown[]>;
  create(s:number,e:number,ss?:number,se?:number):ArrayResult<number[]>;
  unique(arr:unknown[]):ArrayResult<unknown[]>;
  isNonEmpty(v:unknown):boolean;
}
function make(v:unknown):ArrayResult<unknown[]>{
  try{
    let r:unknown[];
    if(Array.isArray(v)) r=v;
    else if(v!==null&&typeof v==='object') r=Object.keys(v);
    else if(!Number.isNaN(Number(v))&&v!==null&&v!=='') r=[Number(v)];
    else if(v!=null) r=[v];
    else r=[];
    return r.length !== 0 && !Number.isNaN(r.length)&&r[0]!=null?{value:r,success:true}:{value:[],success:false};
  }catch{return{value:[],success:false};}
}
const arrays:ArraysModule={
  make,
  extract(v){const{value:a,success:s}=make(v);if(!s||a.length === 0)return{value:undefined,success:false};return{value:a[Math.floor(Math.random()*a.length)],success:true};},
  shuffle(v){const{value:a,success:s}=make(v);if(!s)return{value:[],success:false};const c=[...a];for(let i=c.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[c[i],c[j]]=[c[j]!,c[i]!];}return{value:c,success:true};},
  create(s,e,ss?,se?){try{const a=[];for(let i=Math.min(s,e);i<=Math.max(s,e);i++)a.push(i);return{value:(ss!=null||se!=null)?a.slice(ss??0,se):a,success:true};}catch{return{value:[],success:false};}},
  unique(arr){try{return{value:[...new Set(arr)],success:true};}catch{return{value:arr,success:false};}},
  isNonEmpty(v){return Array.isArray(v)&&v.length>0;},
};
export default arrays;
