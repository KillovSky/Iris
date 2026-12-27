// Geração de memes canvas manual com @napi-rs/canvas.

import { resolve as pathResolve, dirname } from 'node:path';
import { fileURLToPath }                   from 'node:url';
import { existsSync }                      from 'node:fs';

const __dirname = dirname(fileURLToPath(import.meta.url));

type NapiImage  = { width: number; height: number };
type NapiCtx    = {
  drawImage(img: NapiImage, ...args: number[]): void;
  translate(x: number, y: number): void;
  scale(x: number, y: number): void;
  lineWidth: number;
  strokeRect(x: number, y: number, w: number, h: number): void;
};
type NapiCanvas = {
  getContext(t: '2d'): NapiCtx;
  toBuffer(fmt: string): Promise<Buffer>;
  width: number;
  height: number;
};
type NapiMod = {
  createCanvas(w: number, h: number): NapiCanvas;
  loadImage(src: string): Promise<NapiImage>;
};

const CANVAS_NO_BG = new Set(['reverse', 'jooj', 'ojjo']);

/** Conjunto de todos os memes suportados por este serviço. */
export const CANVAS_MANUAL_MEMES = new Set([
  'bolsonero', 'morrepraga', 'reverse', 'drake', 'wolverine',
  'jooj', 'ojjo', 'medal', 'bolsolike', 'bolsoframe', 'bolsotv',
  'spongebob', 'briggs', 'bandeira', 'edtv', 'suckerberg',
  'paper', 'pepe', 'shottv', 'romero',
]);

/** Redimensiona para preencher a área (pode cortar). */
function scaleFill(img: NapiImage, ctx: NapiCtx, aW: number, aH: number, ox: number, oy: number): void {
  const s = Math.max(aW / img.width, aH / img.height);
  ctx.drawImage(img, (aW / 2) - (img.width / 2) * s + ox, (aH / 2) - (img.height / 2) * s + oy, img.width * s, img.height * s);
}

/** Redimensiona para caber sem cortar. */
function scaleFit(img: NapiImage, ctx: NapiCtx, aW: number, aH: number, ox: number, oy: number): void {
  const s = Math.min(aW / img.width, aH / img.height);
  ctx.drawImage(img, (aW / 2) - (img.width / 2) * s + ox, (aH / 2) - (img.height / 2) * s + oy, img.width * s, img.height * s);
}

