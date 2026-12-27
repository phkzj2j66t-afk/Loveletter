import { CARDS, type Card } from './cards.ts';

export type Player = { id: string; name: string; hand: Card[]; discards: Card[]; alive: boolean; protected: boolean };
export type Result = { winnerIds: string[]; reason: 'last' | 'deck'; hands: { id: string; card: Card }[] };
/** 直前に出されたカード。全員に公開してよい情報だけを持つ */
export type Play = { seq: number; actorId: string; card: Card; targetId?: string; guess?: Card; lines: string[];
  /** 演出用：効果の結果と、この手で脱落した人 */
  outcome: Outcome; outIds: string[];
  /** 大臣で脱落したときの手札 */
  bust?: [Card, Card] };
export type Outcome = 'hit' | 'miss' | 'duel' | 'tie' | 'peek' | 'protect' | 'redraw' | 'swap' | 'princess' | 'minister' | 'none';
export type Game = {
  last: Play | null;
  /** 出すと決めて公開したが、まだ効果を解決していないカード */
  pending: { actorId: string; card: Card; targetId?: string; guess?: Card } | null;
  players: Player[]; deck: Card[]; burned: Card | null; turn: number;
  version: number; log: string[]; result: Result | null;
};
export type Action = { card: Card; targetId?: string; guess?: Card; version: number };
export type Reveal = { to: string; ownerId: string; card: Card };
export type PlayResult = { ok: true; reveals: Reveal[] } | { ok: false; error: string };

export function fullDeck(): Card[] {
  return (Object.keys(CARDS) as string[]).flatMap((k) => {
    const c = Number(k) as Card;
    return Array<Card>(CARDS[c].count).fill(c);
  });
}

export function shuffle<T>(items: T[], rng: () => number = Math.random): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** deck は末尾から引く。テストでは並びを指定できる。 */
export function createGame(
  seats: { id: string; name: string }[],
  opts: { deck?: Card[]; first?: number; rng?: () => number; version?: number; note?: string } = {},
): Game {
  const rng = opts.rng ?? Math.random;
  const deck = opts.deck ? [...opts.deck] : shuffle(fullDeck(), rng);
  const burned = deck.pop()!;
  const players = seats.map((s) => ({
    id: s.id, name: s.name, hand: [deck.pop()!], discards: [] as Card[], alive: true, protected: false,
  }));
  const game: Game = {
    players, deck, burned, turn: opts.first ?? Math.floor(rng() * seats.length),
    version: opts.version ?? 1, log: [...(opts.note ? [opts.note] : []), 'ラウンド開始'], result: null, last: null, pending: null,
  };
  startTurn(game);
  return game;
}

export function needsTarget(card: Card): boolean {
  return card === 1 || card === 2 || card === 3 || card === 5 || card === 6;
}

export function validTargets(game: Game, actorId: string, card: Card): string[] {
  if (!needsTarget(card)) return [];
  return game.players
    .filter((p) => p.alive && (p.id === actorId ? card === 5 : !p.protected))
    .map((p) => p.id);
}

function eliminate(game: Game, p: Player, why: string): void {
  p.alive = false;
  p.protected = false;
  p.discards.push(...p.hand);
  p.hand = [];
  game.log.push(`${p.name}が脱落（${why}）`);
}

function finishIfOver(game: Game): boolean {
  const alive = game.players.filter((p) => p.alive);
  if (alive.length > 1 && game.deck.length > 0) return false;
  let winners = alive;
  if (alive.length > 1) {
    const score = (p: Player) => p.hand[0]! * 1000 + p.discards.reduce((s, c) => s + c, 0);
    const best = Math.max(...alive.map(score));
    winners = alive.filter((p) => score(p) === best);
  }
  game.result = {
    winnerIds: winners.map((p) => p.id),
    reason: alive.length > 1 ? 'deck' : 'last',
    hands: alive.map((p) => ({ id: p.id, card: p.hand[0]! })),
  };
  game.log.push(winners.length === 1 ? `${winners[0]!.name}の勝ち` : '引き分け');
  return true;
}

/** 手番の開始。カードは本人が draw() で引く */
function startTurn(game: Game): void {
  game.players[game.turn]!.protected = false;
}

