/**
 * 阶段二十八 · **线上**终验（只读，双站）
 *
 * 跑法（Git Bash）：
 *   NODE_PATH=D:/ClaudeCode_Installed/node_modules node e2e/phase28-online-verify.cjs
 *
 * 口径：只读 —— 只 GET、不写任何生产数据、不碰账本。
 * 断言：
 *   ① 双站首页 200 且引用**新 bundle**（index-de922a83…）；
 *   ② 双站首屏是 **Gemini 工作台**（#apx-ws 存在、侧栏、悬浮输入舱）；
 *   ③ **默认浅色主题**（html[data-theme="light"] / 未设置即浅色）；
 *   ④ ☀/🌙 主题切换即时生效，且**刷新后保持**（localStorage apipaw_theme）；
 *   ⑤ **零 JS 运行时错误 / 零 CSP 拦截报错**；
 *   ⑥ console.apipaw.com 默认进**业主后台**，pocket.apipaw.com 默认进**买家聊天**。
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const TIMEOUT = Number(process.env.APIPAW_E2E_NAV_TIMEOUT || 120000);
const NEW_INDEX = 'index-68705133ced013a251c93657eb11cfa1.js';
const SITES = [
  { name: 'pocket', url: 'https://pocket.apipaw.com/', expectOwner: false },
  { name: 'console', url: 'https://console.apipaw.com/', expectOwner: true },
];

let passed = 0;
let failed = 0;
const check = (cond, name, detail = '') => {
  if (cond) {
    passed++;
    console.log(`  PASS  ${name}${detail ? ' — ' + detail : ''}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`);
  }
};

async function run() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
  });
  const page = await context.newPage();
  const errors = [];
  const cspErrors = [];
  const otherErrors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    const t = m.text();
    if (/Content Security Policy|Refused to/i.test(t)) cspErrors.push(t);
    // 匿名首屏的后端 401/403 是**预期行为**（未配 Key），不算故障
    if (m.type() === 'error' && !/status of (401|403)/i.test(t)) otherErrors.push(t);
  });

  for (const site of SITES) {
    console.log(`\n[${site.name}] ${site.url}`);
    /**
     * ⚠️ 本机到 CF 边缘**偶发断连**（老坑，见记忆 apipaw_pocket_web_build）：
     *    空页 / ERR_TIMED_OUT 多半是网络抖动，不是站点坏了 ——
     *    这里最多重试 3 次，直到 `#apx-ws` 真的挂上。
     */
    let mounted = false;
    for (let attempt = 1; attempt <= 5 && !mounted; attempt++) {
      try {
        await page.goto(site.url, { waitUntil: 'commit', timeout: 60000 });
        await page.waitForSelector('#apx-ws', { timeout: 90000 });
        mounted = true;
      } catch (e) {
        console.log(`  [retry ${attempt}] ${String(e).split('\n')[0].slice(0, 120)}`);
        await page.waitForTimeout(5000);
      }
    }
    if (!mounted) {
      check(false, '② 工作台外壳挂载成功', '重试 3 次仍未挂载');
      continue;
    }

    // ① 新 bundle
    const html = await page.content();
    check(html.includes(NEW_INDEX), '① 首页引用新 bundle', NEW_INDEX);

    // ② Gemini 工作台结构
    check((await page.locator('#apx-ws').count()) > 0, '② 工作台外壳存在');
    check((await page.locator('#apx-ws-sidebar').count()) > 0, '② 侧栏存在');
    check((await page.locator('#apx-ws-topbar').count()) > 0, '② 极简顶栏存在');
    check((await page.locator('#apx-ws-main').count()) > 0, '② 主区域存在');

    // ③ 默认浅色
    const theme = await page.evaluate(() => {
      const el = document.documentElement;
      const cs = getComputedStyle(el);
      return { attr: el.getAttribute('data-theme'), bg: cs.getPropertyValue('--apx-canvas').trim() };
    });
    check(theme.attr !== 'dark', '③ 默认非深色主题', `data-theme=${theme.attr}`);
    check(
      (theme.attr || 'light') === 'light',
      '③ 默认浅色主题',
      `data-theme=${theme.attr || '(未设置→浅色)'} canvas=${theme.bg}`,
    );

    // ④ 主题切换 + 刷新后保持
    //    P28.2/P28.3：主题开关在**侧栏底部 ⚙ 设置菜单**里（不再有 ☀/🌙 顶栏按钮）
    const toggle = page.locator('[data-testid="ws-theme-toggle"]');
    if ((await toggle.count()) === 0) {
      const settings = page.locator('[data-testid="ws-settings-toggle"]');
      if ((await settings.count()) > 0) {
        await settings.first().click({ timeout: 20000 }).catch(() => {});
        await page.waitForTimeout(700);
      }
    }
    const toggle2 = page.locator('[data-testid="ws-theme-toggle"]');
    const hasToggle = (await toggle2.count()) > 0;
    check(hasToggle, '④ 主题开关存在');
    if (hasToggle) {
      await toggle2.first().click({ timeout: 20000 });
      await page.waitForTimeout(900);
      const after = await page.evaluate(() => ({
        attr: document.documentElement.getAttribute('data-theme'),
        stored: window.localStorage.getItem('apipaw_theme'),
      }));
      check(after.attr === 'dark' && after.stored === 'dark', '④ 点击后切到深色并落盘', JSON.stringify(after));
      await page.reload({ waitUntil: 'commit', timeout: TIMEOUT });
      await page.waitForSelector('#apx-ws', { timeout: TIMEOUT });
      const persisted = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
      check(persisted === 'dark', '④ 刷新后主题保持深色', `data-theme=${persisted}`);
      // 复位为浅色，别把线上用户态留成深色
      const t3 = page.locator('[data-testid="ws-theme-toggle"]');
      if ((await t3.count()) === 0) {
        const settings = page.locator('[data-testid="ws-settings-toggle"]');
        if ((await settings.count()) > 0) {
          await settings.first().click({ timeout: 20000 }).catch(() => {});
          await page.waitForTimeout(700);
        }
      }
      const t4 = page.locator('[data-testid="ws-theme-toggle"]');
      if ((await t4.count()) > 0) {
        await t4.first().click({ timeout: 20000 });
        await page.waitForTimeout(700);
      }
    }

    // ⑥ 双站默认路由
    //    ⚠️ 判据用 `owner-console`（OwnerConsole 根 testID）——
    //    `owner-console-lazy` 是 LazyMount 的**占位** testID，
    //    而 LazyMount 配的是 fallbackMs=0（立即挂载）⇒ 占位几乎不出现。
    //    ⚠️ 业主后台是**懒加载 chunk**，冷启动要走网络 ⇒ 必须显式等待，
    //    不能「查一下有没有」就下结论（CF 边缘冷 chunk 可能要好几秒）。
    if (site.expectOwner) {
      const okOwner = await page
        .locator('[data-testid="owner-console"]')
        .waitFor({ state: 'attached', timeout: 60000 })
        .then(() => true)
        .catch(() => false);
      check(okOwner, '⑥ console 站默认进业主后台');
      check(
        (await page.locator('#apx-ws-composer').count()) === 0,
        '⑥ 业主后台不渲染买家输入舱（业主视图不装 Playground）',
      );
    } else {
      const isOwner = (await page.locator('[data-testid="owner-console"]').count()) > 0;
      check(!isOwner, '⑥ pocket 站默认进买家聊天', `owner-console=${isOwner}`);
      check((await page.locator('#apx-ws-composer').count()) > 0, '⑥ 买家站渲染悬浮输入舱');
    }

    // ⑤ 无 JS / CSP 错误
    check(errors.length === 0, '⑤ 无 JS 运行时错误', errors.slice(0, 2).join(' | ').slice(0, 160));
    check(cspErrors.length === 0, '⑤ 无 CSP 拦截报错', cspErrors.slice(0, 2).join(' | ').slice(0, 160));
    check(otherErrors.length === 0, '⑤ 无其它 console error', otherErrors.slice(0, 2).join(' | ').slice(0, 160));
    errors.length = 0;
    cspErrors.length = 0;
    otherErrors.length = 0;
  }

  await browser.close();
  console.log(`\n===== 线上终验 ${passed}/${passed + failed} 通过，${failed} 失败 =====`);
  process.exit(failed ? 1 : 0);
}

run().catch((e) => {
  console.error('[FATAL]', e);
  process.exit(2);
});
