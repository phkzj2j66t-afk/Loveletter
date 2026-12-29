import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { networkInterfaces } from 'node:os';
import { randomInt, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { newMatch, award, MAX_PLAYERS, type Match } from './shared/match.ts';
import { createGame, declare, draw, choose, respond, viewFor, type Game, type PlayResult } from './shared/rules.ts';

type Member = {
  id: string; name: string; stream: ServerResponse | null; timer: NodeJS.Timeout | null;
  /** 画面を読み込み直しても再表示できるように保持する */
  reveal: { seq: number; ownerId: string; card: number } | null;
};
type Room = {
  code: string; members: Member[]; expansion: boolean; game: Game | null; match: Match | null;
  idle: NodeJS.Timeout | null;
  response: { timer: NodeJS.Timeout; deadline: number; version: number } | null;
};

const FILES: Record<string, [string, string]> = {
  '/': ['public/index.html', 'text/html'],
  '/style.css': ['public/style.css', 'text/css'],
  '/public/client.ts': ['public/client.ts', 'text/javascript'],
  '/public/fx.ts': ['public/fx.ts', 'text/javascript'],
  '/public/art.ts': ['public/art.ts', 'text/javascript'],
  '/shared/match.ts': ['shared/match.ts', 'text/javascript'],
  '/shared/cards.ts': ['shared/cards.ts', 'text/javascript'],
};

export function createApp(opts: { graceMs?: number; idleMs?: number; responseMs?: number } = {}) {
  const responseMs = opts.responseMs ?? 10_000; // 指名された側の持ち時間
  const graceMs = opts.graceMs ?? 60_000; // ロビーで切断した人を外すまで
  const idleMs = opts.idleMs ?? 10 * 60_000; // 全員が切断した部屋を消すまで
  const rooms = new Map<string, Room>();
  const sessions = new Map<string, Room>();

  const send = (m: Member, event: string, data: unknown) =>
    m.stream?.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

  const sendRoom = (room: Room, m: Member) =>
    send(m, 'room:state', {
      code: room.code, hostId: room.members[0]!.id, started: !!room.game, expansion: room.expansion,
      players: room.members.map(({ id, name, stream }) => ({ id, name, connected: !!stream })),
    });

  const view = (room: Room, m: Member) => ({
    ...viewFor(room.game!, m.id),
    match: room.match!,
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
    }, responseMs).unref();
    room.response = { timer, version, deadline: Date.now() + responseMs };
  }

  function deliver(room: Room, result: PlayResult) {
    if (!result.ok) return;
    for (const r of result.reveals) {
      const to = room.members.find((m) => m.id === r.to);
      if (!to) continue;
      to.reveal = { seq: room.game!.version, ownerId: r.ownerId, card: r.card };
      send(to, 'game:reveal', to.reveal);
    }
  }

  function broadcast(room: Room) {
    syncResponse(room);
    if (room.game?.result) award(room.match!, room.game.result.winnerIds);
    for (const m of room.members) {
      sendRoom(room, m);
      if (room.game) send(m, 'game:view', view(room, m));
    }
  }

  function destroy(room: Room, message: string) {
    stopResponse(room);
    if (room.idle) clearTimeout(room.idle);
    rooms.delete(room.code);
    for (const m of room.members) {
      sessions.delete(m.id);
      if (m.timer) clearTimeout(m.timer);
      send(m, 'room:closed', { message });
      m.stream?.end();
    }
    room.members = [];
  }

  function leave(room: Room, m: Member, why = '退出した') {
    if (!sessions.has(m.id)) return;
    const isHost = room.members[0] === m;
    sessions.delete(m.id);
    if (m.timer) clearTimeout(m.timer);
    room.members = room.members.filter((x) => x !== m);
    m.stream?.end();
    if (!room.game && !isHost) return broadcast(room);
    // 対戦中の退出、または作成者の退出は部屋を終了する
    destroy(room, `${m.name}さんが${why}ため、部屋を終了しました`);
  }

  /** 接続状況に合わせてタイマーを設定する。対戦中の席は保持し続ける */
  function watch(room: Room) {
    for (const m of room.members) {
      const removable = !m.stream && !room.game;
      if (removable) m.timer ??= setTimeout(() => leave(room, m, '接続を切った'), graceMs).unref();
      else if (m.timer) {
        clearTimeout(m.timer);
        m.timer = null;
      }
    }
    const empty = room.members.every((m) => !m.stream);
    if (empty) room.idle ??= setTimeout(() => destroy(room, '時間切れのため、部屋を終了しました'), idleMs).unref();
    else if (room.idle) {
      clearTimeout(room.idle);
      room.idle = null;
    }
  }

  function addMember(room: Room, name: string) {
    let unique = name;
    for (let n = 2; room.members.some((m) => m.name === unique); n++) unique = `${name}${n}`;
    const m: Member = { id: randomUUID(), name: unique, stream: null, timer: null, reveal: null };
    room.members.push(m);
    sessions.set(m.id, room);
    watch(room);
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
      const room: Room = { code, members: [], expansion: false, game: null, match: null, idle: null, response: null };
      rooms.set(code, room);
      return ok(addMember(room, name));
    }
    if (path === '/api/join') {
      if (!name) return ng('名前を入力してください');
      const room = rooms.get(String(body.code ?? ''));
      if (!room) return ng('その合言葉の部屋はありません');
      if (room.game) return ng('その部屋は対戦中です');
      if (room.members.length >= MAX_PLAYERS) return ng(`その部屋は満員です（${MAX_PLAYERS}人まで）`);
      const result = addMember(room, name);
      broadcast(room);
      return ok(result);
    }

    const room = sessions.get(String(body.playerId ?? ''));
    const me = room?.members.find((m) => m.id === body.playerId);
    if (!room || !me) return ng('部屋が見つかりません', 404);

    if (path === '/api/check') return ok();
    if (path === '/api/leave') {
      leave(room, me);
      return ok();
    }
    if (path === '/api/option') {
      if (room.members[0] !== me) return ng('設定できるのは部屋の作成者です');
      if (room.game) return ng('対戦中は変更できません');
      room.expansion = body.expansion === true;
    } else if (path === '/api/start') {
      if (room.members[0] !== me) return ng('開始できるのは部屋の作成者です');
      if (room.game) return ng('すでに開始しています');
      if (room.members.length < 2) return ng('2人そろうと開始できます');
      room.game = createGame(room.members, { expansion: room.expansion });
      room.match = newMatch(room.members.map((x) => x.id));
      watch(room);
    } else if (path === '/api/next') {
      if (room.members[0] !== me) return ng('次に進めるのは部屋の作成者です');
      const { game, match } = room;
      if (!game?.result || !match || match.winnerIds.length) return ng('次のラウンドには進めません');
      const winners = game.result.winnerIds;
      const names = room.members.filter((x) => winners.includes(x.id)).map((x) => x.name).join('と');
      match.round++;
      for (const x of room.members) x.reveal = null;
      // 前のラウンドの勝者から始める。版番号は通して増やす
      room.game = createGame(room.members, {
        expansion: room.expansion,
        first: room.members.findIndex((x) => x.id === winners[0]),
        version: game.version + 1,
        note: `前のラウンドは${names}の勝ち`,
      });
    } else if (path === '/api/draw') {
      if (!room.game) return ng('開始していません');
      const result = draw(room.game, me.id, body.version);
      if (!result.ok) return ng(result.error);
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
      if (room.members[0] !== me) return ng('もう一度遊ぶ操作は部屋の作成者が行います');
      if (!room.match?.winnerIds.length) return ng('ゲームは終了していません');
      room.game = null;
      room.match = null;
      for (const x of room.members) x.reveal = null;
      watch(room);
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
    const old = me.stream;
    me.stream = res;
    old?.end();
    watch(room);
    broadcast(room);
    if (me.reveal) send(me, 'game:reveal', me.reveal);
    const ping = setInterval(() => res.write(':\n\n'), 20_000); // 無通信で切られないようにする
    req.on('close', () => {
      clearInterval(ping);
      if (me.stream !== res) return;
      me.stream = null;
      if (!sessions.has(me.id)) return;
      watch(room);
      broadcast(room);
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
