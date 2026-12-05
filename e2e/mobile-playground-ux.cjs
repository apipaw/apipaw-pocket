/**
 * APIPaw Pocket —— 移动端 Playground 体验精修验收（阶段二十八 P0）
 *
 * 跑法（Git Bash）：
 *   NODE_PATH=D:/ClaudeCode_Installed/node_modules node e2e/mobile-playground-ux.cjs
 *
 * 覆盖 4 处缺陷（全部为**纯前端展示层**修复）：
 *   ① 模型选择弹层**不透明** —— 底层文字不再透上来与模型条目混读
 *   ② 默认落在**在线可推理**的模型；离线模型收进可折叠分组
 *   ③ 窄屏次要配置折叠成一行摘要 + 对话区显著变大 + 账单小票折叠
 *   ④ 三块 KPI 指标卡**零省略号**（375 / 390 两档宽度）
 *
 * 口径：
 *   - **hermetic mock**：模型目录 / 推荐列表（online_nodes）/ 用量 / SSE 全部本地伪造，
 *     不打生产后端、不碰账本；
 *   - 静态服务器固定用 **8081**（生产 CORS 白名单只放行 8081 / 19006），
 *     否则浏览器预检被拒 ⇒ 断言全部退化成「未发出请求」的假绿。
 *
 * 退出码：0 = 全部通过；1 = 有失败项。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const DIST = process.env.APIPAW_DIST || path.join(__dirname, '..', 'dist');
const PORT = Number(process.env.APIPAW_UX_PORT || 8081);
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
  mkModel('deepseek-r1', 'DeepSeek-R1', 'BASE', 0.55, { description: '深度思考推理模型，输出完整 CoT 推导链' }),
  mkModel('llama-3.3-70b', 'Llama 3.3 70B', 'BASE', 0.26),
];

/** 在线可服务节点数（与生产 `/api/v1/network/recommended-models` 同构） */
const RECOMMENDED = {
  models: [
    { model_id: 'qwen2.5:0.5b', online_nodes: 1, recommended: true, tier: 'CREATOR' },
    { model_id: 'apipaw-gpt2-small', online_nodes: 1, recommended: true, tier: 'BASE' },
    { model_id: 'deepseek-r1', online_nodes: 0, recommended: false, tier: 'BASE' },
    { model_id: 'llama-3.3-70b', online_nodes: 0, recommended: false, tier: 'BASE' },
  ],
};

