// Limita quantas tarefas assíncronas rodam ao mesmo tempo; as demais esperam na fila.

export class Gate {
  #active = 0;
  readonly #waiting: (() => void)[] = [];

  constructor(readonly limit: number) {}

  /** Quantas tarefas estão rodando agora. */
  get active(): number { return this.#active; }

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.#active >= this.limit) await new Promise<void>((resolve) => { this.#waiting.push(resolve); });
    this.#active++;
    try { return await task(); }
    finally {
      this.#active--;
      this.#waiting.shift()?.();
    }
  }
}
