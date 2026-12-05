/**
 * src/ui/webTheme.ts —— Web 专属视觉层 + **双主题 CSS 变量表**
 *
 * 阶段二十八 P0
 * -------------
 * ① **双主题**：`:root` 是浅色白底（默认），`[data-theme="dark"]` 覆盖为深色。
 *    切换 = 给 `document.documentElement` 写 `data-theme` 属性，**零内联脚本**
 *    （CSP `script-src 'self'` 没有 'unsafe-inline'，内联 <script> 会被拦）。
 *
 * ② **零逐组件改造**：所有颜色都以 `var(--apx-*)` 出现在 RN 样式里，
 *    react-native-web 的 `normalizeColor` 原样放行 `var(...)`，
 *    所以换主题 = 换一张变量表，30+ 组件零改动跟随。
 *
 * ③ **CSP 零违例**：本文件注入的是 `<style>`（`style-src 'unsafe-inline'` 允许），
 *    不产生任何内联脚本或内联事件处理器。
 *
 * ④ **首帧不闪**：模块顶层同步读取 localStorage 并写 `data-theme`，
 *    再注入样式表 —— 首次绘制前变量表与主题属性都已就位。
 */

import { Platform } from 'react-native';

const STYLE_ATTR = 'data-apipaw-theme';

/** 主题状态在 localStorage 里的键名（与任务书约定一致）。 */
export const THEME_STORAGE_KEY = 'apipaw_theme';

export type WebThemeMode = 'light' | 'dark';

/**
 * 读取持久化的主题。
 *
 * ⚠️ 必须在**模块顶层**同步调用（不能等 React 挂载），
 *    否则深色用户会先看到一帧白底再翻转。
 */
export function readStoredThemeMode(): WebThemeMode {
  if (typeof localStorage === 'undefined') return 'light';
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    return raw === 'dark' ? 'dark' : 'light';
  } catch {
    /* 隐私模式 / 非浏览器环境 —— 回落浅色 */
    return 'light';
  }
}

/** 把主题写到 `<html data-theme>` 上（同时设置 `color-scheme` 供原生控件跟随）。 */
export function applyThemeMode(mode: WebThemeMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', mode);
  document.documentElement.style.colorScheme = mode;
}

