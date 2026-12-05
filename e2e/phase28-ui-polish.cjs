/**
 * APIPaw Pocket —— 阶段二十八 P28.2 / P28.3 · UI 精修几何与防穿帮验收
 *
 * 跑法（Git Bash）：
 *   node e2e/phase28-ui-polish.cjs
 *
 * 为什么要有这个文件
 * ------------------
 * P28.2/P28.3 是一次**纯版式**改造：输入舱瘦身、侧边栏零穿帮、顶栏极简、
 * 浮层全部向上弹、全站换手写 SVG 图标。这些改动**几乎不会被业务 e2e 抓到** ——
 * 业务断言全过，但界面上可能仍留着半截 logo、被裁掉的菜单、两个叠在一起的
 * 汉堡按钮、把 `T=0.70 · top_p=0.90 · max=1024` 挂在脸上的输入舱。
 *
 * 所以这里**只测几何**：用真实 Playwright 量 boundingBox，
 * 断言「没有裁切 / 没有重叠 / 没有越界 / 命中区够大 / 没有原生 Unicode 符号」。
 *
 * 口径：
 *   - hermetic mock（模型目录 / 推荐列表 / 用量 / SSE 全部本地伪造），
 *     不打生产后端、不碰账本；
 *   - 桌面 1440×900 + 1280×800，移动端 390×844 + 375×812；
 *   - 最后一段查 dist 产物的 **精确 gzip 字节数**并守住 340KB 硬门。
 *
 * 退出码：0 = 全部通过；1 = 有失败项；2 = 验收异常（缺产物等）。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { chromium } = require('playwright');

const DIST = process.env.APIPAW_DIST || path.join(__dirname, '..', 'dist');
const ROOT = path.join(__dirname, '..');
const API_KEY = process.env.APIPAW_API_KEY || 'paw_phase28_polish_key';

const DESKTOP_VIEWPORTS = [
  { name: 'Desktop-1440', width: 1440, height: 900 },
  { name: 'Desktop-1280', width: 1280, height: 800 },
];
const MOBILE_VIEWPORTS = [
  { name: 'iPhone12', width: 390, height: 844 },
  { name: 'iPhoneSE', width: 375, height: 812 },
];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * 任务书 P0 点名要清零的**原生 Unicode 符号**。
 *
 * ⚠️ 这份清单是「粗体界面字符」——它们在 Windows / Android / iOS 上
 *    字形、基线、字重各不相同，看起来像上个时代的 UI。
 *    手写 SVG 图标库上线后，界面上**一个都不许剩**。
 */
const FORBIDDEN_GLYPHS = [
  '◈', '◎', '⬡', '«', '☀', '↓', '↑', '⚙', '✨', '≡',
  '✓', '✕', '●', '◆', '▾', '▴', '▸', '◀',
];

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
  mkModel('qwen2.5:0.5b', 'Qwen 2.5 0.5B (A电脑实测模型)', 'CREATOR', 0.1),
  mkModel('apipaw-gpt2-small', 'APIPaw GPT-2 Small Demo', 'BASE', 0.001),
  mkModel('deepseek-r1', 'DeepSeek-R1', 'BASE', 0.55),
];

const RECOMMENDED = {
  models: [
    { model_id: 'qwen2.5:0.5b', online_nodes: 1, recommended: true, tier: 'CREATOR' },
    { model_id: 'apipaw-gpt2-small', online_nodes: 1, recommended: true, tier: 'BASE' },
    { model_id: 'deepseek-r1', online_nodes: 0, recommended: false, tier: 'BASE' },
  ],
};

const SSE_BODY = [
  'data: ' + JSON.stringify({ choices: [{ delta: { content: '这是一段用于几何验收的回答。' } }] }),
  '',
  'data: ' +
    JSON.stringify({
      usage: {
        prompt_tokens: 12,
        completion_tokens: 8,
        total_tokens: 20,
        cost_usd: 0.0001,
        cgas: 0.01,
        base_compute_usd: 0.0001,
        creator_royalty_usd: 0.000015,
        platform_total_usd: 0.0,
        royalty_rate: 0.15,
        answer_source: 'node',
        ttft_ms: 800,
        throughput_tps: 3.0,
        perf_source: 'node',
        node_tier: 'C1',
        model_capability_class: 'C0',
      },
    }),
  '',
  'data: [DONE]',
  '',
  '',
].join('\n');

