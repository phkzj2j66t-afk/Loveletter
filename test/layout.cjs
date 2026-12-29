// 画面サイズごとの表示確認（5人・拡張あり）。要 playwright。 使い方: node test/layout.cjs
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const SIZES = { 'phone-small': [375, 548], phone: [390, 664], tablet: [810, 1080], 'tablet-wide': [1080, 810] };

(async () => {
  const PORT = 3119;
  const shots = path.join(__dirname, '..', 'screenshots');
  fs.mkdirSync(shots, { recursive: true });
  const server = spawn('node', [path.join(__dirname, '..', 'server.ts')], { env: { ...process.env, PORT } });
  await new Promise((resolve, reject) => {
    server.stdout.once('data', resolve);
    server.once('exit', () => reject(new Error('サーバーを起動できません')));
  });
  const browser = await chromium.launch();
  try {
    const pages = [];
    for (let i = 0; i < 5; i++) {
      const page = await (await browser.newContext({ viewport: { width: 390, height: 664 }, hasTouch: true })).newPage();
      await page.goto(`http://localhost:${PORT}/?fast`);
      pages.push(page);
    }
    await pages[0].fill('#name', 'はな');
    await pages[0].tap('#create');
    const code = await pages[0].textContent('#roomcode');
    for (const [i, g] of pages.slice(1).entries()) {
      await g.fill('#name', ['たろう', 'みお', 'けん', 'あい'][i]);
      await g.fill('#code', code);
      await g.tap('#join');
    }
    await pages[0].tap('#expansion');
    await pages[0].waitForSelector('#expansion[aria-pressed="true"]');
    await pages[0].tap('#start:not([disabled])');
    for (const p of pages) await p.waitForSelector('#turn');
    let actor;
    for (const p of pages) if (await p.$('#draw')) actor = p;
    assert.ok(actor, '最初の手番がありません');

    /** 対象の要素が画面内にあり、ほかの要素に隠れていないこと */
    const reachable = async (page, sel) => {
      for (const el of await page.$$(sel)) {
        const ok = await el.evaluate((e) => {
          const r = e.getBoundingClientRect();
          const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return r.top >= 0 && r.bottom <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth + 1 && e.contains(hit);
        });
        assert.ok(ok, `${sel} が画面内で押せません（${page.viewportSize().width}x${page.viewportSize().height}）`);
      }
    };
    const check = async (name, sels) => {
      for (const [size, [width, height]] of Object.entries(SIZES)) {
        await actor.setViewportSize({ width, height });
        await actor.waitForTimeout(100);
        assert.ok((await actor.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, `横スクロール: ${name} ${size}`);
        for (const sel of sels) await reachable(actor, sel);
        await actor.screenshot({ path: `${shots}/L-${name}-${size}.png` });
      }
    };
    await check('draw', ['#open-cards', '#draw']);
    await actor.tap('#draw');
    await actor.waitForSelector('button.card:not([disabled]) >> nth=1'); // 大臣で脱落した場合は再実行
    await check('table', ['#open-cards', '#open-log', 'button.card']);
    await actor.tap('#open-cards');
    await check('cards', ['#close-info']);
    await actor.tap('#close-info');
    await actor.tap('#open-log');
    await check('log', ['#close-info']);
    await actor.tap('#close-info');
    await actor.tap('button.card:not([disabled]) >> nth=0');
    await check('commit', ['#commit', '#open-cards']);
    await actor.tap('#commit');
    await actor.waitForSelector('#stage-choose');
    await actor.tap('#open-cards'); // 対象を選んでいる途中でも開ける
    await actor.tap('#close-info');
    await check('choose', ['#open-cards']);
    console.log('OK: 4つの画面サイズで横スクロールと操作できない要素なし');
  } finally {
    await browser.close();
    server.kill();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
