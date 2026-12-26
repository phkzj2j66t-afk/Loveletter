// 2端末を模した通しテスト。要 playwright。 使い方: node test/e2e.cjs [回数]
const { chromium, devices } = require('playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

(async () => {
  const PORT = 3111;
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
    const open = async (opts) => {
      const page = await (await browser.newContext(opts)).newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`http://localhost:${PORT}`);
      return page;
    };
    const phone = await open({ viewport: devices['iPhone 13'].viewport, hasTouch: true, isMobile: true });
    const tablet = await open({ viewport: { width: 810, height: 1080 }, hasTouch: true });
    await phone.screenshot({ path: `${shots}/1-home.png` });
    await phone.fill('#name', 'はな');
    await phone.tap('#create');
    const code = await phone.textContent('#roomcode');
    await tablet.fill('#name', 'たろう');
    await tablet.fill('#code', code);
    await tablet.tap('#join');
    await phone.waitForSelector('#start:not([disabled])');
    await phone.screenshot({ path: `${shots}/2-lobby.png` });

    const rounds = Number(process.argv[2] ?? 20);
    let shotStage = false;
    let timedOut = false;
    let responses = 0;
    let shotWait = false;
    let shotPlayed = false;
    let played = 0;
    await phone.tap('#start');
    for (let round = 0; round < rounds; round++) {
      if (process.env.E2E_LOG) console.log('round', round + 1);
      await Promise.all([phone.waitForSelector('#turn'), tablet.waitForSelector('#turn')]);
      if (round === 0) await tablet.screenshot({ path: `${shots}/3-table-tablet.png` });
      for (let step = 0; !(await phone.$('#result')); step++) {
        assert.ok(step < 80, '進行が止まりました');
        let acted = false;
        for (const page of [phone, tablet]) {
          if (await page.$('#close-played')) {
            await page.tap('#close-played'); played++; acted = true; continue;
          }
          if (await page.$('#close-reveal')) { await page.tap('#close-reveal'); acted = true; continue; }
          const cards = await page.$$('button.card:not([disabled])');
          const other = page === phone ? tablet : phone;
          if (cards.length && !(await page.$('#result'))) {
            // 第1段階：カードを決める。姫はなるべく出さない
            const values = await Promise.all(cards.map((c) => c.getAttribute('data-card')));
            let i = Math.floor(Math.random() * cards.length);
            if (values[i] === '8') i = 1 - i;
            await cards[i].tap();
            await page.tap('#commit');
            await page.waitForSelector('#stage-choose');
            // 相手には、前の結果を閉じれば公開されたカードが見える
            if (await other.$('#close-played')) { await other.tap('#close-played'); played++; }
            if (await other.$('#close-reveal')) await other.tap('#close-reveal');
            await other.waitForSelector('#stage-watch');
            if (!shotStage) {
              await page.screenshot({ path: `${shots}/4-choose.png` });
              await other.screenshot({ path: `${shots}/4-watch.png` });
              shotStage = true;
            }
            // 第2段階：対象と宣言
            const chips = page.locator('#stage-choose .targets button');
            if (await chips.count()) await chips.first().tap();
            const guesses = page.locator('[data-guess]');
            if (await guesses.count()) await guesses.nth(Math.floor(Math.random() * 7)).tap();
            await page.tap('#confirm');
            // 第3段階：相手を指名した場合は応答を待つ。最初の1回は時間切れを確認する
            await other.waitForSelector('#challenge, #played');
            if (await other.$('#respond')) {
              await page.waitForSelector('#challenge');
              assert.equal(await page.$('#respond'), null);
              if (!timedOut) {
                await other.screenshot({ path: `${shots}/5-challenge.png` });
                await other.waitForSelector('#played', { timeout: 15000 });
                timedOut = true;
              } else {
                await other.tap('#respond');
              }
              responses++;
            }
            // 第3段階：両者に発表。結果は間を置いてから出る
            await Promise.all([page.waitForSelector('#played'), other.waitForSelector('#played')]);
            assert.equal(await other.$('#close-played'), null, '結果が即座に表示されています');
            if (!shotWait) { await other.screenshot({ path: `${shots}/5-suspense.png` }); shotWait = true; }
            await Promise.all([page.waitForSelector('#close-played'), other.waitForSelector('#close-played')]);
            if (!shotPlayed) { await other.screenshot({ path: `${shots}/6-played.png` }); shotPlayed = true; }
          } else continue;
          acted = true;
        }
        if (!acted) await phone.waitForTimeout(50);
      }
      await tablet.waitForSelector('#result, #close-reveal, #close-played');
      for (const page of [phone, tablet]) if (await page.$('#close-played')) { await page.tap('#close-played'); played++; }
      for (const page of [phone, tablet]) if (await page.$('#close-reveal')) await page.tap('#close-reveal');
      if (round === 0) await phone.screenshot({ path: `${shots}/5-result.png` });
      for (const page of [phone, tablet]) {
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        assert.ok(overflow <= 0, '横スクロールが出ています');
      }
      if (round < rounds - 1) {
        await phone.tap('#rematch');
        // 配札直後に大臣で決着することがあるため、両端末がロビーに戻ってから開始する
        await tablet.waitForSelector('#roomcode');
        await phone.tap('#start:not([disabled])');
      }
    }
    assert.deepEqual(errors, []);
    assert.ok(responses > 0 && timedOut, '応答の場面がありません');
    assert.ok(played >= rounds / 2, '相手のカード表示が出ていません');
    console.log(`OK: 2端末で${rounds}ラウンド完走、画面エラーなし`);
  } finally {
    await browser.close();
    server.kill();
  }
})().catch((e) => { console.error(e); process.exit(1); });
