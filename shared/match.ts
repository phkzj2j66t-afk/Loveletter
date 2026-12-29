/** 複数ラウンドの勝利トークン管理 */
export const MAX_PLAYERS = 5;
export const TOKENS_TO_WIN: Record<number, number> = { 2: 7, 3: 5, 4: 4, 5: 3 };

export type Match = {
  tokens: Record<string, number>; target: number; round: number;
  /** ゲームの勝者。空ならまだ続く */
  winnerIds: string[];
  awardedRound: number;
};

export function newMatch(ids: string[]): Match {
  return { tokens: Object.fromEntries(ids.map((id) => [id, 0])), target: TOKENS_TO_WIN[ids.length]!, round: 1, winnerIds: [], awardedRound: 0 };
}

/** ラウンドの勝者にトークンを渡す。同じラウンドで二度は渡さない */
export function award(match: Match, roundWinnerIds: string[]): void {
  if (match.awardedRound === match.round) return;
  match.awardedRound = match.round;
  for (const id of roundWinnerIds) match.tokens[id]!++;
  match.winnerIds = Object.keys(match.tokens).filter((id) => match.tokens[id]! >= match.target);
}
