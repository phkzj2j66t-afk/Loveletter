import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, play, declare, draw, fullDeck, validTargets, type Game } from '../shared/rules.ts';
import { CARDS, deckCards, guessValues, forcedCard, type Card } from '../shared/cards.ts';
import { TOKENS_TO_WIN, MAX_PLAYERS } from '../shared/match.ts';

const seats = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }];
/** Aが a と drawn を持ち、B・Cが b・c を持つ局面 */
function setup(a: Card, b: Card, drawn: Card, rest: Card[] = [1, 1, 1], c: Card = 2): Game {
  const g = createGame(seats, { expansion: true, first: 0, deck: [...[...rest].reverse(), drawn, c, b, a, 1] });
  assert.ok(draw(g, 'a', g.version).ok);
  return g;
}
const act = (g: Game, card: Card, targetId?: string, guess?: number) =>
  play(g, g.players[g.turn]!.id, { card, targetId, guess, version: g.version });
const alive = (g: Game) => g.players.map((p) => p.alive);

test('拡張ありは17枚、なしは基本の16枚のまま', () => {
  assert.equal(fullDeck().length, 16);
  assert.deepEqual(deckCards(false), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(fullDeck(true).length, 17);
  assert.ok(!fullDeck(true).includes(7));
  assert.deepEqual(guessValues(false), [2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(guessValues(true), [0, 2, 3, 4, 5, 6, 7, 8]);
});
test('拡張なしでは0を宣言できない', () => {
  const g = createGame(seats, { first: 0 });
  g.players[0]!.hand = [1, 2];
  assert.equal(act(g, 1, 'b', 0).ok, false);
});
test('町娘：兵士は0で当てる', () => {
  const g = setup(1, 10, 2);
  assert.ok(act(g, 1, 'b', 0).ok);
  assert.deepEqual(alive(g), [true, false, true]);
});
test('町娘：山札切れの勝負では7になる', () => {
  const g = setup(10, 6, 4, [], 5);
  act(g, 4);
  assert.deepEqual(g.result?.winnerIds, ['a']);
});
test('町娘：騎士との勝負では0のまま', () => {
  const g = setup(3, 10, 2);
  act(g, 3, 'b');
  assert.deepEqual(alive(g), [true, false, true]);
});
test('商人：3以下は脱落、4以上は残る', () => {
  const low = setup(13, 3, 2);
  act(low, 13, 'b');
  assert.deepEqual(alive(low), [true, false, true]);
  const high = setup(13, 4, 2);
  act(high, 13, 'b');
  assert.deepEqual(alive(high), [true, true, true]);
});
test('執事：捨て札にあると強さ＋2（商人・騎士）', () => {
  const g = setup(13, 3, 2);
  g.players[1]!.discards.push(14);
  act(g, 13, 'b');
  assert.equal(g.players[1]!.alive, true);
  const duel = setup(3, 5, 6);
  duel.players[1]!.discards.push(14);
  act(duel, 3, 'b'); // 6 対 5+2
  assert.deepEqual(alive(duel), [false, true, true]);
});
test('学者：強い方が脱落し、同じなら何も起きない', () => {
  const g = setup(15, 8, 2);
  const r = act(g, 15, 'b');
  assert.equal(r.ok && r.reveals.length, 2);
  assert.deepEqual(alive(g), [true, false, true]);
  const tie = setup(15, 2, 2);
  act(tie, 15, 'b');
  assert.deepEqual(alive(tie), [true, true, true]);
});
test('学者・商人は僧侶で保護された相手と自分を選べない', () => {
  const g = setup(15, 8, 2);
  g.players[1]!.protected = true;
  assert.deepEqual(validTargets(g, 'a', 15), ['c']);
});
test('女侯爵：合計12以上なら他のカードは出せない', () => {
  const g = setup(17, 2, 8);
  assert.equal(forcedCard(g.players[0]!.hand), 17);
  assert.equal(declare(g, 'a', { card: 8, version: g.version }).ok, false);
  assert.equal(act(g, 8).ok, false);
  assert.ok(act(g, 17).ok);
  assert.deepEqual(alive(g), [true, true, true]);
});
test('女侯爵：合計11以下なら自由に選べる', () => {
  const g = setup(17, 2, 4);
  assert.ok(act(g, 4).ok);
});
test('5人戦の設定', () => {
  assert.equal(MAX_PLAYERS, 5);
  assert.equal(TOKENS_TO_WIN[5], 3);
});
for (const expansion of [false, true]) {
  test(`ランダムな対戦が必ず終了し、枚数が保たれる（5人・拡張${expansion ? 'あり' : 'なし'}）`, () => {
    const five = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, name: id }));
    let seed = 1;
    const rng = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const pick = <T>(xs: T[]) => xs[Math.floor(rng() * xs.length)]!;
    for (let n = 0; n < 500; n++) {
      const g = createGame(five, { expansion, rng });
      while (!g.result) {
        const actor = g.players[g.turn]!;
        if (actor.hand.length === 1) assert.ok(draw(g, actor.id, g.version).ok);
        else {
          const card = forcedCard(actor.hand) ?? pick(actor.hand);
          const targets = validTargets(g, actor.id, card);
          const r = act(g, card, targets.length ? pick(targets) : undefined, card === 1 && targets.length ? pick(guessValues(expansion)) : undefined);
          assert.ok(r.ok, r.ok ? '' : `${CARDS[card].name}: ${r.error}`);
        }
        const all = [...g.deck, ...(g.burned === null ? [] : [g.burned]), ...g.players.flatMap((p) => [...p.hand, ...p.discards])];
        assert.deepEqual(all.sort((x, y) => x - y), fullDeck(expansion).sort((x, y) => x - y));
      }
    }
  });
}
