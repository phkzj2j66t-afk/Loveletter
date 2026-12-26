import { CARDS, type Card } from '../shared/cards.ts';
import type { View } from '../shared/rules.ts';
import { art } from './art.ts';

type RoomState = { code: string; hostId: string; started: boolean; players: { id: string; name: string }[] };
type Pick = { card: Card; targetId?: string; guess?: Card };

const app = document.querySelector<HTMLElement>('#app')!;
const notice = document.querySelector<HTMLElement>('#notice')!;
let me = '';
let room: RoomState | null = null;
let view: View | null = null;
let pick: Pick | null = null;
let reveal: { ownerId: string; card: Card } | null = null;
let source: EventSource | null = null;
let seenPlay = 0; // 確認済みの「出されたカード」
let busy = false;
let noticeTimer = 0;

function toast(message: string) {
  notice.textContent = message;
  notice.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => (notice.hidden = true), 4000);
}

/** 名前などは textContent として扱う（HTMLとして解釈しない） */
function h(tag: string, attrs: Record<string, unknown> = {}, ...children: (Node | string | null | false)[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'onclick') el.onclick = v as () => void;
    else if (v !== false && v !== undefined) el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...children.filter((c): c is Node | string => !!c));
  return el;
}

async function post(path: string, body: object = {}): Promise<any> {
  if (busy) return null;
  busy = true;
  try {
    const res = await fetch(`/api/${path}`, { method: 'POST', body: JSON.stringify({ playerId: me, ...body }) });
    const data = await res.json();
    if (res.ok) return data;
    toast(data.message);
    if (res.status === 404) reset();
  } catch {
    toast('サーバーに接続できません');
  } finally {
    busy = false;
  }
  return null;
}

function reset() {
  source?.close();
  source = null;
  me = '';
  room = view = pick = reveal = null;
  seenPlay = 0;
  render();
}

function connect(playerId: string) {
  me = playerId;
  source = new EventSource(`/api/events?playerId=${playerId}`);
  const on = (name: string, fn: (data: any) => void) =>
    source!.addEventListener(name, (e) => fn(JSON.parse((e as MessageEvent).data)));
  on('room:state', (data: RoomState) => {
    room = data;
    if (!data.started) {
      view = pick = reveal = null;
      seenPlay = 0;
    }
    render();
  });
  on('game:view', (data: View) => {
    if (view?.version !== data.version) pick = null;
    view = data;
    render();
  });
  on('game:reveal', (data) => {
    reveal = data;
    render();
  });
  on('room:closed', (data) => {
    reset();
    toast(data.message);
  });
  source.onerror = () => {
    if (source?.readyState === EventSource.CLOSED) {
      reset();
      toast('接続が切れました');
    }
  };
}

function home() {
  const name = h('input', { id: 'name', maxlength: 10, placeholder: '名前（10文字まで）', autocomplete: 'off' }) as HTMLInputElement;
  const code = h('input', { id: 'code', maxlength: 4, placeholder: '4桁の合言葉', inputmode: 'numeric', autocomplete: 'off' }) as HTMLInputElement;
  const enter = async (path: string) => {
    const data = await post(path, { name: name.value, code: code.value });
    if (data) connect(data.playerId);
  };
  return [
    h('h1', {}, 'ラブレター'),
    name,
    h('button', { class: 'primary', id: 'create', onclick: () => enter('create') }, '部屋を作る'),
    h('h2', {}, '部屋に参加する'),
    code,
    h('button', { class: 'sub', id: 'join', onclick: () => enter('join') }, '参加する'),
  ];
}

const leaveButton = () =>
  h('button', { class: 'sub', onclick: async () => { if (await post('leave')) reset(); } }, '退出する');

function lobby(r: RoomState) {
  return [
    h('h1', {}, '対戦相手を待っています'),
    h('p', {}, 'この合言葉を相手に伝えてください'),
    h('div', { class: 'code', id: 'roomcode' }, r.code),
    h('h2', {}, `参加者 ${r.players.length}/2`),
    ...r.players.map((p) => h('div', { class: 'panel member' }, p.name + (p.id === r.hostId ? '（作成者）' : ''))),
    r.hostId === me
      ? h('button', { class: 'primary', id: 'start', disabled: r.players.length < 2, onclick: () => post('start') }, '開始する')
      : h('p', {}, '作成者の開始を待っています'),
    leaveButton(),
  ];
}

const nameOf = (id: string) => view!.players.find((p) => p.id === id)?.name ?? '';
const label = (c: Card) => `${c} ${CARDS[c].name}`;
const picture = (c: Card) => art(c, CARDS[c].name);

function table(v: View) {
  const mine = v.turnPlayerId === me && !v.result;
  return [
    h('div', { class: 'turn', id: 'turn' }, v.result ? '終了' : mine ? 'あなたの手番です' : `${nameOf(v.turnPlayerId)}さんの手番です`),
    h('div', {}, `山札の残り ${v.deckCount}枚`),
    ...v.players.map((p) =>
      h('div', { class: 'panel' },
        h('b', {}, p.name + (p.id === me ? '（あなた）' : '')),
        ` ${p.alive ? (p.protected ? '僧侶で保護中' : '参加中') : '脱落'}`,
        h('div', { class: 'discards' }, '捨て札：', p.discards.length === 0 && 'なし',
          ...p.discards.map((d) => h('span', { class: 'mini' }, picture(d), label(d)))),
      )),
    v.last && h('div', { class: 'panel field', id: 'field' },
      picture(v.last.card),
      h('div', {},
        h('b', {}, `場：${v.last.actorId === me ? 'あなた' : nameOf(v.last.actorId)}が出した ${label(v.last.card)}`),
        ...v.last.lines.slice(1).map((line) => h('div', {}, line)))),
    h('h2', {}, 'あなたの手札'),
    h('div', { class: 'hand' },
      ...v.yourHand.map((c) =>
        h('button', { class: 'card', 'data-card': c, disabled: !mine, onclick: () => { pick = { card: c }; render(); } },
          picture(c),
          h('b', {}, label(c)),
          h('small', {}, CARDS[c].text)))),
    h('h2', {}, '行動の記録'),
    h('div', { class: 'panel log' }, ...[...v.log].reverse().map((line) => h('div', {}, line))),
    !v.result && leaveButton(),
  ];
}

