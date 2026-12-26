// Utilitários de perfil.
export interface MinimalSession{profilePictureUrl(jid:string,type?:'image'|'preview'):Promise<string|undefined>;}
export interface ProfileModule{
  randomPhoto(session:MinimalSession,jids:string[],defaultUrl:string,maxTries?:number):Promise<string>;
  lookupPhoto(session:MinimalSession,target:string,fallback:string[],defaultUrl:string):Promise<string>;
  isValidProfileUrl(url:string):boolean;
}
const RE_URL=/^https?:\/\//i;
const profile:ProfileModule={
  async randomPhoto(session,jids,defaultUrl,maxTries=3){
    if(!Array.isArray(jids)||jids.length === 0)return defaultUrl;
    const c=[...jids];let rem=Math.min(maxTries,c.length);
    while(rem-->0&&c.length !== 0 && !Number.isNaN(c.length)){const i=Math.floor(Math.random()*c.length);const j=c.splice(i,1)[0];if(j == null)continue;try{const u=await session.profilePictureUrl(j,'image');if(u != null&&RE_URL.test(u))return u;}catch{}}
    return defaultUrl;
  },
  async lookupPhoto(session,target,fallback,defaultUrl){
    try{const u=await session.profilePictureUrl(target,'image');if(u != null&&RE_URL.test(u))return u;}catch{}
    return profile.randomPhoto(session,fallback,defaultUrl);
  },
  isValidProfileUrl(url){return typeof url==='string'&&RE_URL.test(url);},
};
export default profile;