export const WEB_THEME_CSS = `
/* ============================================================
   阶段二十八 · 双主题语义化变量表
   ------------------------------------------------------------
   浅色为默认（Gemini 桌面端质感：白底画布 + #F0F4F9 侧栏）。
   每个「文字色」都对对应底色满足 WCAG AA（≥ 4.5:1）——
   点缀色拆成「图形色」与「文字色(ink)」两支，避免白底浅字不可读。
   ============================================================ */
:root {
  color-scheme: light;

  /* ---- 背景 / 画布 ---- */
  --apx-bg: #FFFFFF;
  --apx-bg-deep: #EEF2F7;
  --apx-bg-elevated: #F7F9FC;

  /* ---- 卡片 / 表面 ---- */
  --apx-card: #F0F4F9;
  --apx-card-alt: #F7F9FC;
  --apx-card-hover: #E7ECF4;
  --apx-card-solid: #FFFFFF;

  /* ---- 描边 / 分割线 ---- */
  --apx-border: #E3E3E3;
  --apx-border-strong: #CBD2DA;
  --apx-divider: #EAECEF;

  /* ---- 点缀色（图形：边框 / 圆点 / 图标）---- */
  --apx-accent: #0F9D58;
  --apx-accent-soft: rgba(15, 157, 88, 0.10);
  --apx-cyan: #0891B2;
  --apx-cyan-soft: rgba(8, 145, 178, 0.10);
  --apx-blue: #1A73E8;
  --apx-purple: #7C3AED;
  --apx-purple-soft: rgba(124, 58, 237, 0.10);
  --apx-pink: #DB2777;
  --apx-warn: #B45309;
  --apx-warn-soft: rgba(180, 83, 9, 0.10);
  --apx-danger: #DC2626;
  --apx-danger-soft: rgba(220, 38, 38, 0.09);
  --apx-danger-dark: #B91C1C;
  --apx-resume: #0F9D58;

  /* ---- 点缀色（文字：保证 AA 对比度）---- */
  --apx-accent-ink: #0A6E40;
  --apx-cyan-ink: #0E7490;
  --apx-purple-ink: #6D28D9;
  --apx-warn-ink: #92400E;
  --apx-danger-ink: #B91C1C;

  /* ---- 落在实心按钮上的文字色 ---- */
  --apx-on-accent: #052E21;
  --apx-on-purple: #FFFFFF;
  --apx-on-warn: #FFFFFF;
  --apx-on-danger: #FFFFFF;

  /* ---- 文字层 ---- */
  --apx-text-primary: #1F1F1F;
  --apx-text-secondary: #444746;
  --apx-text-body: #3C4043;
  --apx-text-muted: #5F6368;
  --apx-code-bg: #F7F9FC;

  /* ---- 图表色板 ---- */
  --apx-chart-prompt: #0891B2;
  --apx-chart-completion: #0F9D58;
  --apx-chart-base: #1A73E8;
  --apx-chart-creator: #B45309;
  --apx-chart-grid: rgba(0, 0, 0, 0.08);

  /* ---- 工作台专用 ---- */
  --apx-sidebar-bg: #F0F4F9;
  --apx-pill: #D3E3FD;
  --apx-pill-ink: #174EA6;

  /* ---- 阶段二十八补丁 P28.2 · Gemini 式输入舱 / 浮层 ---- */
  /* 会话激活胶囊（浅色下比 --apx-pill 更亮，文字用深靛蓝保证 AA） */
  --apx-session-active: #D3E3FD;
  --apx-session-active-ink: #041E49;
  /* 悬浮输入舱：白底 + 极浅描边 + 一层薄投影 */
  --apx-capsule-border: #DDE3EA;
  --apx-capsule-shadow: 0 2px 12px rgba(0, 0, 0, 0.06);
  /* 工具条上的小胶囊（模型选择器 / 功能芯片） */
  --apx-chip-bg: #F0F4F9;
  --apx-chip-hover: #E3E9F2;
  /* 图标按钮 / 导航行的悬停底色 */
  --apx-icon-hover: #E7ECF4;
  --apx-nav-hover: #E1E7F0;
  /* 向上弹出的浮层底色 */
  --apx-menu-bg: #FFFFFF;
  /* 占位符 / 免责声明这类"最轻"的文字 */
  --apx-placeholder: #6B7280;
  --apx-text-faint: #80868B;
  /* 发送按钮：空输入 = 柔灰，有输入 = 实心 */
  --apx-send-idle: #E5E7EB;
  --apx-send-idle-ink: #9CA3AF;
  --apx-send-active: #1F1F1F;
  --apx-send-active-ink: #FFFFFF;
  /* 侧栏底部"无框"融合条的顶部分隔线 */
  --apx-side-divider: rgba(0, 0, 0, 0.06);
  --apx-shadow-sm: 0 1px 2px rgba(60, 64, 67, 0.10);
  --apx-shadow-md: 0 2px 8px rgba(60, 64, 67, 0.10), 0 1px 2px rgba(60, 64, 67, 0.06);
  --apx-shadow-lg: 0 12px 40px rgba(60, 64, 67, 0.16), 0 2px 8px rgba(60, 64, 67, 0.08);
  --apx-overlay: rgba(32, 33, 36, 0.45);
}

[data-theme="dark"] {
  color-scheme: dark;

  --apx-bg: #131314;
  --apx-bg-deep: #0E0E0F;
  --apx-bg-elevated: #252627;

  --apx-card: #1E1F20;
  --apx-card-alt: #252627;
  --apx-card-hover: #2D2E2F;
  --apx-card-solid: #1E1F20;

  --apx-border: rgba(255, 255, 255, 0.10);
  --apx-border-strong: rgba(255, 255, 255, 0.18);
  --apx-divider: rgba(255, 255, 255, 0.07);

  --apx-accent: #34D399;
  --apx-accent-soft: rgba(52, 211, 153, 0.14);
  --apx-cyan: #22D3EE;
  --apx-cyan-soft: rgba(34, 211, 238, 0.14);
  --apx-blue: #60A5FA;
  --apx-purple: #A78BFA;
  --apx-purple-soft: rgba(167, 139, 250, 0.16);
  --apx-pink: #F472B6;
  --apx-warn: #FBBF24;
  --apx-warn-soft: rgba(251, 191, 36, 0.14);
  --apx-danger: #FB7185;
  --apx-danger-soft: rgba(251, 113, 133, 0.14);
  --apx-danger-dark: #F43F5E;
  --apx-resume: #10B981;

  --apx-accent-ink: #34D399;
  --apx-cyan-ink: #22D3EE;
  --apx-purple-ink: #A78BFA;
  --apx-warn-ink: #FBBF24;
  --apx-danger-ink: #FB7185;

  --apx-on-accent: #06251A;
  --apx-on-purple: #1B1233;
  --apx-on-warn: #3B2503;
  --apx-on-danger: #4A0512;

  --apx-text-primary: #E3E3E3;
  --apx-text-secondary: #C4C7C5;
  --apx-text-body: #D6D8D7;
  --apx-text-muted: #9AA0A6;
  --apx-code-bg: #0B0B0C;

  --apx-chart-prompt: #22D3EE;
  --apx-chart-completion: #34D399;
  --apx-chart-base: #60A5FA;
  --apx-chart-creator: #FBBF24;
  --apx-chart-grid: rgba(255, 255, 255, 0.07);

  --apx-sidebar-bg: #1E1F20;
  --apx-pill: #26364F;
  --apx-pill-ink: #8AB4F8;

  /* ---- 阶段二十八补丁 P28.2 · Gemini 式输入舱 / 浮层（深色）---- */
  --apx-session-active: #004A77;
  --apx-session-active-ink: #D3E3FD;
  --apx-capsule-border: #333537;
  --apx-capsule-shadow: 0 2px 12px rgba(0, 0, 0, 0.45);
  --apx-chip-bg: #2A2B2D;
  --apx-chip-hover: #34363A;
  --apx-icon-hover: #2D2F31;
  --apx-nav-hover: #2D2F31;
  --apx-menu-bg: #28292A;
  --apx-placeholder: #9AA0A6;
  --apx-text-faint: #8E9499;
  --apx-send-idle: #3A3B3D;
  --apx-send-idle-ink: #7C8287;
  --apx-send-active: #0D9488;
  --apx-send-active-ink: #FFFFFF;
  --apx-side-divider: rgba(255, 255, 255, 0.08);
  --apx-shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.5);
  --apx-shadow-md: 0 2px 8px rgba(0, 0, 0, 0.5), 0 1px 2px rgba(0, 0, 0, 0.4);
  --apx-shadow-lg: 0 12px 40px rgba(0, 0, 0, 0.6), 0 2px 8px rgba(0, 0, 0, 0.45);
  --apx-overlay: rgba(0, 0, 0, 0.62);
}

/* ================= 基础 ================= */
html, body, #root {
  background-color: var(--apx-bg) !important;
}
body {
  font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto,
    'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}
* { box-sizing: border-box; }

::-webkit-scrollbar { width: 10px; height: 10px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb {
  background: var(--apx-border-strong);
  border-radius: 8px;
  border: 2px solid transparent;
  background-clip: content-box;
}
::-webkit-scrollbar-thumb:hover {
  background: var(--apx-accent);
  background-clip: content-box;
}

/* ================= 页面底：网格纹理（仅深色可见）================= */
[id^="apx-root"] {
  background-color: var(--apx-bg) !important;
}
[data-theme="dark"] [id^="apx-root"] {
  background-image:
    radial-gradient(1100px 620px at 10% -10%, rgba(34, 211, 238, 0.14), transparent 62%),
    radial-gradient(900px 540px at 88% -4%, rgba(167, 139, 250, 0.14), transparent 64%),
    radial-gradient(1000px 640px at 50% 106%, rgba(52, 211, 153, 0.10), transparent 66%),
    linear-gradient(180deg, #17181A 0%, #0F1011 100%) !important;
  background-attachment: fixed !important;
}
[id^="apx-grid"] {
  position: absolute !important;
  top: 0; left: 0; right: 0; bottom: 0;
  pointer-events: none;
  display: none;
  background-image:
    linear-gradient(rgba(255, 255, 255, 0.035) 1px, transparent 1px),
    linear-gradient(90deg, rgba(255, 255, 255, 0.035) 1px, transparent 1px) !important;
  background-size: 48px 48px !important;
  -webkit-mask-image: radial-gradient(ellipse 85% 62% at 50% 0%, #000 18%, transparent 78%);
  mask-image: radial-gradient(ellipse 85% 62% at 50% 0%, #000 18%, transparent 78%);
}
[data-theme="dark"] [id^="apx-grid"] { display: block !important; }

/* ================= 顶栏 ================= */
[id^="apx-header"] {
  background-color: var(--apx-bg) !important;
  border-bottom-color: var(--apx-border) !important;
  box-shadow: none;
}
[data-theme="dark"] [id^="apx-header"] {
  background-color: rgba(19, 19, 20, 0.78) !important;
  backdrop-filter: blur(20px) saturate(160%);
  -webkit-backdrop-filter: blur(20px) saturate(160%);
  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.45);
}

/* ================= 玻璃拟态 ================= */
[id^="apx-glass"] {
  backdrop-filter: blur(18px) saturate(150%);
  -webkit-backdrop-filter: blur(18px) saturate(150%);
}

/* 渐变描边卡片（余额卡）—— 浅色下是极淡的纵向渐变（仍是 linear-gradient，
   与深色的霓虹描边同构），保证浅/深两套主题下这块卡片的形态一致。 */
[id^="apx-grad-border"] {
  border: 1px solid var(--apx-border) !important;
  background-color: var(--apx-card-solid) !important;
  background-image: linear-gradient(180deg, var(--apx-card-solid) 0%, var(--apx-card-alt) 100%) !important;
  box-shadow: var(--apx-shadow-md);
}
[data-theme="dark"] [id^="apx-grad-border"] {
  border: 1px solid transparent !important;
  background-color: transparent !important;
  background-image:
    linear-gradient(rgba(255, 255, 255, 0.045), rgba(255, 255, 255, 0.02)),
    linear-gradient(135deg, rgba(34, 211, 238, 0.85), rgba(167, 139, 250, 0.7) 45%, rgba(52, 211, 153, 0.8)) !important;
  background-origin: border-box;
  background-clip: padding-box, border-box;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.02);
}

/* 渐变文字 —— 两套主题都保留 background-clip:text（形态一致），
   浅色用「青→翠绿」的深色渐变（白底上对比度 ≥ AA），深色用霓虹渐变。 */
[id^="apx-grad-text"] {
  background-image: linear-gradient(100deg, #0E7490 0%, #0A6E40 60%, #0A6E40 100%) !important;
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent !important;
  font-weight: 800;
}
[data-theme="dark"] [id^="apx-grad-text"] {
  background-image: linear-gradient(100deg, #67E8F9 0%, #A78BFA 48%, #34D399 100%) !important;
  font-family: ui-monospace, SFMono-Regular, 'JetBrains Mono', Menlo, Consolas, monospace !important;
  letter-spacing: -0.02em;
}
[data-theme="dark"] [id^="apx-grad-text"] * { color: transparent !important; }

/* ================= 对话区（不再伪装终端）================= */
[id^="apx-term"] {
  background-color: transparent !important;
  border-color: transparent !important;
  border-radius: 0 !important;
  box-shadow: none !important;
}

/* ================= 按钮 ================= */
[id^="apx-send"] {
  background-color: var(--apx-accent) !important;
  background-image: none !important;
  color: var(--apx-on-accent) !important;
  box-shadow: var(--apx-shadow-sm);
  transition: transform 0.16s ease, box-shadow 0.16s ease, filter 0.16s ease;
}
[id^="apx-send"]:hover {
  filter: brightness(1.06);
  transform: translateY(-1px);
  box-shadow: var(--apx-shadow-md);
}
[id^="apx-send"]:active { transform: translateY(0) scale(0.985); }
[id^="apx-send-disabled"] { filter: saturate(0.25) brightness(0.72); }

/* 悬停发光（药丸按钮 / 小卡片）*/
[id^="apx-glow"] {
  transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease, background-color 0.18s ease;
}
[id^="apx-glow"]:hover {
  transform: translateY(-1px);
  border-color: var(--apx-accent) !important;
  box-shadow: 0 0 0 1px var(--apx-accent-soft), var(--apx-shadow-md);
}

/* ================= 状态指示 ================= */
[id^="apx-dot-live"] {
  box-shadow: 0 0 0 0 var(--apx-accent);
  animation: apx-breathe 2.2s ease-out infinite;
}
[id^="apx-dot-alert"] {
  box-shadow: 0 0 0 0 var(--apx-danger);
  animation: apx-breathe 1.7s ease-out infinite;
}
@keyframes apx-breathe {
  0%   { box-shadow: 0 0 0 0 var(--apx-accent-soft); opacity: 1; }
  70%  { box-shadow: 0 0 0 8px rgba(0, 0, 0, 0); opacity: 0.7; }
  100% { box-shadow: 0 0 0 0 var(--apx-accent-soft); opacity: 1; }
}
@keyframes apx-breathe-alert {
  0%   { box-shadow: 0 0 0 0 var(--apx-danger-soft); opacity: 1; }
  70%  { box-shadow: 0 0 0 7px rgba(0, 0, 0, 0); opacity: 0.7; }
  100% { box-shadow: 0 0 0 0 var(--apx-danger-soft); opacity: 1; }
}
[id^="apx-dot-alert"] { animation-name: apx-breathe-alert; }

/* ================= Toast ================= */
[id^="apx-toast"] {
  position: fixed !important;
  top: auto !important;
  bottom: 24px;
  right: 24px;
  left: auto;
  z-index: 9999;
  max-width: min(360px, calc(100vw - 32px));
  background-color: var(--apx-card-solid) !important;
  backdrop-filter: blur(18px) saturate(160%);
  -webkit-backdrop-filter: blur(18px) saturate(160%);
  border: 1px solid var(--apx-warn) !important;
  border-radius: 14px !important;
  box-shadow: var(--apx-shadow-lg);
  pointer-events: none;
  animation: apx-toast-in 0.42s cubic-bezier(0.16, 1, 0.3, 1);
}
[id^="apx-toast"] > * { pointer-events: auto; }
@keyframes apx-toast-in {
  from { opacity: 0; transform: translateY(16px) scale(0.96); }
  to   { opacity: 1; transform: none; }
}

/* ================= 弹窗 ================= */
[id^="apx-modal"] {
  background-color: var(--apx-overlay) !important;
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}
[id^="apx-modal-card"] {
  background-color: var(--apx-card-solid) !important;
  backdrop-filter: blur(20px) saturate(150%);
  -webkit-backdrop-filter: blur(20px) saturate(150%);
  border: 1px solid var(--apx-border) !important;
  box-shadow: var(--apx-shadow-lg);
}

/* ================= 细节 ================= */
[id^="apx-mono"] {
  font-family: ui-monospace, SFMono-Regular, 'JetBrains Mono', Menlo, Consolas, monospace !important;
}
[id^="apx-caps"] {
  letter-spacing: 0.16em !important;
  text-transform: uppercase;
}
[id^="apx-eyebrow"] {
  letter-spacing: 0.14em !important;
  text-transform: uppercase;
  font-size: 12px !important;
  font-weight: 700 !important;
}

/* ================= 阶段二十八 · 工作台（Gemini 式双栏）================= */
/* ⚠️ 必须用 **精确 id**（#apx-ws）而不是前缀选择器 [id^="apx-ws"]：
      前缀选择器会把 apx-ws-sidebar / apx-ws-topbar / apx-ws-stream 一并命中，
      于是「高度 100vh」会砸到顶栏上（顶栏直接撑满整屏）。
      下面的 [id^="apx-ws-xxx"] 都是**各自独立**的前缀，互不干扰。 */
#apx-ws {
  height: 100vh !important;
  max-height: 100vh !important;
  overflow: hidden !important;
}
[id^="apx-ws-sidebar"] {
  background-color: var(--apx-sidebar-bg) !important;
  border-right-color: var(--apx-border) !important;
}
[id^="apx-ws-main"] {
  background-color: var(--apx-bg) !important;
}
[id^="apx-ws-topbar"] {
  background-color: var(--apx-bg) !important;
  border-bottom-color: var(--apx-border) !important;
}
[id^="apx-ws-stream"] {
  background-color: var(--apx-bg) !important;
}
/* 会话条目：当前激活 = 柔和胶囊高亮 */
[id^="apx-ws-session"] {
  background-color: transparent !important;
  border-radius: 999px !important;
}
[id^="apx-ws-session-active"] {
  background-color: var(--apx-session-active) !important;
}
[id^="apx-ws-composer"] {
  background-color: var(--apx-card-solid) !important;
  border: 1px solid var(--apx-capsule-border) !important;
  border-radius: 24px !important;
  box-shadow: var(--apx-capsule-shadow) !important;
}
[id^="apx-ws-bubble-user"] {
  background-color: var(--apx-pill) !important;
  color: var(--apx-pill-ink) !important;
}
/* 悬浮输入舱上方的浮层（P28.2：统一走 apx-popover-* 前缀）*/
[id^="apx-popover"] {
  background-color: var(--apx-menu-bg) !important;
  border: 1px solid var(--apx-capsule-border) !important;
  border-radius: 16px !important;
  box-shadow: var(--apx-shadow-lg) !important;
}
/* DePIN 实测回执条 */
[id^="apx-ws-receipt"] {
  background-color: var(--apx-card-alt) !important;
  border: 1px solid var(--apx-border) !important;
  border-radius: 12px !important;
}

/* ============ 阶段二十八补丁 P28.2 · 侧边栏 / 输入舱 ============ */

/* 新对话行（去噪：从实心绿胶囊改成透明轻量行）*/
[id^="apx-ws-newchat"] {
  background-color: transparent !important;
  color: var(--apx-text-body) !important;
  border-radius: 999px !important;
}
[id^="apx-ws-newchat"]:hover { background-color: var(--apx-nav-hover) !important; }

/* 功能导航行 */
[id^="apx-ws-navitem"] {
  background-color: transparent !important;
  border-radius: 999px !important;
}
[id^="apx-ws-navitem"]:hover { background-color: var(--apx-nav-hover) !important; }

/* 侧边栏底部"无框融合条" —— 只有一条极淡顶线，底色与侧栏同色 */
[id^="apx-ws-account"] {
  background-color: transparent !important;
  border-top: 1px solid var(--apx-side-divider) !important;
}

/* 图标按钮（36×36 圆形命中区，透明底 + 柔和悬停）*/
[id^="apx-iconbtn"] {
  background-color: transparent !important;
  border-radius: 999px !important;
  transition: background-color 0.14s ease;
}
[id^="apx-iconbtn"]:hover { background-color: var(--apx-icon-hover) !important; }
[id^="apx-iconbtn"][disabled] { opacity: 0.45 !important; cursor: not-allowed; }

/* 工具条上的模型胶囊 */
[id^="apx-ws-modelchip"] {
  background-color: var(--apx-chip-bg) !important;
  border-radius: 999px !important;
  transition: background-color 0.14s ease;
}
[id^="apx-ws-modelchip"]:hover { background-color: var(--apx-chip-hover) !important; }

/* 会话删除按钮：仅在悬停 / 聚焦时出现 */
[id^="apx-ws-session-del"] {
  opacity: 0 !important;
  transition: opacity 0.12s ease;
}
[id^="apx-ws-session-row"]:hover [id^="apx-ws-session-del"],
[id^="apx-ws-session-del"]:focus,
[id^="apx-ws-session-del"]:focus-within {
  opacity: 1 !important;
}

/* 发送按钮：空输入 = 柔灰；有输入 = 实心 */
[id^="apx-ws-send"] {
  background-color: var(--apx-send-idle) !important;
  transition: background-color 0.14s ease;
}
[id^="apx-ws-send"][data-ready="1"] { background-color: var(--apx-send-active) !important; }

/* 停止按钮（流式中）—— 单独 id，避免被上面的 send 规则覆盖 */
[id^="apx-ws-stop"] {
  background-color: var(--apx-danger) !important;
}

/* 模型菜单的滚动区：最多占 52vh，剩下的留给底部固定行 */
[id^="apx-ws-modelscroll"] {
  max-height: 52vh !important;
}

/* 「+」按钮展开态：轻微高亮（旋转由 RN transform 负责）*/
[id^="apx-iconbtn"][data-open="1"] { background-color: var(--apx-icon-hover) !important; }

/* 滚动进入时的轻微上浮 */
@keyframes apx-rise {
  from { opacity: 0; transform: translateY(10px); }
  to   { opacity: 1; transform: none; }
}
[id^="apx-rise"] { animation: apx-rise 0.45s cubic-bezier(0.16, 1, 0.3, 1) both; }
`;

