/** @module types/qrcode-terminal Type definition para qrcode-terminal (opcional peer dependency) */

declare module 'qrcode-terminal' {
  interface GenerateOptions {
    small?: boolean;
    edge?: number;
  }

  export function generate(qr: string, options?: GenerateOptions): void;

  export const qrcode: {
    generate(qr: string, options?: GenerateOptions): void;
  };
}
