/**
 * 阶段二十八 P3 · Gemini 买家端工作台验收（真实 Playwright 浏览器）
 * ============================================================
 *
 * 跑法（Git Bash）：
 *   node e2e/phase28-gemini-workspace.cjs
 *   node e2e/phase28-gemini-workspace.cjs https://pocket.apipaw.com   # 线上只读体检
 *
 * 本地 hermetic：静态站 + 拦截 cloud.apipaw.com 全部请求返回假数据 ——
 * **不碰线上、不写生产**。
 *
 * 覆盖（任务书 P3 验收清单）：
 *   ① 桌面 1440x900 / 1280x800 —— 100vh 双栏、零外层滚动条、输入舱与发送键
 *      无需滚动即可见；默认浅色主题画布为亮白；主题切换即时且刷新后仍在。
 *   ② 侧边栏与多会话 —— 折叠/展开、发送产生历史条目、「发起新对话」产生第二条、
 *      上下文互相独立、刷新后仍在、删除生效。
 *   ③ 组合器交互 —— 模型下拉**向上弹出**且不被视口裁切、可切换模型；
 *      采样参数浮层可开可改；黄金记忆开关可切换。
 *   ④ 懒加载面板 —— 余额与充值码 / 全网节点与分账公示 / API 密钥与接入
 *      均可开可关，无 JS 运行时错误、无 console.error。
 *   ⑤ 移动端 390x844 / 375x812 —— 零横向溢出、侧栏默认收起、汉堡抽屉可开可关、
 *      输入舱与发送键完全可用、关键元素零碰撞。
 *   ⑥ 双站与懒加载 —— 业主视角可切换，`CreatorListingEntryCard` 与 `RoyaltyCard`
 *      均能渲染；输出 entry bundle 与各异步 chunk 的**精确 gzip 字节数**（< 340 KB）。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const DIST = process.env.APIPAW_DIST || path.join(__dirname, '..', 'dist');
const REPORT = path.join(__dirname, 'phase28-report.json');
const SHOT_DIR = path.join(__dirname, 'shots');
const EXTERNAL_URL = process.argv[2] || '';

/** CI 硬门：任一 .gz 不得大于此值 */
const GZIP_LIMIT_BYTES = 340 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------------------------------------------ *
 * 断言收集
 * ------------------------------------------------------------------ */
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail: String(detail) });
  console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ' | ' + detail : ''}`);
  return !!ok;
}
function section(title) {
  console.log(`\n== ${title} ==`);
}

/* ------------------------------------------------------------------ *
 * 静态服务器
 * ------------------------------------------------------------------ */
function startStaticServer() {
  const root = path.resolve(DIST);
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent(req.url.split('?')[0]);
      let file = path.join(root, urlPath);
      if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        file = path.join(root, 'index.html');
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

/* ------------------------------------------------------------------ *
 * 假数据
 * ------------------------------------------------------------------ */
const NODE_ID = 'apipaw-cloud-node-01-long-identifier';

/** 模型目录：两个虚拟条目 + 一个创作者模型（15% 版税）+ 一个基础模型 */
const MODELS = [
  {
    id: 'apipaw-auto',
    object: 'model',
    display_name: 'APIPaw 智能路由',
    description: '按实时在线节点动态选路',
    tier: 'AUTO',
    tier_label: '智能路由',
    context_window: 32768,
    reasoning: false,
    is_virtual: true,
    pricing: {
      prompt_per_1k_usd: 0.01,
      completion_per_1k_usd: 0.02,
      prompt_per_1k_cgas: 1,
      completion_per_1k_cgas: 2,
      usd_to_cgas: 100,
    },
  },
  {
    id: 'apipaw-moa',
    object: 'model',
    display_name: 'APIPaw MoA 协同',
    description: '多节点协同深度思考',
    tier: 'MOA',
    tier_label: 'MoA',
    context_window: 32768,
    reasoning: true,
    is_virtual: true,
    moa: true,
    pricing: {
      prompt_per_1k_usd: 0.02,
      completion_per_1k_usd: 0.04,
      prompt_per_1k_cgas: 2,
      completion_per_1k_cgas: 4,
      usd_to_cgas: 100,
    },
  },
  {
    id: 'qwen2.5:0.5b',
    object: 'model',
    display_name: 'Qwen2.5 0.5B',
    description: '轻量本地模型',
    tier: 'CREATOR',
    tier_label: '社区创作者',
    context_window: 4096,
    reasoning: false,
    scenario: 'B',
    royalty_rate: 0.15,
    is_creator_listed: true,
    hosting_policy: 'creator_only',
    listing_status: 'active',
    pricing: {
      prompt_per_1k_usd: 0.001,
      completion_per_1k_usd: 0.002,
      prompt_per_1k_cgas: 0.1,
      completion_per_1k_cgas: 0.2,
      usd_to_cgas: 100,
    },
  },
  {
    id: 'deepseek-ai/DeepSeek-V3',
    object: 'model',
    display_name: 'DeepSeek-V3',
    description: '开源基础模型',
    tier: 'BASE',
    tier_label: '开源基础',
    context_window: 65536,
    reasoning: true,
    scenario: 'A',
    listing_status: 'active',
    pricing: {
      prompt_per_1k_usd: 0.002,
      completion_per_1k_usd: 0.006,
      prompt_per_1k_cgas: 0.2,
      completion_per_1k_cgas: 0.6,
      usd_to_cgas: 100,
    },
  },
  {
    id: 'delisted-model-x',
    object: 'model',
    display_name: '已下架模型',
    description: '不该出现在目录里',
    tier: 'BASE',
    tier_label: '开源基础',
    context_window: 4096,
    reasoning: false,
    listing_status: 'delisted',
    pricing: {
      prompt_per_1k_usd: 0.001,
      completion_per_1k_usd: 0.001,
      prompt_per_1k_cgas: 0.1,
      completion_per_1k_cgas: 0.1,
      usd_to_cgas: 100,
    },
  },
];

/** 假 SSE 正文（真实节点回执）*/
const SSE_BODY = [
  'data: {"choices":[{"delta":{"content":"你好，"}}]}',
  '',
  'data: {"choices":[{"delta":{"content":"我是 APIPaw 去中心化算力节点。"}}]}',
  '',
  'data: {"usage":{"prompt_tokens":18,"completion_tokens":24,"total_tokens":42,' +
    '"cost_usd":0.0067,"cgas":0.67,"base_compute_usd":0.0058,"node_earn_usd":0.0026,' +
    '"creator_royalty_usd":0.0009,"platform_fee_usd":0.0009,"answer_source":"node",' +
    '"perf_source":"node","ttft_ms":253,"throughput_tps":127.6,"usage_source":"node",' +
    '"node_tier":"C1","model_capability_class":"C1","waived":false}}',
  '',
  'data: [DONE]',
  '',
  '',
].join('\n');

function mockJson(pathname, method) {
  const json = (obj, status = 200) => ({ status, obj });
  switch (`${method} ${pathname}`) {
    case 'GET /api/v1/user/usage':
      return json({
        api_key: 'paw_phase28_key',
        balance_usd: 88.5,
        daily_limit_usd: 20,
        spent_today_usd: 1.25,
        usd_to_cgas: 100,
      });
    case 'GET /api/v1/network/health':
      return json({
        online_nodes: 12,
        dispatchable_nodes: 9,
        servable_models: 4,
        total_nodes: 15,
        status: 'healthy',
      });
    case 'GET /v1/models':
      return json({ object: 'list', data: MODELS });
    case 'GET /api/v1/network/recommended-models':
      return json({
        models: [
          { model_id: 'apipaw-auto', online_nodes: 12, recommended: true },
          { model_id: 'apipaw-moa', online_nodes: 6, recommended: true },
          { model_id: 'qwen2.5:0.5b', online_nodes: 4, recommended: true },
          { model_id: 'deepseek-ai/DeepSeek-V3', online_nodes: 2, recommended: true },
        ],
      });
    case 'GET /api/v1/creator/identity':
      return json({
        creator_id: 'phase28-creator',
        creator_name: '阶段二十八创作者',
        author_wallet: '0x1111111111111111111111111111111111111111',
        royalty_rate: 0.15,
      });
    case 'GET /api/v1/owner/dashboard':
      return json({
        active_nodes_online: 12,
        registered_nodes_total: 15,
        nodes: [
          {
            node_id: NODE_ID,
            is_paused: false,
            total_tokens_processed: 12345678,
            total_earnings_paw: 12.3456,
            model: 'deepseek-ai/DeepSeek-V3',
          },
        ],
      });
    case 'GET /api/v1/owner/revenue':
      return json({
        nodes_total: 2,
        total_earnings_paw: 88.8888,
        total_tokens_processed: 987654321,
        nodes: [
          {
            node_id: NODE_ID,
            total_tokens_processed: 987654321,
            total_earnings_paw: 88.8888,
            is_paused: false,
          },
        ],
      });
    case 'GET /api/v1/owner/earnings/summary':
      return json({
        node_earn_usd: 25.5,
        creator_royalty_usd: 4.25,
        platform_fee_usd: 4.25,
        total_usd: 34,
        total_cgas: 3400,
      });
    case 'GET /api/v1/settlement/feed':
    case 'GET /api/v1/network/recent-settlements':
      return json({
        status: 'ok',
        count: 3,
        limit: 20,
        note: '',
        items: [],
        settlements: [
          {
            request_id: 'abcd1234',
            model_id: 'qwen2.5:0.5b',
            node_id: NODE_ID,
            model_tier: 'CREATOR',
            prompt_tokens: 18,
            completion_tokens: 24,
            ttft_ms: 253,
            throughput_tps: 127.6,
            gross_usd: 0.0067,
            node_share_usd: 0.0026,
            creator_share_usd: 0.0009,
            platform_fee_usd: 0.0009,
            royalty_rate: 0.15,
            usage_source: 'node',
            settled_at: Math.floor(Date.now() / 1000),
          },
        ],
      });
    case 'GET /api/v1/user/analytics':
      return json({
        window_hours: 24,
        generated_at: Date.now(),
        hours: Array.from({ length: 24 }, (_, i) => ({
          index: i,
          start_ts: Date.now() - (24 - i) * 3600_000,
          label: `${String(i).padStart(2, '0')}:00`,
          prompt_tokens: 1000 + i * 10,
          completion_tokens: 500 + i * 5,
          cost_usd: 0.01 + i * 0.001,
          requests: 3 + i,
        })),
        tiers: [],
        models: [],
        settlement: {
          node_earn_usd: 0.25,
          creator_royalty_usd: 0.04,
          platform_fee_usd: 0.04,
          total_usd: 0.33,
          total_cgas: 33,
        },
        totals: {
          prompt_tokens: 2000,
          completion_tokens: 1000,
          total_tokens: 3000,
          cost_usd: 0.33,
          cgas: 33,
          requests: 6,
        },
      });
    case 'GET /api/v1/creator/royalty':
      return json({
        creator_id: 'phase28-creator',
        creator_name: '阶段二十八创作者',
        author_wallet: '0x1111111111111111111111111111111111111111',
        royalty_rate: 0.15,
        window_hours: 24,
        models: [],
        totals: {
          calls: 12,
          prompt_tokens: 1000,
          completion_tokens: 500,
          total_tokens: 1500,
          royalty_usd: 1.25,
          royalty_paw: 2.5,
        },
        available_usd: 12.5,
        available_paw: 3.5,
        withdrawn_usd: 1.25,
        withdrawn_paw: 0.5,
        hours: [],
        withdrawals: [],
      });
    case 'GET /api/v1/creator/models':
      return json({
        object: 'list',
        data: [
          {
            id: 'qwen2.5:0.5b',
            display_name: 'Qwen2.5 0.5B',
            description: '轻量本地模型',
            tier: 'CREATOR',
            tier_label: '社区创作者',
            context_window: 4096,
            reasoning: false,
            scenario: 'B',
            royalty_rate: 0.15,
            is_creator_listed: true,
            hosting_policy: 'creator_only',
            listing_status: 'active',
            pricing: {
              prompt_per_1k_usd: 0.001,
              completion_per_1k_usd: 0.002,
              prompt_per_1k_cgas: 0.1,
              completion_per_1k_cgas: 0.2,
              usd_to_cgas: 100,
            },
          },
        ],
      });
    case 'GET /api/v1/creator/topology':
    case 'GET /api/v1/creator/topology/':
      return json({ object: 'list', data: [] });
    case 'GET /api/v1/creator/earnings':
      return json({ rows: [], total_usd: 0, wallet: '0x1111111111111111111111111111111111111111' });
    case 'GET /api/v1/network/leaderboard':
      return json({
        rows: Array.from({ length: 5 }, (_, i) => ({
          rank: i + 1,
          node_id: NODE_ID,
          tokens: 987654321,
          earnings_paw: 88.8888,
        })),
      });
    case 'GET /api/v1/node/consensus':
      return json({ quorum: 0, accepted: 0, rejected: 0, pending: 0, receipts: [] });
    case 'GET /api/v1/ledger/state-root':
      return json({ state_root: '0x' + 'a'.repeat(64), anchor_status: 'anchored' });
    case 'GET /api/v1/pricing/default':
      return json({
        prompt_price_per_1k: 0.01,
        completion_price_per_1k: 0.02,
        min_price_per_1k: 0.001,
        max_price_per_1k: 0.1,
      });
    case 'GET /api/v1/creator/models/pricing/requests':
    case 'GET /api/v1/owner/pricing/requests':
    case 'GET /api/v1/creator/royalty/requests':
    case 'GET /api/v1/owner/royalty/requests':
      return json({ requests: [] });
    case 'GET /api/v1/earnings/summary':
      return json({ status: 'ok', node: null, creator: null, note: '', limit: 20 });
    default:
      return json({
        detail: 'mocked',
        rows: [],
        items: [],
        data: [],
        nodes: [],
        hours: [],
        tiers: [],
        models: [],
        tasks: [],
        proposals: [],
        receipts: [],
        settlements: [],
        requests: [],
        entries: [],
        records: [],
        withdrawals: [],
        manifests: [],
        invoices: [],
        deposits: [],
        totals: {
          calls: 0,
          prompt_tokens: 0,
          completion_tokens: 0,
          total_tokens: 0,
          cost_usd: 0,
          cgas: 0,
          requests: 0,
          royalty_usd: 0,
          royalty_paw: 0,
        },
      });
  }
}

/* ------------------------------------------------------------------ *
 * 页面内测量
 * ------------------------------------------------------------------ */
const measure = () => {
  const doc = document.scrollingElement || document.documentElement;
  const el = (sel) => document.querySelector(sel);
  const rect = (sel) => {
    const node = el(sel);
    if (!node) return null;
    const r = node.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
  };
  const canvas = el('#apx-root') || document.body;
  const cs = getComputedStyle(canvas);
  return {
    vw: window.innerWidth,
    vh: window.innerHeight,
    docScrollHeight: doc.scrollHeight,
    docClientHeight: doc.clientHeight,
    docScrollWidth: doc.scrollWidth,
    docClientWidth: doc.clientWidth,
    theme: document.documentElement.getAttribute('data-theme'),
    canvasBg: cs.backgroundColor,
    shell: rect('#apx-ws'),
    sidebar: rect('#apx-ws-sidebar'),
    main: rect('#apx-ws-main'),
    topbar: rect('#apx-ws-topbar'),
    composer: rect('#apx-ws-composer'),
    input: rect('#apx-playground-input'),
    send: rect('[data-testid="playground-send"]'),
  };
};

/**
 * 关键元素两两碰撞检测。
 *
 * ⚠️ 这段函数会被**序列化后送进浏览器上下文**执行，
 *    因此必须完全自包含（不能引用 Node 侧的闭包变量）。
 */
function collisionScan(selectors) {
  const nodes = selectors
    .map((s) => document.querySelector(s))
    .filter((n) => {
      if (!n) return false;
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
      const r = n.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
  const hits = [];
  for (let i = 0; i < nodes.length; i += 1) {
    for (let j = i + 1; j < nodes.length; j += 1) {
      const a = nodes[i].getBoundingClientRect();
      const b = nodes[j].getBoundingClientRect();
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w > 1 && h > 1) {
        hits.push({ a: selectors[i], b: selectors[j], area: Math.round(w * h) });
      }
    }
  }
  return hits;
}

/* ------------------------------------------------------------------ *
 * 交互工具
 * ------------------------------------------------------------------ */
async function safeClick(locator, timeout = 8000) {
  try {
    await locator.click({ timeout });
    return true;
  } catch (e) {
    try {
      await locator.click({ timeout: 3000, force: true });
      return true;
    } catch (e2) {
      console.log(`    [warn] 点击失败: ${String(e2.message).split('\n').slice(0, 14).join(' | ')}`);
      return false;
    }
  }
}

/**
 * 幂等地打开「+」工具菜单（P28.2）。
 *
 * ⚠️ 直接点 `playground-tools-toggle` 是**开关**语义 —— 菜单已开着再点一次会把它收起。
 *    菜单里塞着采样参数 / 黄金记忆 / 导出三件事，收起就找不到它们了。
 */
async function ensureToolsMenu(page) {
  const pop = page.locator('[data-testid="playground-tools-popover"]');
  if ((await pop.count()) === 0) {
    await safeClick(page.locator('[data-testid="playground-tools-toggle"]'));
  }
  // ⚠️ 必须等布局稳定 —— 浮层刚展开/收起时高度还在变，
  //    此时点里面的行会被 Playwright 判为「元素不稳定」而一直重试到超时。
  await sleep(800);
  return (await pop.count()) > 0;
}

async function newPage(context) {
  const page = await context.newPage();
  page.__errors = [];
  page.__consoleErrors = [];
  page.on('pageerror', (e) => page.__errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') page.__consoleErrors.push(m.text());
  });
  await page.route('**://cloud.apipaw.com/**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (req.method() === 'POST' && u.pathname === '/v1/chat/completions') {
      // 阶段二十八补丁 P28.1 · 假网关**回显**请求里的黄金记忆开关：
      //   关（golden_boost 非 true）⇒ 注入 0 条；开 ⇒ 注入 2 条。
      // ⚠️ 旧假响应恒回 2 ⇒ 前端永远亮着"已注入 N 条"徽标，
      //    根本测不出"关闭态不许渲染徽标"这条契约。
      let chatBody = {};
      try {
        chatBody = JSON.parse(req.postData() || '{}');
      } catch (e) {
        chatBody = {};
      }
      page.__lastChatBody = chatBody;
      const goldenCount = chatBody.golden_boost === true ? 2 : 0;
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream; charset=utf-8',
        headers: {
          'X-APIPaw-Dispatch': 'node',
          'X-Request-ID': 'phase28-req-0001',
          'X-APIPaw-Golden-Boost-Count': String(goldenCount),
          // ⚠️ 线上网关（apipaw-cloud/server.py 的 CORSMiddleware）会 expose 这批头，
          //    浏览器跨域才读得到 X-APIPaw-Dispatch / X-Request-ID。
          //    假响应必须复刻这一行为，否则前端会刷一串
          //    「Refused to get unsafe header」的 console.error。
          'Access-Control-Expose-Headers':
            'X-APIPaw-Dispatch, X-Request-ID, X-APIPaw-Resolved-Model, X-APIPaw-MoA-Mode, X-APIPaw-Golden-Boost-Count',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-cache',
        },
        body: SSE_BODY,
      });
      return;
    }
    const { status, obj } = mockJson(u.pathname, req.method());
    await route.fulfill({
      status,
      contentType: 'application/json; charset=utf-8',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify(obj),
    });
  });
  return page;
}

async function bootstrap(page, base) {
  await page.goto(base, { waitUntil: 'commit', timeout: 90000 });
  await page.waitForSelector('#apx-ws', { timeout: 90000 });
  await page.waitForSelector('#apx-playground-input', { timeout: 90000 });
  await sleep(1500);
}

/* ------------------------------------------------------------------ *
 * 桌面验收
 * ------------------------------------------------------------------ */
async function desktopSuite(browser, base, vp) {
  section(`桌面 ${vp.width}x${vp.height}`);
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    locale: 'zh-CN',
  });
  await context.addInitScript(() => {
    try {
      localStorage.setItem('apipaw.api_key', 'paw_phase28_key');
      // ⚠️ 只在**首次**装载时清空主题与会话历史 ——
      //    addInitScript 每次导航都会跑，若无条件清空，
      //    「刷新后主题/会话仍在」这两条断言就永远测不到真东西。
      if (!sessionStorage.getItem('__p28_cleaned')) {
        sessionStorage.setItem('__p28_cleaned', '1');
        localStorage.removeItem('apipaw_theme');
        localStorage.removeItem('apipaw_chat_sessions_v1');
      }
    } catch (e) {}
  });
  const page = await newPage(context);
  await bootstrap(page, base);

  // ---- ① 布局：100vh 双栏 + 零外层滚动条 ----
  let m = await page.evaluate(measure);
  check(
    '工作台外壳占满视口高度（100vh）',
    m.shell && Math.abs(m.shell.height - m.vh) <= 2,
    `shell.height=${m.shell ? Math.round(m.shell.height) : 'n/a'} vh=${m.vh}`,
  );
  check(
    '外层无纵向滚动条（scrollHeight <= clientHeight）',
    m.docScrollHeight <= m.docClientHeight + 1,
    `scrollHeight=${m.docScrollHeight} clientHeight=${m.docClientHeight}`,
  );
  check(
    '桌面为双栏（左栏 264px + 右主区 flex:1）',
    !!m.sidebar && Math.round(m.sidebar.width) === 264 && !!m.main && m.main.left >= 263,
    `sidebar.width=${m.sidebar ? Math.round(m.sidebar.width) : 'n/a'} main.left=${m.main ? Math.round(m.main.left) : 'n/a'}`,
  );
  check(
    '输入舱与发送键无需滚动即可见',
    !!m.input && !!m.send && m.input.bottom <= m.vh + 1 && m.send.bottom <= m.vh + 1 && m.send.top >= 0,
    `input.bottom=${m.input ? Math.round(m.input.bottom) : 'n/a'} send.bottom=${m.send ? Math.round(m.send.bottom) : 'n/a'} vh=${m.vh}`,
  );

  // ---- ② 默认浅色主题 ----
  check('默认主题为浅色（data-theme=light）', m.theme === 'light', `data-theme=${m.theme}`);
  check(
    '浅色画布为亮白（rgb(255,255,255)）',
    /rgb\(255,\s*255,\s*255\)/.test(m.canvasBg || ''),
    `canvasBg=${m.canvasBg}`,
  );

  // ---- ③ 主题切换即时 + 刷新后仍在 ----
  // P28.3：主题开关收进侧栏底部的「⚙」浮层菜单 ⇒ 先开菜单再点开关
  const openSettingsMenu = async () => {
    const st = page.locator('[data-testid="ws-settings-toggle"]');
    const n = await st.count();
    for (let i = 0; i < n; i++) {
      const el = st.nth(i);
      if (await el.isVisible().catch(() => false)) {
        await el.click();
        await sleep(500);
        return true;
      }
    }
    return false;
  };
  check('侧栏底部「⚙」设置菜单入口存在', await openSettingsMenu());
  await safeClick(page.locator('[data-testid="ws-theme-toggle"]'));
  await sleep(400);
  m = await page.evaluate(measure);
  check('点击主题开关后立即切到深色', m.theme === 'dark', `data-theme=${m.theme}`);
  check(
    '深色画布为 #131314（rgb(19,19,20)）',
    /rgb\(19,\s*19,\s*20\)/.test(m.canvasBg || ''),
    `canvasBg=${m.canvasBg}`,
  );
  await page.reload({ waitUntil: 'commit' });
  await page.waitForSelector('#apx-ws', { timeout: 90000 });
  await sleep(1200);
  m = await page.evaluate(measure);
  check('刷新后仍为深色（localStorage 持久化）', m.theme === 'dark', `data-theme=${m.theme}`);
  await openSettingsMenu();
  await safeClick(page.locator('[data-testid="ws-theme-toggle"]'));
  await sleep(400);
  m = await page.evaluate(measure);
  check('再次点击切回浅色', m.theme === 'light', `data-theme=${m.theme}`);

  // ---- ④ 侧边栏折叠 / 展开 ----
  const wideBefore = (await page.evaluate(measure)).sidebar.width;
  await safeClick(page.locator('[data-testid="ws-collapse-toggle"]'));
  await sleep(500);
  const wideAfter = (await page.evaluate(measure)).sidebar.width;
  check(
    '侧边栏可折叠（264px → 窄栏）',
    Math.round(wideBefore) === 264 && wideAfter < 200,
    `before=${Math.round(wideBefore)} after=${Math.round(wideAfter)}`,
  );
  check(
    '折叠后顶栏出现「展开侧栏」按钮',
    (await page.locator('[data-testid="ws-sidebar-expand"]').count()) === 1,
  );
  await safeClick(page.locator('[data-testid="ws-sidebar-expand"]'));
  await sleep(500);
  const wideRestored = (await page.evaluate(measure)).sidebar.width;
  check('侧边栏可展开回 264px', Math.round(wideRestored) === 264, `restored=${Math.round(wideRestored)}`);

  // ---- ⑤ 多会话 ----
  const countSessions = async () => {
    const ids = await page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-testid^="ws-session-"]'))
        .map((n) => n.getAttribute('data-testid') || '')
        .filter((t) => t && !t.startsWith('ws-session-delete-')),
    );
    return ids.length;
  };

  const before = await countSessions();
  check('初始有且仅有一条会话', before === 1, `count=${before}`);

  // 发送一条消息 → 应产生带标题的历史条目
  await page.fill('#apx-playground-input', '阶段二十八验收：请用一句话介绍 APIPaw');
  await sleep(200);
  await safeClick(page.locator('[data-testid="playground-send"]'));
  await sleep(2500);

  const afterSend = await countSessions();
  check('发送后仍是一条会话（复用当前会话）', afterSend === 1, `count=${afterSend}`);
  const title = await page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll('[data-testid^="ws-session-"]'));
    const item = nodes.find((n) => !(n.getAttribute('data-testid') || '').startsWith('ws-session-delete-'));
    return item ? (item.textContent || '').trim() : '';
  });
  check(
    '会话标题由首条提问自动生成',
    title.includes('阶段二十八验收'),
    `title=${JSON.stringify(title)}`,
  );
  check(
    'AI 回答与实测回执已渲染',
    (await page.locator('[data-testid="playground-receipt-bar"]').count()) >= 1,
  );

  // 「发起新对话」→ 第二条会话
  await safeClick(page.locator('[data-testid="ws-new-chat"]'));
  await sleep(700);
  const afterNew = await countSessions();
  check('「发起新对话」创建第二条会话', afterNew === 2, `count=${afterNew}`);
  const emptyStream = await page.evaluate(() => {
    const stream = document.querySelector('[data-testid="playground-stream"]');
    return stream ? (stream.textContent || '').trim() : 'MISSING';
  });
  check(
    '新会话上下文独立（消息区为空）',
    !emptyStream.includes('我是 APIPaw 去中心化算力节点'),
    `stream=${JSON.stringify(emptyStream.slice(0, 40))}`,
  );

  // 切回旧会话 → 上下文回来
  const sessionIds = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid^="ws-session-"]'))
      .map((n) => n.getAttribute('data-testid') || '')
      .filter((t) => t && t.startsWith('ws-session-') && !t.startsWith('ws-session-delete-')),
  );
  const oldId = sessionIds[sessionIds.length - 1];
  await safeClick(page.locator(`[data-testid="${oldId}"]`));
  await sleep(800);
  const restored = await page.evaluate(() => {
    const stream = document.querySelector('[data-testid="playground-stream"]');
    return stream ? (stream.textContent || '') : '';
  });
  check(
    '切回旧会话上下文恢复',
    restored.includes('我是 APIPaw 去中心化算力节点'),
    `restored=${restored.includes('我是 APIPaw 去中心化算力节点')}`,
  );

  // 刷新后仍在
  await page.reload({ waitUntil: 'commit' });
  await page.waitForSelector('#apx-ws', { timeout: 90000 });
  await sleep(1800);
  const afterReload = await countSessions();
  check('刷新后多条会话仍在（localStorage 持久化）', afterReload === 2, `count=${afterReload}`);

  // 删除一条（注意：sessionIds 里已带 `ws-session-` 前缀，删除键要拼原始 id）
  const delId = sessionIds[0].replace(/^ws-session-/, '');
  await safeClick(page.locator(`[data-testid="ws-session-delete-${delId}"]`));
  await sleep(700);
  const afterDelete = await countSessions();
  check('删除会话生效', afterDelete === 1, `count=${afterDelete}`);

  // ---- ⑥ 组合器：模型下拉向上弹出 ----
  await safeClick(page.locator('[data-testid="playground-model-selector"]'));
  await sleep(700);
  const popover = page.locator('[data-testid="playground-model-popover"]');
  const popoverCount = await popover.count();
  check('模型下拉可打开', popoverCount === 1, `count=${popoverCount}`);
  if (popoverCount === 1) {
    const box = await popover.boundingBox();
    const composer = await page.locator('#apx-ws-composer').boundingBox();
    check(
      '模型下拉**向上**弹出（位于组合器上方）',
      !!box && !!composer && box.y + box.height <= composer.y + 4,
      `popover.bottom=${box ? Math.round(box.y + box.height) : 'n/a'} composer.top=${composer ? Math.round(composer.y) : 'n/a'}`,
    );
    check(
      '模型下拉未被视口裁切',
      !!box && box.y >= -1 && box.x >= -1 && box.x + box.width <= m.vw + 1,
      `box=${box ? JSON.stringify({ y: Math.round(box.y), x: Math.round(box.x), w: Math.round(box.width) }) : 'n/a'} vw=${m.vw}`,
    );
    const modelItem = page.locator('[data-testid="playground-model-item-qwen2.5:0.5b"]');
    check('模型列表含创作者模型（15% 版税）', (await modelItem.count()) === 1);
    const delisted = page.locator('[data-testid="playground-model-item-delisted-model-x"]');
    check('已下架模型不渲染', (await delisted.count()) === 0);
    if ((await modelItem.count()) === 1) {
      await safeClick(modelItem);
      await sleep(600);
      const selected = await page.evaluate(() => {
        const n = document.querySelector('#apx-model-selector-value');
        return n ? (n.textContent || '').trim() : '';
      });
      check(
        '可切换模型（选择器显示新模型）',
        selected.includes('Qwen2.5'),
        `selected=${JSON.stringify(selected)}`,
      );
    }
  }

  // ---- ⑦ 采样参数浮层 ----
  // P28.2：采样参数收进「+」工具菜单 ⇒ 先开菜单
  await ensureToolsMenu(page);
  await safeClick(page.locator('[data-testid="playground-params-toggle"]'));
  await sleep(600);
  const paramsPanel = page.locator('[data-testid="playground-params-panel"]');
  check('采样参数浮层可打开', (await paramsPanel.count()) === 1);
  if ((await paramsPanel.count()) === 1) {
    const box = await paramsPanel.boundingBox();
    const composer = await page.locator('#apx-ws-composer').boundingBox();
    check(
      '采样参数浮层向上弹出且不被视口裁切',
      !!box && !!composer && box.y + box.height <= composer.y + 4 && box.y >= -1,
      `panel.bottom=${box ? Math.round(box.y + box.height) : 'n/a'} composer.top=${composer ? Math.round(composer.y) : 'n/a'}`,
    );
    const summaryText = () =>
      page.evaluate(() => {
        const n = document.querySelector('[data-testid="playground-params-summary"]');
        return n ? (n.textContent || '').trim() : '';
      });

    // 采样滑块是 PanResponder 自绘控件（**不是** <input>）⇒ 必须用指针拖拽
    const summaryBefore = await summaryText();
    const track = page.locator('[data-testid="pg-temp-track"]');
    if ((await track.count()) === 1) {
      const box = await track.boundingBox();
      if (box) {
        const y = box.y + box.height / 2;
        await page.mouse.move(box.x + 12, y);
        await page.mouse.down();
        await page.mouse.move(box.x + 12 + 60, y, { steps: 8 });
        await page.mouse.up();
        await sleep(600);
      }
    }
    const summaryAfter = await summaryText();
    check(
      '拖动采样滑块后参数摘要随之更新',
      summaryAfter !== summaryBefore && /T=/.test(summaryAfter),
      `before=${JSON.stringify(summaryBefore)} after=${JSON.stringify(summaryAfter)}`,
    );

    // 系统提示词输入 ⇒ 摘要出现 system（证明改动真的生效）
    const sysInput = page.locator('[data-testid="pg-system-input"]');
    if ((await sysInput.count()) === 1) {
      await sysInput.fill('你是一个严谨的分布式系统导师');
      await sleep(500);
      const summarySys = await summaryText();
      check(
        '系统提示词改动即时反映到参数摘要',
        /system/.test(summarySys),
        `summary=${JSON.stringify(summarySys)}`,
      );
    }
    await safeClick(page.locator('[data-testid="playground-params-toggle"]'));
    await sleep(400);
  }

  // ---- ⑧ 黄金记忆开关（阶段二十八补丁 P28.1 · **默认关闭 / opt-in**）----
  // P28.2：开关收进「+」工具菜单 ⇒ 先开菜单
  await ensureToolsMenu(page);
  const goldenState = page.locator('[data-testid="playground-golden-boost-state"]');
  const goldenToggle = page.locator('[data-testid="playground-golden-boost-toggle"]');
  const goldenBadge = page.locator('[data-testid="playground-golden-boost-badge"]');
  const composerInput = page.locator('#apx-playground-input');
  const sendBtn = page.locator('[data-testid="playground-send"]');

  // P28.2：状态改读 `data-on`（Unicode「✓」已换成 SVG 图标）
  const goldenOn = async () =>
    ((await goldenState.first().getAttribute('data-on').catch(() => '')) || '').trim();

  const g0 = await goldenOn();
  check(
    '黄金记忆默认**关闭**（data-on≠1）',
    g0 !== '1',
    `data-on=${JSON.stringify(g0)}`,
  );

  // 关闭态发一条消息 ⇒ 请求必须**显式**带 golden_boost:false
  await composerInput.click();
  await composerInput.fill('阶段二十八补丁 P28.1 默认关闭断言');
  await sleep(200);
  await safeClick(sendBtn);
  await sleep(2500);
  const body0 = page.__lastChatBody || {};
  check(
    '关闭态请求显式携带 golden_boost=false',
    body0.golden_boost === false,
    `body.golden_boost=${JSON.stringify(body0.golden_boost)}`,
  );
  check(
    '关闭态（后端注入 0 条）不渲染「已注入 N 条黄金记忆」徽标',
    (await goldenBadge.count()) === 0,
    `badge=${await goldenBadge.count()}`,
  );

  // 打开 ⇒ data-on=1 ⇒ 再发一条 ⇒ 请求带 true ⇒ 徽标才出现
  // ⚠️ 发消息会收起「+」工具菜单（openPopover 复位）⇒ 开关随之被卸载，
  //    必须重新打开菜单才点得到它。
  await ensureToolsMenu(page);
  await safeClick(goldenToggle);
  await sleep(400);
  const g1 = await goldenOn();
  check('点击后黄金记忆开启（data-on=1）', g1 === '1', `data-on=${JSON.stringify(g1)}`);

  await composerInput.click();
  await composerInput.fill('阶段二十八补丁 P28.1 开启断言');
  await sleep(200);
  await safeClick(sendBtn);
  await sleep(2500);
  const body1 = page.__lastChatBody || {};
  check(
    '开启态请求显式携带 golden_boost=true',
    body1.golden_boost === true,
    `body.golden_boost=${JSON.stringify(body1.golden_boost)}`,
  );
  check(
    '开启态（后端注入 2 条）渲染「已注入 N 条黄金记忆」徽标',
    (await goldenBadge.count()) > 0,
    `badge=${await goldenBadge.count()}`,
  );

  // 刷新后仍是开启 ⇒ 用户的**显式选择**被持久化
  await page.reload({ waitUntil: 'commit', timeout: 60000 });
  await page.waitForSelector('#apx-playground-input', { timeout: 60000 });
  await sleep(1500);
  // 刷新后菜单默认收起 ⇒ 重新打开才读得到开关状态
  await ensureToolsMenu(page);
  const g2 = await goldenOn();
  check(
    '刷新后黄金记忆仍是开启（用户显式选择被持久化）',
    g2 === '1',
    `data-on=${JSON.stringify(g2)}`,
  );

  // ---- ⑧b 旧版存储键一律作废（升级后所有人刷新即默认关闭）----
  if (vp.width === 1440) {
    const legacyCtx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      locale: 'zh-CN',
    });
    await legacyCtx.addInitScript(() => {
      try {
        localStorage.setItem('apipaw.api_key', 'paw_phase28_key');
        // 旧版键（无版本后缀）写着"开" ⇒ 升级后必须被忽略并清掉
        localStorage.setItem('apipaw_golden_boost', 'true');
      } catch (e) {}
    });
    const legacyPage = await newPage(legacyCtx);
    await bootstrap(legacyPage, base);
    // P28.2：开关在「+」工具菜单里 ⇒ 先开菜单再读状态
    await ensureToolsMenu(legacyPage);
    const legacyState = (
      (await legacyPage
        .locator('[data-testid="playground-golden-boost-state"]')
        .first()
        .getAttribute('data-on')) || ''
    ).trim();
    check(
      '旧版存储键（apipaw_golden_boost=true）被作废 ⇒ 仍是默认关闭',
      legacyState !== '1',
      `data-on=${JSON.stringify(legacyState)}`,
    );
    const legacyValue = await legacyPage.evaluate(() =>
      localStorage.getItem('apipaw_golden_boost'),
    );
    check('旧版存储键已被清除', legacyValue === null, `value=${JSON.stringify(legacyValue)}`);
    await legacyCtx.close();
  }

  // ---- ⑨ 懒加载面板 ----
  const panels = [
    ['ws-nav-balance', 'ws-balance-modal', 'ws-balance-close', '余额与充值码'],
    ['ws-nav-network', 'ws-network-drawer', 'ws-network-close', '全网节点与分账公示'],
    ['ws-nav-apikey', 'ws-apikey-modal', 'ws-apikey-close', 'API 密钥与接入'],
    ['ws-nav-models', 'ws-model-market', 'ws-model-market-close', '模型市场'],
  ];
  for (const [nav, panel, closer, label] of panels) {
    const navLoc = page.locator(`[data-testid="${nav}"]`);
    if ((await navLoc.count()) === 0) {
      check(`懒加载面板「${label}」入口存在`, false, `缺少 ${nav}`);
      continue;
    }
    await safeClick(navLoc);
    await sleep(1600);
    const p = page.locator(`[data-testid="${panel}"]`);
    const opened = (await p.count()) === 1;
    check(`懒加载面板「${label}」可打开`, opened, panel);
    if (opened) {
      const c = page.locator(`[data-testid="${closer}"]`);
      if ((await c.count()) === 1) {
        await safeClick(c);
        await sleep(700);
      }
      const still = await page.locator(`[data-testid="${panel}"]`).count();
      check(`懒加载面板「${label}」可关闭`, still === 0, `剩余=${still}`);
    }
  }

  // ---- ⑩ 业主视角切换 ----
  // P28.3：顶栏右侧只剩「钱包胶囊 + ⋮」⇒ 切换入口在 ⋮ 菜单里
  await safeClick(page.locator('[data-testid="ws-topbar-more"]'));
  await sleep(600);
  await safeClick(page.locator('[data-testid="switch-role"]'));
  await sleep(2500);
  const ownerLoaded = (await page.locator('[data-testid="owner-console"]').count()) === 1;
  check('可切换到业主/创作者后台', ownerLoaded);
  if (ownerLoaded) {
    await safeClick(page.locator('[data-testid="host-tab-STUDIO"]'));
    await sleep(1800);
    check(
      'STUDIO 页签渲染 CreatorListingEntryCard',
      (await page.locator('[data-testid="creator-listing-entry-card"]').count()) === 1,
    );
    await safeClick(page.locator('[data-testid="host-tab-ROYALTY"]'));
    await sleep(1800);
    check(
      'ROYALTY 页签渲染 RoyaltyCard',
      (await page.locator('[data-testid="royalty-card"]').count()) === 1,
    );
  }

  // ---- ⑪ 无 JS 运行时错误 ----
  check('无 pageerror（JS 运行时异常）', page.__errors.length === 0, page.__errors.join(' | '));
  check('无 console.error', page.__consoleErrors.length === 0, page.__consoleErrors.slice(0, 3).join(' | '));

  await page.screenshot({ path: path.join(SHOT_DIR, `phase28-desktop-${vp.width}.png`) });
  await context.close();
}

/* ------------------------------------------------------------------ *
 * 移动端验收
 * ------------------------------------------------------------------ */
async function mobileSuite(browser, base, vp) {
  section(`移动端 ${vp.width}x${vp.height}`);
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'zh-CN',
  });
  await context.addInitScript(() => {
    try {
      localStorage.setItem('apipaw.api_key', 'paw_phase28_key');
      if (!sessionStorage.getItem('__p28_cleaned')) {
        sessionStorage.setItem('__p28_cleaned', '1');
        localStorage.removeItem('apipaw_theme');
        localStorage.removeItem('apipaw_chat_sessions_v1');
      }
    } catch (e) {}
  });
  const page = await newPage(context);
  await bootstrap(page, base);

  let m = await page.evaluate(measure);
  check(
    '移动端零横向溢出（scrollWidth <= clientWidth）',
    m.docScrollWidth <= m.docClientWidth + 1,
    `scrollWidth=${m.docScrollWidth} clientWidth=${m.docClientWidth}`,
  );
  check(
    '移动端外层无纵向滚动条',
    m.docScrollHeight <= m.docClientHeight + 1,
    `scrollHeight=${m.docScrollHeight} clientHeight=${m.docClientHeight}`,
  );
  check('移动端侧栏默认收起', (await page.locator('[data-testid="ws-drawer"]').count()) === 0);
  check('移动端显示汉堡按钮', (await page.locator('[data-testid="ws-hamburger"]').count()) === 1);
  check(
    '移动端输入舱与发送键完全可用（无需滚动）',
    !!m.input && !!m.send && m.input.bottom <= m.vh + 1 && m.send.bottom <= m.vh + 1,
    `input.bottom=${m.input ? Math.round(m.input.bottom) : 'n/a'} send.bottom=${m.send ? Math.round(m.send.bottom) : 'n/a'} vh=${m.vh}`,
  );

  // 汉堡抽屉
  await safeClick(page.locator('[data-testid="ws-hamburger"]'));
  await sleep(700);
  check('汉堡可打开抽屉', (await page.locator('[data-testid="ws-drawer"]').count()) === 1);
  const drawerBox = await page.locator('[data-testid="ws-drawer"]').boundingBox();
  check(
    '抽屉宽度不超过视口',
    !!drawerBox && drawerBox.width <= vp.width && drawerBox.x >= -1,
    `drawer=${drawerBox ? JSON.stringify({ x: Math.round(drawerBox.x), w: Math.round(drawerBox.width) }) : 'n/a'} vw=${vp.width}`,
  );
  if ((await page.locator('[data-testid="ws-drawer-backdrop"]').count()) === 1) {
    // ⚠️ 抽屉宽 264px、盖在屏幕左侧 —— 遮罩的**几何中心**其实落在抽屉上面，
    //    直接点中心会被抽屉拦截。必须点抽屉右侧的空白处。
    await page.mouse.click(vp.width - 20, Math.round(vp.height / 2));
    await sleep(600);
    check('点遮罩可关闭抽屉', (await page.locator('[data-testid="ws-drawer"]').count()) === 0);
  }

  // 移动端关键元素零碰撞
  const collisions = await page.evaluate(collisionScan, [
    '[data-testid="playground-model-selector"]',
    '[data-testid="playground-params-toggle"]',
    '[data-testid="playground-golden-boost-toggle"]',
    '[data-testid="playground-send"]',
    '[data-testid="beta-boundary-notice"]',
    '[data-testid="ws-depin-status"]',
    '[data-testid="open-wallet-modal"]',
  ]);
  check('移动端关键元素零碰撞', collisions.length === 0, JSON.stringify(collisions));

  // 移动端发送可用（先确保抽屉已收起，否则遮罩会吃掉点击）
  if ((await page.locator('[data-testid="ws-drawer"]').count()) > 0) {
    await page.mouse.click(vp.width - 20, Math.round(vp.height / 2));
    await sleep(500);
  }
  await page.fill('#apx-playground-input', '移动端验收提问');
  await sleep(200);
  await safeClick(page.locator('[data-testid="playground-send"]'));
  await sleep(2200);
  const sentOk = await page.evaluate(() => {
    const stream = document.querySelector('[data-testid="playground-stream"]');
    return stream ? (stream.textContent || '') : '';
  });
  check('移动端可发送并收到回答', sentOk.includes('我是 APIPaw 去中心化算力节点'));

  const m2 = await page.evaluate(measure);
  check(
    '移动端发送后仍零横向溢出',
    m2.docScrollWidth <= m2.docClientWidth + 1,
    `scrollWidth=${m2.docScrollWidth} clientWidth=${m2.docClientWidth}`,
  );

  check('移动端无 pageerror', page.__errors.length === 0, page.__errors.join(' | '));

  await page.screenshot({ path: path.join(SHOT_DIR, `phase28-mobile-${vp.width}.png`) });
  await context.close();
}

/* ------------------------------------------------------------------ *
 * 体积闸门
 * ------------------------------------------------------------------ */
function bundleReport() {
  const dir = path.join(DIST, '_expo', 'static', 'js', 'web');
  if (!fs.existsSync(dir)) return null;
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.gz'));
  const rows = files
    .map((f) => ({
      name: f.replace(/\.gz$/, ''),
      bytes: fs.statSync(path.join(dir, f)).size,
    }))
    .sort((a, b) => b.bytes - a.bytes);
  const entry = rows.find((r) => r.name.startsWith('index-'));
  const eager = ['index-', '__common-', '__expo-metro-runtime-']
    .map((p) => rows.find((r) => r.name.startsWith(p)))
    .filter(Boolean);
  const firstPaint = eager.reduce((s, r) => s + r.bytes, 0);
  const largest = rows[0];
  return { rows, entry, firstPaint, largest };
}

/* ------------------------------------------------------------------ *
 * 主流程
 * ------------------------------------------------------------------ */
async function main() {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const server = EXTERNAL_URL ? null : await startStaticServer();
  const base = EXTERNAL_URL || `http://127.0.0.1:${server.address().port}/`;
  console.log(`站点: ${base}`);

  const browser = await chromium.launch({ headless: true });

  try {
    await desktopSuite(browser, base, { width: 1440, height: 900 });
    await desktopSuite(browser, base, { width: 1280, height: 800 });
    await mobileSuite(browser, base, { width: 390, height: 844 });
    await mobileSuite(browser, base, { width: 375, height: 812 });
  } finally {
    await browser.close();
    if (server) server.close();
  }

  // ---- 体积 ----
  section('懒加载与体积闸门');
  const bundles = bundleReport();
  if (!bundles) {
    check('可读取 dist 产物用于体积核算', false, '缺少 dist/_expo/static/js/web');
  } else {
    console.log('  各 chunk gzip 精确字节数：');
    for (const r of bundles.rows) {
      console.log(`    ${r.name.padEnd(48)} ${String(r.bytes).padStart(8)} B  (${(r.bytes / 1024).toFixed(1)} KB)`);
    }
    console.log(`  entry bundle        ${bundles.entry ? bundles.entry.bytes : 'n/a'} B`);
    console.log(`  首屏合计 (3 个 eager chunk) ${bundles.firstPaint} B (${(bundles.firstPaint / 1024).toFixed(1)} KB)`);
    check(
      '最大单个 .gz < 340 KB（CI 硬门）',
      bundles.largest.bytes < GZIP_LIMIT_BYTES,
      `largest=${bundles.largest.name} ${bundles.largest.bytes} B`,
    );
    check(
      '首屏合计（entry + __common + runtime）< 260 KB（任务书目标）',
      bundles.firstPaint < 260 * 1024,
      `${bundles.firstPaint} B`,
    );
    const asyncChunks = bundles.rows.filter(
      (r) => !['index-', '__common-', '__expo-metro-runtime-'].some((p) => r.name.startsWith(p)),
    );
    check(
      '异步 chunk 数量 ≥ 6（业主后台与各抽屉均已拆出）',
      asyncChunks.length >= 6,
      `chunks=${asyncChunks.length}`,
    );
  }

  const failed = results.filter((r) => !r.ok);
  fs.writeFileSync(
    REPORT,
    JSON.stringify(
      {
        base,
        generated_at: new Date().toISOString(),
        passed: results.length - failed.length,
        total: results.length,
        bundles,
        results,
      },
      null,
      2,
    ),
  );

  console.log('');
  console.log(`== 阶段二十八 P3 · Gemini 工作台验收：${results.length - failed.length}/${results.length} 通过 ==`);
  if (failed.length) {
    failed.forEach((r) => console.log(`  [FAIL] ${r.name} | ${r.detail}`));
  }
  console.log(`报告: ${REPORT}`);
  process.exit(failed.length ? 1 : 0);
}

if (require.main === module) {
  main().catch((e) => {
    console.error('测试异常:', e);
    process.exit(2);
  });
}

module.exports = { mockJson, measure, SSE_BODY };
