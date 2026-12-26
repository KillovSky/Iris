// Edição de áudio com FFmpeg.

import { tmpdir }   from 'node:os';
import { join }     from 'node:path';
import { unlink }   from 'node:fs/promises';
import { randomBytes } from 'node:crypto';

/** Tipo da mídia sendo processada. */
export type MediaType = 'audio' | 'video';

/** Resultado do processamento. */
export interface AudioProcessResult {
  readonly buffer:  Buffer;
  readonly success: boolean;
  readonly error?:  string;
}

/** Definição de um filtro de áudio. */
export interface AudioFilter {
  /** Chave i18n para o nome do efeito. */
  readonly nameKey:    string;
  /** Chave i18n para a descrição. */
  readonly descKey:    string;
  /** Tipo de filtro: afiltro de áudio ou de vídeo. */
  readonly type:       'audio' | 'video' | 'complex';
  /** Parâmetros padrão editáveis pelo usuário. */
  readonly defaults:   ReadonlyArray<number | string>;
  /** Factory que recebe os parâmetros e retorna a string de filtro FFmpeg. */
  readonly build: (params: ReadonlyArray<number | string>) => string;
}

export const AUDIO_FILTERS: Readonly<Record<string, AudioFilter>> = Object.freeze({

  // Pitch / Tempo

  fine: {
    nameKey: 'audio.filter.fine.name', descKey: 'audio.filter.fine.desc',
    type: 'audio', defaults: [0.5, 65100],
    build: ([tempo, rate]) => `atempo=${tempo},asetrate=${rate}`,
  },
  fat: {
    nameKey: 'audio.filter.fat.name', descKey: 'audio.filter.fat.desc',
    type: 'audio', defaults: [1.6, 22100],
    build: ([tempo, rate]) => `atempo=${tempo},asetrate=${rate}`,
  },
  nightcore: {
    nameKey: 'audio.filter.nightcore.name', descKey: 'audio.filter.nightcore.desc',
    type: 'audio', defaults: [1.06, 55125],
    build: ([tempo, rate]) => `atempo=${tempo},asetrate=${rate}`,
  },
  slow: {
    nameKey: 'audio.filter.slow.name', descKey: 'audio.filter.slow.desc',
    type: 'audio', defaults: [0.7, 44100],
    build: ([tempo, rate]) => `atempo=${tempo},asetrate=${rate}`,
  },
  fast: {
    nameKey: 'audio.filter.fast.name', descKey: 'audio.filter.fast.desc',
    type: 'audio', defaults: [1.63, 44100],
    build: ([tempo, rate]) => `atempo=${tempo},asetrate=${rate}`,
  },
  deep: {
    nameKey: 'audio.filter.deep.name', descKey: 'audio.filter.deep.desc',
    type: 'audio', defaults: [1, 26700],
    build: ([tempo, rate]) => `atempo=${tempo},asetrate=${rate}`,
  },
  speed: {
    nameKey: 'audio.filter.speed.name', descKey: 'audio.filter.speed.desc',
    type: 'audio', defaults: [1.3],
    build: ([tempo]) => `atempo=${tempo}`,
  },

  // Efeitos especiais

  robot: {
    nameKey: 'audio.filter.robot.name', descKey: 'audio.filter.robot.desc',
    type: 'complex', defaults: [512, 0.75],
    build: ([winSize, overlap]) =>
      `afftfilt=real='hypot(re,im)*sin(0)':imag='hypot(re,im)*cos(0)':win_size=${winSize}:overlap=${overlap}`,
  },
  vibra: {
    nameKey: 'audio.filter.vibra.name', descKey: 'audio.filter.vibra.desc',
    type: 'complex', defaults: [15],
    build: ([freq]) => `vibrato=f=${freq}`,
  },
  reverse: {
    nameKey: 'audio.filter.reverse.name', descKey: 'audio.filter.reverse.desc',
    type: 'complex', defaults: [],
    build: () => 'areverse',
  },
  blown: {
    nameKey: 'audio.filter.blown.name', descKey: 'audio.filter.blown.desc',
    type: 'audio', defaults: [],
    build: () => 'acrusher=.1:1:64:0:log',
  },
  elevate: {
    nameKey: 'audio.filter.elevate.name', descKey: 'audio.filter.elevate.desc',
    type: 'audio', defaults: [12],
    build: ([vol]) => `volume=${vol}`,
  },
  octasound: {
    nameKey: 'audio.filter.octasound.name', descKey: 'audio.filter.octasound.desc',
    type: 'audio', defaults: [0.200],
    build: ([hz]) => `apulsator=hz=${hz}`,
  },
  bass: {
    nameKey: 'audio.filter.bass.name', descKey: 'audio.filter.bass.desc',
    type: 'audio', defaults: [40, 'h', 50, 3],
    build: ([f, wt, w, g]) => `equalizer=f=${f}:width_type=${wt}:width=${w}:g=${g}`,
  },
  smooth: {
    nameKey: 'audio.filter.smooth.name', descKey: 'audio.filter.smooth.desc',
    type: 'video', defaults: [1, 120],
    build: ([vsbmc, fps]) =>
      `minterpolate='mi_mode=mci:mc_mode=aobmc:vsbmc=${vsbmc}:fps=${fps}'`,
  },

  // Equalizadores

  jazz: {
    nameKey: 'audio.filter.jazz.name', descKey: 'audio.filter.jazz.desc',
    type: 'audio', defaults: [],
    build: () => [
      'equalizer=f=250:width_type=h:w=100:g=5,',
      'equalizer=f=500:width_type=h:w=100:g=-5,equalizer=f=1000:width_type=h:w=100:g=-2,',
      'equalizer=f=2000:width_type=h:w=100:g=2,equalizer=f=4000:width_type=h:w=100:g=-1,',
      'equalizer=f=8000:width_type=h:w=100:g=-1,equalizer=f=16000:width_type=h:w=100:g=-1',
    ].join(''),
  },
  classical: {
    nameKey: 'audio.filter.classical.name', descKey: 'audio.filter.classical.desc',
    type: 'audio', defaults: [],
    build: () => [
      'equalizer=f=250:width_type=h:w=100:g=-6,',
      'equalizer=f=1000:width_type=h:w=100:g=1,',
      'equalizer=f=4000:width_type=h:w=100:g=6,',
      'equalizer=f=8000:width_type=h:w=100:g=6,',
      'equalizer=f=16000:width_type=h:w=100:g=6',
    ].join(''),
  },
  rock: {
    nameKey: 'audio.filter.rock.name', descKey: 'audio.filter.rock.desc',
    type: 'audio', defaults: [],
    build: () => [
      'equalizer=f=250:width_type=h:w=100:g=3,',
      'equalizer=f=500:width_type=h:w=100:g=-9,equalizer=f=1000:width_type=h:w=100:g=-1,',
      'equalizer=f=2000:width_type=h:w=100:g=3,equalizer=f=4000:width_type=h:w=100:g=3,',
      'equalizer=f=8000:width_type=h:w=100:g=3,equalizer=f=16000:width_type=h:w=100:g=3',
    ].join(''),
  },
});

