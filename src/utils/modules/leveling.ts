// Fórmulas de XP, patentes e barra de progresso.
export type PatentMap=Record<string|number,string>;
export interface ProgressBarOptions{blocks?:number;filled?:string;empty?:string;showPercent?:boolean;}
export interface LevelingUtilsModule{
  levelForXp(xp:number,xpPerLevel?:number):number;
  xpForLevel(level:number,xpPerLevel?:number):number;
  xpToNextLevel(xp:number,xpPerLevel?:number):number;
  levelProgress(xp:number,xpPerLevel?:number):number;
  progressBar(current:number,total:number,opts?:ProgressBarOptions):string;
  patent(level:number,patents:PatentMap):string;
  randomXp(min?:number,max?:number):number;
  formatXp(xp:number):string;
  formatLevel(level:number):string;
}
const lv:LevelingUtilsModule={
  levelForXp(xp,xpl=100){return xpl<=0?0:Math.floor(xp/xpl);},
  xpForLevel(level,xpl=100){return Math.max(0,level)*xpl;},
  xpToNextLevel(xp,xpl=100){return Math.max(0,lv.xpForLevel(lv.levelForXp(xp,xpl)+1,xpl)-xp);},
  levelProgress(xp,xpl=100){return xpl<=0?0:Math.min(100,Math.round((xp%xpl/xpl)*100));},
  progressBar(cur,tot,{blocks=10,filled='█',empty='░',showPercent=true}={}){
    if(tot<=0)return`${empty.repeat(blocks)}${showPercent?' 0%':''}`;
    const p=Math.min(1,Math.max(0,cur/tot)),fn=Math.round(p*blocks);
    return`${filled.repeat(fn)}${empty.repeat(blocks-fn)}${showPercent?` ${Math.round(p*100)}%`:''}`;
  },
  patent(level,patents){const ks=Object.keys(patents).map(Number).sort((a,b)=>a-b);if(ks.length === 0)return'';const mx=ks[ks.length-1]??500;const mk=ks.find(k=>Math.min(level,mx)<=k);return patents[mk??ks[0]!]??'';},
  randomXp(min=1,max=5){return Math.floor(Math.random()*(max-min+1))+min;},
  formatXp(xp){return`${xp.toLocaleString('pt-BR')} XP`;},
  formatLevel(level){return`Lv ${level}`;},
};
export default lv;