function mockJson(pathname, method) {
  if (method === 'GET' && pathname === '/v1/models') {
    return { object: 'list', data: MODELS };
  }
  if (method === 'GET' && pathname === '/api/v1/network/recommended-models') {
    return RECOMMENDED;
  }
  if (method === 'GET' && pathname === '/api/v1/network/health') {
    return {
      status: 'ok',
      online_nodes: 1,
      dispatchable_nodes: 1,
      busy_nodes: 0,
      servable_models: 2,
      catalog_models: MODELS.length,
      saturated: false,
      queue_wait_sec: 0,
      strict_mode: false,
      dispatch_enabled: true,
      real_stream: true,
    };
  }
  if (method === 'GET' && pathname === '/api/v1/user/usage') {
    return {
      api_key: API_KEY,
      balance_usd: 88.5,
      daily_limit_usd: 20,
      spent_today_usd: 1.25,
      usd_to_cgas: 100,
    };
  }
  return { object: 'list', data: [], rows: [], tiers: [], models: [] };
}

// ----------------- 断言 -----------------

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, pass: !!ok, detail: String(detail || '') });
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  —— ' + detail : ''}`);
}

function startStaticServer(root) {
  const rootDir = path.resolve(root);
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      let file = path.join(rootDir, p);
      if (!file.startsWith(rootDir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        file = path.join(rootDir, 'index.html');
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function setupPage(browser, viewport) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    locale: 'zh-CN',
    hasTouch: viewport.width < 1024,
  });
  await context.addInitScript((key) => {
    try {
      window.localStorage.setItem('apipaw.api_key', key);
    } catch (e) {}
  }, API_KEY);
  const page = await context.newPage();
  const errors = [];
  const consoleErrors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });

  await page.route('**://cloud.apipaw.com/**', async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === '/v1/chat/completions') {
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream; charset=utf-8',
        headers: {
          'X-APIPaw-Dispatch': 'node',
          'X-Request-ID': 'polish-req-1',
          'X-APIPaw-Resolved-Model': 'qwen2.5:0.5b',
          'X-APIPaw-MoA-Mode': 'off',
          'X-APIPaw-Golden-Boost-Count': '0',
          // ⚠️ 线上网关（server.py 的 CORSMiddleware）会 expose 这批头，
          //    浏览器跨域才读得到 ⇒ 假响应必须复刻，否则前端会刷 console.error。
          'Access-Control-Expose-Headers':
            'X-APIPaw-Dispatch, X-Request-ID, X-APIPaw-Resolved-Model, X-APIPaw-MoA-Mode, X-APIPaw-Golden-Boost-Count',
          'Access-Control-Allow-Origin': '*',
        },
        body: SSE_BODY,
      });
      return;
    }
    const obj = mockJson(u.pathname, route.request().method());
    await route.fulfill({
      status: 200,
      contentType: 'application/json; charset=utf-8',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify(obj),
    });
  });

  await page.goto('http://127.0.0.1:' + global.__POLISH_PORT__ + '/', {
    waitUntil: 'commit',
    timeout: 90000,
  });
  await page.waitForSelector('#apx-playground-input', { timeout: 90000 });
  await sleep(2000);
  /**
   * ⚠️ 模型胶囊在目录加载完成前是 **disabled** ⇒ 点它不会有任何反应。
   *    所以所有要开模型菜单的用例，都得先等它真的可用。
   */
  await page
    .waitForFunction(
      () => {
        const el = document.querySelector('#apx-model-selector-value');
        return !!el && !/加载中/.test(el.textContent || '');
      },
      { timeout: 30000 },
    )
    .catch(() => {});
  return { context, page, errors, consoleErrors };
}

/** 幂等展开「+」工具菜单 */
async function ensureToolsMenu(page) {
  const pop = page.locator('[data-testid="playground-tools-popover"]');
  if ((await pop.count()) === 0) {
    await page.locator('[data-testid="playground-tools-toggle"]').first().click();
  }
  await sleep(700);
  return (await pop.count()) > 0;
}

/** 可见的直接子元素数量（按 boundingBox 判可见） */
async function visibleChildCount(page, selector) {
  return page.evaluate((sel) => {
    const root = document.querySelector(sel);
    if (!root) return -1;
    return Array.from(root.children || []).filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    }).length;
  }, selector);
}

/** 扫描整页文本里的原生 Unicode 符号 */
async function scanGlyphs(page) {
  return page.evaluate((list) => {
    const text = document.body ? document.body.innerText || '' : '';
    const found = [];
    for (const g of list) {
      if (text.includes(g)) found.push(g);
    }
    return found;
  }, FORBIDDEN_GLYPHS);
}

/** 两个矩形是否真的重叠（留 1px 容差） */
function overlaps(a, b) {
  return (
    a.x + a.width > b.x + 1 &&
    b.x + b.width > a.x + 1 &&
    a.y + a.height > b.y + 1 &&
    b.y + b.height > a.y + 1
  );
}

// ----------------- 桌面 -----------------

