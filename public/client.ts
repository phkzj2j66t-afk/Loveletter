import { CARDS, countOf, deckCards, forcedCard, guessValues, valueLabel, type Card } from '../shared/cards.ts';
import type { View } from '../shared/rules.ts';
import { art } from './art.ts';
import { playFx, resetFx, type Tone } from './fx.ts';
import { MAX_PLAYERS, TOKENS_TO_WIN, type Match } from '../shared/match.ts';

type ClientView = View & { responseRemainingMs: number | null; match: Match };
type RoomState = { code: string; hostId: string; started: boolean; expansion: boolean; players: { id: string; name: string; connected: boolean }[] };
type Pick = { card: Card; targetId?: string; guess?: number };

const app = document.querySelector<HTMLElement>('#app')!;
const notice = document.querySelector<HTMLElement>('#notice')!;
let me = '';
let room: RoomState | null = null;
let view: ClientView | null = null;
let pick: Pick | null = null;
let reveal: { seq: number; ownerId: string; card: Card } | null = null;
let seenReveal = 0;
const KEY = 'loveletter.player';
let source: EventSource | null = null;
let seenPlay = 0; // 確認済みの結果
let shownPlay = 0; // 発表を始めた結果
let revealAt = 0; // 結果を明かす時刻
let stageVersion = 0;
let drewCard = false; // 引いたカードをめくる演出用
let info: 'cards' | 'log' | null = null;
let infoVersion = 0;
let respondBy = 0; // 指名された側の持ち時間の終わり
const SUSPENSE_MS = new URLSearchParams(location.search).has('fast') ? 100 : 2000; // fast は自動テスト用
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

// 保存が使えない環境でも遊べるように、失敗は無視する
function stored(kind: 'sessionStorage' | 'localStorage'): string {
  try { return window[kind].getItem(KEY) ?? ''; } catch { return ''; }
}
function remember(id: string) {
  try { sessionStorage.setItem(KEY, id); localStorage.setItem(KEY, id); } catch { /* 無視 */ }
}
function forget(id: string) {
  try {
    if (stored('sessionStorage') === id) sessionStorage.removeItem(KEY);
    if (stored('localStorage') === id) localStorage.removeItem(KEY);
  } catch { /* 無視 */ }
}

async function post(path: string, body: object = {}): Promise<any> {
  if (busy) return null;
  busy = true;
  try {
    const res = await fetch(`/api/${path}`, { method: 'POST', body: JSON.stringify({ playerId: me, ...body }) });
    const data = await res.json();
    if (res.ok) return data;
    toast(data.message);
    if (res.status === 404) ended();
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
  seenPlay = shownPlay = stageVersion = seenReveal = 0;
  resetFx();
  closeInfo();
  render();
}

/** 部屋がなくなった、または自分から退出した */
function ended() {
  forget(me);
  reset();
}

/** 席が残っていれば接続する。サーバーに届かないときは少し待って再試行する */
async function resume(id: string) {
  me = id;
  let status = 0;
  try {
    status = (await fetch('/api/check', { method: 'POST', body: JSON.stringify({ playerId: id }) })).status;
  } catch { /* 再試行する */ }
  if (me !== id) return;
  if (status === 200) return connect(id);
  if (status === 404) {
    ended();
    return toast('前の部屋は終了しています');
  }
  toast('再接続しています…');
  window.setTimeout(() => { if (me === id && !source) resume(id); }, 2000);
}

function connect(playerId: string) {
  me = playerId;
  remember(playerId);
  source?.close();
  source = new EventSource(`/api/events?playerId=${playerId}`);
  const on = (name: string, fn: (data: any) => void) =>
    source!.addEventListener(name, (e) => fn(JSON.parse((e as MessageEvent).data)));
  on('room:state', (data: RoomState) => {
    room = data;
    if (!data.started) {
      view = pick = reveal = null;
      resetFx();
      seenPlay = shownPlay = stageVersion = seenReveal = 0;
    }
    render();
  });
  on('game:view', (data: ClientView) => {
    if (view?.version !== data.version) pick = null;
    if (view && view.match.round !== data.match.round) reveal = null;
    if (data.responseRemainingMs !== null) respondBy = Date.now() + data.responseRemainingMs;
    view = data;
    render();
  });
  on('game:reveal', (data) => {
    if (data.seq <= seenReveal) return;
    reveal = data;
    render();
  });
  on('room:closed', (data) => {
    ended();
    toast(data.message);
  });
  source.onerror = () => {
    if (source?.readyState === EventSource.CLOSED) {
      source = null;
      resume(playerId);
    }
  };
}

// 画面ロックや別アプリから戻ったら、つなぎ直して最新の状態を受け取る
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && me) resume(me);
});

