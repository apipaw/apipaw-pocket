import { create } from 'zustand';
import { applyThemeMode, readStoredThemeMode, THEME_STORAGE_KEY, WebThemeMode } from '../ui/webTheme';

/**
 * 主题状态 —— 浅色白底默认 / 深色一键切换。
 *
 * 为什么要独立于 `usePawStore`
 * ----------------------------
 * 主题是**纯展示偏好**，与身份、余额、密钥无关；而且它需要在**首帧之前**
 * 就把 `data-theme` 写到 `<html>` 上（见 `webTheme.ts` 的模块副作用）。
 * 放进 zustand 是为了给 React 组件一个可订阅的入口 —— 组件读 `mode`
 * 只是为了决定按钮显示 ☀ 还是 🌙，真正的换肤由 CSS 变量完成。
 *
 * 持久化口径
 * ----------
 *   · 键名 `apipaw_theme`（任务书约定），值 `'light' | 'dark'`；
 *   · 默认 `'light'` —— 浅色白底是本轮的默认形态；
 *   · 写入失败（隐私模式）静默降级为「仅本次会话有效」，不抛错。
 */
interface ThemeState {
  mode: WebThemeMode;
  /** 切换浅色 / 深色 */
  toggle: () => void;
  /** 直接设定（供「跟随系统」之类的入口用） */
  setMode: (mode: WebThemeMode) => void;
}

const persistMode = (mode: WebThemeMode): void => {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(THEME_STORAGE_KEY, mode);
    }
  } catch {
    /* 隐私模式 —— 仅内存生效，不打扰用户 */
  }
};

export const useThemeStore = create<ThemeState>((set, get) => ({
  mode: readStoredThemeMode(),

  toggle: () => {
    const next: WebThemeMode = get().mode === 'dark' ? 'light' : 'dark';
    get().setMode(next);
  },

  setMode: (mode) => {
    persistMode(mode);
    applyThemeMode(mode);
    set({ mode });
  },
}));

/**
 * 非 React 场景（如模块顶层）读取当前主题。
 *
 * 组件里请用 `useThemeStore((s) => s.mode)` —— 那才是可订阅的入口。
 */
export const currentThemeMode = (): WebThemeMode => useThemeStore.getState().mode;
