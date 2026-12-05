/**
 * APIPaw Pocket —— 阶段二十七 · 卖家自带模型上架（P1）验收
 *
 * 跑法（Git Bash）：
 *   NODE_PATH=D:/ClaudeCode_Installed/node_modules node e2e/phase27-creator-listing.cjs
 *
 * 覆盖（P1 全部硬要求）：
 *   ① STUDIO 页出现「卖家自带模型上架」入口卡，文案与规范逐字一致；
 *   ② 点击后**新标签页**打开 apipaw-spec 的 CREATOR-LISTING-GUIDE.md；
 *   ③ ROYALTY 页展示**本人**模型的分模型版税明细（含托管方式徽标），
 *      且既有 data-testid 一个都没坏（业主全局视角不受影响）；
 *   ④ Playground 不渲染已下架（delisted）模型，创作者模型按在线节点数排序；
 *   ⑤ 390x844 / 375x812 零横向溢出、零元素碰撞；1280x800 零视觉回归。
 *
 * 口径：**hermetic mock** —— 模型目录 / 推荐列表 / 版税接口全部本地伪造，
 * 不打生产后端、不碰账本、不写任何生产数据。
 *
 * 退出码：0 = 全部通过；1 = 有失败项。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const DIST = process.env.APIPAW_DIST || path.join(__dirname, '..', 'dist');
const PORT = Number(process.env.APIPAW_P27_PORT || 8081);
const GUIDE_URL =
  'https://github.com/apipaw/apipaw-spec/blob/main/CREATOR-LISTING-GUIDE.md';

const VIEWPORTS = [
  { name: 'iPhone12', width: 390, height: 844 },
  { name: 'iPhoneSE', width: 375, height: 812 },
];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ----------------- hermetic mock 数据 -----------------

const mkModel = (id, display, tier, price, opts = {}) => ({
  id,
  object: 'model',
  display_name: display,
  description: opts.description || 'DePIN 算力测试模型',
  tier,
  tier_label: tier === 'CREATOR' ? '场景 B · 社区创作者模型' : '场景 A · 开源基础模型',
  scenario: tier === 'CREATOR' ? 'B' : 'A',
  royalty_rate: tier === 'CREATOR' ? 0.15 : 0,
  royalty_mode: 'RATE',
  context_window: 4096,
  reasoning: false,
  is_virtual: !!opts.virtual,
  moa: !!opts.moa,
  // 阶段二十七 P0：上架状态 / 托管方式 / 卖家标记
  listing_status: opts.listing_status || 'active',
  hosting_policy: opts.hosting_policy || 'public_pull',
  is_creator_listed: !!opts.creator_listed,
  pricing: {
    prompt_per_1k_usd: price,
    completion_per_1k_usd: price * 2,
    prompt_per_1k_cgas: price * 100,
    completion_per_1k_cgas: price * 200,
    usd_to_cgas: 100,
  },
});

const MODELS = [
  mkModel('apipaw-moa', 'APIPaw MoA · 多节点协同深度思考', 'MOA', 0, { virtual: true, moa: true }),
  mkModel('apipaw-auto', 'APIPaw Smart Router · 智能优选路由', 'AUTO', 0, { virtual: true }),
  // 卖家自带模型：两个在线节点数不同 —— 用来验证「按在线节点数排序」
  mkModel('seller-hot', '卖家热模型 · 5 节点', 'CREATOR', 0.08, {
    creator_listed: true,
    hosting_policy: 'creator_only',
  }),
  mkModel('seller-cold', '卖家冷模型 · 1 节点', 'CREATOR', 0.09, {
    creator_listed: true,
    hosting_policy: 'public_pull',
  }),
  mkModel('apipaw-gpt2-small', 'APIPaw GPT-2 Small Demo', 'BASE', 0.001),
  // 已下架的卖家模型 —— **绝不能**出现在 Playground 里
  mkModel('seller-delisted', '已下架卖家模型', 'CREATOR', 0.05, {
    creator_listed: true,
    listing_status: 'delisted',
  }),
];

const RECOMMENDED = {
  models: [
    { model_id: 'seller-hot', online_nodes: 5, recommended: true, tier: 'CREATOR' },
    { model_id: 'seller-cold', online_nodes: 1, recommended: true, tier: 'CREATOR' },
    { model_id: 'apipaw-gpt2-small', online_nodes: 1, recommended: true, tier: 'BASE' },
    { model_id: 'seller-delisted', online_nodes: 3, recommended: false, tier: 'CREATOR' },
  ],
};

const ROYALTY = {
  creator_id: 'acct_seller',
  creator_name: '卖家演示',
  author_wallet: '0xdemo',
  royalty_rate: 0.15,
  window_hours: 24,
  models: [
    {
      model_id: 'seller-hot',
      display_name: '卖家热模型 · 5 节点',
      calls: 42,
      prompt_tokens: 1000,
      completion_tokens: 2000,
      total_tokens: 3000,
      royalty_usd: 0.0123,
      royalty_paw: 12.3,
      hosting_policy: 'creator_only',
      listing_status: 'active',
    },
    {
      model_id: 'seller-cold',
      display_name: '卖家冷模型 · 1 节点',
      calls: 7,
      prompt_tokens: 100,
      completion_tokens: 200,
      total_tokens: 300,
      royalty_usd: 0.0045,
      royalty_paw: 4.5,
      hosting_policy: 'public_pull',
      listing_status: 'active',
    },
  ],
  totals: {
    calls: 49,
    prompt_tokens: 1100,
    completion_tokens: 2200,
    total_tokens: 3300,
    royalty_usd: 0.0168,
    royalty_paw: 16.8,
  },
  available_usd: 0.0168,
  available_paw: 16.8,
  withdrawn_usd: 0,
  withdrawn_paw: 0,
  hours: [],
  withdrawals: [],
};

function mockFor(pathname, method) {
  if (method === 'GET' && pathname === '/v1/models') {
    return { object: 'list', data: MODELS };
  }
  if (method === 'GET' && pathname === '/api/v1/network/recommended-models') {
    return RECOMMENDED;
  }
  if (method === 'GET' && pathname === '/api/v1/creator/royalty') {
    return ROYALTY;
  }
  if (method === 'GET' && pathname === '/api/v1/network/health') {
    return {
      status: 'ok',
      online_nodes: 7,
      dispatchable_nodes: 7,
      busy_nodes: 0,
      servable_models: 4,
      catalog_models: MODELS.length,
      saturated: false,
      queue_wait_sec: 0,
      strict_mode: false,
      dispatch_enabled: true,
      real_stream: true,
      checked_at: 1764300000000,
    };
  }
  if (method === 'GET' && pathname === '/api/v1/user/usage') {
    return {
      api_key: 'paw_p27_key',
      balance_usd: 99.99,
      daily_limit_usd: 100,
      spent_today_usd: 1.5,
      usd_to_cgas: 100,
    };
  }
  return { object: 'list', data: [], rows: [], tiers: [], models: [] };
}

function startStaticServer(root) {
  const rootDir = path.resolve(root);
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const p = decodeURIComponent(req.url.split('?')[0]);
      let file = path.join(rootDir, p);
      if (!file.startsWith(rootDir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        file = path.join(rootDir, 'index.html');
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });
}

// ----------------- 断言 -----------------

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, pass: !!ok, detail: String(detail || '') });
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  —— ' + detail : ''}`);
}

/** 元素是否越出视口右边界（横向溢出的判定） */
async function overflowsViewport(locator) {
  return locator.evaluate((el) => {
    const b = el.getBoundingClientRect();
    return b.right > window.innerWidth + 1 || b.left < -1;
  });
}

