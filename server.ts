import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { networkInterfaces } from 'node:os';
import { randomInt, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createGame, declare, choose, respond, viewFor, type Game, type PlayResult } from './shared/rules.ts';

const MAX_PLAYERS = 2; // 第2周期で4人に拡張
type Member = { id: string; name: string; stream: ServerResponse | null; timer: NodeJS.Timeout | null };
type Room = {
  code: string; members: Member[]; game: Game | null;
  response: { timer: NodeJS.Timeout; deadline: number; version: number } | null;
};

const FILES: Record<string, [string, string]> = {
  '/': ['public/index.html', 'text/html'],
  '/style.css': ['public/style.css', 'text/css'],
  '/public/client.ts': ['public/client.ts', 'text/javascript'],
  '/public/art.ts': ['public/art.ts', 'text/javascript'],
  '/shared/cards.ts': ['shared/cards.ts', 'text/javascript'],
};

export function createApp(opts: { graceMs?: number; responseMs?: number } = {}) {
  const responseMs = opts.responseMs ?? 10_000; // 指名された側の持ち時間
  const graceMs = opts.graceMs ?? 10_000;
  const rooms = new Map<string, Room>();
  const sessions = new Map<string, Room>();

  const send = (m: Member, event: string, data: unknown) =>
    m.stream?.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

  const sendRoom = (room: Room, m: Member) =>
    send(m, 'room:state', {
      code: room.code, hostId: room.members[0]!.id, started: !!room.game,
      players: room.members.map(({ id, name }) => ({ id, name })),
    });

  const view = (room: Room, m: Member) => ({
    ...viewFor(room.game!, m.id),
    responseRemainingMs: room.response ? Math.max(0, room.response.deadline - Date.now()) : null,
  });

  function stopResponse(room: Room) {
    if (room.response) clearTimeout(room.response.timer);
    room.response = null;
  }

  /** 指名された側の応答待ちに合わせてタイマーを開始・停止する */
  function syncResponse(room: Room) {
    const game = room.game;
    if (!game?.pending?.targetId) return stopResponse(room);
    if (room.response?.version === game.version) return;
    stopResponse(room);
    const { version } = game;
    const timer = setTimeout(() => {
      room.response = null;
      if (room.game !== game || game.version !== version) return;
      deliver(room, respond(game, game.pending!.targetId!, version));
      broadcast(room);
    }, responseMs);
    room.response = { timer, version, deadline: Date.now() + responseMs };
  }

  function deliver(room: Room, result: PlayResult) {
    if (!result.ok) return;
    for (const r of result.reveals) {
      const to = room.members.find((m) => m.id === r.to);
      if (to) send(to, 'game:reveal', { ownerId: r.ownerId, card: r.card });
    }
  }

  function broadcast(room: Room) {
    syncResponse(room);
    for (const m of room.members) {
      sendRoom(room, m);
      if (room.game) send(m, 'game:view', view(room, m));
    }
  }

  function leave(room: Room, m: Member) {
    if (!sessions.delete(m.id)) return;
    if (m.timer) clearTimeout(m.timer);
    const isHost = room.members[0] === m;
    room.members = room.members.filter((x) => x !== m);
    m.stream?.end();
    if (!room.game && !isHost) return broadcast(room);
    // 対戦中の退出、または作成者の退出は部屋を終了する
    stopResponse(room);
    rooms.delete(room.code);
    for (const other of room.members) {
      sessions.delete(other.id);
      if (other.timer) clearTimeout(other.timer);
      send(other, 'room:closed', { message: `${m.name}さんとの接続が切れたため、部屋を終了しました` });
      other.stream?.end();
    }
  }

  function arm(room: Room, m: Member) {
    if (m.timer) clearTimeout(m.timer);
    m.timer = setTimeout(() => leave(room, m), graceMs);
  }

  function addMember(room: Room, name: string) {
    const m: Member = { id: randomUUID(), name, stream: null, timer: null };
    room.members.push(m);
    sessions.set(m.id, room);
    arm(room, m);
    return { code: room.code, playerId: m.id };
  }

  function api(path: string, body: any): { status: number; data: unknown } {
    const ok = (data: unknown = {}) => ({ status: 200, data });
    const ng = (message: string, status = 400) => ({ status, data: { message } });
    const name = String(body.name ?? '').trim().slice(0, 10);

    if (path === '/api/create') {
      if (!name) return ng('名前を入力してください');
      if (rooms.size >= 100) return ng('部屋が多すぎます');
      let code: string;
      do code = String(randomInt(10000)).padStart(4, '0');
      while (rooms.has(code));
      const room: Room = { code, members: [], game: null, response: null };
      rooms.set(code, room);
      return ok(addMember(room, name));
    }
    if (path === '/api/join') {
      if (!name) return ng('名前を入力してください');
      const room = rooms.get(String(body.code ?? ''));
      if (!room) return ng('その合言葉の部屋はありません');
      if (room.game || room.members.length >= MAX_PLAYERS) return ng('その部屋は満員です');
      const result = addMember(room, name);
      broadcast(room);
      return ok(result);
    }

    const room = sessions.get(String(body.playerId ?? ''));
    const me = room?.members.find((m) => m.id === body.playerId);
    if (!room || !me) return ng('部屋が見つかりません', 404);

    if (path === '/api/leave') {
      leave(room, me);
      return ok();
    }
    if (path === '/api/start') {
      if (room.members[0] !== me) return ng('開始できるのは部屋の作成者です');
      if (room.game) return ng('すでに開始しています');
      if (room.members.length < 2) return ng('2人そろうと開始できます');
      room.game = createGame(room.members);
    } else if (path === '/api/declare') {
      if (!room.game) return ng('開始していません');
      const result = declare(room.game, me.id, { card: body.card, version: body.version });
      if (!result.ok) return ng(result.error);
    } else if (path === '/api/play') {
      if (!room.game) return ng('開始していません');
      const result = choose(room.game, me.id, {
        card: body.card, targetId: body.targetId, guess: body.guess, version: body.version,
      });
      if (!result.ok) return ng(result.error);
      deliver(room, result);
    } else if (path === '/api/respond') {
      if (!room.game) return ng('開始していません');
      const result = respond(room.game, me.id, body.version);
      if (!result.ok) return ng(result.error);
      deliver(room, result);
    } else if (path === '/api/rematch') {
      if (!room.game?.result) return ng('ラウンドは終了していません');
      room.game = null;
    } else {
      return ng('不明な操作です', 404);
    }
    broadcast(room);
    return ok();
  }

  function events(req: IncomingMessage, res: ServerResponse, playerId: string) {
    const room = sessions.get(playerId);
    const me = room?.members.find((m) => m.id === playerId);
    if (!room || !me) return void res.writeHead(404).end();
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    res.write('retry: 1000\n\n');
    me.stream?.end();
    me.stream = res;
    if (me.timer) clearTimeout(me.timer);
    me.timer = null;
    sendRoom(room, me);
    if (room.game) send(me, 'game:view', view(room, me));
    req.on('close', () => {
      if (me.stream !== res) return;
      me.stream = null;
      if (sessions.has(me.id)) arm(room, me);
    });
  }

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
        let raw = '';
        for await (const chunk of req) {
          raw += chunk;
          if (raw.length > 2000) return void res.writeHead(413).end();
        }
        const { status, data } = api(url.pathname, JSON.parse(raw || '{}') ?? {});
        return void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
      }
      if (url.pathname === '/api/events') return events(req, res, url.searchParams.get('playerId') ?? '');
      const file = Object.hasOwn(FILES, url.pathname) ? FILES[url.pathname] : undefined;
      if (!file) return void res.writeHead(404).end();
      let text = await readFile(new URL(file[0], import.meta.url), 'utf8');
      if (file[0].endsWith('.ts')) text = stripTypeScriptTypes(text);
      res.writeHead(200, { 'content-type': `${file[1]}; charset=utf-8`, 'cache-control': 'no-store' }).end(text);
    } catch {
      if (!res.headersSent) res.writeHead(400);
      res.end();
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 3000);
  createApp().listen(port, '0.0.0.0', () => {
    console.log(`このPC:     http://localhost:${port}`);
    for (const n of Object.values(networkInterfaces()).flat()) {
      if (n && n.family === 'IPv4' && !n.internal) console.log(`スマホから: http://${n.address}:${port}`);
    }
  });
}
