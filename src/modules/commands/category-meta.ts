// Metadados visuais das categorias de comando, compartilhados por `!menu` (default/index.ts) e
// `!ajuda` (ajuda/index.ts).

export interface CategoryMeta {
  /** Emoji representativo, usado como "ícone" da seção. */
  readonly emoji: string;
  /** Nome em PT-BR exibido nos títulos de seção. */
  readonly label: string;
  /** Frase curta (uma linha) que humaniza a categoria no menu principal. */
  readonly tagline: string;
}

/** Ordem de exibição = ordem de declaração deste objeto. */
export const CATEGORY_META: Readonly<Record<string, CategoryMeta>> = {
  system:     { emoji: '⚙️', label: 'Sistema',       tagline: 'Status, diagnóstico e informações do bot' },
  utility:    { emoji: '🔧', label: 'Utilitários',    tagline: 'Ferramentas do dia a dia' },
  tools:      { emoji: '🧰', label: 'Ferramentas',    tagline: 'Conversores, geradores e afins' },
  media:      { emoji: '🖼️', label: 'Mídia',          tagline: 'Figurinhas, áudio, imagens e conversões' },
  fun:        { emoji: '🎉', label: 'Diversão',       tagline: 'Memes, brincadeiras e comandos pra rir' },
  games:      { emoji: '🎮', label: 'Jogos',          tagline: 'Desafios e minigames pra jogar no chat' },
  social:     { emoji: '👥', label: 'Social',         tagline: 'Interação entre membros do grupo' },
  chat:       { emoji: '💬', label: 'Chat & IA',      tagline: 'Converse com a inteligência artificial' },
  economy:    { emoji: '💰', label: 'Economia',       tagline: 'Moedas, loja, apostas e recompensas' },
  leveling:   { emoji: '📈', label: 'Nível & XP',     tagline: 'Progresso e ranking dentro do grupo' },
  moderation: { emoji: '🛡️', label: 'Moderação',      tagline: 'Organização e segurança do grupo' },
  admin:      { emoji: '👑', label: 'Administração',  tagline: 'Configurações avançadas do bot' },
  owner:      { emoji: '🔑', label: 'Dono',           tagline: 'Controle exclusivo de quem administra a Íris' },
  misc:       { emoji: '📦', label: 'Outros',         tagline: 'O que não se encaixou em nenhum canto' },
};

/** Ordem canônica de categorias, derivada da declaração acima. */
export const CATEGORY_ORDER: readonly string[] = Object.keys(CATEGORY_META);

/** Metadados de uma categoria, com fallback seguro para categorias desconhecidas. */
export function categoryMeta(category: string): CategoryMeta {
  return CATEGORY_META[category] ?? { emoji: '📦', label: category, tagline: '' };
}