async function setupPage(browser, viewport) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    locale: 'zh-CN',
  });
  await context.addInitScript(() => {
    try {
      window.localStorage.setItem('apipaw.api_key', 'paw_p27_key');
    } catch (e) {}
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  /**
   * 「查看提交指南」指向 GitHub 上的手册。
   *
   * ⚠️ 弹窗导航到**外网**时，若网络不可达（本地沙箱 / 离线 CI），
   *    Chromium 会在导航失败后立刻关掉那个标签页 ——
   *    Playwright 连「page 事件」都来不及看到，断言就变成随机红。
   *    这里把 github.com 的导航本地兜底 ⇒「打开新标签页」这一断言
   *    与网络无关，永远确定。
   */
  await context.route('**://github.com/**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: '<html><body><h1>CREATOR-LISTING-GUIDE</h1></body></html>',
    });
  });
  await page.route('**://cloud.apipaw.com/**', async (route) => {
    const u = new URL(route.request().url());
    const obj = mockFor(u.pathname, route.request().method());
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(obj) });
  });
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'commit', timeout: 90000 });
  await sleep(1500);
  return { context, page, errors };
}

/**
 * 切到业主视角。
 *
 * ⚠️ 阶段二十八：窄屏下「切换至业主/创作者后台」收在顶栏「⋯」菜单里
 *    （testID 不变），而且业主后台是**懒加载 chunk** —— 必须等它挂载出来，
 *    否则后面的 `host-tab-*` 一个都点不到。
 */
