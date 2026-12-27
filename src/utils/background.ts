/** Dispara uma tarefa sem esperar por ela, registrando a falha em vez de deixá-la sem tratamento. */
export function background(task: Promise<unknown> | undefined): void {
  task?.catch((err: unknown) => {
    console.error('[background]', err);
  });
}
