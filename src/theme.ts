/**
 * APIPaw Pocket 设计令牌 —— 双主题（浅色白底默认 / 深色一键切换）
 *
 * 阶段二十八 P0 的核心决定
 * -----------------------
 * 1. **所有颜色一律走语义化 CSS 变量**（`var(--apx-*)`），不写死 hex。
 *    react-native-web 0.21 的 `normalizeColor` **显式支持** `var(...)`
 *    （见 node_modules/react-native-web/dist/modules/isWebColor/index.js：
 *      `color.indexOf('var(') === 0` 直接放行），
 *    因此**一个 CSS 变量表就能换掉整站配色** —— 30+ 个组件零改动跟随主题。
 *    这是本轮能做到「全局换肤而不用逐组件改造」的技术前提。
 *
 * 2. **原生端回退**：RN 没有 CSS 变量，`var(--apx-bg)` 在 iOS/Android 上非法。
 *    故按 `Platform.OS` 分叉：Web 用变量，原生用等价的深色字面量。
 *    （Web 产物是唯一部署目标，原生仅保证不崩、不白屏。）
 *
 * 3. **对比度纪律**：浅色主题下每一个**文字色**都必须对白底满足 WCAG AA（≥4.5:1）。
 *    点缀色（绿/紫/琥珀）拆成两支：
 *      · `--apx-accent` 等 —— 供**边框/圆点/图形**使用（不受文字对比度约束）；
 *      · `--apx-*-ink`   —— 供**文字**使用，保证 AA。
 *    这条纪律直接来自阶段二十八任务书「绝不出现白底浅灰字看不清」。
 *
 * 变量表本体在 `src/ui/webTheme.ts`（CSS 侧），这里是它的 TS 侧镜像。
 */

import { Platform } from 'react-native';

/** 主题模式 —— 浅色为默认（Gemini 桌面端质感）。 */
export type ThemeMode = 'light' | 'dark';

const isWeb = Platform.OS === 'web';

/**
 * Web 侧：语义化变量引用。
 *
 * ⚠️ 命名必须与 `src/ui/webTheme.ts` 里的 `--apx-*` 一一对应 ——
 *    少定义一个就会在浏览器里退化成 `transparent`（RNW 会把非法颜色丢掉）。
 */
const WEB_COLORS = {
  // ---- 背景层 ----
  bg: 'var(--apx-bg)',
  bgDeep: 'var(--apx-bg-deep)',
  bgElevated: 'var(--apx-bg-elevated)',

  // ---- 卡片层 ----
  card: 'var(--apx-card)',
  cardAlt: 'var(--apx-card-alt)',
  cardHover: 'var(--apx-card-hover)',
  cardSolid: 'var(--apx-card-solid)',

  border: 'var(--apx-border)',
  borderStrong: 'var(--apx-border-strong)',
  divider: 'var(--apx-divider)',

  // ---- 点缀色（图形用）----
  accent: 'var(--apx-accent)',
  accentSoft: 'var(--apx-accent-soft)',
  cyan: 'var(--apx-cyan)',
  cyanSoft: 'var(--apx-cyan-soft)',
  blue: 'var(--apx-blue)',
  purple: 'var(--apx-purple)',
  purpleSoft: 'var(--apx-purple-soft)',
  pink: 'var(--apx-pink)',
  warn: 'var(--apx-warn)',
  warnSoft: 'var(--apx-warn-soft)',
  danger: 'var(--apx-danger)',
  dangerSoft: 'var(--apx-danger-soft)',
  dangerDark: 'var(--apx-danger-dark)',
  resume: 'var(--apx-resume)',

  // ---- 点缀色（文字用，保证 AA）----
  accentInk: 'var(--apx-accent-ink)',
  cyanInk: 'var(--apx-cyan-ink)',
  purpleInk: 'var(--apx-purple-ink)',
  warnInk: 'var(--apx-warn-ink)',
  dangerInk: 'var(--apx-danger-ink)',
  /** 落在实心主按钮上的文字色 */
  onAccent: 'var(--apx-on-accent)',

  // ---- 文字层 ----
  textPrimary: 'var(--apx-text-primary)',
  textSecondary: 'var(--apx-text-secondary)',
  textBody: 'var(--apx-text-body)',
  textMuted: 'var(--apx-text-muted)',
  /** 输入框 / 代码块的等宽底色 */
  codeBg: 'var(--apx-code-bg)',

  // ---- 选中胶囊（当前会话 / 用户气泡）----
  pill: 'var(--apx-pill)',
  pillInk: 'var(--apx-pill-ink)',

  // ---- 阶段二十八补丁 P28.2 · Gemini 式输入舱 / 浮层 ----
  sessionActive: 'var(--apx-session-active)',
  sessionActiveInk: 'var(--apx-session-active-ink)',
  capsuleBorder: 'var(--apx-capsule-border)',
  capsuleShadow: 'var(--apx-capsule-shadow)',
  chipBg: 'var(--apx-chip-bg)',
  chipHover: 'var(--apx-chip-hover)',
  iconHover: 'var(--apx-icon-hover)',
  navHover: 'var(--apx-nav-hover)',
  menuBg: 'var(--apx-menu-bg)',
  placeholder: 'var(--apx-placeholder)',
  textFaint: 'var(--apx-text-faint)',
  sendIdle: 'var(--apx-send-idle)',
  sendIdleInk: 'var(--apx-send-idle-ink)',
  sendActive: 'var(--apx-send-active)',
  sendActiveInk: 'var(--apx-send-active-ink)',
  sideDivider: 'var(--apx-side-divider)',

  // ---- 图表色板 ----
  chartPrompt: 'var(--apx-chart-prompt)',
  chartCompletion: 'var(--apx-chart-completion)',
  chartBase: 'var(--apx-chart-base)',
  chartCreator: 'var(--apx-chart-creator)',
  chartGrid: 'var(--apx-chart-grid)',
} as const;

