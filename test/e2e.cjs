// 2〜4端末を模した通しテスト。要 playwright。 使い方: node test/e2e.cjs [人数]
const { chromium, devices } = require('playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

(async () => {
  const players = Number(process.argv[2] ?? 2);
  const expansion = process.argv[3] === 'ex';
  const PORT = 3110 + players + (process.argv[3] === 'ex' ? 10 : 0);
  const shots = path.join(__dirname, '..', 'screenshots');
  fs.mkdirSync(shots, { recursive: true });
  const server = spawn('node', [path.join(__dirname, '..', 'server.ts')], { env: { ...process.env, PORT } });
  await new Promise((resolve, reject) => {
    server.stdout.once('data', resolve);
    server.once('exit', () => reject(new Error(`サーバーを起動できません（ポート${PORT}が使用中の可能性）`)));
  });
  const browser = await chromium.launch();
  const errors = [];
  try {
    const pages = [];
    for (let i = 0; i < players; i++) {
      const opts = i === 1 ? { viewport: { width: 810, height: 1080 }, hasTouch: true }
        : { viewport: devices['iPhone 13'].viewport, hasTouch: true, isMobile: true };
      const page = await (await browser.newContext(opts)).newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`http://localhost:${PORT}/?fast`);
      pages.push(page);
    }
    const [host, ...guests] = pages;
    await host.fill('#name', 'はな');
    await host.tap('#create');
    const code = await host.textContent('#roomcode');
    for (const [i, g] of guests.entries()) {
      await g.fill('#name', ['たろう', 'みお', 'けん', 'あい'][i]);
      await g.fill('#code', code);
      await g.tap('#join');
    }
    await host.waitForSelector(`.member >> nth=${players - 1}`);
    if (expansion) {
      await host.tap('#expansion');
      await host.waitForSelector('#expansion[aria-pressed="true"]');
    }
    await host.tap('#start');

    const shot = async (page, name) => { if (!fs.existsSync(`${shots}/${players}-${name}.png`)) await page.screenshot({ path: `${shots}/${players}-${name}.png` }); };
    for (const f of fs.readdirSync(shots)) if (f.startsWith(`${players}-`)) fs.rmSync(`${shots}/${f}`);
    // 1つ操作できたら true。要素が描き直されて消えた場合は、次の周回でやり直す
    const act = async (page) => {
      const tap = async (sel) => { if (!(await page.$(sel))) return false; await page.tap(sel, { timeout: 2000 }); return true; };
      if (await tap('#respond')) return true;
      if (await page.$('#close-played')) {
        if (await page.$('.fx')) await shot(page, 'fx-effect');
        return tap('#close-played');
      }
      if ((await page.$('#result')) && (await page.$('.fx'))) await shot(page, 'fx-round');
      if (await tap('#close-reveal')) return true;
      if (await page.$('#match-winner')) return false;
      if (await tap('#next')) return true;
      if (await page.$('.sheet')) {
        return tap('#commit');
      }
      if (await tap('#draw')) return true;
      if (await page.$('#stage-choose')) {
        const targets = page.locator('#stage-choose .targets button');
        const n = await targets.count();
        if (n) await targets.nth(Math.floor(Math.random() * n)).tap({ timeout: 2000 });
        const guesses = page.locator('[data-guess]');
        if (await guesses.count()) await guesses.nth(Math.floor(Math.random() * await guesses.count())).tap({ timeout: 2000 });
        await shot(page, 'choose');
        return tap('#confirm:not([disabled])');
      }
      const cards = await page.$$('button.card:not([disabled])');
      if (!cards.length) return false;
      const values = await Promise.all(cards.map((c) => c.getAttribute('data-card')));
      let i = Math.floor(Math.random() * cards.length);
      if (values.length > 1 && values[i] === '8') i = 1 - i;
      await cards[i].tap({ timeout: 2000 });
      return true;
    };

    let reloaded = false;
    let rounds = 0;
    const deadline = Date.now() + 240_000;
    let lastAction = Date.now();
    while (!(await host.$('#match-winner'))) {
      assert.ok(Date.now() < deadline && Date.now() - lastAction < 20_000, '進行が止まりました');
      for (const page of pages) {
        try {
          if (await page.$('#challenge')) await shot(page, 'challenge');
          if (await page.$('#bust')) await shot(page, 'bust');
          if (await page.$('#next')) { await shot(page, 'round'); rounds++; }
          if (await act(page)) lastAction = Date.now();
        } catch (e) {
          if (!/Timeout|not attached|not stable/.test(e.message)) throw e;
        }
      }
      // 途中で1台を読み込み直し、同じ席に戻れることを確かめる
      if (!reloaded && rounds > 0 && (await guests[0].$('#turn'))) {
        await guests[0].reload();
        await guests[0].waitForSelector('#turn, #close-played', { timeout: 10000 });
        reloaded = true;
      }
      await host.waitForTimeout(30);
    }
    for (const page of pages) {
      for (let i = 0; i < 5 && !(await page.$('#match-winner')); i++) { await act(page); await page.waitForTimeout(200); }
      await page.waitForSelector('#match-winner');
      assert.ok((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, '横スクロールが出ています');
    }
    await shot(host, 'winner');
    await host.tap('#rematch');
    for (const page of pages) await page.waitForSelector('#roomcode');
    assert.ok(reloaded, '再接続を確認できていません');
    assert.deepEqual(errors, []);
    console.log(`OK: ${players}人${expansion ? '・拡張あり' : ''}でゲーム終了まで（${rounds + 1}ラウンド）、再読み込み後の復帰も確認`);
  } finally {
    await browser.close();
    server.kill();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
