/**
 * 阶段二十八补丁 P28.2 · 统一线性 SVG 图标库
 * =============================================
 *
 * 为什么不再用 Unicode 符号当图标
 * ------------------------------
 * 旧的 `◈ ◎ ⬡ « » ⌕ ☰ ✨ ⋯ ↑ ↓ ⚙` 这类字符有三个硬伤：
 *   ① 跨平台字形不一致（Windows 的 ⬡ 与 macOS 的 ⬡ 完全是两回事）；
 *   ② 无法控制笔画粗细 / 颜色 / 尺寸，永远是"彩色 emoji"或"系统符号"；
 *   ③ 屏幕阅读器会念出"白菱形""黑手风琴"之类无意义的词。
 * ⇒ 全部换成**手写的极简线性 SVG**：24×24 网格、`fill="none"`、
 *   `stroke="currentColor"`、`strokeWidth=1.75`、圆角端点。
 *
 * 依赖纪律
 * --------
 *   · **零新增 npm 依赖** —— 只用仓里已经有的 `react-native-svg`
 *     （阶段十九为了二维码就已经引入了，QA 单元测试还锁着它的行为）；
 *   · 全部路径**手写**，不引入任何图标库（lucide / heroicons 一律不用）。
 *
 * 体积纪律
 * --------
 *   整套图标库 gzip 后增量控制在 **≤ 1.5 KB**（CI 的 340KB 闸门是硬指标）。
 *   为此：路径尽量短、复用同一个 `<Path>` 的多段 `d`、不引入 defs/gradient。
 *
 * 颜色纪律
 * --------
 *   一律 `currentColor` + CSS 变量（`var(--apx-*)`）：
 *   Web 端把颜色写在 `<svg>` 的 `style.color` 上，DOM 里的 `currentColor`
 *   自动跟随主题；原生端走 `react-native-svg` 的 `color` prop。
 */

import React from 'react';
import { Platform, View, ViewStyle, StyleProp } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

export interface IconProps {
  /** 边长（px），默认 20 */
  size?: number;
  /**
   * 描边色。默认 `currentColor`（继承父级文字色）。
   * ⚠️ Web 端允许传 CSS 变量（`var(--apx-text-secondary)`）——
   *    会写进 `<svg style="color: …">`，`currentColor` 自动跟随主题。
   */
  color?: string;
  /** 笔画粗细，默认 1.75 */
  strokeWidth?: number;
  /** Web 端附加 class（原生端忽略） */
  className?: string;
  style?: StyleProp<ViewStyle>;
  /** 需要被 e2e 定位时传入（会包一层 View 以产出 data-testid） */
  testID?: string;
}

interface BaseProps extends IconProps {
  children: React.ReactNode;
}

/**
 * 所有图标的公共外壳。
 *
 * ⚠️ `color` 同时给到 `color` prop 与 `style.color`：
 *    · 原生 `react-native-svg` 认 `color` prop（内部转成 currentColor 画刷）；
 *    · Web 端 `react-native-svg` 直接落 DOM，`<svg color="…">` 是合法的
 *      SVG *presentation attribute*；同时 `style.color` 优先级更高，双保险。
 */
const IconBase: React.FC<BaseProps> = ({
  size = 20,
  color = 'currentColor',
  strokeWidth = 1.75,
  className,
  style,
  testID,
  children,
}) => {
  const svg = (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      color={color}
      style={[{ color }, style] as unknown as StyleProp<ViewStyle>}
      {...(Platform.OS === 'web' && className ? { className } : {})}
    >
      {children}
    </Svg>
  );

  // 需要 e2e 定位时包一层 View —— react-native-svg 在 Web 端会把
  // `testID` 原样透传成 DOM 的 `testid`（**不是** `data-testid`），
  // 所以统一用 RNW 的 View 来产出标准的 data-testid。
  if (!testID) return svg;
  return (
    <View testID={testID} style={{ width: size, height: size }}>
      {svg}
    </View>
  );
};

/* ------------------------------------------------------------------ *
 *  ① 导航 / 品牌
 * ------------------------------------------------------------------ */