async function runDesktop(browser, vp) {
  console.log(`\n[${vp.name} ${vp.width}x${vp.height}]`);
  const { context, page, errors, consoleErrors } = await setupPage(browser, vp);

  const composer = page.locator('#apx-ws-composer');
  const cBox = await composer.boundingBox();
  check('输入舱存在', !!cBox, cBox ? JSON.stringify(cBox) : 'n/a');

  // ---- ① 默认态**不出现**任何噪音副标题 ----
  const capText = (await composer.innerText().catch(() => '')) || '';
  const noise = [
    { re: /推理模型/, label: '推理模型副标题' },
    { re: /T\s*=\s*0\.\d/, label: '采样参数摘要 T=' },
    { re: /top_p\s*=/, label: '采样参数摘要 top_p=' },
    { re: /max\s*=\s*\d/, label: '采样参数摘要 max=' },
    { re: /场景\s*B/i, label: '场景B 标签' },
    { re: /社区创作者/, label: '社区创作者标签' },
    { re: /版税/, label: '版税标签' },
    { re: /\$\s*\d/, label: '模型价格副标题' },
    { re: /每\s*1\s*K/i, label: '模型价格单位' },
    { re: /上下文|context_window/i, label: '上下文窗口副标题' },
    { re: /^\s*输入\s/m, label: '"输入 " 副标题' },
  ];
  const hitNoise = noise.filter((n) => n.re.test(capText));
  check(
    '输入舱默认态零噪音副标题（无推理模型/价格/场景B/版税/参数摘要）',
    hitNoise.length === 0,
    hitNoise.length ? hitNoise.map((n) => n.label).join(' | ') : capText.replace(/\n/g, ' ⏐ ').slice(0, 90),
  );

  // ---- ② 空会话输入舱高度 ≤ 135px ----
  check(
    '空会话输入舱高度 ≤ 135px',
    !!cBox && cBox.height <= 135,
    cBox ? `${Math.round(cBox.height)}px` : 'n/a',
  );

  // ---- ③ 「+」靠左下 · 模型胶囊与发送键靠右下 ----
  const plusBox = await page.locator('[data-testid="playground-tools-toggle"]').boundingBox();
  const modelBox = await page.locator('[data-testid="playground-model-selector"]').boundingBox();
  const sendBox = await page.locator('[data-testid="playground-send"]').boundingBox();
  check(
    '「+」按钮在输入舱左下象限',
    !!plusBox && !!cBox &&
      plusBox.x + plusBox.width / 2 < cBox.x + cBox.width / 2 &&
      plusBox.y + plusBox.height / 2 > cBox.y + cBox.height / 2 - 8,
    plusBox ? `center=${Math.round(plusBox.x + plusBox.width / 2)}/${Math.round(plusBox.y + plusBox.height / 2)}` : 'n/a',
  );
  check(
    '模型胶囊在输入舱右侧',
    !!modelBox && !!cBox && modelBox.x + modelBox.width / 2 > cBox.x + cBox.width / 2,
    modelBox ? `center=${Math.round(modelBox.x + modelBox.width / 2)}` : 'n/a',
  );
  check(
    '发送键在模型胶囊右侧',
    !!sendBox && !!modelBox && sendBox.x + sendBox.width / 2 > modelBox.x + modelBox.width / 2,
    sendBox && modelBox
      ? `send=${Math.round(sendBox.x)} model.right=${Math.round(modelBox.x + modelBox.width)}`
      : 'n/a',
  );
  check(
    '模型胶囊与发送键贴输入舱下沿',
    !!cBox && !!modelBox && !!sendBox &&
      cBox.y + cBox.height - (sendBox.y + sendBox.height) <= 12 &&
      cBox.y + cBox.height - (modelBox.y + modelBox.height) <= 12,
    cBox && sendBox ? `bottom gap=${Math.round(cBox.y + cBox.height - sendBox.y - sendBox.height)}px` : 'n/a',
  );

  // ---- ④ 图标按钮命中区 ≥ 36×36 ----
  for (const [label, sel] of [
    ['「+」工具按钮', '[data-testid="playground-tools-toggle"]'],
    ['发送键', '[data-testid="playground-send"]'],
    ['侧栏搜索键', '[data-testid="ws-search-toggle"]'],
    ['侧栏折叠键', '[data-testid="ws-collapse-toggle"]'],
    ['顶栏「⋯」', '[data-testid="ws-topbar-more"]'],
  ]) {
    const b = await page.locator(sel).first().boundingBox();
    check(
      `${label} 命中区 ≥ 36×36`,
      !!b && b.width >= 36 && b.height >= 36,
      b ? `${Math.round(b.width)}×${Math.round(b.height)}` : 'n/a',
    );
  }

  // ---- ⑤ 空会话首屏重心居中；发消息后输入舱落到底部 ----
  const emptyCenter = cBox ? (cBox.y + cBox.height / 2) / vp.height : -1;
  check(
    '空会话输入舱落在舒适中区（视口 28%~72% 高度带）',
    emptyCenter >= 0.28 && emptyCenter <= 0.72,
    `center=${Math.round(emptyCenter * 100)}% vh`,
  );
  await page.locator('#apx-playground-input').fill('几何验收：发一条消息');
  await sleep(200);
  await page.locator('[data-testid="playground-send"]').click();
  await sleep(2500);
  const afterBox = await composer.boundingBox();
  check(
    '发消息后输入舱贴底（底部留白 ≤ 100px）',
    !!afterBox && vp.height - (afterBox.y + afterBox.height) <= 100 && afterBox.y > vp.height * 0.5,
    afterBox ? `y=${Math.round(afterBox.y)} bottom=${Math.round(afterBox.y + afterBox.height)} vh=${vp.height}` : 'n/a',
  );

  // ---- ⑥ 侧边栏展开态：无截断副标题 + logo 不被裁 ----
  const sidebar = page.locator('#apx-ws-sidebar');
  const sBox = await sidebar.boundingBox();
  const sideText = (await sidebar.innerText().catch(() => '')) || '';
  check(
    '侧边栏不再有被截断的 "DECENTRALIZED…" 副标题',
    !/DECENTRALIZED/i.test(sideText),
    sideText.replace(/\n/g, ' ⏐ ').slice(0, 80),
  );
  const brand = page.locator('#apx-ws-sidebar').locator('text=APIPaw').first();
  const brandBox = await brand.boundingBox().catch(() => null);
  check(
    '侧边栏品牌标题 "APIPaw" 完整可见且零省略号',
    !!brandBox &&
      brandBox.width > 0 &&
      !(await brand.evaluate((el) => el.scrollWidth > el.clientWidth + 1)),
    brandBox ? `${Math.round(brandBox.width)}×${Math.round(brandBox.height)}` : 'n/a',
  );
  const logoFit = await page.evaluate(() => {
    const sb = document.querySelector('#apx-ws-sidebar');
    const mark = sb && sb.querySelector('svg');
    if (!sb || !mark) return null;
    const s = sb.getBoundingClientRect();
    const m = mark.getBoundingClientRect();
    return {
      inside: m.left >= s.left - 0.5 && m.right <= s.right + 0.5 && m.top >= s.top - 0.5,
      mark: { x: Math.round(m.x), right: Math.round(m.right) },
      side: { x: Math.round(s.x), right: Math.round(s.right) },
    };
  });
  check(
    '侧边栏品牌标记完整落在侧栏内（无裁切）',
    !!logoFit && logoFit.inside,
    JSON.stringify(logoFit),
  );

  // ---- ⑦ 收起态：68px 轨道 + 历史列表消失 + 零穿帮 + 顶栏无重复汉堡 ----
  await page.locator('[data-testid="ws-collapse-toggle"]').first().click();
  await sleep(800);
  const railBox = await sidebar.boundingBox();
  check(
    '侧边栏收起后宽度 ≤ 72px',
    !!railBox && railBox.width <= 72,
    railBox ? `${Math.round(railBox.width)}px` : 'n/a',
  );
  const railText = (await sidebar.innerText().catch(() => '')) || '';
  const sessionVisible = await page
    .locator('#apx-ws-sidebar [data-testid^="ws-session-"]')
    .first()
    .isVisible()
    .catch(() => false);
  check(
    '收起态不渲染历史会话列表',
    !/历史会话/.test(railText) && sessionVisible === false,
    `historyText=${/历史会话/.test(railText)} sessionVisible=${sessionVisible}`,
  );
  const overflow = await page.evaluate(() => {
    const sb = document.querySelector('#apx-ws-sidebar');
    if (!sb) return null;
    const s = sb.getBoundingClientRect();
    const bad = [];
    for (const el of Array.from(sb.querySelectorAll('*'))) {
      // 浮层（设置菜单）允许溢出轨道 —— 它是弹层，不是轨道内容
      if (el.closest('[data-testid="ws-settings-panel"]')) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.left < s.left - 0.5 || r.right > s.right + 0.5) {
        bad.push({
          tag: el.tagName,
          testid: el.getAttribute('data-testid') || '',
          left: Math.round(r.left),
          right: Math.round(r.right),
        });
      }
    }
    return bad;
  });
  check(
    '收起态每个可见子元素都严格落在轨道 [left,right] 内（零穿帮）',
    Array.isArray(overflow) && overflow.length === 0,
    JSON.stringify(overflow).slice(0, 220),
  );
  const hamburgerCount = await page.locator('[data-testid="ws-hamburger"]').count();
  check('桌面顶栏没有多余的汉堡按钮', hamburgerCount === 0, `count=${hamburgerCount}`);

  // ---- ⑧ 重新展开后恢复 ----
  await page.locator('[data-testid="ws-sidebar-expand"]').first().click();
  await sleep(800);
  const reBox = await sidebar.boundingBox();
  const reText = (await sidebar.innerText().catch(() => '')) || '';
  check(
    '重新展开后侧栏恢复 264px 且历史会话区回来',
    !!reBox && reBox.width >= 258 && /历史会话/.test(reText),
    reBox ? `${Math.round(reBox.width)}px / 历史会话=${/历史会话/.test(reText)}` : 'n/a',
  );

  // ---- ⑨ 顶栏右侧严格只留两个元素（钱包胶囊 + 「⋯」）----
  const rightCount = await visibleChildCount(page, '#apx-ws-topbar-right');
  check(
    '买家顶栏右侧只有 2 个可见直达元素（钱包胶囊 + ⋮）',
    rightCount === 2,
    `count=${rightCount}`,
  );
  check(
    '钱包胶囊与「⋯」都在顶栏右侧',
    (await page.locator('[data-testid="open-wallet-modal"]').first().isVisible().catch(() => false)) &&
      (await page.locator('[data-testid="ws-topbar-more"]').first().isVisible().catch(() => false)),
    'n/a',
  );

  // ---- ⑩ 「⋯」菜单装得下导出代码 / 密钥设置 / 切换后台 ----
  await page.locator('[data-testid="ws-topbar-more"]').first().click();
  await sleep(500);
  const morePanel = page.locator('[data-testid="ws-topbar-more-panel"]');
  check('顶栏「⋯」菜单可展开', (await morePanel.count()) > 0 && (await morePanel.isVisible().catch(() => false)));
  for (const [label, sel] of [
    ['导出 OpenAI API 代码', '[data-testid="ws-export-code"]'],
    ['设置 API 密钥', '[data-testid="open-key-modal"]'],
    ['切换至业主·创作者后台', '[data-testid="switch-role"]'],
  ]) {
    const n = await page.locator(`[data-testid="ws-topbar-more-panel"] ${sel}`).count();
    check(`「⋯」菜单含「${label}」`, n > 0, `count=${n}`);
  }
  const moreBox = await morePanel.boundingBox();
  check(
    '「⋯」菜单不越出视口',
    !!moreBox && moreBox.y >= 0 && moreBox.x + moreBox.width <= vp.width + 1,
    moreBox ? `y=${Math.round(moreBox.y)} right=${Math.round(moreBox.x + moreBox.width)}` : 'n/a',
  );
  await page.keyboard.press('Escape');
  await sleep(400);
  check('Esc 可关闭「⋯」菜单', (await morePanel.count()) === 0, `count=${await morePanel.count()}`);

  // ---- ⑪ 浮层互斥 + 向上弹出 + 不越界 ----
  await ensureToolsMenu(page);
  const toolsPop = page.locator('[data-testid="playground-tools-popover"]');
  check('「+」工具菜单可展开', (await toolsPop.count()) > 0);
  const toolsBox = await toolsPop.boundingBox();
  check(
    '「+」菜单向上弹出且不越出视口（top ≥ 0 / right ≤ vw）',
    !!toolsBox && toolsBox.y >= 0 && toolsBox.x + toolsBox.width <= vp.width + 1,
    toolsBox ? `y=${Math.round(toolsBox.y)} right=${Math.round(toolsBox.x + toolsBox.width)}` : 'n/a',
  );
  await page.locator('[data-testid="playground-model-selector"]').first().click();
  await sleep(700);
  const modelPop = page.locator('[data-testid="playground-model-popover"]');
  const modelPopBox = await modelPop.boundingBox();
  check(
    '浮层互斥：打开模型菜单会收起「+」菜单',
    (await toolsPop.count()) === 0 && (await modelPop.count()) > 0,
    `tools=${await toolsPop.count()} model=${await modelPop.count()}`,
  );
  check(
    '模型菜单向上弹出且不越出视口（top ≥ 0 / right ≤ vw）',
    !!modelPopBox && modelPopBox.y >= 0 && modelPopBox.x + modelPopBox.width <= vp.width + 1,
    modelPopBox ? `y=${Math.round(modelPopBox.y)} right=${Math.round(modelPopBox.x + modelPopBox.width)}` : 'n/a',
  );
  await page.keyboard.press('Escape');
  await sleep(500);
  check('Esc 可关闭模型菜单', (await modelPop.count()) === 0, `count=${await modelPop.count()}`);

  // ---- ⑫ 底部「⚙」菜单：切换深浅色 + 刷新后保持 ----
  await page.locator('[data-testid="ws-settings-toggle"]').first().click();
  await sleep(600);
  const settingsPanel = page.locator('[data-testid="ws-settings-panel"]');
  check('底部设置菜单可展开', (await settingsPanel.count()) > 0);
  const themeToggle = page.locator('[data-testid="ws-theme-toggle"]').first();
  check('设置菜单含深色/浅色外观开关', (await themeToggle.count()) > 0);
  const lightBg = await page
    .locator('#apx-ws-composer')
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  await themeToggle.click();
  await sleep(800);
  const darkAttr = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  const darkBg = await page
    .locator('#apx-ws-composer')
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  check('点开关切到深色主题', darkAttr === 'dark', `data-theme=${darkAttr}`);
  check(
    '深色模式下输入舱底色为 #1E1F20',
    darkBg === 'rgb(30, 31, 32)',
    `light=${lightBg} dark=${darkBg}`,
  );
  await page.reload({ waitUntil: 'commit', timeout: 90000 });
  await page.waitForSelector('#apx-playground-input', { timeout: 90000 });
  await sleep(1800);
  const persisted = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  check('刷新后仍是深色主题（偏好持久化）', persisted === 'dark', `data-theme=${persisted}`);
  // 切回浅色，确认两套配色都成立
  await page.locator('[data-testid="ws-settings-toggle"]').first().click();
  await sleep(600);
  await page.locator('[data-testid="ws-theme-toggle"]').first().click();
  await sleep(700);
  const backLight = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  const backBg = await page
    .locator('#apx-ws-composer')
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  check('可切回浅色主题', backLight === 'light', `data-theme=${backLight}`);
  check('浅色模式下输入舱底色为 #FFFFFF', backBg === 'rgb(255, 255, 255)', backBg);

  // ---- ⑬ 全站零原生 Unicode 符号 ----
  const glyphs = await scanGlyphs(page);
  check('界面零原生 Unicode 符号残留', glyphs.length === 0, glyphs.join(' '));

  check('无 JS 运行时错误', errors.length === 0, errors.slice(0, 2).join(' | '));
  check('无 console.error', consoleErrors.length === 0, consoleErrors.slice(0, 2).join(' | '));

  await context.close();
}