export const AUDIO_FILTER_IDS: ReadonlyArray<string> = Object.keys(AUDIO_FILTERS);

/** Converte o áudio para Ogg/Opus mono 16kHz, exigido pelo WhatsApp em notas de voz. */
export async function convertToVoiceNote(inputBuffer: Buffer): Promise<AudioProcessResult> {
  let ffmpegMod: { default: unknown } | null = null;
  let ffmpegPathMod: { path: string } | null = null;
  try {
    [ffmpegMod, ffmpegPathMod] = await Promise.all([
      import('fluent-ffmpeg') as Promise<{ default: unknown }>,
      import('@ffmpeg-installer/ffmpeg') as Promise<{ path: string }>,
    ]);
  } catch {
    return { buffer: Buffer.alloc(0), success: false, error: 'ffmpeg_not_installed' };
  }

  const ffmpeg = ffmpegMod.default as { (path: string): unknown; setFfmpegPath(p: string): void };
  ffmpeg.setFfmpegPath(ffmpegPathMod.path);

  const id         = randomBytes(8).toString('hex');
  const inputPath  = join(tmpdir(), `iris_voice_in_${id}.bin`);
  const outputPath = join(tmpdir(), `iris_voice_out_${id}.ogg`);

  await import('node:fs/promises').then((fs) => fs.writeFile(inputPath, inputBuffer));

  return new Promise<AudioProcessResult>((resolve) => {
    const cmd = ffmpeg(inputPath) as {
      audioCodec: (c: string) => unknown;
      audioChannels: (n: number) => unknown;
      audioFrequency: (n: number) => unknown;
      audioBitrate: (b: string) => unknown;
      outputOptions: (o: string[]) => unknown;
      output: (p: string) => unknown;
      on: (e: string, cb: (...a: unknown[]) => void) => unknown;
      run: () => void;
    };

    (cmd.audioCodec as (c: string) => typeof cmd)('libopus');
    (cmd.audioChannels as (n: number) => typeof cmd)(1);
    (cmd.audioFrequency as (n: number) => typeof cmd)(16_000);
    (cmd.audioBitrate as (b: string) => typeof cmd)('32k');
    (cmd.outputOptions as (o: string[]) => typeof cmd)(['-vn', '-application voip']);
    (cmd.output as (p: string) => typeof cmd)(outputPath);

    // eslint-disable-next-line @typescript-eslint/no-misused-promises
    cmd.on('end', async () => {
      try {
        const { readFile } = await import('node:fs/promises');
        const buffer = await readFile(outputPath);
        await Promise.all([unlink(inputPath), unlink(outputPath)]).catch(() => null);
        resolve({ buffer, success: true });
      } catch (err) {
        resolve({ buffer: Buffer.alloc(0), success: false, error: String(err) });
      }
    });

    // eslint-disable-next-line @typescript-eslint/no-misused-promises
    cmd.on('error', async (err: unknown) => {
      await Promise.all([unlink(inputPath), unlink(outputPath)]).catch(() => null);
      resolve({ buffer: Buffer.alloc(0), success: false, error: String(err) });
    });

    cmd.run();
  });
}

