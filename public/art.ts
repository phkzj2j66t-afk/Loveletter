// このアプリ用の簡単なオリジナルの絵。固定の文字列だけを組み立てる。
import type { Card } from '../shared/cards.ts';

const face = (mouth = 'M43 52q7 6 14 0') => `<circle cx="50" cy="44" r="18" fill="#f6d3b3"/>
<circle cx="43" cy="43" r="2.4" fill="#33262a"/><circle cx="57" cy="43" r="2.4" fill="#33262a"/>
<circle cx="38" cy="50" r="3" fill="#f0a3a0"/><circle cx="62" cy="50" r="3" fill="#f0a3a0"/>
<path d="${mouth}" fill="none" stroke="#33262a" stroke-width="2" stroke-linecap="round"/>`;
const body = (color: string) => `<path d="M22 100q2-36 28-36t28 36z" fill="${color}"/>`;

const ART: Record<Card, [string, string]> = {
  // 兵士：兜と槍
  1: ['#dbe4ee', `${body('#5b7493')}<path d="M82 100V22" stroke="#7a5636" stroke-width="4"/><path d="M82 6l7 18H75z" fill="#aab4bf"/>
    ${face('M44 54h12')}<path d="M30 37q0-24 20-24t20 24z" fill="#8c9aab"/><rect x="28" y="33" width="44" height="6" rx="3" fill="#66758a"/>`],
  // 道化：二股の帽子と鈴
  2: ['#efe3f5', `${body('#8d4fa8')}<path d="M38 68l6 9 6-9 6 9 6-9z" fill="#f4c542"/>${face('M40 51q10 12 20 0')}
    <path d="M31 36Q22 10 8 24q14 0 20 18z" fill="#d94f70"/><path d="M69 36q9-26 23-12-14 0-20 18z" fill="#3f9c8f"/><path d="M30 37q20-30 40 0z" fill="#8d4fa8"/>
    <circle cx="8" cy="26" r="5" fill="#f4c542"/><circle cx="92" cy="26" r="5" fill="#f4c542"/>`],
  // 騎士：羽飾りと剣
  3: ['#e1ece2', `${body('#4d7a57')}<path d="M16 26l4-8 4 8v46h-8z" fill="#c6ced6"/><rect x="10" y="70" width="20" height="5" fill="#8a6a2f"/><rect x="17" y="74" width="6" height="14" fill="#7a5636"/>
    ${face()}<path d="M31 39q1-22 19-22t19 22q-19-10-38 0z" fill="#9aa7b4"/><path d="M50 18q8-20 28-10-16 2-20 14z" fill="#c23b50"/>`],
  // 僧侶：フードと光の輪
  4: ['#fdf1d6', `<ellipse cx="50" cy="13" rx="19" ry="5" fill="none" stroke="#e0a82e" stroke-width="4"/>${body('#f7f3ea')}
    <path d="M25 66q-4-48 25-48t25 48q-12-4-25-4t-25 4z" fill="#f7f3ea"/>${face()}<path d="M50 74v18M43 80h14" stroke="#e0a82e" stroke-width="4"/>`],
  // 魔術師：とんがり帽子と杖
  5: ['#dde0f6', `${body('#3f4696')}<path d="M80 98V44" stroke="#7a5636" stroke-width="4"/><path d="M80 26l4 9 10 1-8 7 3 10-9-5-9 5 3-10-8-7 10-1z" fill="#f4c542"/>
    ${face()}<path d="M24 36L52 2l22 34z" fill="#3f4696"/><ellipse cx="49" cy="35" rx="30" ry="5" fill="#2f3577"/><circle cx="50" cy="20" r="3" fill="#f4c542"/>`],
  // 将軍：軍帽と勲章
  6: ['#f3e0d8', `${body('#7d3b32')}<circle cx="34" cy="78" r="4" fill="#f4c542"/><circle cx="34" cy="90" r="4" fill="#c6ced6"/><path d="M62 68l16 30" stroke="#f4c542" stroke-width="5"/>
    ${face('M44 56h12')}<path d="M41 51q9-6 18 0" fill="none" stroke="#6b5148" stroke-width="4" stroke-linecap="round"/><path d="M29 32q21-22 42 0z" fill="#7d3b32"/><rect x="28" y="30" width="44" height="7" rx="2" fill="#33262a"/><circle cx="50" cy="25" r="4" fill="#f4c542"/>`],
  // 大臣：四角い帽子と巻物
  7: ['#e6e2da', `${body('#4a4650')}${face('M44 53h12')}<circle cx="43" cy="43" r="6" fill="none" stroke="#8a6a2f" stroke-width="1.8"/><circle cx="57" cy="43" r="6" fill="none" stroke="#8a6a2f" stroke-width="1.8"/><path d="M49 43h2" stroke="#8a6a2f" stroke-width="1.8"/>
    <path d="M33 30V14h34v16z" fill="#33262a"/><rect x="30" y="28" width="40" height="5" fill="#8a6a2f"/><rect x="28" y="78" width="44" height="14" rx="3" fill="#f7ecd0"/><path d="M35 83h30M35 87h22" stroke="#8a6a2f" stroke-width="1.5"/>`],
  // 姫：ティアラと手紙
  8: ['#fbe0e8', `<path d="M26 72q-8-54 24-54t24 54q-6 6-12-2H38q-6 8-12 2z" fill="#a5652f"/>${body('#e27396')}${face('M43 51q7 8 14 0')}
    <path d="M32 33q18-16 36 0-18-7-36 0z" fill="#a5652f"/><path d="M36 24l4-14 10 8 10-8 4 14z" fill="#f4c542"/><circle cx="50" cy="20" r="2.6" fill="#c23b50"/>
    <rect x="37" y="78" width="26" height="17" rx="2" fill="#fff"/><path d="M37 79l13 9 13-9" fill="none" stroke="#e27396" stroke-width="1.5"/><path d="M50 92c-7-4-4-9 0-5 4-4 7 1 0 5z" fill="#c23b50"/>`],
  // 町娘：三角巾と花
  10: ['#e8f3d8', `${body('#7ca05a')}${face('M43 51q7 7 14 0')}<path d="M30 38q2-26 20-26t20 26q-20-12-40 0z" fill="#d98a3d"/><path d="M68 34l12 8-10 3z" fill="#d98a3d"/>
    <path d="M38 70h24l-4 24H42z" fill="#fff"/><circle cx="50" cy="82" r="4" fill="#f4c542"/><circle cx="50" cy="75" r="4" fill="#e27396"/><circle cx="57" cy="82" r="4" fill="#e27396"/><circle cx="50" cy="89" r="4" fill="#e27396"/><circle cx="43" cy="82" r="4" fill="#e27396"/>`],
  // 商人：幅広の帽子と金貨袋
  13: ['#f6ecd2', `${body('#b0803a')}${face('M42 52q8 8 16 0')}<ellipse cx="50" cy="30" rx="34" ry="7" fill="#6e4b23"/><path d="M34 30q0-20 16-20t16 20z" fill="#8a6030"/>
    <path d="M66 74q-6 4-6 13 0 11 13 11t13-11q0-9-6-13z" fill="#c9a15a"/><path d="M66 73h14" stroke="#6e4b23" stroke-width="4"/><circle cx="73" cy="87" r="6" fill="#f4c542"/>`],
  // 執事：燕尾服と銀の盆
  14: ['#e4e4ea', `${body('#2f2f3a')}<path d="M38 66l12 26 12-26z" fill="#fff"/><path d="M42 67l8 4 8-4v9l-8-4-8 4z" fill="#c23b50"/>${face('M44 53h12')}
    <path d="M30 42q-4-27 20-27t20 27q-6-16-22-15t-18 15z" fill="#5a5560"/><ellipse cx="20" cy="78" rx="17" ry="4" fill="#c6ced6"/><path d="M14 77q0-9 6-9t6 9z" fill="#aab4bf"/>`],
  // 学者：角帽と本
  15: ['#dcebf0', `${body('#2f6f7d')}${face()}<circle cx="43" cy="43" r="6" fill="none" stroke="#33262a" stroke-width="1.6"/><circle cx="57" cy="43" r="6" fill="none" stroke="#33262a" stroke-width="1.6"/><path d="M49 43h2" stroke="#33262a" stroke-width="1.6"/>
    <path d="M35 32h30v-10H35z" fill="#33262a"/><path d="M20 22l30-12 30 12-30 10z" fill="#33262a"/><path d="M76 23v18" stroke="#f4c542" stroke-width="3"/><path d="M28 78l22 5 22-5v17l-22 5-22-5z" fill="#fff"/><path d="M50 83v17" stroke="#2f6f7d" stroke-width="2"/>`],
  // 女侯爵：高く結った髪と扇
  17: ['#f1dfee', `<path d="M27 62q-10-30 8-38-4-18 15-18t15 18q18 8 8 38z" fill="#4a2f45"/>${body('#7a2f6b')}${face('M44 53q6 3 12 0')}<path d="M32 34q18-14 36 0-18-6-36 0z" fill="#4a2f45"/>
    <circle cx="50" cy="16" r="4" fill="#f4c542"/><circle cx="36" cy="60" r="2.5" fill="#f4c542"/><circle cx="64" cy="60" r="2.5" fill="#f4c542"/><path d="M70 98L54 76q16-12 32 0z" fill="#e27396"/><path d="M70 98l-8-27M70 98V70M70 98l8-27" stroke="#fff" stroke-width="1.5"/>`],
};

export function art(card: Card, name: string): HTMLElement {
  const el = document.createElement('span');
  el.className = 'art';
  const [bg, shapes] = ART[card];
  el.innerHTML = `<svg viewBox="0 0 100 100" role="img" aria-label="${name}"><rect width="100" height="100" rx="10" fill="${bg}"/>${shapes}</svg>`;
  return el;
}