/**
 * 注入 Web 主题样式表。
 *
 * 幂等：重复调用只会把 <style> 移到 <head> 末尾，不会重复插入。
 * 非 Web 平台（iOS / Android）直接跳过 —— 那里由 RN StyleSheet 兜底。
 */
export function injectWebTheme(): void {
  if (Platform.OS !== 'web') return;
  if (typeof document === 'undefined') return;

  let el = document.querySelector<HTMLStyleElement>(`style[${STYLE_ATTR}]`);
  if (!el) {
    el = document.createElement('style');
    el.setAttribute(STYLE_ATTR, '1');
    el.textContent = WEB_THEME_CSS;
  }
  // 重新 append 会把节点移到 <head> 末尾 —— 源码顺序更靠后，同优先级时胜出
  document.head.appendChild(el);
}

// ---------------------------------------------------------------------------
// 模块副作用：**首帧之前**把主题属性写到 <html> 上。
//
// 为什么必须放在模块顶层（而不是 App 的 useEffect 里）：
//   深色用户刷新页面时，若等到 React 挂载后才写 data-theme，
//   浏览器会先用 :root（浅色）画一帧再翻转 —— 观感上就是「白闪」。
//   这里是同步的模块副作用，早于任何绘制。
// ---------------------------------------------------------------------------
if (Platform.OS === 'web' && typeof document !== 'undefined') {
  applyThemeMode(readStoredThemeMode());
}