function advance(game: Game): void {
  do game.turn = (game.turn + 1) % game.players.length;
  while (!game.players[game.turn]!.alive);
  startTurn(game);
}

/** 手番の最初に山札から1枚引く。大臣の条件を満たした場合はここで脱落する */
export function draw(game: Game, actorId: string, version: number): PlayResult {
  const fail = (error: string): PlayResult => ({ ok: false, error });
  if (game.result) return fail('ラウンドは終了しています');
  const actor = game.players[game.turn]!;
  if (actor.id !== actorId) return fail('あなたの手番ではありません');
  if (version !== game.version) return fail('画面が古くなっています');
  if (actor.hand.length !== 1) return fail('カードは引き終わっています');
  game.version++;
  actor.hand.push(game.deck.pop()!);
  game.log.push(`${actor.name}が山札から1枚引いた`);
  const [x, y] = actor.hand as [Card, Card];
  if (actor.hand.includes(7) && x + y >= 12) {
    const logStart = game.log.length;
    eliminate(game, actor, '大臣で手札の合計が12以上');
    if (!finishIfOver(game)) advance(game);
    game.last = {
      seq: game.version, actorId, card: 7, lines: game.log.slice(logStart),
      outcome: 'minister', outIds: [actorId], bust: [x, y],
    };
  }
  return { ok: true, reveals: [] };
}

/** 状態を変えずに操作の正しさだけを調べる。問題があれば理由を返す */
function check(game: Game, actorId: string, action: Action): string | null {
  if (game.result) return 'ラウンドは終了しています';
  const actor = game.players[game.turn]!;
  if (actor.id !== actorId) return 'あなたの手番ではありません';
  if (action.version !== game.version) return '画面が古くなっています';
  const { card, targetId, guess } = action;
  if (actor.hand.length !== 2) return 'まず山札から引いてください';
  if (!actor.hand.includes(card)) return 'そのカードは手札にありません';
  const targets = validTargets(game, actorId, card);
  if (targets.length > 0 ? !targets.includes(targetId ?? '') : targetId !== undefined) {
    return '対象が正しくありません';
  }
  const target = game.players.find((p) => p.id === targetId);
  if (card === 1 && target && !(Number.isInteger(guess) && guess! >= 2 && guess! <= 8)) {
    return '2〜8のカードを宣言してください';
  }
  return null;
}

export function play(game: Game, actorId: string, action: Action): PlayResult {
  const fail = (error: string): PlayResult => ({ ok: false, error });
  const error = check(game, actorId, action);
  if (error) return fail(error);
  const actor = game.players[game.turn]!;
  const { card, targetId, guess } = action;
  const index = actor.hand.indexOf(card);
  const target = game.players.find((p) => p.id === targetId);

  // ここから先は状態を変更する
  game.version++;
  game.pending = null;
  actor.hand.splice(index, 1);
  actor.discards.push(card);
  const reveals: Reveal[] = [];
  const logStart = game.log.length;
  const aliveBefore = game.players.filter((p) => p.alive).map((p) => p.id);
  let outcome: Outcome = 'none';
  const name = CARDS[card].name;
  game.log.push(`${actor.name}が${name}を出した${target ? `（対象：${target.name}）` : ''}`);
  if (needsTarget(card) && !target) game.log.push('対象がいないため効果なし');

  if (card === 8) {
    outcome = 'princess';
    eliminate(game, actor, '姫を出した');
  } else if (card === 4) {
    outcome = 'protect';
    actor.protected = true;
  }
  else if (target) {
    if (card === 1) {
      const hit = target.hand[0] === guess;
      outcome = hit ? 'hit' : 'miss';
      game.log.push(`宣言は${CARDS[guess!].name}：${hit ? '当たり' : 'はずれ'}`);
      if (hit) eliminate(game, target, '兵士に当てられた');
    } else if (card === 2) {
      outcome = 'peek';
      reveals.push({ to: actor.id, ownerId: target.id, card: target.hand[0]! });
    } else if (card === 3) {
      const mine = actor.hand[0]!;
      const theirs = target.hand[0]!;
      outcome = mine === theirs ? 'tie' : 'duel';
      reveals.push({ to: actor.id, ownerId: target.id, card: theirs }, { to: target.id, ownerId: actor.id, card: mine });
      if (mine > theirs) eliminate(game, target, '騎士の勝負に負けた');
      else if (theirs > mine) eliminate(game, actor, '騎士の勝負に負けた');
      else game.log.push('騎士の勝負は引き分け');
    } else if (card === 5) {
      const thrown = target.hand[0]!;
      outcome = thrown === 8 ? 'princess' : 'redraw';
      if (thrown === 8) eliminate(game, target, '姫を捨てた');
      else {
        target.hand = [];
        target.discards.push(thrown);
        game.log.push(`${target.name}が${CARDS[thrown].name}を捨てて引き直した`);
        let next = game.deck.pop();
        if (next === undefined) {
          next = game.burned!;
          game.burned = null;
        }
        target.hand.push(next);
      }
    } else if (card === 6) {
      outcome = 'swap';
      [actor.hand, target.hand] = [target.hand, actor.hand];
      reveals.push({ to: actor.id, ownerId: actor.id, card: actor.hand[0]! }, { to: target.id, ownerId: target.id, card: target.hand[0]! });
    }
  }
  if (!finishIfOver(game)) advance(game);
  game.last = { seq: game.version, actorId, card, targetId: target?.id, guess: card === 1 && target ? guess : undefined, lines: game.log.slice(logStart),
    outcome, outIds: aliveBefore.filter((id) => !game.players.find((p) => p.id === id)!.alive) };
  return { ok: true, reveals };
}