function home() {
  const name = h('input', { id: 'name', maxlength: 10, placeholder: '名前（10文字まで）', autocomplete: 'off' }) as HTMLInputElement;
  const code = h('input', { id: 'code', maxlength: 4, placeholder: '4桁の合言葉', inputmode: 'numeric', autocomplete: 'off' }) as HTMLInputElement;
  const enter = async (path: string) => {
    const data = await post(path, { name: name.value, code: code.value });
    if (data) connect(data.playerId);
  };
  const previous = stored('localStorage');
  return [
    h('h1', {}, 'ラブレター'),
    previous && h('button', { class: 'primary', id: 'resume', onclick: () => resume(previous) }, '前の対戦に戻る'),
    name,
    h('button', { class: 'primary', id: 'create', onclick: () => enter('create') }, '部屋を作る'),
    h('h2', {}, '部屋に参加する'),
    code,
    h('button', { class: 'sub', id: 'join', onclick: () => enter('join') }, '参加する'),
  ];
}

const leaveButton = () =>
  h('button', {
    class: 'sub',
    onclick: async () => {
      if (view && !view.match.winnerIds.length && !confirm('退出すると、全員の部屋が終了します。よろしいですか？')) return;
      if (await post('leave')) ended();
    },
  }, '退出する');

function lobby(r: RoomState) {
  const n = r.players.length;
  return [
    h('h1', {}, '対戦相手を待っています'),
    h('p', {}, 'この合言葉を相手に伝えてください'),
    h('div', { class: 'code', id: 'roomcode' }, r.code),
    h('h2', {}, `参加者 ${n}/${MAX_PLAYERS}`),
    ...r.players.map((p) => h('div', { class: 'panel member' },
      p.name + (p.id === r.hostId ? '（作成者）' : ''), !p.connected && ' ⚠ 接続が切れています')),
    n >= 2 && h('p', {}, `${n}人の場合、勝ち数が${TOKENS_TO_WIN[n]}になった人がゲームの勝ちです`),
    r.hostId === me
      ? h('button', { class: 'sub', id: 'expansion', 'aria-pressed': String(r.expansion), onclick: () => post('option', { expansion: !r.expansion }) },
        `拡張カード：${r.expansion ? 'あり' : 'なし'}（タップで切替）`)
      : h('p', {}, `拡張カード：${r.expansion ? 'あり' : 'なし'}`),
    r.hostId === me
      ? h('button', { class: 'primary', id: 'start', disabled: n < 2, onclick: () => post('start') }, '開始する')
      : h('p', {}, '作成者の開始を待っています'),
    leaveButton(),
  ];
}

const nameOf = (id: string) => view!.players.find((p) => p.id === id)?.name ?? '';
const label = (c: Card) => `${CARDS[c].value} ${CARDS[c].name}`;
const picture = (c: Card) => art(c, CARDS[c].name);

const hearts = (v: ClientView, id: string) => `勝ち数 ${v.match.tokens[id]}/${v.match.target}`;
const offline = (id: string) => room!.players.some((p) => p.id === id && !p.connected);

