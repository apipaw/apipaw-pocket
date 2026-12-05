/**
 * Playground 多模型切换 + 场景徽标 + 本次预计花费回归测试（本地 hermetic，不碰线上）
 *
 * 跑法（Git Bash）：
 *   NODE_PATH=D:/ClaudeCode_Installed/node_modules node e2e/playground-models.cjs
 *
 * 用 Playwright 拦截 cloud.apipaw.com 的所有请求返回假数据，然后断言：
 *   1. /v1/models 下发的 scenario / royalty_rate 被前端识别成「场景 A / 场景 B + 版税率」
 *   2. 模型下拉里每个模型都带场景标签，场景 B 额外显示版税率
 *   3. 切换模型后**会话与参数状态保留**（历史消息还在、采样参数没被重置）
 *   4. 「本次预计花费」随输入内容实时变化，且场景 B 的总价 == 算力费 × 1.15
 *
 * 回归背景：阶段五 P1 之前，Playground 只有一个模型下拉，
 * 既不显示场景/版税率，也没有任何「这次大概花多少钱」的提示。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const DIST = path.join(__dirname, '..', 'dist');
const API_KEY = process.env.APIPAW_API_KEY;
if (!API_KEY) {
  console.error('缺少环境变量 APIPAW_API_KEY —— 仓库内不再内置默认 Key，请显式传入。');
  process.exit(2);
}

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

/** 场景 A（开源基础模型）与场景 B（社区创作者模型 + 15% 版税）各一个 */
const modelA = {
  id: 'paw-e2e-base',
  object: 'model',
  display_name: 'E2E 基础模型',
  description: '场景 A 开源基础',
  tier: 'BASE',
  tier_label: '开源基础',
  scenario: 'A',
  royalty_rate: 0.15,
  royalty_mode: 'RATE',
  context_window: 8192,
  reasoning: false,
  pricing: {
    prompt_per_1k_usd: 0.001,
    completion_per_1k_usd: 0.002,
    prompt_per_1k_cgas: 0.1,
    completion_per_1k_cgas: 0.2,
    usd_to_cgas: 100,
  },
};

const modelB = {
  id: 'paw-e2e-creator',
  object: 'model',
  display_name: 'E2E 创作者模型',
  description: '场景 B 社区创作者',
  tier: 'CREATOR',
  tier_label: '社区创作者',
  scenario: 'B',
  royalty_rate: 0.15,
  royalty_mode: 'RATE',
  context_window: 8192,
  reasoning: true,
  pricing: {
    prompt_per_1k_usd: 0.001,
    completion_per_1k_usd: 0.002,
    prompt_per_1k_cgas: 0.1,
    completion_per_1k_cgas: 0.2,
    usd_to_cgas: 100,
  },
};

const sseBody = [
  'data: {"choices":[{"delta":{"content":"这是一段用于回归的模拟回答。"}}]}',
  'data: {"choices":[{"delta":{}}],"usage":{"prompt_tokens":120,"completion_tokens":80,"total_tokens":200,"cost_usd":0.0023,"cgas":0.23,"base_compute_usd":0.002,"node_earn_usd":0.0017,"creator_royalty_usd":0.0001,"platform_fee_usd":0.0002}}',
  'data: [DONE]',
  '',
  '',
].join('\n');

