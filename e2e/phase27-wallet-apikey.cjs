/**
 * 阶段二十七 P27.1 回归 —— 「已连钱包账户自助签发绑定 API Key」（本地 hermetic，不碰线上）
 *
 * 跑法（Git Bash）：
 *   NODE_PATH=D:/ClaudeCode_Installed/node_modules node e2e/phase27-wallet-apikey.cjs
 *
 * 背景：P27.1 让「设置 API Key」弹窗里的签发台**感知钱包会话** ——
 *   1. 有钱包会话 ⇒ 这一跳自动带钱包 JWT ⇒ 后端为**当前钱包账户**补发专属 Key
 *      （不新建匿名账号、不改余额），并回吐 `binding_mode='wallet'`；
 *   2. 签发成功后**自动落盘**（localStorage + 输入框 + 余额卡片），用户马上能充值 / 推理；
 *   3. 会话失效 / 账户待审核 ⇒ 展示**后端的中文原话**，且**不覆盖**本地已有有效配置；
 *   4. 未连钱包 ⇒ 匿名访客体验 100% 不变（老 E2E `key-issue.cjs` 继续守这条线）。
 *
 * 这里用 Playwright 拦截 cloud.apipaw.com 的全部请求返回假数据，断言上面四条契约。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const DIST = path.join(__dirname, '..', 'dist');

const WALLET_HANDLE = 'acct_wallet0123456789';
const ISSUED_KEY = 'paw-sk-wallet0123456789abcdef0123456789ab';
const EXISTING_KEY = 'paw-sk-existing000000000000000000000000';
/** 钱包会话 JWT（形状正确即可 —— 后端只按三段 base64url 判定「这是会话」） */
const SESSION_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJyZWFsIn0.sig';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