function sheet(...children: (Node | string | null | false)[]) {
  return h('div', { class: 'sheet', role: 'dialog' }, h('div', {}, ...children));
}

function chip(text: string, selected: boolean, onclick: () => void, attrs: Record<string, unknown> = {}) {
  return h('button', { ...attrs, 'aria-pressed': String(selected), onclick }, text);
}

function actionSheet(v: View, p: Pick) {
  // サーバー側 validTargets と同じ条件（最終判定はサーバー）
  const needs = [1, 2, 3, 5, 6].includes(p.card);
  const targets = needs ? v.players.filter((t) => t.alive && (t.id === me ? p.card === 5 : !t.protected)) : [];
  if (targets.length === 1) p.targetId = targets[0]!.id;
  const needGuess = p.card === 1 && targets.length > 0;
  const ready = (targets.length === 0 || !!p.targetId) && (!needGuess || !!p.guess);
  const submit = async () => {
    reveal = null;
    await post('play', { card: p.card, targetId: p.targetId, guess: p.guess, version: v.version });
  };
  return sheet(
    h('h2', {}, `${label(p.card)}を出す`),
    h('div', { class: 'big' }, picture(p.card)),
    h('p', {}, CARDS[p.card].text),
    p.card === 8 && h('p', { class: 'turn' }, '姫を出すと、あなたは脱落します'),
    needs && targets.length === 0 && h('p', {}, '対象がいないため、効果なしで捨てます'),
    targets.length > 0 && h('div', {}, '対象'),
    h('div', { class: 'chips' }, ...targets.map((t) =>
      chip(t.id === me ? '自分' : t.name, p.targetId === t.id, () => { p.targetId = t.id; render(); }))),
    needGuess && h('div', {}, '相手の手札を宣言'),
    needGuess && h('div', { class: 'chips' }, ...([2, 3, 4, 5, 6, 7, 8] as Card[]).map((c) =>
      chip(label(c), p.guess === c, () => { p.guess = c; render(); }, { 'data-guess': c }))),
    h('button', { class: 'primary', id: 'confirm', disabled: !ready, onclick: submit }, '決定'),
    h('button', { class: 'sub', onclick: () => { pick = null; render(); } }, 'やめる'),
  );
}

function revealSheet(r: { ownerId: string; card: Card }) {
  return sheet(
    h('h2', {}, r.ownerId === me ? '交換後のあなたの手札' : `${nameOf(r.ownerId)}さんの手札`),
    h('div', { class: 'big' }, picture(r.card)),
    h('p', { class: 'code' }, CARDS[r.card].name),
    h('button', { class: 'primary', id: 'close-reveal', onclick: () => { reveal = null; render(); } }, '閉じる'),
  );
}

/** 相手が出したカードを大きく見せる */
function playedSheet(v: View) {
  const last = v.last!;
  return sheet(
    h('h2', { id: 'played' }, `${nameOf(last.actorId)}さんが出したカード`),
    h('div', { class: 'big' }, picture(last.card)),
    h('p', { class: 'code' }, CARDS[last.card].name),
    h('p', {}, CARDS[last.card].text),
    h('div', { class: 'panel' }, ...last.lines.map((line) => h('div', {}, line))),
    h('button', { class: 'primary', id: 'close-played', onclick: () => { seenPlay = last.seq; render(); } }, '確認した'),
  );
}

function resultSheet(v: View) {
  const result = v.result!;
  const title = result.winnerIds.length > 1 ? '引き分け' : result.winnerIds[0] === me ? 'あなたの勝ち' : `${nameOf(result.winnerIds[0]!)}さんの勝ち`;
  return sheet(
    h('h2', { id: 'result' }, title),
    h('p', {}, result.reason === 'deck' ? '山札がなくなりました' : '残りが1人になりました'),
    ...result.hands.map((x) => h('div', { class: 'panel' }, `${nameOf(x.id)}：${label(x.card)}`)),
    h('div', { class: 'panel log' }, ...v.log.slice(-4).map((line) => h('div', {}, line))),
    h('button', { class: 'primary', id: 'rematch', onclick: () => post('rematch') }, 'もう一度'),
    leaveButton(),
  );
}

function render() {
  if (!room) return void app.replaceChildren(...home());
  if (!view) return void app.replaceChildren(...lobby(room));
  const unseen = view.last && view.last.actorId !== me && view.last.seq > seenPlay;
  const overlay = unseen ? playedSheet(view) : reveal ? revealSheet(reveal) : view.result ? resultSheet(view) : pick ? actionSheet(view, pick) : null;
  app.replaceChildren(...[...table(view), overlay].filter((x): x is HTMLElement => !!x));
}

render();
