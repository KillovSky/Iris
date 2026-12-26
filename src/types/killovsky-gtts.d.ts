// src/types/killovsky-gtts.d.ts
declare module '@killovsky/gtts' {
  export interface GttsCreateResult {
    error?: boolean;
    gtts?: { buffer?: Buffer };
  }

  export function create(
    lang: string,
    text: string,
    slow: boolean,
    speed: string,
  ): Promise<GttsCreateResult>;

  const _default: { create: typeof create };
  export default _default;
}