function table(v: ClientView) {
  const mine = v.turnPlayerId === me && !v.result && !v.pending && v.hasDrawn;
  const canDraw = v.turnPlayerId === me && !v.result && !v.hasDrawn;
  const myTurn = v.turnPlayerId === me && !v.result;
  return h('div', { class: 'table' },
    h('div', { class: 't-top' },
      h('div', { class: 'info' }, `第${v.match.round}ラウンド　山札の残り ${v.deckCount}枚`),
      h('div', { class: myTurn ? 'turnbar mine' : 'turnbar', id: 'turn' }, ...(v.result ? ['終了']
        : myTurn ? [canDraw ? 'あなたの手番です。山札から引いてください' : 'あなたの手番です']
        : [`${nameOf(v.turnPlayerId)}さんの手番です`, v.hasDrawn
          ? h('span', { class: 'blink' }, '（カードを引いて考えています…）')
          : '（山札から引くのを待っています）'])),
      v.pending && !v.pending.targetId && stage(v)),
    h('div', { class: 't-board' },
      ...v.players.map((p) =>
        h('div', { class: `panel player${p.id === v.turnPlayerId && !v.result ? ' active' : ''}${p.alive ? '' : ' out'}` },
          h('b', {}, p.name + (p.id === me ? '（あなた）' : '')),
          ` ${p.alive ? (p.protected ? '僧侶で保護中' : '参加中') : '脱落'}　`,
          h('span', { class: 'turn' }, hearts(v, p.id)),
          offline(p.id) && h('div', { class: 'turn' }, '⚠ 接続が切れています。戻るのを待っています'),
          discards(p.discards))),
      v.last && !v.pending && h('div', { class: 'panel field', id: 'field' },
        picture(v.last.card),
        h('div', {},
          h('div', {}, `場（${v.last.actorId === me ? 'あなた' : nameOf(v.last.actorId)}）`),
          h('b', {}, label(v.last.card)),
          h('div', { class: 'turn' }, verdict(v).title)))),
    // 対象を選んでいる間は固定しない（選択肢を隠さないため）
    h('div', { class: v.pending ? 't-hand' : 't-hand pinned' },
      mine && !!forcedCard(v.yourHand) && h('div', { class: 'turn', id: 'forced' }, '手札の合計が12以上なので、女侯爵を出します'),
      h('div', { class: 'hand' },
        ...v.yourHand.map((c) =>
          h('button', { class: 'card', 'data-card': c, disabled: !mine || (!!forcedCard(v.yourHand) && c !== forcedCard(v.yourHand)), onclick: () => { pick = { card: c }; render(); } },
            picture(c),
            h('b', {}, label(c)),
            h('small', {}, CARDS[c].text))),
        canDraw && h('button', { class: 'card deck', id: 'draw', onclick: () => { drewCard = true; post('draw', { version: v.version }); } },
          h('b', {}, '山札から引く'),
          h('small', {}, `残り ${v.deckCount}枚`)))),
    h('div', { class: 't-foot' }, !v.result && leaveButton()),
  );
}

const discards = (cards: Card[]) =>
  h('div', { class: 'discards' }, '捨て札：', cards.length === 0 && 'なし',
    ...cards.map((d) => h('span', { class: 'mini' }, picture(d), label(d))));

/** いつでも開ける画面。ゲーム中の表示とは別に重ねる */
function closeInfo() {
  info = null;
  document.querySelector('#info')?.remove();
}

function openInfo(kind: 'cards' | 'log') {
  closeInfo();
  info = kind;
  const used = view?.players.flatMap((p) => p.discards) ?? [];
  const expansion = view?.expansion ?? room?.expansion ?? false;
  const body = kind === 'cards'
    ? deckCards(expansion).map((c) =>
      h('div', { class: 'panel entry' },
        picture(c),
        h('div', {},
          h('b', {}, label(c)),
          h('div', {}, view ? `捨て札に ${used.filter((d) => d === c).length} / ${countOf(c, expansion)}枚` : `${countOf(c, expansion)}枚`),
          h('small', {}, CARDS[c].text))))
    : [
      ...(view?.players.map((p) => h('div', { class: 'panel' }, h('b', {}, p.name), discards(p.discards))) ?? []),
      h('div', { class: 'panel' }, ...[...(view?.log ?? [])].reverse().map((line) => h('div', {}, line))),
    ];
  const el = sheet(
    h('h2', {}, kind === 'cards' ? 'カード一覧' : '行動の記録'),
    ...body,
    h('button', { class: 'primary', id: 'close-info', onclick: closeInfo }, '閉じる'),
  );
  el.id = 'info';
  document.body.append(el);
}

/** 結果を伏せている間は、記録から結果が分からないようにボタンを出さない */
function toolbar(hidden: boolean) {
  document.querySelector('#tools')?.remove();
  if (hidden) return closeInfo();
  document.body.append(h('nav', { id: 'tools' },
    h('button', { id: 'open-cards', onclick: () => openInfo('cards') }, 'カード一覧'),
    !!view && h('button', { id: 'open-log', onclick: () => openInfo('log') }, '記録')));
}

