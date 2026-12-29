import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from '../server.ts';

async function boot(graceMs: number, responseMs?: number) {
  const server = createApp({ graceMs, responseMs });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = async (path: string, body: object) => {
    const res = await fetch(`${base}/api/${path}`, { method: 'POST', body: JSON.stringify(body) });
    return { status: res.status, data: (await res.json()) as any };
  };
  const listen = async (playerId: string) => {
    const abort = new AbortController();
    const res = await fetch(`${base}/api/events?playerId=${playerId}`, { signal: abort.signal });
    const got: { event: string; data: any }[] = [];
    (async () => {
      let buf = '';
      for await (const chunk of res.body!.pipeThrough(new TextDecoderStream())) {
        buf += chunk;
        const parts = buf.split('\n\n');
        buf = parts.pop()!;
        for (const part of parts) {
          const m = part.match(/^event: (.+)\ndata: (.+)$/);
          if (m) got.push({ event: m[1]!, data: JSON.parse(m[2]!) });
        }
      }
    })().catch(() => {});
    return { got, close: () => abort.abort() };
  };
  return { base, post, listen, stop: () => { server.closeAllConnections(); server.close(); } };
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('2人が同じ部屋に入り、開始すると各自の手札だけが届く', async () => {
  const s = await boot(5000);
  const a = (await s.post('create', { name: 'A' })).data;
  const sa = await s.listen(a.playerId);
  const b = (await s.post('join', { code: a.code, name: 'B' })).data;
  const sb = await s.listen(b.playerId);
  assert.equal((await s.post('start', { playerId: b.playerId })).status, 400);
  assert.equal((await s.post('start', { playerId: a.playerId })).status, 200);
  await wait(100);
  const last = (x: typeof sa, e: string) => x.got.filter((m) => m.event === e).at(-1)!.data;
  assert.deepEqual(last(sa, 'room:state').players, last(sb, 'room:state').players);
  const views = [last(sa, 'game:view'), last(sb, 'game:view')];
  assert.equal(views[0].version, views[1].version);
  // 配札直後に大臣で決着した場合は、脱落者の手札が空になる
  assert.deepEqual(views.map((v) => v.yourHand.length), [1, 1]);
  assert.ok(views.every((v) => v.players.every((p: object) => !('hand' in p))));
  s.stop();
});
test('対戦中に切断しても席が残り、同じ席に戻れる', async () => {
  const s = await boot(100);
  const a = (await s.post('create', { name: 'A' })).data;
  const sa = await s.listen(a.playerId);
  const b = (await s.post('join', { code: a.code, name: 'B' })).data;
  const sb = await s.listen(b.playerId);
  await s.post('start', { playerId: a.playerId });
  await wait(50);
  const hand = (x: typeof sb) => x.got.filter((m) => m.event === 'game:view').at(-1)!.data.yourHand;
  const before = hand(sb);
  sb.close();
  await wait(400);
  const state = () => sa.got.filter((m) => m.event === 'room:state').at(-1)!.data;
  assert.equal(state().players[1].connected, false);
  assert.equal((await s.post('check', { playerId: b.playerId })).status, 200);
  const again = await s.listen(b.playerId);
  await wait(100);
  assert.deepEqual(hand(again), before);
  assert.equal(state().players[1].connected, true);
  s.stop();
});
test('ロビーで切断した参加者は、しばらくすると外れる', async () => {
  const s = await boot(100);
  const a = (await s.post('create', { name: 'A' })).data;
  const sa = await s.listen(a.playerId);
  const b = (await s.post('join', { code: a.code, name: 'B' })).data;
  const sb = await s.listen(b.playerId);
  sb.close();
  await wait(400);
  assert.equal(sa.got.filter((m) => m.event === 'room:state').at(-1)!.data.players.length, 1);
  s.stop();
});
test('5人まで入れる。満員・対戦中・存在しない部屋は理由を返す', async () => {
  const s = await boot(5000);
  const a = (await s.post('create', { name: 'A' })).data;
  for (const name of ['A', 'C', 'D', 'F']) assert.equal((await s.post('join', { code: a.code, name })).status, 200);
  assert.match((await s.post('join', { code: a.code, name: 'E' })).data.message, /満員/);
  await s.post('start', { playerId: a.playerId });
  assert.match((await s.post('join', { code: a.code, name: 'E' })).data.message, /対戦中/);
  const none = a.code === '0000' ? '0001' : '0000';
  assert.match((await s.post('join', { code: none, name: 'E' })).data.message, /ありません/);
  assert.equal((await s.post('next', { playerId: a.playerId })).status, 400);
  s.stop();
});
test('拡張の切替は作成者だけ。開始すると17枚になる', async () => {
  const s = await boot(5000);
  const a = (await s.post('create', { name: 'A' })).data;
  const b = (await s.post('join', { code: a.code, name: 'B' })).data;
  assert.equal((await s.post('option', { playerId: b.playerId, expansion: true })).status, 400);
  assert.equal((await s.post('option', { playerId: a.playerId, expansion: true })).status, 200);
  const sa = await s.listen(a.playerId);
  await s.post('start', { playerId: a.playerId });
  await wait(200);
  const v = sa.got.filter((m) => m.event === 'game:view').at(-1)!.data;
  assert.equal(v.expansion, true);
  assert.equal(v.deckCount, 17 - 3);
  assert.equal((await s.post('option', { playerId: a.playerId, expansion: false })).status, 400);
  sa.close();
  s.stop();
});
test('公開対象外のファイルは返さない', async () => {
  const s = await boot(1000);
  for (const p of ['/server.ts', '/shared/rules.ts', '/../package.json', '/toString']) {
    assert.equal((await fetch(s.base + p)).status, 404, p);
  }
  assert.equal((await fetch(s.base + '/public/client.ts')).status, 200);
  s.stop();
});
test('指名された側が応答しなければ、時間切れで自動的に進む', async () => {
  const s = await boot(5000, 300);
  for (let attempt = 0; attempt < 20; attempt++) {
    const a = (await s.post('create', { name: 'A' })).data;
    const sa = await s.listen(a.playerId);
    const b = (await s.post('join', { code: a.code, name: 'B' })).data;
    const sb = await s.listen(b.playerId);
    await s.post('start', { playerId: a.playerId });
    await wait(50);
    const views = [sa, sb].map((x) => x.got.filter((m) => m.event === 'game:view').at(-1)!.data);
    const [actor, other] = views[0].turnPlayerId === a.playerId ? [a, b] : [b, a];
    await s.post('draw', { playerId: actor.playerId, version: views[0].version });
    await wait(50);
    const v = (actor === a ? sa : sb).got.filter((m) => m.event === 'game:view').at(-1)!.data;
    const card = v.yourHand.find((c: number) => [1, 2, 3, 6].includes(c));
    if (v.result || card === undefined) continue;
    await s.post('declare', { playerId: actor.playerId, card, version: v.version });
    await s.post('play', { playerId: actor.playerId, card, targetId: other.playerId, guess: 2, version: v.version + 1 });
    await wait(50);
    const latest = () => sa.got.filter((m) => m.event === 'game:view').at(-1)!.data;
    assert.equal(latest().pending.targetId, other.playerId);
    assert.ok(latest().responseRemainingMs > 0);
    await wait(500);
    assert.equal(latest().pending, null);
    assert.equal(latest().last.card, card);
    s.stop();
    return;
  }
  assert.fail('指名できる配札になりませんでした');
});
