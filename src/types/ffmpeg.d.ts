/** Declarações de tipos mínimos para dependências opcionais de áudio. */

declare module '@ffmpeg-installer/ffmpeg' {
  const path: string;
  export { path };
}

declare module 'fluent-ffmpeg' {
  interface FfmpegCommand {
    audioFilters(f: string): this;
    videoFilters(f: string): this;
    complexFilter(f: string): this;
    outputOptions(o: string): this;
    output(p: string): this;
    on(event: 'end', cb: () => void): this;
    on(event: 'error', cb: (err: Error) => void): this;
    run(): void;
  }
  function ffmpeg(input?: string): FfmpegCommand;
  namespace ffmpeg {
    function setFfmpegPath(p: string): void;
  }
  export = ffmpeg;
}