function sheet(...children: (Node | string | null | false)[]) {
  return h('div', { class: 'sheet', role: 'dialog' }, h('div', {}, ...children));
}

function chip(text: string, selected: boolean, onclick: () => void, attrs: Record<string, unknown> = {}) {
  return h('button', { ...attrs, 'aria-pressed': String(selected), onclick }, text);
}

/** 第1段階：出すカードを決める */
function commitSheet(v: View, card: Card) {
  return sheet(
    h('h2', {}, `${label(card)}を出しますか？`),
    h('div', { class: 'big' }, picture(card)),
    h('p', {}, CARDS[card].text),
    card === 8 && h('p', { class: 'turn' }, '姫を出すと、あなたは脱落します'),
    h('p', {}, '決めるとカードが全員に公開され、取り消せません'),
    h('button', { class: 'primary', id: 'commit', onclick: async () => { reveal = null; await post('declare', { card, version: v.version }); } }, 'このカードに決める'),
    h('button', { class: 'sub', onclick: () => { pick = null; render(); } }, 'やめる'),
  );
}

/** 第2段階：全員がカードと効果を見ている中で、対象と宣言を選ぶ。捨て札を見られるよう画面内に置く */
function stage(v: ClientView) {
  const { actorId, card } = v.pending!;
  const mine = actorId === me;
  const head = [
    h('h2', {}, mine ? `あなたは${CARDS[card].name}を出します` : `${nameOf(actorId)}さんが${CARDS[card].name}を出します！`),
    h('div', { class: 'big' }, picture(card)),
    h('p', {}, CARDS[card].text),
  ];
  if (!mine) {
    return h('div', { class: 'panel stage', id: 'stage-watch' }, ...head,
      h('p', { class: 'waiting' }, card === 1 ? '誰を指名し、何を宣言するか考えています…' : needsChoice(card) ? '誰を選ぶか考えています…' : '効果を使おうとしています…'));
  }
  const p = (pick ??= { card });
  // サーバー側 validTargets と同じ条件（最終判定はサーバー）
  const targets = needsChoice(card) ? v.players.filter((t) => t.alive && (t.id === me ? CARDS[card].target === 'any' : !t.protected)) : [];
  if (targets.length === 1) p.targetId = targets[0]!.id;
  const needGuess = card === 1 && targets.length > 0;
  const ready = (targets.length === 0 || !!p.targetId) && (!needGuess || p.guess !== undefined);
  return h('div', { class: 'panel stage', id: 'stage-choose' }, ...head,
    needsChoice(card) && targets.length === 0 && h('p', {}, '対象がいないため、効果はありません'),
    targets.length > 0 && h('div', {}, '対象'),
    h('div', { class: 'chips targets' }, ...targets.map((t) =>
      chip(t.id === me ? '自分' : t.name, p.targetId === t.id, () => { p.targetId = t.id; render(); }))),
    needGuess && h('div', {}, '相手の手札を宣言'),
    needGuess && h('div', { class: 'chips' }, ...guessValues(v.expansion).map((c) =>
      chip(valueLabel(c, v.expansion), p.guess === c, () => { p.guess = c; render(); }, { 'data-guess': c }))),
    h('button', { class: 'primary', id: 'confirm', disabled: !ready,
      onclick: () => post('play', { card, targetId: p.targetId, guess: p.guess, version: v.version }) },
      needsChoice(card) && targets.length > 0 ? 'これで決定' : '効果を使う'),
  );
}

const needsChoice = (card: Card) => !!CARDS[card].target;

function revealSheet(r: { seq: number; ownerId: string; card: Card }) {
  return sheet(
    h('h2', {}, r.ownerId === me ? '交換後のあなたの手札' : `${nameOf(r.ownerId)}さんの手札`),
    h('div', { class: 'big' }, picture(r.card)),
    h('p', { class: 'code' }, CARDS[r.card].name),
    h('button', { class: 'primary', id: 'close-reveal', onclick: () => { seenReveal = r.seq; reveal = null; render(); } }, '閉じる'),
  );
}

