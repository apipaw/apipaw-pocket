import { create } from 'zustand';

/**
 * 阶段二十八 P1 · 工作台外壳状态
 * --------------------------------
 * 只有两件事，但都必须**跨组件**才能实现，所以单独放一个极小的 store：
 *
 * ① `view` —— 买家对话台 / 业主·创作者后台。
 *    初值由**域名**决定（见 `resolveInitialWorkspaceView`）：
 *      · `console.apipaw.com` 或 `?view=console` → 业主后台；
 *      · `pocket.apipaw.com` / 本地 localhost     → 买家对话台。
 *    两边都能一键互切（不刷新、不跳域名）。
 *
 * ② `composerFocusTick` —— 「请聚焦输入框」的信号。
 *    触发方在**兄弟组件**（侧边栏「+ 发起新对话」、模型市场「用这个模型开始对话」），
 *    接收方是聊天面板里的 TextInput。用自增计数而不是布尔量，
 *    是为了连续触发时也能生效（布尔量置 true→true 不会触发 effect）。
 */

export type WorkspaceView = 'buyer' | 'owner';

/**
 * 解析初始视图。
 *
 * 口径（任务书 P0 §「双站默认入口分流」）：
 *   · URL 带 `?view=console` → 业主后台（**显式优先于域名**）；
 *   · URL 带 `?view=buyer`   → 买家对话台；
 *   · 域名以 `console.` 开头  → 业主后台；
 *   · 其余（pocket.apipaw.com / localhost）→ 买家对话台。
 */
export const resolveInitialWorkspaceView = (): WorkspaceView => {
  if (typeof window === 'undefined') return 'buyer';
  try {
    const params = new URLSearchParams(window.location.search || '');
    const explicit = params.get('view');
    if (explicit === 'console') return 'owner';
    if (explicit === 'buyer') return 'buyer';
    const host = (window.location.hostname || '').toLowerCase();
    if (host.startsWith('console.')) return 'owner';
    return 'buyer';
  } catch {
    return 'buyer';
  }
};

interface WorkspaceState {
  view: WorkspaceView;
  setView: (view: WorkspaceView) => void;

  composerFocusTick: number;
  requestComposerFocus: () => void;

  /**
   * 「导出 OpenAI API 代码」弹窗的打开信号。
   *
   * 为什么用计数而不是布尔量：触发方在**顶栏**（兄弟组件），接收方是
   * PlaygroundCard 里的懒加载弹窗；布尔量置 true→true 不会触发 effect，
   * 连续两次点击就丢一次。用自增计数与 composerFocusTick 同一套口径。
   */
  exportCodeTick: number;
  requestExportCode: () => void;

  /**
   * 「打开完整模型市场」弹窗的打开信号。
   *
   * 触发方在 `PlaygroundCard` 的模型菜单底部（「浏览全部模型市场」），
   * 接收方是 `App.tsx` 里的懒加载 `ModelMarketModal` —— 兄弟组件，
   * 所以同样用自增计数。
   */
  modelMarketTick: number;
  requestModelMarket: () => void;

  /**
   * 当前打开的浮层（弹出菜单）标识 —— **全局唯一**。
   *
   * 为什么放在 store 而不是各组件自己的 useState：
   * 侧栏设置菜单、顶栏「⋯」、输入舱的「+」与模型菜单**互相排斥**
   * （Gemini / Material 的行为：开一个就关掉另一个）。
   * 各组件各管各的 state ⇒ 必然出现"两个菜单同时开着、叠在一起"。
   * ⇒ 用一个全局 `openPopover` 表达"此刻只有这一个浮层开着"，
   *    组件渲染时判断 `openPopover === '我的名字'`。
   *
   * 取值：`'sidebar-settings' | 'topbar-more' | 'composer-tools' | 'composer-model'`
   */
  openPopover: string | null;
  setOpenPopover: (id: string | null) => void;
  /** 切换：同一个 id 再点一次 ⇒ 关闭 */
  togglePopover: (id: string) => void;
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  view: resolveInitialWorkspaceView(),
  setView: (view) => set({ view }),

  composerFocusTick: 0,
  requestComposerFocus: () => set({ composerFocusTick: get().composerFocusTick + 1 }),

  exportCodeTick: 0,
  requestExportCode: () => set({ exportCodeTick: get().exportCodeTick + 1 }),

  modelMarketTick: 0,
  requestModelMarket: () => set({ modelMarketTick: get().modelMarketTick + 1 }),

  openPopover: null,
  setOpenPopover: (id) => set({ openPopover: id }),
  togglePopover: (id) => set({ openPopover: get().openPopover === id ? null : id }),
}));