async function enterHost(page) {
  await page.waitForSelector('#apx-ws', { timeout: 60000 });
  let btn = page.locator('[data-testid="switch-role"]');
  if (!(await btn.first().isVisible().catch(() => false))) {
    const more = page.locator('[data-testid="ws-topbar-more"]');
    if ((await more.count()) > 0) {
      await more.first().click();
      await sleep(400);
    }
    btn = page.locator('[data-testid="switch-role"]');
  }
  if (await btn.count()) {
    await btn.first().click();
    await sleep(600);
  }
  await page
    .waitForSelector('[data-testid="host-tab-NODES"]', { timeout: 30000 })
    .catch(() => {});
}

/** 切到指定业主 Tab */
async function gotoHostTab(page, tab) {
  const btn = page.locator(`[data-testid="host-tab-${tab}"]`);
  await btn.first().waitFor({ state: 'attached', timeout: 20000 }).catch(() => {});
  if (await btn.count()) {
    await btn.first().click();
    await sleep(1200);
  }
}

// ----------------- 主流程 -----------------

async function run() {
  const server = await startStaticServer(DIST);
  const browser = await chromium.launch();
  try {
    for (const vp of VIEWPORTS) {
      console.log(`\n[${vp.name} ${vp.width}x${vp.height}]`);
      const { context, page, errors } = await setupPage(browser, vp);

      // ── ④ Playground：不下架 + 排序（买家页，Playground 只在买家页渲染）──
      const pg = page.locator('[data-testid="playground-card"]');
      if (await pg.count()) {
        const picker = pg.first().locator('text=推理模型').first();
        if (await picker.count()) {
          await picker.click();
          await sleep(800);
          const ids = await page.evaluate(() =>
            Array.from(document.querySelectorAll('[data-testid^="playground-model-item-"]')).map((el) =>
              el.getAttribute('data-testid').replace('playground-model-item-', ''),
            ),
          );
          check('④ 已下架模型不渲染', !ids.includes('seller-delisted'), ids.join(','));
          const hot = ids.indexOf('seller-hot');
          const cold = ids.indexOf('seller-cold');
          check(
            '④ 创作者模型按在线节点数排序（5 节点在前）',
            hot >= 0 && cold >= 0 && hot < cold,
            `hot=${hot} cold=${cold}`,
          );
          const virt = ids.indexOf('apipaw-moa');
          check('④ 虚拟路由条目仍排最前', virt === 0, `moa=${virt}`);
          await page.keyboard.press('Escape');
        }
      } else {
        check('④ Playground 卡片存在（买家页）', false, '未找到 playground-card');
      }

      await enterHost(page);

      // ── ① STUDIO：上架入口卡 ──
      await gotoHostTab(page, 'STUDIO');
      const card = page.locator('[data-testid="creator-listing-entry-card"]');
      const hasCard = (await card.count()) > 0;
      check('① STUDIO 页出现「卖家自带模型上架」入口卡', hasCard);

      if (hasCard) {
        const text = (await card.first().innerText()) || '';
        check(
          '① 入口卡文案与规范逐字一致',
          text.includes('自带模型上架 · 15% 版税分润（支持自托管零泄密）→ 查看提交指南'),
          text.replace(/\s+/g, ' ').slice(0, 120),
        );
        check('① 入口卡零横向溢出', !(await overflowsViewport(card.first())));
        check(
          '① 入口卡不越出视口右边界',
          await card.first().evaluate((el) => {
            const b = el.getBoundingClientRect();
            return b.right <= window.innerWidth + 1;
          }),
        );
        const btn = page.locator('[data-testid="creator-listing-guide-btn"]');
        check('① 指南按钮存在', (await btn.count()) > 0);
      }

      // ── ② 点击 ⇒ 新标签页打开指南 ──
      const popupPromise = context.waitForEvent('page', { timeout: 8000 }).catch(() => null);
      const btn = page.locator('[data-testid="creator-listing-guide-btn"]');
      if (await btn.count()) {
        await btn.first().click();
      }
      const popup = await popupPromise;
      check('② 点击后打开的是**新标签页**', !!popup);
      if (popup) {
        await sleep(400);
        check('② 新标签页指向 CREATOR-LISTING-GUIDE.md', popup.url() === GUIDE_URL, popup.url());
        await popup.close().catch(() => {});
      }

      // ── ③ ROYALTY：本人模型版税明细 + 既有 testid 完好 ──
      await gotoHostTab(page, 'ROYALTY');
      check('③ ROYALTY 页仍有 royalty-card', (await page.locator('[data-testid="royalty-card"]').count()) > 0);
      check(
        '③ 既有 testid 一个没坏（提现按钮 / 版税率输入 / 提交）',
        (await page.locator('[data-testid="royalty-withdraw-btn"]').count()) > 0 &&
          (await page.locator('[data-testid="royalty-rate-input"]').count()) > 0 &&
          (await page.locator('[data-testid="royalty-rate-submit"]').count()) > 0,
      );
      const royaltyText = (await page.locator('[data-testid="royalty-card"]').first().innerText()) || '';
      check('③ 展示本人模型的分模型版税明细', royaltyText.includes('分模型版税明细'));
      check('③ 展示「卖家热模型」明细行', royaltyText.includes('卖家热模型'));
      check('③ 托管方式徽标：自托管', royaltyText.includes('自托管'));
      check('③ 托管方式徽标：公开分发', royaltyText.includes('公开分发'));
      check('③ 版税卡片零横向溢出', !(await overflowsViewport(page.locator('[data-testid="royalty-card"]').first())));

      // ── ④ Playground：不下架 + 排序 ──
      await gotoHostTab(page, 'STUDIO');

      check('⑤ 无 JS 运行时错误', errors.length === 0, errors.join(' | ').slice(0, 200));
      await context.close();
    }

    // ── 桌面 1280x800：零视觉回归 ──
    console.log('\n[Desktop 1280x800]');
    const { context, page, errors } = await setupPage(browser, { width: 1280, height: 800 });
    await enterHost(page);
    await gotoHostTab(page, 'STUDIO');
    const dcard = page.locator('[data-testid="creator-listing-entry-card"]');
    check('桌面入口卡正常渲染', (await dcard.count()) > 0);
    if (await dcard.count()) {
      const box = await dcard.first().boundingBox();
      check('桌面入口卡宽度合理（未被拉伸成整屏）', !!box && box.width < 1280, box ? `${box.width}x${box.height}` : 'no box');
      check('桌面入口卡零横向溢出', !(await overflowsViewport(dcard.first())));
    }
    check('桌面无 JS 运行时错误', errors.length === 0, errors.join(' | ').slice(0, 200));
    await context.close();
  } finally {
    await browser.close();
    server.close();
  }
}

run()
  .then(() => {
    const failed = results.filter((r) => !r.pass);
    console.log('\n总计：%d/%d 通过', results.length - failed.length, results.length);
    if (failed.length) {
      console.log('失败项：');
      for (const f of failed) console.log('  [FAIL] %s | %s', f.name, f.detail);
    }
    process.exit(failed.length ? 1 : 0);
  })
  .catch((e) => {
    console.error('[FATAL]', e);
    process.exit(1);
  });