/** 第1段階：出すカードを決めて全員に公開する（取り消し不可） */
export function declare(game: Game, actorId: string, action: { card: Card; version: number }): PlayResult {
  const fail = (error: string): PlayResult => ({ ok: false, error });
  if (game.result) return fail('ラウンドは終了しています');
  const actor = game.players[game.turn]!;
  if (actor.id !== actorId) return fail('あなたの手番ではありません');
  if (action.version !== game.version) return fail('画面が古くなっています');
  if (game.pending) return fail('出すカードは決定済みです');
  if (actor.hand.length !== 2) return fail('まず山札から引いてください');
  if (!actor.hand.includes(action.card)) return fail('そのカードは手札にありません');
  game.version++;
  game.pending = { actorId, card: action.card };
  game.log.push(`${actor.name}は${CARDS[action.card].name}を使うと決めた`);
  return { ok: true, reveals: [] };
}

/** 第2段階：対象と宣言を決める。相手を指名した場合は、相手の応答を待つ */
export function choose(game: Game, actorId: string, action: Action): PlayResult {
  const fail = (error: string): PlayResult => ({ ok: false, error });
  if (game.pending?.card !== action.card) return fail('先に出すカードを決めてください');
  if (game.pending.targetId) return fail('対象は決定済みです');
  const error = check(game, actorId, action);
  if (error) return fail(error);
  const { card, targetId, guess } = action;
  if (!targetId || targetId === actorId) return play(game, actorId, action);
  game.version++;
  game.pending = { actorId, card, targetId, guess: card === 1 ? guess : undefined };
  return { ok: true, reveals: [] };
}

/** 第3段階：指名された側の応答（または時間切れ）で解決する */
export function respond(game: Game, playerId: string, version: number): PlayResult {
  if (game.pending?.targetId !== playerId) return { ok: false, error: '応答する場面ではありません' };
  if (version !== game.version) return { ok: false, error: '画面が古くなっています' };
  const { actorId, card, targetId, guess } = game.pending;
  return play(game, actorId, { card, targetId, guess, version });
}

/** 本人に送ってよい情報だけを組み立てる */
export function viewFor(game: Game, viewerId: string) {
  return {
    version: game.version,
    turnPlayerId: game.players[game.turn]!.id,
    deckCount: game.deck.length,
    hasDrawn: game.players[game.turn]!.hand.length === 2,
    yourHand: [...(game.players.find((p) => p.id === viewerId)?.hand ?? [])],
    players: game.players.map((p) => ({
      id: p.id, name: p.name, alive: p.alive, protected: p.protected, discards: [...p.discards],
    })),
    log: [...game.log],
    result: game.result,
    last: game.last,
    pending: game.pending,
  };
}
export type View = ReturnType<typeof viewFor>;
