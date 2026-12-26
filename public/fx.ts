// 画面全体に重ねる演出。再描画の影響を受けないよう、#app の外に置く
export type Tone = 'good' | 'bad' | 'info';

const PARTICLES: Record<Tone, string[]> = { good: ['♥', '★', '✦', '♪'], bad: ['💧'], info: ['✦'] };
const played = new Set<string>();

export function resetFx(): void {
  played.clear();
  document.querySelector('.fx')?.remove();
}

/** 同じ key の演出は一度だけ再生する。操作の邪魔はしない */
export function playFx(key: string, tone: Tone, title: string, sub = '', amount = 14): void {
  if (played.has(key)) return;
  played.add(key);
  document.querySelector('.fx')?.remove();
  const layer = document.createElement('div');
  layer.className = `fx ${tone}`;
  layer.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < amount; i++) {
    const p = document.createElement('i');
    p.textContent = PARTICLES[tone][i % PARTICLES[tone].length]!;
    p.style.left = `${Math.random() * 96}%`;
    p.style.animationDelay = `${Math.random() * 0.6}s`;
    p.style.fontSize = `${16 + Math.random() * 22}px`;
    layer.append(p);
  }
  const stamp = document.createElement('div');
  stamp.className = 'stamp';
  const b = document.createElement('b');
  b.textContent = title;
  const s = document.createElement('span');
  s.textContent = sub;
  stamp.append(b, s);
  layer.append(stamp);
  document.body.append(layer);
  window.setTimeout(() => layer.remove(), 2400);
}
