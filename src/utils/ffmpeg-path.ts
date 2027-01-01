// Localiza o ffmpeg: binário do @ffmpeg-installer ou, onde ele não existe, o do sistema.

import { spawnSync } from 'node:child_process';

export async function findFfmpeg(): Promise<string | null> {
  try {
    const installer: { path?: string; default?: { path?: string } } = await import('@ffmpeg-installer/ffmpeg');
    const path = installer.default?.path ?? installer.path;
    if (path !== undefined) return path;
  } catch { /* pacote opcional ausente ou plataforma sem binário */ }
  return spawnSync('ffmpeg', ['-version']).status === 0 ? 'ffmpeg' : null;
}