/** APIPaw 品牌标记（圆角方框 + 爪印） */
export const IconBrand: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <Rect x="3" y="3" width="18" height="18" rx="6" />
    <Circle cx="8.6" cy="9.4" r="1.5" fill="currentColor" stroke="none" />
    <Circle cx="15.4" cy="9.4" r="1.5" fill="currentColor" stroke="none" />
    <Path d="M8 15.6a4 4 0 0 1 8 0" />
  </IconBase>
);

/** 搜索（放大镜） */
export const IconSearch: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <Circle cx="11" cy="11" r="7" />
    <Path d="M16.5 16.5 21 21" />
  </IconBase>
);

/** 侧栏折叠 / 展开（面板 + 竖分隔线） */
export const IconSidebarToggle: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <Rect x="3" y="4" width="18" height="16" rx="3" />
    <Path d="M9.5 4v16" />
  </IconBase>
);

/** 新建对话（画笔 + 横线） */
export const IconNewChat: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <Path d="M12 20h8" />
    <Path d="M16.4 3.6a2.1 2.1 0 0 1 3 3L7.4 18.6 3 20l1.4-4.4Z" />
  </IconBase>
);

/** 模型市场（立方体 / 分层） */
export const IconModels: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <Path d="M12 3 4 7v10l8 4 8-4V7Z" />
    <Path d="m4 7 8 4 8-4" />
    <Path d="M12 21V11" />
  </IconBase>
);

/** API 密钥（钥匙） */
export const IconKey: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <Circle cx="8" cy="12" r="4" />
    <Path d="M12 12h8M17 12v3M20 12v2" />
  </IconBase>
);

/** 钱包（卡片） */
export const IconWalletCard: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <Rect x="3" y="6" width="18" height="13" rx="2.5" />
    <Path d="M3 10.5h18" />
    <Path d="M16.6 14.6h.01" />
  </IconBase>
);

/** 全网节点（三角拓扑） */
export const IconNodes: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <Circle cx="6" cy="6" r="2.5" />
    <Circle cx="18" cy="6" r="2.5" />
    <Circle cx="12" cy="18" r="2.5" />
    <Path d="M8.5 6h7M7.7 7.7l3.1 8M16.3 7.7l-3.1 8" />
  </IconBase>
);

/** 菜单（汉堡） */
export const IconMenu: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <Path d="M4 7h16M4 12h16M4 17h16" />
  </IconBase>
);

/* ------------------------------------------------------------------ *
 *  ② 通用动作
 * ------------------------------------------------------------------ */

/** 关闭 */
export const IconClose: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <Path d="m6 6 12 12M18 6 6 18" />
  </IconBase>
);

/** 加号 */
export const IconPlus: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <Path d="M12 5v14M5 12h14" />
  </IconBase>
);

/** 向上箭头（发送）—— 笔画更重一点，视觉上像"主行动" */
export const IconArrowUp: React.FC<IconProps> = (p) => (
  <IconBase strokeWidth={2.2} {...p}>
    <Path d="M12 19V5" />
    <Path d="m5 12 7-7 7 7" />
  </IconBase>
);

/** 停止（方块） */
export const IconStop: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <Rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor" stroke="none" />
  </IconBase>
);

/** 更多（竖三点） */
export const IconMoreVert: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <Circle cx="12" cy="5" r="1.5" fill="currentColor" stroke="none" />
    <Circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
    <Circle cx="12" cy="19" r="1.5" fill="currentColor" stroke="none" />
  </IconBase>
);

/** 下拉箭头 */
export const IconChevronDown: React.FC<IconProps> = (p) => (
  <IconBase size={16} {...p}>
    <Path d="m6 9 6 6 6-6" />
  </IconBase>
);

/** 右箭头 */
export const IconChevronRight: React.FC<IconProps> = (p) => (
  <IconBase size={16} {...p}>
    <Path d="m9 6 6 6-6 6" />
  </IconBase>
);

/** 对勾 */
export const IconCheck: React.FC<IconProps> = (p) => (
  <IconBase size={16} {...p}>
    <Path d="m4 12.5 5 5L20 6.5" />
  </IconBase>
);