let passed = 0;
let failed = 0;
const ok = (name, detail) => {
  passed++;
  console.log(`  PASS  ${name}${detail ? ' — ' + detail : ''}`);
};
const bad = (name, detail) => {
  failed++;
  console.log(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`);
};
const check = (cond, name, detail) => (cond ? ok(name, detail) : bad(name, detail));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 起一个只服务 dist/ 的静态服务器（SPA 回退到 index.html） */
function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent(req.url.split('?')[0]);
      let file = path.join(DIST, urlPath);
      if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        file = path.join(DIST, 'index.html');
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

const usageFixture = {
  api_key: ISSUED_KEY,
  balance_usd: 10,
  daily_limit_usd: 50,
  spent_today_usd: 0,
  usd_to_cgas: 100,
  role: 'BUYER',
  account_handle: WALLET_HANDLE,
};

// ⚠️ analytics / royalty 的 fixture 必须**字段齐全** —— 缺字段会让整个应用白屏。
const analyticsFixture = {
  window_hours: 24,
  generated_at: Date.now(),
  hours: Array.from({ length: 24 }, (_, i) => ({
    index: i,
    start_ts: Date.now() - (24 - i) * 3600_000,
    label: `${String(i).padStart(2, '0')}:00`,
    prompt_tokens: 1000,
    completion_tokens: 500,
    cost_usd: 0.01,
    requests: 3,
  })),
  tiers: [],
  models: [],
  settlement: {
    node_earn_usd: 0.25,
    creator_royalty_usd: 0.04,
    platform_fee_usd: 0.04,
    total_usd: 0.3,
    total_cgas: 30,
  },
  totals: {
    prompt_tokens: 2000,
    completion_tokens: 1000,
    total_tokens: 3000,
    cost_usd: 0.3,
    cgas: 30,
    requests: 6,
  },
};

const royaltyFixture = {
  creator_id: 'c1',
  creator_name: 'test',
  author_wallet: '0x0000000000000000000000000000000000000000',
  royalty_rate: 0.15,
  window_hours: 24,
  models: [],
  totals: {
    calls: 0,
    prompt_tokens: 0,
    completion_tokens: 0,
    cost_usd: 0,
    cgas: 0,
    requests: 0,
  },
  available_usd: 0,
  available_paw: 0,
  withdrawn_usd: 0,
  withdrawn_paw: 0,
  hours: [],
  withdrawals: [],
};

/** 钱包绑定成功时的签发应答（后端 P27.1 新增 `binding_mode` 字段） */
const walletIssueFixture = {
  status: 'success',
  api_key: ISSUED_KEY,
  balance_usd: 0,
  account_handle: WALLET_HANDLE,
  key_prefix: 'paw-sk-wallet',
  key_last4: '6789ab',
  role: 'BUYER',
  daily_limit_usd: 50,
  binding_mode: 'wallet',
};

function mockResponse(pathname, method, mode) {
  const json = (obj, status = 200) => ({ status, obj });
  switch (`${method} ${pathname}`) {
    case 'POST /api/v1/auth/apikey':
      if (mode === '403-pending') {
        return json({ detail: '账户待审核，审批通过后方可签发 API Key' }, 403);
      }
      if (mode === '401-expired') {
        return json({ detail: '钱包会话已失效，请重新连接钱包并签名后再试' }, 401);
      }
      return json(walletIssueFixture);
    case 'GET /api/v1/user/usage':
      return json(usageFixture);
    case 'GET /api/v1/user/analytics':
      return json(analyticsFixture);
    case 'GET /v1/models':
      return json({ object: 'list', data: [] });
    case 'GET /api/v1/owner/dashboard':
      return json({ active_nodes_online: 1, registered_nodes_total: 1, nodes: [] });
    case 'GET /api/v1/creator/models':
      return json({ object: 'list', data: [] });
    case 'GET /api/v1/creator/topology':
    case 'GET /api/v1/creator/topology/':
      return json({ object: 'list', data: [] });
    case 'GET /api/v1/creator/royalty':
      return json(royaltyFixture);
    default:
      return json({ detail: 'mocked' }, 200);
  }
}

/** 拦截云端全部请求；mode 控制签发端点返回什么 */
async function mockCloud(page, mode) {
  const seen = [];
  await page.route('**://cloud.apipaw.com/**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    seen.push({ method: req.method(), path: u.pathname, auth: req.headers().authorization || '' });
    const { status, obj } = mockResponse(u.pathname, req.method(), mode);
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(obj) });
  });
  return seen;
}

/** 往 localStorage 里塞一个**未过期**的钱包会话（web 端会话存在 localStorage） */
async function seedSession(page) {
  await page.addInitScript(
    ([handle, jwt]) => {
      window.localStorage.setItem(
        'apipaw.session',
        JSON.stringify({
          token: jwt,
          expiresAt: Math.floor(Date.now() / 1000) + 3600,
          handle,
          role: 'BUYER',
          status: 'active',
          wallet: '0x0000000000000000000000000000000000000001',
        }),
      );
    },
    [WALLET_HANDLE, SESSION_JWT],
  );
}

/**
 * 打开「设置 API 密钥」弹窗。
 *
 * ⚠️ 阶段二十八：签发台现在住在**懒加载弹窗**里（不再常驻首屏），
 *    且窄屏下入口收在顶栏「⋯」菜单中 —— 所以两件事都得先做：
 *      ① 必要时展开「⋯」菜单
 *      ② 点开弹窗并等它真的挂载
 *    testID 全部保持不变（`open-key-modal` / `key-issue-panel`）。
 */
async function openKeyModal(page) {
  // 等工作台外壳真的挂上（否则顶栏按钮还不存在）
  await page.waitForSelector('#apx-ws', { timeout: 60000 });
  let btn = page.locator('[data-testid="open-key-modal"]');
  if (!(await btn.first().isVisible().catch(() => false))) {
    const more = page.locator('[data-testid="ws-topbar-more"]');
    if ((await more.count()) > 0) {
      await more.first().click();
      await sleep(400);
    }
    btn = page.locator('[data-testid="open-key-modal"]');
  }
  await btn.first().waitFor({ state: 'visible', timeout: 30000 });
  await btn.first().click({ timeout: 20000 });
  await page.waitForSelector('[data-testid="key-issue-panel"]', { timeout: 30000 });
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    console.error(`未找到构建产物: ${path.join(DIST, 'index.html')} —— 请先 npx expo export -p web`);
    process.exit(2);
  }
  const server = await startStaticServer();
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/`;
  console.log(`静态服务器: ${baseUrl}`);

  const browser = await chromium.launch({ headless: true });
  const pageErrors = [];

  // ---------------------------------------------------------------- 场景 1
  console.log('\n[1] 已连钱包 —— 签发请求必须带钱包会话 JWT');
  const ctx1 = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    locale: 'zh-CN',
    hasTouch: true,
  });
  const page1 = await ctx1.newPage();
  page1.on('pageerror', (e) => pageErrors.push(String(e)));
  await seedSession(page1);
  const seen1 = await mockCloud(page1, '200');
  await page1.goto(baseUrl, { waitUntil: 'commit', timeout: 60000 });
  await openKeyModal(page1);

  const bindRow = await page1.locator('[data-testid="issue-key-wallet-binding"]').count();
  check(bindRow > 0, '展示钱包绑定状态行');
  if (bindRow > 0) {
    const txt = await page1.locator('[data-testid="issue-key-wallet-binding"]').innerText();
    check(txt.includes(WALLET_HANDLE), '绑定状态行含当前账户句柄', txt.replace(/\n/g, ' '));
    check(txt.includes('已连钱包'), '绑定状态行写明「已连钱包」', txt.replace(/\n/g, ' '));
  }
  const headTag = await page1.locator('[data-testid="issue-key-head-wallet"]').count();
  check(headTag > 0, '标题标签切到「已连钱包」模式');
  const btnText = await page1.locator('[data-testid="issue-key-btn"]').innerText();
  check(btnText.includes('当前账户'), '按钮文案点明「为当前账户签发」', btnText.replace(/\n/g, ' '));

  console.log('\n[2] 签发 —— 请求头带 JWT，成功后自动落盘');
  await page1.locator('[data-testid="issue-key-btn"]').click({ timeout: 20000 });
  await page1.waitForSelector('[data-testid="issue-key-plaintext"]', { timeout: 20000 });
  const issueReq = seen1.find((s) => s.path === '/api/v1/auth/apikey');
  check(!!issueReq && issueReq.method === 'POST', '签发走 POST /api/v1/auth/apikey');
  check(
    !!issueReq && issueReq.auth === `Bearer ${SESSION_JWT}`,
    '签发请求带钱包会话 JWT（不是 API Key）',
    issueReq ? issueReq.auth : '未发出请求',
  );
  const plain = (await page1.locator('[data-testid="issue-key-plaintext"]').innerText()).trim();
  check(plain === ISSUED_KEY, '明文 Key 完整展示', plain);
  const meta = await page1.locator('[data-testid="issue-key-meta"]').innerText();
  check(meta.includes(WALLET_HANDLE), '展示钱包账户句柄', meta.replace(/\n/g, ' '));

  const autoSaved = await page1.locator('[data-testid="issue-key-autosaved"]').count();
  check(autoSaved > 0, '展示「已自动写入本地」提示');
  await sleep(1200);
  const stored = await page1.evaluate(() => window.localStorage.getItem('apipaw.api_key'));
  check(stored === ISSUED_KEY, '未勾选确认也已自动写入 localStorage', String(stored));
  const stillOpen = (await page1.locator('[data-testid="key-issue-panel"]').count()) > 0;
  check(stillOpen, '自动落盘**不关弹窗**（明文仍可见 / 可复制）');
  const saveDisabled = await page1.locator('[data-testid="issue-key-save"]').getAttribute('aria-disabled');
  check(saveDisabled !== 'true', '「保存并使用此密钥」可直接点击（无需重复勾选）');

  console.log('\n[3] 自动落盘后 —— 余额与账户状态立即刷新（后续请求带新 Key）');
  let usageWithNewKey = false;
  for (let i = 0; i < 40 && !usageWithNewKey; i++) {
    const u = seen1.filter((s) => s.path === '/api/v1/user/usage').pop();
    if (u && u.auth === `Bearer ${ISSUED_KEY}`) usageWithNewKey = true;
    if (!usageWithNewKey) await sleep(250);
  }
  check(usageWithNewKey, '落盘后立即用新 Key 刷新余额 / 账户状态');

  await ctx1.close();

  // ---------------------------------------------------------------- 场景 2
  console.log('\n[4] 账户待审核（403）—— 必须透出后端中文原话，且不覆盖已有配置');
  const ctx2 = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    locale: 'zh-CN',
    hasTouch: true,
  });
  const page2 = await ctx2.newPage();
  page2.on('pageerror', (e) => pageErrors.push(String(e)));
  await seedSession(page2);
  await page2.addInitScript((key) => {
    window.localStorage.setItem('apipaw.api_key', key);
  }, EXISTING_KEY);
  await mockCloud(page2, '403-pending');
  await page2.goto(baseUrl, { waitUntil: 'commit', timeout: 60000 });
  await page2.waitForSelector('[data-testid="open-key-modal"]', { timeout: 60000 });
  await page2.locator('[data-testid="open-key-modal"]').click({ timeout: 20000 });
  await page2.waitForSelector('[data-testid="issue-key-btn"]', { timeout: 20000 });
  await page2.locator('[data-testid="issue-key-btn"]').click({ timeout: 20000 });
  await page2.waitForSelector('[data-testid="issue-key-error"]', { timeout: 20000 });
  const err403 = await page2.locator('[data-testid="issue-key-error"]').innerText();
  check(err403.includes('待审核'), '403 展示后端中文原话（待审核）', err403.replace(/\n/g, ' '));
  const result403 = (await page2.locator('[data-testid="issue-key-result"]').count()) === 0;
  check(result403, '403 时不展示明文结果区');
  const stored403 = await page2.evaluate(() => window.localStorage.getItem('apipaw.api_key'));
  check(stored403 === EXISTING_KEY, '403 不覆盖本地已有密钥配置', String(stored403));

  await ctx2.close();

  // ---------------------------------------------------------------- 场景 3
  console.log('\n[5] 会话失效（401）—— 必须透出后端中文原话，且不覆盖已有配置');
  const ctx3 = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    locale: 'zh-CN',
    hasTouch: true,
  });
  const page3 = await ctx3.newPage();
  page3.on('pageerror', (e) => pageErrors.push(String(e)));
  await seedSession(page3);
  await page3.addInitScript((key) => {
    window.localStorage.setItem('apipaw.api_key', key);
  }, EXISTING_KEY);
  await mockCloud(page3, '401-expired');
  await page3.goto(baseUrl, { waitUntil: 'commit', timeout: 60000 });
  await page3.waitForSelector('[data-testid="open-key-modal"]', { timeout: 60000 });
  await page3.locator('[data-testid="open-key-modal"]').click({ timeout: 20000 });
  await page3.waitForSelector('[data-testid="issue-key-btn"]', { timeout: 20000 });
  await page3.locator('[data-testid="issue-key-btn"]').click({ timeout: 20000 });
  await page3.waitForSelector('[data-testid="issue-key-error"]', { timeout: 20000 });
  const err401 = await page3.locator('[data-testid="issue-key-error"]').innerText();
  check(err401.includes('会话已失效'), '401 展示后端中文原话（会话已失效）', err401.replace(/\n/g, ' '));
  const stored401 = await page3.evaluate(() => window.localStorage.getItem('apipaw.api_key'));
  check(stored401 === EXISTING_KEY, '401 不覆盖本地已有密钥配置', String(stored401));

  await ctx3.close();

  // ---------------------------------------------------------------- 场景 4
  console.log('\n[6] 移动端布局 —— 钱包绑定状态行不得溢出（390x844 / 375x812）');
  for (const vp of [
    { name: 'iphone12', width: 390, height: 844 },
    { name: 'iphone-se', width: 375, height: 812 },
  ]) {
    const ctxM = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      locale: 'zh-CN',
      hasTouch: true,
    });
    const pageM = await ctxM.newPage();
    pageM.on('pageerror', (e) => pageErrors.push(String(e)));
    await seedSession(pageM);
    await mockCloud(pageM, '200');
    await pageM.goto(baseUrl, { waitUntil: 'commit', timeout: 60000 });
    await openKeyModal(pageM);
    await pageM.waitForSelector('[data-testid="issue-key-wallet-binding"]', { timeout: 60000 });
    const overflow = await pageM.evaluate(() => {
      const doc = document.documentElement;
      return doc.scrollWidth - doc.clientWidth;
    });
    check(overflow <= 1, `${vp.name} ${vp.width}x${vp.height} 无横向溢出`, `overflow=${overflow}px`);
    const box = await pageM.locator('[data-testid="issue-key-wallet-binding"]').boundingBox();
    check(
      !!box && box.x >= 0 && box.x + box.width <= vp.width + 1,
      `${vp.name} 绑定状态行在视口内`,
      box ? `x=${Math.round(box.x)} w=${Math.round(box.width)}` : '无布局盒',
    );
    await ctxM.close();
  }

  check(pageErrors.length === 0, '无 JS 运行时错误', pageErrors.slice(0, 2).join(' | '));

  await browser.close();
  server.close();

  console.log(`\n===== 结果 ${passed}/${passed + failed} 通过，${failed} 失败 =====`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error('测试异常:', e);
  process.exit(2);
});