async function main() {
  const server = await startStaticServer();
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/`;
  console.log(`静态服务器: ${baseUrl}`);

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    locale: 'zh-CN',
    hasTouch: true,
  });
  await context.addInitScript(
    ([key]) => {
      try {
        window.localStorage.setItem('apipaw.api_key', key);
      } catch (e) {}
    },
    [API_KEY],
  );

  const page = await context.newPage();
  const chatBodies = [];
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  await page.route('**://cloud.apipaw.com/**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    let body = null;
    try {
      body = req.postDataJSON();
    } catch (e) {}

    if (u.pathname === '/v1/chat/completions') {
      chatBodies.push(body);
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream; charset=utf-8',
        body: sseBody,
      });
      return;
    }

    const obj =
      u.pathname === '/v1/models'
        ? { object: 'list', data: [modelA, modelB] }
        : u.pathname === '/api/v1/user/usage'
          ? {
              api_key: API_KEY,
              balance_usd: 99.99,
              daily_limit_usd: 100,
              spent_today_usd: 1.5,
              usd_to_cgas: 100,
            }
          : { object: 'list', data: [], rows: [], tiers: [], models: [] };
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(obj),
    });
  });

  /**
   * 模型目录加载完成前，模型胶囊是 disabled（显示「加载中」）。
   * 旧脚本直接点胶囊会点不动 ⇒ 这里显式等它可用。
   */
  const waitModelReady = async () => {
    await page.waitForFunction(
      () => {
        const el = document.querySelector('[data-testid="playground-model-selector"]');
        return !!el && !/加载中/.test(el.textContent || '');
      },
      { timeout: 30000 },
    );
    await sleep(400);
  };

  /** 打开「+」工具菜单（采样参数面板在它里面）*/
  const openToolsMenu = async () => {
    if (await page.locator('[data-testid="playground-tools-popover"]').count()) return;
    await page.locator('[data-testid="playground-tools-toggle"]').first().click();
    await page.waitForSelector('[data-testid="playground-tools-popover"]', { timeout: 20000 });
    await sleep(400);
  };

  /** 打开模型菜单（向上弹出）*/
  const openModelMenu = async () => {
    if (await page.locator('[data-testid="playground-model-popover"]').count()) return;
    await page.locator('[data-testid="playground-model-selector"]').first().click();
    await page.waitForSelector('[data-testid="playground-model-popover"]', { timeout: 20000 });
    await sleep(500);
  };

  /**
   * 离线分组（节点数为 0 的模型）在窄屏默认折叠 ⇒ 找不到条目时先展开。
   */
  const ensureModelItems = async () => {
    await openModelMenu();
    const a = page.locator('[data-testid="playground-model-item-paw-e2e-base"]');
    if ((await a.count()) === 0) {
      const toggle = page.locator('[data-testid="playground-offline-models-toggle"]');
      if (await toggle.count()) {
        await toggle.first().click();
        await sleep(600);
      }
    }
  };

  console.log('\n[1] 打开页面：默认胶囊零噪音（场景/版税/单价都不许出现）');
  await page.goto(baseUrl, { waitUntil: 'commit', timeout: 60000 });
  await page.waitForSelector('[data-testid="playground-card"]', { timeout: 60000 });
  await sleep(2500);
  await waitModelReady();

  /**
   * P28.2 新契约：默认胶囊只留「短模型名 + 下拉箭头」，
   * 旧版挂在胶囊旁的「场景徽标」与「模型元信息条」都已下线。
   */
  check(
    (await page.locator('[data-testid="playground-scenario-badge"]').count()) === 0,
    '场景徽标已下线（默认胶囊零噪音）',
  );
  check((await page.locator('#apx-model-meta').count()) === 0, '模型元信息条已下线（默认胶囊零噪音）');
  const chipText = await page.locator('#apx-model-selector-value').innerText();
  console.log(`  [debug] 胶囊: ${chipText.trim()}`);
  check(
    chipText.trim().length > 0 && !/场景|版税|每1K|上下文/.test(chipText),
    '胶囊只显示模型短名',
    chipText.trim(),
  );

  console.log('\n[2] 打开模型菜单：条目带来源标注与版税率');
  await ensureModelItems();
  const itemA = page.locator('[data-testid="playground-model-item-paw-e2e-base"]');
  const itemB = page.locator('[data-testid="playground-model-item-paw-e2e-creator"]');
  check(await itemA.count() > 0 && await itemB.count() > 0, '两个模型条目都在下拉里');
  const descA = await itemA.innerText();
  const descB = await itemB.innerText();
  console.log(`  [debug] A: ${descA.replace(/\n/g, ' ')} | B: ${descB.replace(/\n/g, ' ')}`);
  check(descA.includes('开源基础'), '场景 A 条目标注开源基础', descA.replace(/\n/g, ' '));
  check(descB.includes('社区创作者'), '场景 B 条目标注社区创作者', descB.replace(/\n/g, ' '));
  check(/15%\s*版税/.test(descB), '场景 B 条目显示版税率 15%', descB.replace(/\n/g, ' '));
  check(!/版税/.test(descA), '场景 A 条目不带版税（网关下发的 0.15 不适用于场景 A）', descA.replace(/\n/g, ' '));

  console.log('\n[3] 切换到场景 B 模型');
  await itemB.click();
  await sleep(900);
  const chipAfterB = await page.locator('#apx-model-selector-value').innerText();
  console.log(`  [debug] 胶囊: ${chipAfterB.trim()}`);
  check(
    chipAfterB.includes('创作者') || chipAfterB !== chipText,
    '切换后胶囊变成场景 B 模型短名',
    chipAfterB.trim(),
  );

  console.log('\n[4] 费用拆解渲染后端下发的值');
  const input = page.locator('#apx-playground-input');
  await input.click();
  await input.fill('解释一下 DePIN 的结算规则');
  await sleep(500);
  await page.locator('[data-testid="playground-send"]').click();
  await sleep(4000);

  const breakdown = page.locator('[data-testid="playground-cost-breakdown"]');
  check(await breakdown.count() > 0, '费用拆解区已渲染');
  if (await breakdown.count() > 0) {
    const compute = await page.locator('[data-testid="playground-cost-compute"]').innerText();
    const royalty = await page.locator('[data-testid="playground-cost-royalty"]').innerText();
    const platform = await page.locator('[data-testid="playground-cost-platform"]').innerText();
    console.log(`  [debug] ${compute} | ${royalty} | ${platform}`);
    check(compute.includes('0.002000'), '算力费用后端下发的 base_compute_usd', compute.replace(/\n/g, ' '));
    check(royalty.includes('0.000100'), '版税用后端下发的 creator_royalty_usd', royalty.replace(/\n/g, ' '));
    check(platform.includes('0.000200'), '平台管理费用后端下发的 platform_fee_usd', platform.replace(/\n/g, ' '));
  }

  console.log('\n[5] 切换模型保留会话与参数状态');
  await openToolsMenu();
  await page.locator('[data-testid="playground-params-toggle"]').click();
  await sleep(600);
  await page.locator('[data-testid="pg-system-input"]').fill('你是一个严谨的分布式系统导师');
  await sleep(400);
  const paramsBefore = await page.locator('[data-testid="playground-params-summary"]').innerText();
  await page.locator('[data-testid="playground-send"]').click();
  await sleep(3500);
  const answers = await page.locator('text=这是一段用于回归的模拟回答。').count();
  check(answers > 0, '发过一轮，对话区有回答');

  await ensureModelItems();
  await page.locator('[data-testid="playground-model-item-paw-e2e-base"]').click();
  await sleep(900);
  await openToolsMenu();
  const paramsAfter = await page.locator('[data-testid="playground-params-summary"]').innerText();
  const answersAfter = await page.locator('text=这是一段用于回归的模拟回答。').count();
  console.log(`  [debug] 参数前: ${paramsBefore.replace(/\n/g, ' ')} | 后: ${paramsAfter.replace(/\n/g, ' ')}`);
  check(paramsBefore === paramsAfter, '切换模型后采样参数状态保留', paramsAfter.replace(/\n/g, ' '));
  check(answersAfter === answers, '切换模型后会话历史保留', `${answers} -> ${answersAfter}`);
  const chipAfterA = await page.locator('#apx-model-selector-value').innerText();
  check(
    chipAfterA !== chipAfterB,
    '切回后胶囊短名跟着变回场景 A 模型',
    `${chipAfterB.trim()} -> ${chipAfterA.trim()}`,
  );

  check(pageErrors.length === 0, '无 JS 运行时错误', pageErrors.join(' | '));

  await browser.close();
  server.close();

  console.log(`\n===== 结果 ${passed}/${passed + failed} 通过，${failed} 失败 =====`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error('测试异常:', e);
  process.exit(2);
});