/** 复制 */
export const IconCopy: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <Rect x="9" y="9" width="11" height="11" rx="2.5" />
    <Path d="M5.5 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v.5" />
  </IconBase>
);

/** 外部链接 */
export const IconExternalLink: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <Path d="M14 4h6v6" />
    <Path d="M20 4 10 14" />
    <Path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
  </IconBase>
);

/** 警示（三角） */
export const IconAlert: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <Path d="M10.3 4.3 2.6 18a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 4.3a2 2 0 0 0-3.4 0Z" />
    <Path d="M12 9.5v4" />
    <Path d="M12 17h.01" />
  </IconBase>
);

/** 盾牌（安全 / 口令） */
export const IconShield: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <Path d="M12 3 5 6v6c0 4.4 2.9 7.6 7 9 4.1-1.4 7-4.6 7-9V6Z" />
    <Path d="m9 12 2 2 4-4" />
  </IconBase>
);

/* ------------------------------------------------------------------ *
 *  ③ 设置 / 工具
 * ------------------------------------------------------------------ */

/** 设置（齿轮） */
export const IconSettings: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <Circle cx="12" cy="12" r="3.2" />
    <Path d="M12 2.6v2.6M12 18.8v2.6M2.6 12h2.6M18.8 12h2.6M5.3 5.3l1.9 1.9M16.8 16.8l1.9 1.9M18.7 5.3l-1.9 1.9M7.2 16.8l-1.9 1.9" />
  </IconBase>
);

/** 采样参数（推子） */
export const IconSliders: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <Path d="M4 8h8M16 8h4M4 16h4M12 16h8" />
    <Circle cx="14" cy="8" r="2" />
    <Circle cx="10" cy="16" r="2" />
  </IconBase>
);

/** 黄金记忆（星芒） */
export const IconSparkles: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <Path d="M12 3.5 13.9 9l5.5 1.9-5.5 1.9L12 18.3l-1.9-5.5L4.6 10.9 10.1 9Z" />
    <Path d="m18.2 15.4.6 1.8 1.8.6-1.8.6-.6 1.8-.6-1.8-1.8-.6 1.8-.6Z" />
  </IconBase>
);

/** 代码 */
export const IconCode: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <Path d="m8 8-4 4 4 4" />
    <Path d="m16 8 4 4-4 4" />
    <Path d="m13.5 5-3 14" />
  </IconBase>
);

/* ------------------------------------------------------------------ *
 *  ④ 主题 / 反馈
 * ------------------------------------------------------------------ */

/** 太阳（浅色模式） */
export const IconSun: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <Circle cx="12" cy="12" r="4" />
    <Path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.2 5.2l1.4 1.4M17.4 17.4l1.4 1.4M18.8 5.2l-1.4 1.4M6.6 17.4l-1.4 1.4" />
  </IconBase>
);

/** 月亮（深色模式） */
export const IconMoon: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <Path d="M20.5 14.3A8.5 8.5 0 0 1 9.7 3.5a8.5 8.5 0 1 0 10.8 10.8Z" />
  </IconBase>
);

/** 点赞 */
export const IconThumbUp: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <Path d="M7 21V10l5-8a2.2 2.2 0 0 1 2.2 2.8L13 9h5.5A2.5 2.5 0 0 1 21 11.5 9 9 0 0 1 12 21H7Z" />
    <Path d="M7 10H4.5A1.5 1.5 0 0 0 3 11.5v8A1.5 1.5 0 0 0 4.5 21H7" />
  </IconBase>
);

/** 点踩 */
export const IconThumbDown: React.FC<IconProps> = (p) => (
  <IconBase {...p}>
    <Path d="M17 3v11l-5 8a2.2 2.2 0 0 1-2.2-2.8L11 15H5.5A2.5 2.5 0 0 1 3 12.5 9 9 0 0 1 12 3h5Z" />
    <Path d="M17 14h2.5A1.5 1.5 0 0 0 21 12.5v-8A1.5 1.5 0 0 0 19.5 3H17" />
  </IconBase>
);

export default IconBase;
