import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, play, declare, draw, choose, respond, viewFor, fullDeck, validTargets, type Game } from '../shared/rules.ts';
import type { Card } from '../shared/cards.ts';
import { newMatch, award } from '../shared/match.ts';

const seats = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
/** Aが a と drawn を持ち、Bが b を持つ局面。rest は以降に引く順。 */
function setup(a: Card, b: Card, drawn: Card, rest: Card[] = [1, 1, 1], burned: Card = 1): Game {
  const g = createGame(seats, { first: 0, deck: [...[...rest].reverse(), drawn, b, a, burned] });
  assert.ok(draw(g, 'a', g.version).ok);
  return g;
}
/** 手番の人がまだ引いていなければ、引いてから出す */
const drawIfNeeded = (g: Game, id: string) => {
  const p = g.players[g.turn]!;
  if (!g.result && p.id === id && p.hand.length === 1) assert.ok(draw(g, id, g.version).ok);
};
const act = (g: Game, id: string, card: Card, targetId?: string, guess?: number) => {
  drawIfNeeded(g, id);
  return play(g, id, { card, targetId, guess, version: g.version });
};
const [A, B] = [0, 1];

test('山札は16枚で内訳が正しい', () => {
  const d = fullDeck();
  assert.equal(d.length, 16);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map((c) => d.filter((x) => x === c).length), [5, 2, 2, 2, 2, 1, 1, 1]);
});
test('兵士：当たると脱落し、勝敗が決まる', () => {
  const g = setup(1, 4, 2);
  assert.ok(act(g, 'a', 1, 'b', 4).ok);
  assert.equal(g.players[B]!.alive, false);
  assert.deepEqual(g.result?.winnerIds, ['a']);
});
test('兵士：はずれは続行、兵士は宣言できない', () => {
  const g = setup(1, 4, 2);
  assert.equal(act(g, 'a', 1, 'b', 1).ok, false);
  assert.ok(act(g, 'a', 1, 'b', 8).ok);
  assert.equal(g.players[B]!.alive, true);
  assert.equal(g.turn, B);
});
test('道化：本人だけが相手の手札を知る', () => {
  const g = setup(2, 8, 1);
  const r = act(g, 'a', 2, 'b');
  assert.deepEqual(r.ok && r.reveals, [{ to: 'a', ownerId: 'b', card: 8 }]);
});
test('騎士：弱い方が脱落', () => {
  const g = setup(3, 2, 6);
  act(g, 'a', 3, 'b');
  assert.deepEqual(g.result?.winnerIds, ['a']);
  const lose = setup(3, 8, 2);
  act(lose, 'a', 3, 'b');
  assert.deepEqual(lose.result?.winnerIds, ['b']);
});
test('騎士：同じ強さなら両者残る', () => {
  const g = setup(3, 4, 4);
  act(g, 'a', 3, 'b');
  assert.ok(g.players.every((p) => p.alive));
});
test('僧侶：次の自分の手番まで対象にならない', () => {
  const g = setup(4, 1, 1, [2, 5, 1]);
  act(g, 'a', 4);
  assert.deepEqual(validTargets(g, 'b', 1), []);
  assert.equal(act(g, 'b', 1, 'a', 2).ok, false);
  assert.ok(act(g, 'b', 1).ok); // 効果なしで捨てる
  assert.equal(g.players[A]!.protected, false);
});
test('魔術師：相手が引き直す', () => {
  const g = setup(5, 2, 1, [6, 3]);
  act(g, 'a', 5, 'b');
  assert.deepEqual(g.players[B]!.discards, [2]);
  assert.ok(g.players[B]!.hand.includes(6));
});
test('魔術師：姫を捨てさせると脱落', () => {
  const g = setup(5, 8, 1);
  act(g, 'a', 5, 'b');
  assert.deepEqual(g.result?.winnerIds, ['a']);
});
test('魔術師：山札がなければ除外札を引く', () => {
  const g = setup(5, 2, 1, [], 8);
  act(g, 'a', 5, 'b');
  assert.deepEqual(g.result?.hands, [{ id: 'a', card: 1 }, { id: 'b', card: 8 }]);
});
test('魔術師：相手が保護中なら自分が対象', () => {
  const g = setup(4, 5, 1, [2, 1, 1]);
  act(g, 'a', 4);
  assert.deepEqual(validTargets(g, 'b', 5), ['b']);
  assert.equal(act(g, 'b', 5).ok, false);
});
test('将軍：手札を交換する', () => {
  const g = setup(6, 8, 2);
  act(g, 'a', 6, 'b');
  assert.deepEqual(g.players[A]!.hand, [8]);
  assert.ok(g.players[B]!.hand.includes(2));
});
test('大臣：引いて合計12以上なら脱落', () => {
  assert.deepEqual(setup(7, 1, 5).result?.winnerIds, ['b']);
  assert.equal(setup(5, 1, 7).players[A]!.alive, false);
  assert.equal(setup(7, 1, 4).players[A]!.alive, true);
});
test('姫：出すと脱落', () => {
  const g = setup(8, 1, 2);
  act(g, 'a', 8);
  assert.deepEqual(g.result?.winnerIds, ['b']);
});
test('山札切れ：強い手札が勝つ', () => {
  const g = setup(4, 6, 2, []);
  act(g, 'a', 2, 'b');
  assert.deepEqual(g.result?.winnerIds, ['b']);
});
test('山札切れ：同点は捨て札の合計、それも同じなら引き分け', () => {
  const g = setup(3, 3, 4, []);
  act(g, 'a', 4);
  assert.deepEqual(g.result?.winnerIds, ['a']);
  const d = setup(3, 3, 2, []);
  d.players[B]!.discards.push(2);
  act(d, 'a', 2, 'b');
  assert.deepEqual(d.result?.winnerIds, ['a', 'b']);
});
test('不正操作は拒否し、状態を変えない', () => {
  const g = setup(1, 4, 2);
  const before = JSON.stringify(g);
  const bad = [
    act(g, 'b', 4), act(g, 'a', 8), act(g, 'a', 1, 'a', 4), act(g, 'a', 1, 'x', 4),
    act(g, 'a', 1, undefined, 4), act(g, 'a', 2), act(g, 'a', 1, 'b'),
    play(g, 'a', { card: 1, targetId: 'b', guess: 4, version: g.version - 1 }),
  ];
  assert.ok(bad.every((r) => !r.ok));
  assert.equal(JSON.stringify(g), before);
});
test('各自への表示に相手の手札と山札の中身がない', () => {
  const v = viewFor(setup(2, 8, 1), 'a');
  assert.deepEqual(v.yourHand, [2, 1]);
  assert.ok(v.players.every((p) => !('hand' in p)));
  assert.ok(!('deck' in v) && !('burned' in v));
});
test('ランダム対戦20000回が必ず終了し、カードは常に16枚', () => {
  let seed = 1;
  const rng = () => ((seed = (seed * 48271) % 2147483647) - 1) / 2147483646;
  const pickOne = <T>(a: T[]) => a[Math.floor(rng() * a.length)]!;
  for (let i = 0; i < 20000; i++) {
    const g = createGame(seats, { rng });
    for (let n = 0; !g.result; n++) {
      assert.ok(n < 20);
      const p = g.players[g.turn]!;
      drawIfNeeded(g, p.id);
      if (g.result || g.players[g.turn] !== p || !p.alive) continue;
      const card = pickOne(p.hand);
      const targets = validTargets(g, p.id, card);
      const r = act(g, p.id, card, targets.length ? pickOne(targets) : undefined,
        card === 1 && targets.length ? pickOne<Card>([2, 3, 4, 5, 6, 7, 8]) : undefined);
      assert.ok(r.ok, JSON.stringify(r));
      const total = g.deck.length + (g.burned ? 1 : 0) + g.players.reduce((s, q) => s + q.hand.length + q.discards.length, 0);
      assert.equal(total, 16);
    }
  }
});
test('出したカードと結果は両者に同じ内容で公開される', () => {
  const g = setup(2, 8, 1);
  act(g, 'a', 2, 'b');
  const [va, vb] = [viewFor(g, 'a').last, viewFor(g, 'b').last];
  assert.deepEqual(va, vb);
  assert.equal(va?.card, 2);
  assert.ok(!va!.lines.join().includes('姫'), '道化で見た手札は公開しない');
});
test('段階式：公開 → 指名 → 相手の応答で解決する', () => {
  const g = setup(1, 4, 2);
  const early = { card: 1 as const, targetId: 'b', guess: 4 as const, version: g.version };
  assert.equal(choose(g, 'a', early).ok, false);
  assert.equal(declare(g, 'b', { card: 4, version: g.version }).ok, false);
  assert.ok(declare(g, 'a', { card: 1, version: g.version }).ok);
  assert.deepEqual(viewFor(g, 'b').pending, { actorId: 'a', card: 1 });
  assert.equal(declare(g, 'a', { card: 2, version: g.version }).ok, false); // 変更できない
  assert.ok(choose(g, 'a', { ...early, version: g.version }).ok);
  assert.equal(g.players[B]!.alive, true); // 応答までは解決しない
  assert.equal(choose(g, 'a', { ...early, guess: 5, version: g.version }).ok, false); // 宣言は変更できない
  assert.equal(respond(g, 'a', g.version).ok, false); // 指名された側だけが応答できる
  assert.equal(respond(g, 'b', g.version - 1).ok, false);
  assert.ok(respond(g, 'b', g.version).ok);
  assert.equal(g.players[B]!.alive, false);
  assert.equal(g.pending, null);
  assert.equal(g.last?.guess, 4);
});
test('指名する相手がいないカードは、応答を待たずに解決する', () => {
  const g = setup(4, 1, 2);
  declare(g, 'a', { card: 4, version: g.version });
  assert.ok(choose(g, 'a', { card: 4, version: g.version }).ok);
  assert.equal(g.pending, null);
  assert.equal(g.turn, B);
});
test('トークン：人数ごとの規定数に達するとゲーム終了', () => {
  for (const [n, target] of [[2, 7], [3, 5], [4, 4]] as const) {
    const ids = Array.from({ length: n }, (_, i) => `p${i}`);
    const m = newMatch(ids);
    for (let round = 1; round <= target; round++) {
      assert.deepEqual(m.winnerIds, []);
      m.round = round;
      award(m, ['p0']);
      award(m, ['p0']); // 二重には渡らない
    }
    assert.equal(m.tokens.p0, target);
    assert.deepEqual(m.winnerIds, ['p0']);
  }
});
test('2・3・4人の自動対戦を各1000ゲーム：必ず勝者が決まり、カードは常に16枚', () => {
  let seed = 7;
  const rng = () => ((seed = (seed * 48271) % 2147483647) - 1) / 2147483646;
  const pickOne = <T>(a: T[]) => a[Math.floor(rng() * a.length)]!;
  for (const n of [2, 3, 4]) {
    const people = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));
    for (let game = 0; game < 1000; game++) {
      const match = newMatch(people.map((p) => p.id));
      while (!match.winnerIds.length) {
        assert.ok(match.round < 60);
        const g = createGame(people, { rng });
        for (let step = 0; !g.result; step++) {
          assert.ok(step < 20);
          const p = g.players[g.turn]!;
          assert.ok(p.alive);
          drawIfNeeded(g, p.id);
          if (g.result || !p.alive) continue;
          const card = pickOne(p.hand);
          assert.ok(declare(g, p.id, { card, version: g.version }).ok);
          const targets = validTargets(g, p.id, card);
          const r = choose(g, p.id, { card, version: g.version,
            targetId: targets.length ? pickOne(targets) : undefined,
            guess: card === 1 && targets.length ? pickOne<Card>([2, 3, 4, 5, 6, 7, 8]) : undefined });
          assert.ok(r.ok, JSON.stringify(r));
          if (g.pending) assert.ok(respond(g, g.pending.targetId!, g.version).ok);
          const total = g.deck.length + (g.burned ? 1 : 0) + g.players.reduce((s, q) => s + q.hand.length + q.discards.length, 0);
          assert.equal(total, 16);
        }
        award(match, g.result.winnerIds);
        if (!match.winnerIds.length) match.round++;
      }
    }
  }
});
test('演出用の結果と脱落者が記録される', () => {
  const hit = setup(1, 4, 2);
  act(hit, 'a', 1, 'b', 4);
  assert.deepEqual([hit.last?.outcome, hit.last?.outIds], ['hit', ['b']]);
  const miss = setup(1, 4, 2);
  act(miss, 'a', 1, 'b', 8);
  assert.deepEqual([miss.last?.outcome, miss.last?.outIds], ['miss', []]);
  const lose = setup(3, 8, 2);
  act(lose, 'a', 3, 'b');
  assert.deepEqual([lose.last?.outcome, lose.last?.outIds], ['duel', ['a']]);
});
test('山札を引くまでカードは出せない。大臣は引いた時点で脱落し、内容が公開される', () => {
  const g = createGame(seats, { first: 0, deck: [1, 1, 5, 1, 7, 1] });
  assert.equal(g.players[A]!.hand.length, 1);
  assert.equal(viewFor(g, 'b').hasDrawn, false);
  assert.equal(declare(g, 'a', { card: 7, version: g.version }).ok, false);
  assert.equal(draw(g, 'b', g.version).ok, false);
  assert.ok(draw(g, 'a', g.version).ok);
  assert.equal(draw(g, 'a', g.version).ok, false);
  assert.deepEqual([g.last?.outcome, g.last?.bust, g.last?.outIds], ['minister', [7, 5], ['a']]);
  assert.deepEqual(g.result?.winnerIds, ['b']);
});