const secondsLeft = () => `残り ${Math.max(0, Math.ceil((respondBy - Date.now()) / 1000))}秒`;
// 秒数の表示だけを更新する（画面全体は描き直さない）
window.setInterval(() => {
  const el = document.querySelector('#countdown');
  if (el) el.textContent = secondsLeft();
}, 250);

/** 第3段階：指名と宣言を全員に見せ、指名された側の応答を待つ */
function challengeSheet(v: View) {
  const { actorId, card, targetId, guess } = v.pending!;
  const targeted = targetId === me;
  return sheet(
    h('h2', { id: 'challenge' }, targeted ? `${nameOf(actorId)}さんがあなたを指名しました！` : actorId === me ? `${nameOf(targetId!)}さんを指名しました` : `${nameOf(actorId)}さんが${nameOf(targetId!)}さんを指名しました`),
    h('div', { class: 'big' }, picture(card)),
    h('p', { class: 'choice' }, CARDS[card].name),
    guess !== undefined && h('p', { class: 'choice' }, `宣言：「${valueLabel(guess, v.expansion)}」`),
    targeted && h('p', {}, `あなたの手札：${v.yourHand.map(label).join('、')}`),
    h('p', { class: 'choice', id: 'countdown' }, secondsLeft()),
    targeted
      ? h('button', { class: 'primary', id: 'respond', onclick: () => { reveal = null; post('respond', { version: v.version }); } }, CARDS[card].respond!)
      : h('p', { class: 'waiting' }, `${nameOf(targetId!)}さんの応答を待っています…`),
  );
}

/** 効果の結果を、見ている人の立場に合わせた言葉にする */
function verdict(v: View): { tone: Tone; title: string; sub: string } {
  const last = v.last!;
  if (last.outIds.includes(me)) return { tone: 'bad', title: last.outcome === 'hit' ? '当てられた！' : '脱落…', sub: '' };
  const out = last.outIds.map((id) => `${nameOf(id)}さん`).join('と');
  if (out) {
    const title = last.outcome === 'hit' ? '当たり！' : last.outcome === 'duel' ? '勝負あり！' : '脱落！';
    return { tone: 'good', title, sub: `脱落：${out}` };
  }
  const words: Record<string, [Tone, string]> = {
    minister: ['info', '脱落！'],
    miss: [last.targetId === me ? 'good' : 'info', 'はずれ！'],
    tie: ['info', '引き分け'],
    peek: ['info', 'のぞき見！'],
    protect: ['info', 'ガード！'],
    redraw: ['info', '引き直し！'],
    swap: ['info', '交換！'],
  };
  const [tone, title] = words[last.outcome] ?? (['info', '効果なし'] as [Tone, string]);
  return { tone, title, sub: '' };
}

function celebrate(v: ClientView) {
  const champions = v.match.winnerIds;
  const winners = champions.length ? champions : v.result!.winnerIds;
  const won = winners.includes(me);
  const names = winners.map((id) => `${nameOf(id)}さん`).join('と');
  const title = champions.length ? (won ? '優勝！' : 'ゲーム終了') : won ? '勝利！' : '敗北…';
  const sub = won ? (champions.length ? 'おめでとう！' : '勝ち数 +1') : `${names}の勝ち`;
  playFx(`${champions.length ? 'match' : 'round'}-${v.match.round}`, won ? 'good' : 'bad', title, sub, champions.length ? 60 : 24);
}