/** Aplica um filtro de áudio/vídeo em um Buffer de mídia via FFmpeg. */
export async function applyAudioFilter(
  inputBuffer: Buffer,
  filterId:    string,
  mediaType:   MediaType  = 'audio',
  params?:     ReadonlyArray<number | string>,
): Promise<AudioProcessResult> {

  const filterDef = AUDIO_FILTERS[filterId];
  if (filterDef == null) {
    return { buffer: Buffer.alloc(0), success: false, error: `unknown_filter:${filterId}` };
  }

  // Importação dinâmica de fluent-ffmpeg
  let ffmpegMod: { default: unknown } | null = null;
  let ffmpegPathMod: { path: string } | null = null;
  try {
    [ffmpegMod, ffmpegPathMod] = await Promise.all([
      import('fluent-ffmpeg') as Promise<{ default: unknown }>,
      import('@ffmpeg-installer/ffmpeg') as Promise<{ path: string }>,
    ]);
  } catch {
    return { buffer: Buffer.alloc(0), success: false, error: 'ffmpeg_not_installed' };
  }

  const ffmpeg = ffmpegMod.default as { (path: string): unknown; setFfmpegPath(p: string): void };
  ffmpeg.setFfmpegPath(ffmpegPathMod.path);

  const resolvedParams = params ?? filterDef.defaults;
  const filterStr      = filterDef.build(resolvedParams);

  const ext        = mediaType === 'video' ? 'mp4' : 'mp3';
  const id         = randomBytes(8).toString('hex');
  const inputPath  = join(tmpdir(), `iris_audio_in_${id}.${ext}`);
  const outputPath = join(tmpdir(), `iris_audio_out_${id}.${ext}`);

  // Grava input no disco
  await import('node:fs/promises').then((fs) => fs.writeFile(inputPath, inputBuffer));

  return new Promise<AudioProcessResult>((resolve) => {
    const cmd = ffmpeg(inputPath) as {
      audioFilters: (f: string) => unknown;
      videoFilters: (f: string) => unknown;
      complexFilter: (f: string) => unknown;
      outputOptions: (o: string) => unknown;
      output: (p: string) => unknown;
      on: (e: string, cb: (...a: unknown[]) => void) => unknown;
      run: () => void;
    };

    // Aplica o filtro no canal correto
    switch (filterDef.type) {
      case 'audio':
        (cmd.audioFilters as (f: string) => typeof cmd)(filterStr);
        break;
      case 'video':
        (cmd.videoFilters as (f: string) => typeof cmd)(filterStr);
        break;
      case 'complex':
        (cmd.complexFilter as (f: string) => typeof cmd)(filterStr);
        break;
    }

    (cmd.output as (p: string) => typeof cmd)(outputPath);

    // eslint-disable-next-line @typescript-eslint/no-misused-promises
    cmd.on('end', async () => {
      try {
        const { readFile } = await import('node:fs/promises');
        const buffer = await readFile(outputPath);
        await Promise.all([unlink(inputPath), unlink(outputPath)]).catch(() => null);
        resolve({ buffer, success: true });
      } catch (err) {
        resolve({ buffer: Buffer.alloc(0), success: false, error: String(err) });
      }
    });

    // eslint-disable-next-line @typescript-eslint/no-misused-promises
    cmd.on('error', async (err: unknown) => {
      await Promise.all([unlink(inputPath), unlink(outputPath)]).catch(() => null);
      resolve({ buffer: Buffer.alloc(0), success: false, error: String(err) });
    });

    cmd.run();
  });
}