const SSE_BODY = [
  'data: ' + JSON.stringify({ choices: [{ delta: { content: 'DePIN 的结算规则：' } }] }),
  '',
  'data: ' + JSON.stringify({ choices: [{ delta: { content: '买家实付 = 算力基价 × (1 + 版税率)。' } }] }),
  '',
  'data: ' +
    JSON.stringify({
      usage: {
        prompt_tokens: 219,
        completion_tokens: 21,
        total_tokens: 240,
        cost_usd: 0.025875,
        cgas: 2.59,
        base_compute_usd: 0.0225,
        creator_royalty_usd: 0.003375,
        platform_total_usd: 0.0,
        royalty_rate: 0.15,
        answer_source: 'node',
        ttft_ms: 942,
        throughput_tps: 3.4,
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

function mockFor(pathname, method) {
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
      checked_at: 1764300000000,
    };
  }
  if (method === 'GET' && pathname === '/api/v1/user/usage') {
    return {
      api_key: 'paw_ux_key',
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

/** 元素的背景色 alpha（1 = 完全不透明） */
async function bgAlpha(locator) {
  return locator.evaluate((el) => {
    const cs = getComputedStyle(el);
    const m = /rgba?\(([^)]+)\)/.exec(cs.backgroundColor);
    if (!m) return 1;
    const parts = m[1].split(',').map((x) => parseFloat(x.trim()));
    return parts.length >= 4 ? parts[3] : 1;
  });
}

/** 文本是否被省略号截断（scrollWidth > clientWidth 即溢出） */
async function isTruncated(locator) {
  return locator.evaluate((el) => el.scrollWidth > el.clientWidth + 1);
}

/**
 * 模型选择器触发框的版式测量（纯几何，不看截图）。
 *
 * P28.2：触发框被压成**极简胶囊** —— 只有「短模型名 + 展开箭头（SVG）」，
 *    标签胶囊（版税/节点数）搬进了模型菜单里的条目行。
 * 返回：
 *   nameRect    —— 模型名文本块
 *   chevronRect —— 下拉箭头（现在是 SVG，不是 ▾ 文本）
 *   selRect     —— 触发框整体
 *   lines       —— 模型名实际占了几行（按 computed line-height 折算）
 */
async function measureSelector(page) {
  return page.evaluate(() => {
    const nameEl = document.querySelector('#apx-model-selector-value');
    const selEl = document.querySelector('[data-testid="playground-model-selector"]');
    if (!nameEl || !selEl) return null;

    const r = (el) => {
      const b = el.getBoundingClientRect();
      return { x: b.x, y: b.y, width: b.width, height: b.height, top: b.top, bottom: b.bottom, right: b.right };
    };
    // 箭头现在是手写 SVG（<svg>）⇒ 直接取触发框里的第一个 svg
    const chevronEl = selEl.querySelector('svg');
    const cs = getComputedStyle(nameEl);
    const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2 || 20;
    return {
      nameRect: r(nameEl),
      chevronRect: chevronEl ? r(chevronEl) : null,
      selRect: r(selEl),
      lines: Math.max(1, Math.round(r(nameEl).height / lh)),
      text: (nameEl.textContent || '').trim(),
    };
  });
}

/** 在弹层里选中某个模型（按 id），并关掉弹层 */
async function selectModel(page, modelId) {
  // P28.2：模型入口 = 工具条右侧的**模型胶囊**（不再是「推理模型」文案）
  await page.locator('[data-testid="playground-model-selector"]').first().click();
  await sleep(700);
  const item = page.locator(`[data-testid="playground-model-item-${modelId}"]`).first();
  if (!(await item.count())) return false;
  await item.click();
  await sleep(700);
  return true;
}

/** 幂等地打开「+」工具菜单（P28.2：采样参数/黄金记忆都收进了这里） */
async function ensureToolsMenu(page) {
  const pop = page.locator('[data-testid="playground-tools-popover"]');
  if ((await pop.count()) === 0) {
    await page.locator('[data-testid="playground-tools-toggle"]').first().click();
  }
  await sleep(600);
  return (await pop.count()) > 0;
}

// ----------------- 主流程 -----------------

/** 起一个带 hermetic mock 的页面（窄屏 / 桌面共用同一套伪数据） */
async function setupPage(browser, viewport) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    locale: 'zh-CN',
  });
  await context.addInitScript(() => {
    try {
      window.localStorage.setItem('apipaw.api_key', 'paw_ux_key');
    } catch (e) {}
    const FIXED = 1764300000000;
    const RealDate = Date;
    const Fake = function (...args) {
      if (!(this instanceof Fake)) return new RealDate(FIXED).toString();
      return args.length === 0 ? new RealDate(FIXED) : new RealDate(...args);
    };
    Fake.prototype = RealDate.prototype;
    Fake.now = () => FIXED;
    Fake.parse = RealDate.parse;
    Fake.UTC = RealDate.UTC;
    window.Date = Fake;
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.route('**://cloud.apipaw.com/**', async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === '/v1/chat/completions') {
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream; charset=utf-8',
        headers: { 'X-APIPaw-Dispatch': 'node', 'X-Request-ID': 'ux-req-1' },
        body: SSE_BODY,
      });
      return;
    }
    const obj = mockFor(u.pathname, route.request().method());
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(obj) });
  });

  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'commit', timeout: 90000 });
  await page.waitForSelector('[data-testid="playground-card"]', { timeout: 90000 });
  await sleep(2500);
  return { context, page, errors };
}

