import { useEffect } from 'react';

/**
 * 阶段二十八补丁 P28.2 · 浮层统一关闭行为
 * =========================================
 *
 * 全站所有「向上弹出的浮层」（侧栏设置菜单、顶栏「⋯」、输入舱的「+」与模型菜单）
 * 必须遵守同一套关闭规则：
 *
 *   ① **互斥** —— 同一时刻最多一个浮层（由 `useWorkspaceStore.openPopover` 保证）；
 *   ② **点击外部关闭**；
 *   ③ **Esc 关闭**；
 *   ④ **不得溢出视口**（由各浮层自己的定位 + `maxWidth` 保证）。
 *
 * 为什么用 DOM 事件而不是 RN 的 `Pressable` 遮罩
 * ---------------------------------------------
 * RN 的遮罩层只能盖住**自己的父容器**：
 *   · 侧栏菜单的父容器是侧栏（宽 264px）⇒ 点主区域关不掉；
 *   · 顶栏菜单的父容器是顶栏（高 56px）⇒ 点页面下方关不掉。
 * 而"点页面任何空白处都关掉"天然是**文档级**语义 ⇒ 直接监听 `document`。
 *
 * ⚠️ Web 专属：原生端没有 `document`，此时跳过（原生端用各处的遮罩兜底）。
 *
 * "点在浮层内部不算外部"的判定
 * ----------------------------
 * 每个浮层容器都带一个 `id`（统一 `apx-popover-*` 前缀），
 * 这里用 `closest('[id^="apx-popover-"]')` 判定 —— 用 `id` 而不是 `data-*`，
 * 是因为 react-native-web 对 `id` 的支持有明确保证。
 */

/** 判定事件目标是否落在某个浮层内部。 */
const isInsidePopover = (target: EventTarget | null): boolean => {
  const el = target as Element | null;
  if (!el || typeof el.closest !== 'function') return false;
  return !!el.closest('[id^="apx-popover-"]');
};

export function usePopoverDismiss(active: boolean, onDismiss: () => void): void {
  useEffect(() => {
    if (!active) return;
    if (typeof document === 'undefined') return;

    const onPointerDown = (e: Event) => {
      if (isInsidePopover(e.target)) return;
      onDismiss();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Esc') {
        onDismiss();
      }
    };

    // `true` = 捕获阶段 —— 必须早于浮层内部的 onPress 处理，
    // 否则点在浮层里的按钮上会先被当成"外部点击"而关掉菜单。
    document.addEventListener('mousedown', onPointerDown, true);
    document.addEventListener('touchstart', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown, true);
      document.removeEventListener('touchstart', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [active, onDismiss]);
}

export default usePopoverDismiss;