/** Constrói um meme canvas manual. */
export async function buildManualMeme(
  avatars:  readonly string[],
  memeName: string,
): Promise<Buffer | null> {
  // Importação dinâmica - degradação graciosa se não instalado
  let napi: NapiMod | null = null;
  try {
    napi = (await import('@napi-rs/canvas')) as unknown as NapiMod;
  } catch {
    return null;
  }

  const createCanvas = napi.createCanvas.bind(napi);
  const loadImage = napi.loadImage.bind(napi);

  try {
    const first  = await loadImage(avatars[0] ?? '').catch(() => null);
    const second = avatars[1] != null ? await loadImage(avatars[1]).catch(() => null) : null;
    if (first == null) return null;

    // Carrega background se necessário
    const bgPath = pathResolve(__dirname, 'images', `${memeName}.jpg`);
    const hasBg  = !CANVAS_NO_BG.has(memeName) && existsSync(bgPath);
    const bg     = hasBg ? await loadImage(bgPath).catch(() => null) : null;
    if (!CANVAS_NO_BG.has(memeName) && bg == null) return null;

    let canv: NapiCanvas = bg != null
      ? createCanvas(bg.width, bg.height)
      : createCanvas(first.width, first.height);
    let ctx: NapiCtx = canv.getContext('2d');

    switch (memeName) {

      // Dois quadrantes verticais
      case 'bolsonero':
      case 'drake':
        ctx.drawImage(bg!, 0, 0, canv.width, canv.height);
        ctx.drawImage(first,            canv.width / 2, 0,              canv.width / 2, canv.width / 2);
        ctx.drawImage(second ?? first,  canv.width / 2, canv.width / 2, canv.width / 2, canv.width / 2);
        break;

      // Personagem na frente
      case 'morrepraga':
        ctx.drawImage(bg!, 0, 0, canv.width, canv.height);
        ctx.drawImage(first, 170, 220, 330, 330);
        break;

      case 'wolverine':
        ctx.drawImage(first, 160, 460, 380, 380);
        ctx.drawImage(bg!, 0, 0, canv.width, canv.height);
        break;

      // Espelhamento horizontal
      case 'reverse':
        canv = createCanvas(first.width, first.height);
        ctx  = canv.getContext('2d');
        ctx.translate(canv.width, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(first, 0, 0, canv.width, canv.height);
        break;

      // Jooj (espelho + metade original)
      case 'jooj':
        canv = createCanvas(first.width, first.height);
        ctx  = canv.getContext('2d');
        ctx.translate(canv.width, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(first, 0, 0, canv.width, canv.height);
        ctx.translate(canv.width, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(first, 0, 0, first.width / 2, first.height, 0, 0, canv.width / 2, canv.height);
        break;

      // Ojjo (metades invertidas)
      case 'ojjo':
        canv = createCanvas(first.width, first.height);
        ctx  = canv.getContext('2d');
        ctx.drawImage(first, canv.width / 2, 0, canv.width, canv.height);
        ctx.translate(canv.width, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(first, canv.width / 2, 0, canv.width, canv.height);
        break;

      // Medal (dois personagens sobre fundo)
      case 'medal':
        canv = createCanvas(760, 481);
        ctx  = canv.getContext('2d');
        ctx.drawImage(bg!, 5, 5, canv.width - 10, canv.height - 10);
        ctx.lineWidth = 10;
        ctx.strokeRect(0, 0, canv.width, canv.height);
        ctx.drawImage(first,            160, 96, 200, 200);
        ctx.drawImage(second ?? first,  380, 10, 200, 200);
        break;

      // Memes de tela/moldura (scaleToFill + bg sobreposto)
      case 'bolsolike':
        scaleFill(first, ctx, 275, 155, 107, 8);
        scaleFit(first, ctx, 275, 155, 107, 8);
        ctx.drawImage(bg!, 0, 0, canv.width, canv.height);
        break;
      case 'bolsoframe':
        scaleFill(first, ctx, 100, 120, 300, 36);
        scaleFit(first, ctx, 100, 120, 300, 36);
        ctx.drawImage(bg!, 0, 0, canv.width, canv.height);
        break;
      case 'bolsotv':
        scaleFill(first, ctx, 222, 130, 213, 35);
        scaleFit(first, ctx, 222, 130, 213, 35);
        ctx.drawImage(bg!, 0, 0, canv.width, canv.height);
        break;
      case 'spongebob':
        scaleFill(first, ctx, 102, 135, 27, 36);
        scaleFit(first, ctx, 102, 135, 27, 36);
        ctx.drawImage(bg!, 0, 0, canv.width, canv.height);
        break;
      case 'briggs':
        scaleFill(first, ctx, 165, 200, 218, 67);
        scaleFit(first, ctx, 165, 200, 218, 67);
        ctx.drawImage(bg!, 0, 0, canv.width, canv.height);
        break;
      case 'bandeira':
        scaleFill(first, ctx, 425, 333, 46, 178);
        scaleFit(first, ctx, 425, 333, 46, 178);
        ctx.drawImage(bg!, 0, 0, canv.width, canv.height);
        break;
      case 'edtv':
        scaleFill(first, ctx, 142, 105, 270, 21);
        scaleFit(first, ctx, 142, 105, 270, 21);
        ctx.drawImage(bg!, 0, 0, canv.width, canv.height);
        break;
      case 'suckerberg':
        scaleFill(first, ctx, 412, 300, 513, 88);
        scaleFit(first, ctx, 412, 300, 513, 88);
        ctx.drawImage(bg!, 0, 0, canv.width, canv.height);
        break;
      case 'paper':
        scaleFill(first, ctx, 135, 101, 178, 216);
        scaleFit(first, ctx, 135, 101, 178, 216);
        ctx.drawImage(bg!, 0, 0, canv.width, canv.height);
        break;
      case 'pepe':
        scaleFill(first, ctx, 100, 100, 81, 1);
        scaleFit(first, ctx, 100, 100, 81, 1);
        ctx.drawImage(bg!, 0, 0, canv.width, canv.height);
        break;
      case 'shottv':
        scaleFill(first, ctx, 155, 108, 558, 66);
        scaleFit(first, ctx, 155, 108, 558, 66);
        ctx.drawImage(bg!, 0, 0, canv.width, canv.height);
        break;
      case 'romero':
        scaleFill(first, ctx, 186, 276, 16, 18);
        scaleFit(first, ctx, 186, 276, 16, 18);
        ctx.drawImage(bg!, 0, 0, canv.width, canv.height);
        break;

      default:
        return null;
    }

    return await canv.toBuffer('image/png');
  } catch {
    return null;
  }
}