/**
 * 原生端：等价的深色字面量。
 *
 * 变量与 Web 侧**逐项同名**，保证原生不会出现 `undefined` 颜色。
 */
const NATIVE_COLORS = {
  bg: '#131314',
  bgDeep: '#0E0E0F',
  bgElevated: '#252627',

  card: '#1E1F20',
  cardAlt: '#252627',
  cardHover: '#2D2E2F',
  cardSolid: '#1E1F20',

  border: 'rgba(255, 255, 255, 0.10)',
  borderStrong: 'rgba(255, 255, 255, 0.18)',
  divider: 'rgba(255, 255, 255, 0.07)',

  accent: '#34D399',
  accentSoft: 'rgba(52, 211, 153, 0.14)',
  cyan: '#22D3EE',
  cyanSoft: 'rgba(34, 211, 238, 0.14)',
  blue: '#60A5FA',
  purple: '#A78BFA',
  purpleSoft: 'rgba(167, 139, 250, 0.16)',
  pink: '#F472B6',
  warn: '#FBBF24',
  warnSoft: 'rgba(251, 191, 36, 0.14)',
  danger: '#FB7185',
  dangerSoft: 'rgba(251, 113, 133, 0.14)',
  dangerDark: '#F43F5E',
  resume: '#10B981',

  accentInk: '#34D399',
  cyanInk: '#22D3EE',
  purpleInk: '#A78BFA',
  warnInk: '#FBBF24',
  dangerInk: '#FB7185',
  onAccent: '#06251A',

  textPrimary: '#E3E3E3',
  textSecondary: '#C4C7C5',
  textBody: '#D6D8D7',
  textMuted: '#9AA0A6',
  codeBg: '#0B0B0C',

  pill: '#26364F',
  pillInk: '#8AB4F8',

  sessionActive: '#004A77',
  sessionActiveInk: '#D3E3FD',
  capsuleBorder: '#333537',
  capsuleShadow: '0 2px 12px rgba(0, 0, 0, 0.45)',
  chipBg: '#2A2B2D',
  chipHover: '#34363A',
  iconHover: '#2D2F31',
  navHover: '#2D2F31',
  menuBg: '#28292A',
  placeholder: '#9AA0A6',
  textFaint: '#8E9499',
  sendIdle: '#3A3B3D',
  sendIdleInk: '#7C8287',
  sendActive: '#0D9488',
  sendActiveInk: '#FFFFFF',
  sideDivider: 'rgba(255, 255, 255, 0.08)',

  chartPrompt: '#22D3EE',
  chartCompletion: '#34D399',
  chartBase: '#60A5FA',
  chartCreator: '#FBBF24',
  chartGrid: 'rgba(255, 255, 255, 0.07)',
} as const;

export type ColorTokens = { -readonly [K in keyof typeof WEB_COLORS]: string };

export const colors: ColorTokens = (isWeb ? WEB_COLORS : NATIVE_COLORS) as ColorTokens;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  pill: 999,
} as const;

export const fontSize = {
  xs: 12,
  sm: 13,
  md: 14,
  lg: 16,
  /** 卡片标题级 */
  title: 18,
  xl: 20,
  /** KPI 主数值级（StatTile 的绝对视觉中心）*/
  metric: 30,
  xxl: 28,
  hero: 44,
} as const;

/**
 * 等宽字体栈 —— 数字、节点 ID、密钥片段等「机器感」文本统一用它。
 * RN 侧用 `fontFamily: 'monospace'`，Web 侧由 CSS 精确指定。
 */
export const monoFont = 'monospace';
