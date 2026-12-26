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
  assert.equal((await s.post('join', { code: a.code, name: 'C' })).status, 400);
  assert.equal((await s.post('start', { playerId: b.playerId })).status, 400);
  assert.equal((await s.post('start', { playerId: a.playerId })).status, 200);
  await wait(100);
  const last = (x: typeof sa, e: string) => x.got.filter((m) => m.event === e).at(-1)!.data;
  assert.deepEqual(last(sa, 'room:state').players, last(sb, 'room:state').players);
  const views = [last(sa, 'game:view'), last(sb, 'game:view')];
  assert.equal(views[0].version, views[1].version);
  // 配札直後に大臣で決着した場合は、脱落者の手札が空になる
  if (!views[0].result) assert.deepEqual(views.map((v) => v.yourHand.length).sort(), [1, 2]);
  assert.ok(views.every((v) => v.players.every((p: object) => !('hand' in p))));
  s.stop();
});
test('切断すると相手に通知して部屋を終了する', async () => {
  const s = await boot(150);
  const a = (await s.post('create', { name: 'A' })).data;
  const sa = await s.listen(a.playerId);
  const b = (await s.post('join', { code: a.code, name: 'B' })).data;
  const sb = await s.listen(b.playerId);
  await s.post('start', { playerId: a.playerId });
  sb.close();
  await wait(500);
  assert.ok(sa.got.some((m) => m.event === 'room:closed'));
  assert.equal((await s.post('start', { playerId: a.playerId })).status, 404);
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
    const v = actor === a ? views[0] : views[1];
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