/** 第4段階：少し間を置いて結果を明かす */
function playedSheet(v: View) {
  const last = v.last!;
  if (shownPlay !== last.seq) {
    shownPlay = last.seq;
    document.querySelector('.fx')?.remove(); // 前の手の演出が重ならないようにする
    revealAt = Date.now() + SUSPENSE_MS;
    window.setTimeout(render, SUSPENSE_MS + 30);
  }
  const open = Date.now() >= revealAt;
  const who = (id: string) => (id === me ? 'あなた' : `${nameOf(id)}さん`);
  const el = sheet(
    h('h2', { id: 'played' }, last.bust ? `${who(last.actorId)}がカードを引くと…` : `${who(last.actorId)}の${CARDS[last.card].name}`),
    last.bust
      ? h('div', { id: 'bust' },
        h('div', { class: 'pair' }, ...last.bust.map((b) => h('div', {}, picture(b), h('b', {}, label(b))))),
        h('p', { class: 'choice' }, `大臣：合計 ${CARDS[last.bust[0]].value + CARDS[last.bust[1]].value}（12以上）`))
      : h('div', { class: 'big' }, picture(last.card)),
    !!last.targetId && h('p', { class: 'choice' }, `対象：${who(last.targetId)}`),
    last.guess !== undefined && h('p', { class: 'choice' }, `宣言：「${valueLabel(last.guess, v.expansion)}」`),
    !open && h('p', { class: 'waiting code' }, '…'),
    open && h('h2', {}, '結果'),
    open && h('p', { class: 'verdict' }, verdict(v).title),
    open && !!verdict(v).sub && h('p', { class: 'choice' }, verdict(v).sub),
    open && h('button', { class: 'primary', id: 'close-played', onclick: () => { seenPlay = last.seq; render(); } }, '確認した'),
  );
  if (!open) el.classList.add('solid'); // 後ろの盤面から結果が分からないように隠す
  return el;
}

function resultSheet(v: ClientView) {
  const result = v.result!;
  const names = (ids: string[]) => ids.map((id) => (id === me ? 'あなた' : `${nameOf(id)}さん`)).join('と');
  const champions = v.match.winnerIds;
  const host = room!.hostId === me;
  return sheet(
    champions.length
      ? h('h2', { id: 'match-winner' }, `ゲーム終了！ ${names(champions)}の勝ち`)
      : h('h2', {}, `第${v.match.round}ラウンド終了`),
    h('h2', { id: 'result' }, `ラウンドの勝者：${names(result.winnerIds)}`),
    h('p', {}, result.reason === 'deck' ? '山札がなくなりました' : '残りが1人になりました'),
    ...result.hands.map((x) => h('div', { class: 'panel' }, `${nameOf(x.id)}：${label(x.card)}`)),
    h('div', { class: 'panel' }, ...v.players.map((p) => h('div', {}, `${p.name}　${hearts(v, p.id)}`))),
    !host && h('p', {}, '作成者の操作を待っています'),
    host && !champions.length && h('button', { class: 'primary', id: 'next', onclick: () => post('next') }, '次のラウンド'),
    host && champions.length > 0 && h('button', { class: 'primary', id: 'rematch', onclick: () => post('rematch') }, 'もう一度'),
    leaveButton(),
  );
}

/** false などが文字として表示されないように、要素だけを並べる */
const show = (items: unknown[]) => app.replaceChildren(...items.filter((x): x is HTMLElement => x instanceof HTMLElement));

function render() {
  if (!room) {
    document.querySelector('#tools')?.remove();
    closeInfo();
    return void show(home());
  }
  if (!view) {
    toolbar(false);
    return void show(lobby(room));
  }
  const unseen = view.last && view.last.seq > seenPlay;
  const overlay = view.pending?.targetId ? challengeSheet(view) : unseen ? playedSheet(view) : reveal ? revealSheet(reveal) : view.result ? resultSheet(view) : pick && !view.pending ? commitSheet(view, pick.card) : null;
  show([table(view), overlay]);
  toolbar(!!overlay?.classList.contains('solid'));
  if (drewCard && view.hasDrawn && view.yourHand.length === 2) {
    drewCard = false;
    app.querySelector('.hand button.card:last-of-type')?.animate(
      [{ transform: 'translateY(-120px) rotateY(90deg)', opacity: 0 }, { transform: 'none', opacity: 1 }],
      { duration: 500, easing: 'ease-out' });
  }
  // 開いている一覧は、状況が進んだときだけ作り直す
  if (info && infoVersion !== view.version) openInfo(info);
  infoVersion = view.version;
  // 演出は、該当する画面が出たときに一度だけ
  if (!view.pending?.targetId && unseen) {
    if (Date.now() >= revealAt) {
      const { tone, title, sub } = verdict(view);
      playFx(`play-${view.last!.seq}`, tone, title, sub);
    }
  } else if (!reveal && view.result) celebrate(view);
  if (view.pending && !overlay && stageVersion !== view.version) {
    stageVersion = view.version;
    window.scrollTo(0, 0);
  }
}

render();
// 読み込み直した場合は、同じ席に自動で戻る
if (stored('sessionStorage')) resume(stored('sessionStorage'));