// ----------------- 移动端 -----------------

async function runMobile(browser, vp) {
  console.log(`\n[${vp.name} ${vp.width}x${vp.height}]`);
  const { context, page, errors, consoleErrors } = await setupPage(browser, vp);

  // ---- ① 无横向溢出 ----
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  check(
    '移动端无横向溢出（scrollWidth ≤ clientWidth）',
    overflow.scrollWidth <= overflow.clientWidth + 1,
    JSON.stringify(overflow),
  );

  // ---- ② 没有 68px 桌面轨道 ----
  const railCount = await page.locator('#apx-ws-sidebar').count();
  check('移动端不渲染 68px 桌面轨道', railCount === 0, `count=${railCount}`);

  // ---- ③ 恰好一个汉堡按钮 ----
  const burgers = await page.locator('[data-testid="ws-hamburger"]').count();
  check('移动端恰好 1 个汉堡按钮', burgers === 1, `count=${burgers}`);

  // ---- ④ 抽屉能拉出、遮罩能关闭 ----
  await page.locator('[data-testid="ws-hamburger"]').first().click();
  await sleep(700);
  const drawer = page.locator('[data-testid="ws-drawer"]');
  const drawerVisible = (await drawer.count()) > 0 && (await drawer.isVisible().catch(() => false));
  const drawerBox = await drawer.boundingBox();
  check('汉堡可拉出左侧抽屉', drawerVisible, `visible=${drawerVisible}`);
  check(
    '抽屉宽度不超过视口',
    !!drawerBox && drawerBox.width <= vp.width && drawerBox.x >= -1,
    drawerBox ? `x=${Math.round(drawerBox.x)} w=${Math.round(drawerBox.width)}` : 'n/a',
  );
  const backdrop = page.locator('[data-testid="ws-drawer-backdrop"]');
  check('抽屉带半透明遮罩', (await backdrop.count()) > 0, `count=${await backdrop.count()}`);
  /**
   * ⚠️ 遮罩铺满整个工作台 ⇒ 它的**几何中心**落在抽屉底下（抽屉 264px 宽）。
   *    所以要点「抽屉右侧那一条」才点得到遮罩本身。
   */
  await page.mouse.click(vp.width - 16, Math.round(vp.height / 2));
  await sleep(800);
  check('点遮罩可关闭抽屉', (await drawer.count()) === 0, `count=${await drawer.count()}`);

  // ---- ⑤ 底部输入舱紧凑 + 触控命中区 ≥ 40px ----
  const cBox = await page.locator('#apx-ws-composer').boundingBox();
  check(
    '移动端输入舱紧凑（宽度 ≤ 视口 - 24px 且高度 ≤ 135px）',
    !!cBox && cBox.width <= vp.width - 24 && cBox.height <= 135,
    cBox ? `${Math.round(cBox.width)}×${Math.round(cBox.height)}` : 'n/a',
  );
  for (const [label, sel] of [
    ['「+」工具按钮', '[data-testid="playground-tools-toggle"]'],
    ['发送键', '[data-testid="playground-send"]'],
    ['顶栏汉堡', '[data-testid="ws-hamburger"]'],
    ['顶栏「⋯」', '[data-testid="ws-topbar-more"]'],
  ]) {
    const b = await page.locator(sel).first().boundingBox();
    check(
      `移动端 ${label} 触控命中区 ≥ 40×40`,
      !!b && b.width >= 40 && b.height >= 40,
      b ? `${Math.round(b.width)}×${Math.round(b.height)}` : 'n/a',
    );
  }

  // ---- ⑥ 「+」与模型菜单在移动端完整可见、零重叠 ----
  await ensureToolsMenu(page);
  const toolsPop = page.locator('[data-testid="playground-tools-popover"]');
  const toolsBox = await toolsPop.boundingBox();
  check(
    '移动端「+」菜单完整落在视口内',
    !!toolsBox &&
      toolsBox.y >= 0 &&
      toolsBox.x >= -1 &&
      toolsBox.x + toolsBox.width <= vp.width + 1 &&
      toolsBox.y + toolsBox.height <= vp.height + 1,
    toolsBox ? `x=${Math.round(toolsBox.x)} y=${Math.round(toolsBox.y)} w=${Math.round(toolsBox.width)} h=${Math.round(toolsBox.height)}` : 'n/a',
  );
  await page.locator('[data-testid="playground-model-selector"]').first().click();
  await sleep(700);
  const modelPop = page.locator('[data-testid="playground-model-popover"]');
  const modelPopBox = await modelPop.boundingBox();
  check(
    '移动端模型菜单完整落在视口内',
    !!modelPopBox &&
      modelPopBox.y >= 0 &&
      modelPopBox.x >= -1 &&
      modelPopBox.x + modelPopBox.width <= vp.width + 1 &&
      modelPopBox.y + modelPopBox.height <= vp.height + 1,
    modelPopBox
      ? `x=${Math.round(modelPopBox.x)} y=${Math.round(modelPopBox.y)} w=${Math.round(modelPopBox.width)} h=${Math.round(modelPopBox.height)}`
      : 'n/a',
  );
  check(
    '移动端两个菜单互斥（同时最多开一个）',
    (await toolsPop.count()) === 0 && (await modelPop.count()) > 0,
    `tools=${await toolsPop.count()} model=${await modelPop.count()}`,
  );
  await page.keyboard.press('Escape');
  await sleep(500);
  check('移动端 Esc 可关闭模型菜单', (await modelPop.count()) === 0, `count=${await modelPop.count()}`);

  // ---- ⑦ 零重叠 + 零溢出（发一条消息后复测）----
  await page.locator('#apx-playground-input').fill('移动端几何验收');
  await sleep(200);
  await page.locator('[data-testid="playground-send"]').click();
  await sleep(2500);
  const afterOverflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  check(
    '移动端发消息后仍无横向溢出',
    afterOverflow.scrollWidth <= afterOverflow.clientWidth + 1,
    JSON.stringify(afterOverflow),
  );
  const boxes = await page.evaluate(() => {
    const sels = [
      '[data-testid="playground-tools-toggle"]',
      '[data-testid="playground-model-selector"]',
      '[data-testid="playground-send"]',
      '[data-testid="beta-boundary-notice"]',
      '[data-testid="ws-depin-status"]',
      '[data-testid="open-wallet-modal"]',
    ];
    const out = [];
    for (const s of sels) {
      const el = document.querySelector(s);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      out.push({ s, x: r.x, y: r.y, w: r.width, h: r.height });
    }
    return out;
  });
  const collisions = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      if (overlaps(boxes[i], boxes[j])) {
        collisions.push(`${boxes[i].s} × ${boxes[j].s}`);
      }
    }
  }
  check('移动端关键元素零重叠', collisions.length === 0, collisions.join(' | '));

  const glyphs = await scanGlyphs(page);
  check('移动端界面零原生 Unicode 符号残留', glyphs.length === 0, glyphs.join(' '));

  check('移动端无 JS 运行时错误', errors.length === 0, errors.slice(0, 2).join(' | '));
  check('移动端无 console.error', consoleErrors.length === 0, consoleErrors.slice(0, 2).join(' | '));

  await context.close();
}

