// Tipos compartilhados por todos os arquivos de registro por categoria.

export interface CommandRegistryEntry {
  readonly place:     string;
  readonly alias:     readonly string[];
  readonly category?: string;
}

export type CommandRegistry = Readonly<Record<string, CommandRegistryEntry>>;