async function runViewport(browser, vp) {
  console.log(`\n[${vp.name} ${vp.width}x${vp.height}]`);
  const { context, page, errors } = await setupPage(browser, { width: vp.width, height: vp.height });

  // ---- ② 默认模型必须是**在线**的 ----
  const selValue = (await page.locator('#apx-model-selector-value').first().innerText().catch(() => '')) || '';
  check(
    '② 默认模型落在在线可推理模型（不是 DeepSeek-R1）',
    !/DeepSeek/i.test(selValue) && /Qwen|APIPaw|Smart Router|MoA/i.test(selValue),
    selValue.replace(/\n/g, ' '),
  );

  // ---- ① 模型弹层不透明 ----
  // P28.2：入口改成工具条右侧的**模型胶囊**
  await page.locator('[data-testid="playground-model-selector"]').first().click();
  await sleep(900);
  const sheet = page.locator('[data-testid="playground-model-item-apipaw-auto"]').first();
  const sheetBox = sheet.locator('xpath=ancestor::*[contains(@style,"border-radius")][1]').first();
  // 卡片体：用弹层内第一个带背景的元素来判定不透明度
  const sheetAlpha = await page.evaluate(() => {
    const item = document.querySelector('[data-testid="playground-model-item-apipaw-auto"]');
    if (!item) return null;
    let el = item;
    while (el && el !== document.body) {
      const bg = getComputedStyle(el).backgroundColor;
      const m = /rgba?\(([^)]+)\)/.exec(bg);
      if (m) {
        const p = m[1].split(',').map((x) => parseFloat(x.trim()));
        const a = p.length >= 4 ? p[3] : 1;
        if (a >= 0.99) return { alpha: a, bg };
      }
      el = el.parentElement;
    }
    return { alpha: 0, bg: 'none' };
  });
  check(
    '① 弹层卡片体完全不透明（alpha = 1）',
    !!sheetAlpha && sheetAlpha.alpha >= 0.99,
    sheetAlpha ? `${sheetAlpha.bg}` : '未找到弹层',
  );
  /**
   * ⚠️ 阶段二十八：模型下拉从「全屏模态 + 半透明遮罩」改成了
   *    **锚定在输入舱上方的 Gemini 式弹出层**（规范里就没有遮罩）。
   *    业务意图不变 —— 弹层必须与底层**视觉隔离**（不透底、不糊在一起），
   *    这里改为断言「卡片体不透明 + 有阴影/描边」。
   */
  const popoverIsolation = await page.evaluate(() => {
    const pop = document.querySelector('[data-testid="playground-model-popover"]');
    if (!pop) return null;
    const cs = getComputedStyle(pop);
    const m = /rgba?\(([^)]+)\)/.exec(cs.backgroundColor);
    const p = m ? m[1].split(',').map((x) => parseFloat(x.trim())) : [];
    const alpha = p.length >= 4 ? p[3] : 1;
    return {
      alpha,
      shadow: !!cs.boxShadow && cs.boxShadow !== 'none',
      border: parseFloat(cs.borderTopWidth) > 0,
      bg: cs.backgroundColor,
    };
  });
  check(
    '① 弹层与底层视觉隔离（不透明卡片 + 阴影/描边）',
    !!popoverIsolation &&
      popoverIsolation.alpha >= 0.99 &&
      (popoverIsolation.shadow || popoverIsolation.border),
    popoverIsolation ? JSON.stringify(popoverIsolation) : '未找到弹层',
  );

  // ---- ① 弹层打开时**底层不得滚动穿透** ----
  const scrollBefore = await page.evaluate(() => {
    const sv = Array.from(document.querySelectorAll('*')).find((el) => {
      const cs = getComputedStyle(el);
      return (
        (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 40
      );
    });
    return { inner: sv ? sv.scrollTop : -1, win: window.scrollY };
  });
  await page.mouse.move(vp.width / 2, vp.height / 2);
  await page.mouse.wheel(0, 600);
  await sleep(700);
  const scrollAfter = await page.evaluate(() => {
    const sv = Array.from(document.querySelectorAll('*')).find((el) => {
      const cs = getComputedStyle(el);
      return (
        (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 40
      );
    });
    return { inner: sv ? sv.scrollTop : -1, win: window.scrollY };
  });
  check(
    '① 弹层打开时底层不滚动穿透',
    scrollBefore.inner === scrollAfter.inner && scrollBefore.win === scrollAfter.win,
    `before=${JSON.stringify(scrollBefore)} after=${JSON.stringify(scrollAfter)}`,
  );

  // ---- ② 离线模型折叠分组 ----
  const offlineToggle = page.locator('[data-testid="playground-offline-models-toggle"]');
  check('② 离线模型折叠分组存在', (await offlineToggle.count()) > 0);
  const toggleText = (await offlineToggle.innerText().catch(() => '')) || '';
  // P28.2：折叠分组文案改成 Gemini 式的「展开 N 个离线模型」
  check('② 折叠分组标题含数量', /展开\s*2\s*个离线模型/.test(toggleText), toggleText.replace(/\n/g, ' '));
  const offlineBefore = await page.locator('[data-testid="playground-model-item-deepseek-r1"]').count();
  check('② 收起时离线模型不在列表里', offlineBefore === 0, `count=${offlineBefore}`);
  const onlineItem = page.locator('[data-testid="playground-model-item-qwen2.5:0.5b"]');
  check('② 在线模型在主列表且可见', (await onlineItem.count()) > 0 && (await onlineItem.isVisible()));
  if (await offlineToggle.count()) {
    await offlineToggle.click();
    await sleep(700);
  }
  const offlineAfter = page.locator('[data-testid="playground-model-item-deepseek-r1"]');
  check(
    '② 展开后可点选离线模型',
    (await offlineAfter.count()) > 0 && (await offlineAfter.isVisible()),
  );

  // 关闭弹层（点遮罩）
  await page.keyboard.press('Escape');
  await sleep(400);
  const stillOpen = await page.locator('[data-testid="playground-model-item-qwen2.5:0.5b"]').isVisible().catch(() => false);
  if (stillOpen) {
    await page.mouse.click(4, 4);
    await sleep(600);
  }

  // ---- ③ 窄屏配置折叠 + 对话区变大 ----
  /**
   * ⚠️ 阶段二十八：Gemini 式输入舱把旧的「窄屏配置折叠条」换成了
   *    「⚙ 采样参数」按钮 + 常驻的一行参数摘要 + **向上弹出**的参数面板。
   *    业务意图不变：窄屏只露一行摘要，展开才见完整控件。
   *    （旧的「本次预计花费」预览条被有意移除 —— 花费统一由回答下方的
   *      **实测收据**呈现，下面的「③ 账单小票」一组仍在断言实付金额。）
   *
   * P28.2：采样参数入口整体搬进了「+」工具菜单 ⇒ 必须先开菜单。
   */
  await ensureToolsMenu(page);
  const paramsToggle = page.locator('[data-testid="playground-params-toggle"]');
  check('③ 窄屏出现采样参数入口', (await paramsToggle.count()) > 0 && (await paramsToggle.isVisible()));
  const paramsPanel = page.locator('[data-testid="playground-params-panel"]');
  check('③ 收起时采样参数面板不可见', !(await paramsPanel.isVisible().catch(() => false)));
  await paramsToggle.click();
  await sleep(600);
  check('③ 展开后采样参数面板可见', await paramsPanel.isVisible().catch(() => false));
  const paramsSummary = page.locator('[data-testid="playground-params-summary"]');
  const summaryText = (await paramsSummary.innerText().catch(() => '')) || '';
  check(
    '③ 摘要含温度 / top_p / max 三项',
    /T=\d/.test(summaryText) && /top_p=\d/.test(summaryText) && /max=\d/.test(summaryText),
    summaryText.replace(/\n/g, ' '),
  );
  const panelBox = await paramsPanel.boundingBox();
  check(
    '③ 参数面板向上弹出且不越出视口',
    !!panelBox && panelBox.y >= 0 && panelBox.y + panelBox.height <= vp.height + 1,
    panelBox ? `y=${Math.round(panelBox.y)} h=${Math.round(panelBox.height)}` : 'n/a',
  );
  await paramsToggle.click();
  await sleep(400);
  // 收起工具菜单，避免它盖住后面的输入区几何断言
  await page.keyboard.press('Escape');
  await sleep(300);

  /**
   * ⚠️ 阶段二十八 P3：空会话首屏**整体居中**（欢迎语 + 输入舱 + 快捷问题），
   *    此时 DOM 里**还没有** `#apx-term`（对话区只在有消息后才挂载）。
   *    所以这里只断言「输入舱完整落在视口内」，对话区高度挪到发消息之后量。
   */
  const emptyComposerBox = await page.locator('#apx-ws-composer').boundingBox();
  check(
    '③ 空会话首屏输入舱完整可见（不用滚动）',
    !!emptyComposerBox &&
      emptyComposerBox.y + emptyComposerBox.height <= vp.height + 1 &&
      emptyComposerBox.y >= 0,
    emptyComposerBox
      ? `y=${Math.round(emptyComposerBox.y)} bottom=${Math.round(emptyComposerBox.y + emptyComposerBox.height)}`
      : 'n/a',
  );

  // ---- ③/④ 发一条消息，产出指标卡与账单小票 ----
  const input = page.locator('#apx-playground-input');
  await input.fill('解释一下 DePIN 的结算规则');
  await sleep(300);
  const inputBox = await input.boundingBox();
  check('③ 输入框可用高度 ≥ 44px', inputBox && inputBox.height >= 44, inputBox ? `${Math.round(inputBox.height)}px` : 'n/a');
  check(
    '③ 输入框是多行控件（允许换行输入）',
    await input.evaluate((el) => el.tagName === 'TEXTAREA' || el.getAttribute('multiline') !== null),
    'n/a',
  );
  await page.locator('[data-testid="playground-send"]').click();
  /**
   * ⚠️ 阶段二十八：实测收据**默认折叠为一行胶囊**，
   *    指标卡与账单明细都在展开后的面板里 ⇒ 先等收据出现、再展开。
   */
  await page.waitForSelector('[data-testid="playground-receipt-bar"]', { timeout: 30000 });
  await sleep(1500);

  /**
   * ⚠️ 阶段二十八：对话区不再有「≤ 55vh」的上限 ——
   *    Gemini 式布局里对话列**吃满剩余高度**（输入舱浮在底部），
   *    上限约束改为「输入舱完整贴底、对话区仍足够高」。
   *    （空会话首屏没有对话区 ⇒ 这里在发出第一条消息之后量。）
   */
  const termBox = await page.locator('#apx-term').boundingBox();
  const scrollBox = await page.locator('#apx-term > *').last().boundingBox().catch(() => null);
  const termH = termBox ? termBox.height : 0;
  const scrollH = scrollBox ? scrollBox.height : 0;
  check(
    '③ 对话区高度充足（≥ 340px）',
    termH >= 340,
    `term=${Math.round(termH)}px, scroll=${Math.round(scrollH)}px, vh=${vp.height}`,
  );
  const composerBox = await page.locator('#apx-ws-composer').boundingBox();
  check(
    '③ 输入舱贴底且完整可见（不用滚动）',
    !!composerBox &&
      composerBox.y + composerBox.height <= vp.height + 1 &&
      composerBox.y >= 0 &&
      vp.height - (composerBox.y + composerBox.height) <= 80,
    composerBox
      ? `y=${Math.round(composerBox.y)} bottom=${Math.round(composerBox.y + composerBox.height)} vh=${vp.height}`
      : 'n/a',
  );

  // ---- ③ 账单小票折叠为一行 ----
  const receiptSummary = page.locator('[data-testid="playground-cost-summary-mobile"]');
  const hasSummary = (await receiptSummary.count()) > 0 && (await receiptSummary.isVisible().catch(() => false));
  check('③ 账单小票折叠为一行摘要', hasSummary);
  if (hasSummary) {
    // 先保证是「收起」态
    if (await page.locator('[data-testid="playground-cost-breakdown"]').isVisible().catch(() => false)) {
      await receiptSummary.click();
      await sleep(500);
    }
    const t = (await receiptSummary.innerText()) || '';
    check('③ 摘要含实付金额', /实付\s*\$/.test(t), t.replace(/\n/g, ' '));
    const receiptVisible = await page
      .locator('[data-testid="playground-cost-breakdown"]')
      .isVisible()
      .catch(() => false);
    check('③ 收起时明细不可见', receiptVisible === false);
    await receiptSummary.click();
    await sleep(500);
    check(
      '③ 展开后明细可见',
      await page.locator('[data-testid="playground-cost-breakdown"]').isVisible().catch(() => false),
    );
  }

  // ---- ④ 三块指标卡零省略号 ----
  await page.waitForSelector('[data-testid="playground-stat-ttft"]', { timeout: 30000 });
  await sleep(1200);
  for (const tid of ['playground-stat-ttft', 'playground-stat-tps', 'playground-stat-tokens']) {
    /**
     * ⚠️ RNW 的 `<Text>` 渲染成 div/span 不固定 —— 这里不猜标签，
     *    直接在页面里找「带自己文字的叶子节点」，逐个量 scrollWidth > clientWidth。
     */
    const truncated = await page.evaluate((tid) => {
      const tile = document.querySelector(`[data-testid="${tid}"]`);
      if (!tile) return ['no-tile'];
      const out = [];
      const walk = (el) => {
        for (const child of Array.from(el.children || [])) {
          const own = Array.from(child.childNodes || [])
            .filter((n) => n.nodeType === 3)
            .map((n) => n.textContent || '')
            .join('')
            .trim();
          if (own) {
            if (child.scrollWidth > child.clientWidth + 1) out.push(own.slice(0, 24));
          } else {
            walk(child);
          }
        }
      };
      walk(tile);
      return out;
    }, tid);
    check(`④ ${tid} 文本零省略号`, truncated.length === 0, truncated.join(' | '));
  }

  // ---- ⑤ 窄屏：模型选择触发框（Gemini 式极简胶囊）版式 ----
  /**
   * ⚠️ 阶段二十八：旧版「窄屏上下两行 / 宽屏左右并排」的双版式被 Gemini 式
   *    内嵌下拉统一了 —— 左侧「推理模型 + 模型名」两行，右侧「标签胶囊 + 箭头」。
   *    业务意图（模型名不能被挤成碎断字、胶囊不遮名字、箭头留在最右）全部保留，
   *    这里按新结构复述为几何断言。
   *
   * P28.2：胶囊进一步瘦成「短模型名 + 箭头」，标签胶囊（版税/节点数）搬进了
   *    模型菜单条目 —— 于是「名称与标签不重叠」自然成立，
   *    改成断言「名称与箭头不重叠 + 箭头贴最右 + 名称零省略号」。
   */
  for (const m of [
    { id: 'apipaw-auto', label: 'APIPaw Smart Router' },
    { id: 'apipaw-moa', label: 'APIPaw MoA' },
  ]) {
    const picked = await selectModel(page, m.id);
    if (!picked) {
      check(`⑤ 选中 ${m.label}`, false, '弹层里没有该模型条目');
      continue;
    }
    const mm = await measureSelector(page);
    if (!mm) {
      check(`⑤ ${m.label} 模型选择器版式可测`, false, '未找到选择器元素');
      continue;
    }
    const name = mm.nameRect;
    const sel = mm.selRect;
    const chevron = mm.chevronRect;
    check(
      `⑤ ${m.label} 模型名不被挤成碎断行（≤ 2 行）`,
      mm.lines <= 2,
      `${mm.lines} 行 / "${mm.text}"`,
    );
    check(
      `⑤ ${m.label} 模型名零省略号`,
      !(await isTruncated(page.locator('#apx-model-selector-value').first())),
      mm.text,
    );
    check(
      `⑤ ${m.label} 模型名宽度充足（吃掉箭头以外的全部空间）`,
      !!chevron && name.width >= sel.width - chevron.width - 30,
      `name=${Math.round(name.width)}px / selector=${Math.round(sel.width)}px / chevron=${chevron ? Math.round(chevron.width) : 'n/a'}px`,
    );
    check(
      `⑤ ${m.label} 模型名与展开箭头不重叠`,
      !chevron || name.right <= chevron.x + 1,
      `name.right=${Math.round(name.right)} chevron.x=${chevron ? Math.round(chevron.x) : 'n/a'}`,
    );
    check(
      `⑤ ${m.label} 下拉箭头留在最右`,
      !!chevron && chevron.right >= sel.right - 28,
      chevron
        ? `chevron right=${Math.round(chevron.right)} sel.right=${Math.round(sel.right)}`
        : '未找到箭头',
    );
  }

  check('无 JS 运行时错误', errors.length === 0, errors.slice(0, 2).join(' | '));

  await context.close();
}

/**
 * 桌面端（1280×800）**零回归**复核：
 * 阶段二十八后窄屏与宽屏共用同一套 Gemini 式内嵌下拉版式，
 * 这里断言宽屏同样是「左名称 + 右胶囊」并排、名称零省略号。
 */
async function runDesktop(browser) {
  const vp = { width: 1280, height: 800 };
  console.log(`\n[Desktop ${vp.width}x${vp.height}]`);
  const { context, page, errors } = await setupPage(browser, vp);

  for (const m of [
    { id: 'apipaw-auto', label: 'APIPaw Smart Router' },
    { id: 'apipaw-moa', label: 'APIPaw MoA' },
  ]) {
    const picked = await selectModel(page, m.id);
    if (!picked) {
      check(`⑤ 桌面 选中 ${m.label}`, false, '弹层里没有该模型条目');
      continue;
    }
    const mm = await measureSelector(page);
    if (!mm) {
      check(`⑤ 桌面 ${m.label} 选择器版式可测`, false, '未找到选择器元素');
      continue;
    }
    const name = mm.nameRect;
    const sel = mm.selRect;
    const chevron = mm.chevronRect;
    check(
      `⑤ 桌面 ${m.label} 仍是「左名称 + 右箭头」并排`,
      !!chevron && chevron.x >= name.right - 4 && chevron.bottom >= name.top,
      `name.right=${Math.round(name.right)} chevron.x=${chevron ? Math.round(chevron.x) : 'n/a'}`,
    );
    check(
      `⑤ 桌面 ${m.label} 模型名零省略号`,
      !(await isTruncated(page.locator('#apx-model-selector-value').first())),
      mm.text,
    );
    check(
      `⑤ 桌面 ${m.label} 箭头贴在触发框最右`,
      !!chevron && chevron.right >= sel.right - 28,
      chevron ? `chevron.right=${Math.round(chevron.right)} sel.right=${Math.round(sel.right)}` : '未找到箭头',
    );
  }
  check('无 JS 运行时错误', errors.length === 0, errors.slice(0, 2).join(' | '));

  await context.close();
}

async function main() {
  if (!fs.existsSync(DIST)) {
    console.error(`[FATAL] 没有 dist 产物（${DIST}）—— 先 npm run build:web`);
    process.exit(2);
  }
  const server = await startStaticServer(DIST);
  const browser = await chromium.launch({ headless: true });
  try {
    for (const vp of VIEWPORTS) {
      await runViewport(browser, vp);
    }
    await runDesktop(browser);
  } finally {
    await browser.close();
    server.close();
  }

  const passed = results.filter((r) => r.pass).length;
  console.log(`\n总计：${passed}/${results.length} 通过`);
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