// ----------------- 产物与体积闸门 -----------------

function checkArtifacts() {
  console.log('\n[产物与体积闸门]');
  const jsDir = path.join(DIST, '_expo', 'static', 'js', 'web');
  if (!fs.existsSync(jsDir)) {
    check('dist 产物存在', false, jsDir);
    return;
  }
  const gzFiles = fs.readdirSync(jsDir).filter((f) => f.endsWith('.gz'));
  check('dist 里有 gzip 预压缩产物', gzFiles.length > 0, `count=${gzFiles.length}`);

  const rows = gzFiles
    .map((f) => {
      const raw = fs.readFileSync(path.join(jsDir, f));
      const gz = fs.existsSync(path.join(jsDir, f.replace(/\.js$/, '.js.gz')))
        ? fs.statSync(path.join(jsDir, f.replace(/\.js$/, '.js.gz'))).size
        : zlib.gzipSync(raw).length;
      return { file: f, bytes: gz };
    })
    .sort((a, b) => b.bytes - a.bytes);
  for (const r of rows) {
    console.log(`    ${r.file.padEnd(56)} ${String(r.bytes).padStart(7)} B  (${(r.bytes / 1024).toFixed(1)} KB)`);
  }
  const entry = rows.find((r) => r.file.startsWith('index-'));
  check('入口 chunk 存在', !!entry, entry ? entry.file : 'n/a');
  check(
    '入口 chunk gzip < 340 KB（CI 硬门）',
    !!entry && entry.bytes < 340 * 1024,
    entry ? `${entry.bytes} B (${(entry.bytes / 1024).toFixed(1)} KB)` : 'n/a',
  );
  check(
    '单个最大 chunk gzip < 340 KB（CI 硬门）',
    rows.length > 0 && rows[0].bytes < 340 * 1024,
    rows.length ? `${rows[0].file} ${rows[0].bytes} B` : 'n/a',
  );
  check('懒加载异步 chunk 数量 ≥ 6', rows.length - 1 >= 6, `chunks=${rows.length - 1}`);

  // **零新依赖**：src 里 import 的裸模块必须都在 package.json 的依赖里
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const deps = new Set([
    ...Object.keys(pkg.dependencies || {}),
    ...Object.keys(pkg.devDependencies || {}),
  ]);
  const builtins = new Set(['react', 'react-native', 'react-dom', 'node:fs', 'node:path']);
  const missing = new Set();
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(tsx?|jsx?)$/.test(e.name)) {
        const src = fs.readFileSync(p, 'utf8');
        /**
         * ⚠️ 必须先剥掉**模板字符串**（反引号块）。
         *    PlaygroundCard 里有一段「导出 OpenAI API 代码」的示例代码，
         *    里面写着 `import OpenAI from "openai";` —— 那是**给用户看的示例文本**，
         *    不是本项目的依赖。若不剥离会被误判成「引入了新 npm 包」。
         */
        const code = src.replace(/`(?:\\.|[^`\\])*`/g, '``');
        const re = /(?:from|import)\s+['"]([^'"./][^'"]*)['"]/g;
        let m;
        while ((m = re.exec(code))) {
          const spec = m[1];
          const pkgName = spec.startsWith('@')
            ? spec.split('/').slice(0, 2).join('/')
            : spec.split('/')[0];
          if (builtins.has(pkgName)) continue;
          if (!deps.has(pkgName)) missing.add(`${pkgName} (${path.relative(ROOT, p)})`);
        }
      }
    }
  };
  walk(path.join(ROOT, 'src'));
  check('src 未引入 package.json 之外的依赖（零新 npm 包）', missing.size === 0, [...missing].join(' | '));
}

// ----------------- 主流程 -----------------

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    console.error(`[FATAL] 没有 dist 产物（${DIST}）—— 先 npm run build:web:release`);
    process.exit(2);
  }
  const server = await startStaticServer(DIST);
  global.__POLISH_PORT__ = server.address().port;
  const browser = await chromium.launch({ headless: true });
  try {
    for (const vp of DESKTOP_VIEWPORTS) await runDesktop(browser, vp);
    for (const vp of MOBILE_VIEWPORTS) await runMobile(browser, vp);
    checkArtifacts();
  } finally {
    await browser.close();
    server.close();
  }

  const passed = results.filter((r) => r.pass).length;
  console.log(`\n== 阶段二十八 P28.2/P28.3 · UI 精修几何验收：${passed}/${results.length} 通过 ==`);
  const failed = results.filter((r) => !r.pass);
  if (failed.length) {
    console.log('失败项：');
    for (const f of failed) console.log(`  ✗ ${f.name}  ${f.detail}`);
    process.exit(1);
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error('验收异常:', e);
    process.exit(2);
  });
}
