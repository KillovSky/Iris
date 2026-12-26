// Leilão entre membros (`!shop leiloar` e `!shop lance`).

export const AUCTION_DURATION_MS   = 3 * 60_000;
export const AUCTION_ANTI_SNIPE_MS = 30_000; // se alguém dá lance nos últimos 30s, o leilão estende
export const AUCTION_MIN_INCREMENT_PCT = 0.05; // próximo lance precisa ser pelo menos +5%

export interface AuctionState {
  chatId:        string;
  sellerId:      string;
  item:          string;
  qty:           number;
  currentBid:    number;
  currentBidder: string | null;
  endsAt:        number; // epoch ms
  timer:         ReturnType<typeof setTimeout>;
}

const AUCTIONS = new Map<string, AuctionState>();

export function getAuction(chatId: string): AuctionState | undefined {
  return AUCTIONS.get(chatId);
}

export function setAuction(state: AuctionState): void {
  AUCTIONS.set(state.chatId, state);
}

export function clearAuction(chatId: string): void {
  const state = AUCTIONS.get(chatId);
  if (state != null) clearTimeout(state.timer);
  AUCTIONS.delete(chatId);
}

/** Próximo lance mínimo válido pro leilão atual. */
export function minNextBid(state: AuctionState): number {
  if (state.currentBidder == null) return state.currentBid; // lance inicial já é o mínimo
  return Math.ceil(state.currentBid * (1 + AUCTION_MIN_INCREMENT_PCT));
}

export function formatRemainingMs(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1_000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return m > 0 ? `${m}min${s}s` : `${s}s`;
}
