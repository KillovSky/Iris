// src/types/chats-simsimi.d.ts
declare module 'chats-simsimi' {
  export interface SimSimiResponse {
    status: boolean;
    creator: string;
    result: string;
  }

  // O módulo tem export default, não export = 
  export default function chatsimsimi(
    message: string,
    languageCode: string,
    sensor: boolean
  ): Promise<SimSimiResponse>;
}