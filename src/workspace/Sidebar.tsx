import React, { useCallback, useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { colors, fontSize, radius, spacing } from '../theme';
import type { ChatSession } from '../store/useChatStore';
import { useThemeStore } from '../store/useThemeStore';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { usePopoverDismiss } from '../hooks/usePopoverDismiss';
import {
  IconBrand,
  IconClose,
  IconKey,
  IconModels,
  IconMoon,
  IconNewChat,
  IconNodes,
  IconSearch,
  IconSettings,
  IconSidebarToggle,
  IconSun,
  IconWalletCard,
} from '../components/Icons';

/**
 * 阶段二十八补丁 P28.2 · 左侧边栏（零穿帮重写）
 * ============================================
 *
 * 展开态（264px）
 * -------------
 *   ① 顶栏（56px）—— 品牌标记 + 「APIPaw」+ 两个图标按钮（搜索 / 折叠）
 *                     ⚠️ **删掉了旧的「DECENTRALIZED COMPUTE」副标题**
 *                        —— 它在 264px 宽度下必然被截断成「DECENTRALIZED…」。
 *   ② 「发起新对话」—— 从实心绿胶囊改成**透明轻量行**（去噪）
 *   ③ 功能导航（4 项）—— 全部换成线性 SVG 图标
 *   ④ 历史会话 —— 独立滚动区；删除按钮**仅在悬停 / 聚焦时出现**
 *   ⑤ 底部账户条 —— **无框融合**（只有一条极淡顶线），右侧一枚设置图标
 *
 * 收起态（68px 桌面轨道）
 * -----------------------
 *   ⚠️ **绝不渲染**：品牌文字、搜索框、导航文字、**整个历史会话列表**、
 *      余额与密钥文本 —— 旧版把会话列表也塞进了 68px 轨道，
 *      于是出现「半截蓝色胶囊 + 半截 ×」的经典穿帮。
 *   ⇒ 只有一列图标：顶部折叠按钮 → 新对话 + 4 个导航 → 底部设置。
 *
 * 浮层纪律（P28.2）
 * ---------------
 *   · 底部设置菜单**向上弹出**；
 *   · 全站浮层互斥（`useWorkspaceStore.openPopover`）；
 *   · 点击外部 / Esc 关闭（`usePopoverDismiss`）。
 */

/**
 * RNW 专属：`title` 不是 RN 的 `ViewProps`，但 react-native-web 会把它
 * **原样透传到 DOM**（`<div title="…">`）⇒ 浏览器原生 tooltip。
 * 原生端没有这个 prop，故做一次类型断言（与 `CreatorListingEntryCard` 同一套路）。
 */
const titleAttr = (title: string) =>
  ({ title } as unknown as React.ComponentProps<typeof TouchableOpacity>);

export interface SidebarProps {
  collapsed: boolean;
  /** 移动端抽屉模式：会话列表默认全展开，且不需要折叠按钮 */
  mobile: boolean;
  sessions: ChatSession[];
  activeId: string;
  onSelectSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onNewChat: () => void;
  onToggleCollapse: () => void;
  onOpenModels: () => void;
  onOpenApiKey: () => void;
  onOpenBalance: () => void;
  onOpenNetwork: () => void;
  onOpenDeveloper: () => void;
  /** 业主口令解锁 / 退出 */
  onOpenPasskey: () => void;
  onSwitchToOwner: () => void;
  /** 当前是否已解锁业主视角（决定菜单里显示「解锁」还是「退出」） */
  ownerUnlocked: boolean;
  balanceUsd: number;
  maskedKey: string;
  /** 当前密钥是否已配置（未配置时账户条要给出提示） */
  hasKey: boolean;
}

/** 功能导航（图标 + 文案）—— 收起态只渲染图标。 */
const NAV_ITEMS = [
  { key: 'models', label: '模型市场', testID: 'ws-nav-models' },
  { key: 'apikey', label: 'API 密钥与接入', testID: 'ws-nav-apikey' },
  { key: 'balance', label: '余额与充值码', testID: 'ws-nav-balance' },
  { key: 'network', label: '全网节点与分账公示', testID: 'ws-nav-network' },
] as const;

export const Sidebar: React.FC<SidebarProps> = ({
  collapsed,
  mobile,
  sessions,
  activeId,
  onSelectSession,
  onDeleteSession,
  onNewChat,
  onToggleCollapse,
  onOpenModels,
  onOpenApiKey,
  onOpenBalance,
  onOpenNetwork,
  onOpenDeveloper,
  onOpenPasskey,
  onSwitchToOwner,
  ownerUnlocked,
  balanceUsd,
  maskedKey,
  hasKey,
}) => {
  const themeMode = useThemeStore((s) => s.mode);
  const toggleTheme = useThemeStore((s) => s.toggle);
  const openPopover = useWorkspaceStore((s) => s.openPopover);
  const togglePopover = useWorkspaceStore((s) => s.togglePopover);
  const setOpenPopover = useWorkspaceStore((s) => s.setOpenPopover);

  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');

  const settingsOpen = openPopover === 'sidebar-settings';

  const closeSettings = useCallback(() => setOpenPopover(null), [setOpenPopover]);
  usePopoverDismiss(settingsOpen, closeSettings);

  const navIcon = (key: string) => {
    if (key === 'models') return <IconModels size={20} color={colors.textSecondary} />;
    if (key === 'apikey') return <IconKey size={20} color={colors.textSecondary} />;
    if (key === 'balance') return <IconWalletCard size={20} color={colors.textSecondary} />;
    return <IconNodes size={20} color={colors.textSecondary} />;
  };

  const navHandler = useMemo(
    () =>
      ({
        models: onOpenModels,
        apikey: onOpenApiKey,
        balance: onOpenBalance,
        network: onOpenNetwork,
      } as Record<string, () => void>),
    [onOpenModels, onOpenApiKey, onOpenBalance, onOpenNetwork],
  );

  /** 搜索过滤：命中标题或消息正文 */
  const visibleSessions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((s) => {
      if (s.title.toLowerCase().includes(q)) return true;
      return s.messages.some((m) => m.content.toLowerCase().includes(q));
    });
  }, [sessions, query]);

  /* ------------------------------------------------------------------ *
   *  收起态（68px 纯图标轨道）
   * ------------------------------------------------------------------ */
  if (collapsed) {
    return (
      <View style={[styles.sidebar, styles.sidebarCollapsed]} id="apx-ws-sidebar">
        <TouchableOpacity
          style={styles.railBtn}
          onPress={onToggleCollapse}
          activeOpacity={0.7}
          testID="ws-sidebar-expand"
          accessibilityLabel="展开侧边栏"
          id="apx-railbtn-expand"
          {...titleAttr('展开侧边栏')}
        >
          <IconSidebarToggle size={20} color={colors.textSecondary} />
        </TouchableOpacity>

        <View style={styles.railGroup}>
          <TouchableOpacity
            style={styles.railBtn}
            onPress={onNewChat}
            activeOpacity={0.7}
            testID="ws-new-chat"
            accessibilityLabel="发起新对话"
            id="apx-railbtn-newchat"
            {...titleAttr('发起新对话')}
          >
            <IconNewChat size={20} color={colors.textSecondary} />
          </TouchableOpacity>

          {NAV_ITEMS.map((item) => (
            <TouchableOpacity
              key={item.key}
              style={styles.railBtn}
              onPress={navHandler[item.key]}
              activeOpacity={0.7}
              testID={item.testID}
              accessibilityLabel={item.label}
              id={`apx-railbtn-${item.key}`}
              {...titleAttr(item.label)}
            >
              {navIcon(item.key)}
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.railSpacer} />

        <TouchableOpacity
          style={styles.railBtn}
          onPress={() => togglePopover('sidebar-settings')}
          activeOpacity={0.7}
          testID="ws-settings-toggle"
          accessibilityLabel="设置"
          id="apx-railbtn-settings"
          {...titleAttr('设置')}
        >
          <IconSettings size={20} color={colors.textSecondary} />
        </TouchableOpacity>

        {settingsOpen ? (
          <View style={styles.railMenu} id="apx-popover-sidebar-settings" testID="ws-settings-panel">
            <TouchableOpacity
              style={styles.railMenuItem}
              onPress={() => {
                closeSettings();
                onOpenBalance();
              }}
              activeOpacity={0.7}
              testID="ws-menu-balance"
            >
              <IconWalletCard size={18} color={colors.textSecondary} />
              <Text style={styles.railMenuText} numberOfLines={1}>余额与兑换充值码</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.railMenuItem}
              onPress={() => {
                closeSettings();
                toggleTheme();
              }}
              activeOpacity={0.7}
              testID="ws-theme-toggle"
              accessibilityLabel={themeMode === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
            >
              {themeMode === 'dark' ? (
                <IconSun size={18} color={colors.textSecondary} />
              ) : (
                <IconMoon size={18} color={colors.textSecondary} />
              )}
              <Text style={styles.railMenuText} numberOfLines={1}>
                {themeMode === 'dark' ? '浅色外观' : '深色外观'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.railMenuItem}
              onPress={() => {
                closeSettings();
                onOpenApiKey();
              }}
              activeOpacity={0.7}
              testID="ws-menu-apikey"
            >
              <IconKey size={18} color={colors.textSecondary} />
              <Text style={styles.railMenuText} numberOfLines={1}>API 密钥设置</Text>
            </TouchableOpacity>
            <View style={styles.menuDivider} />
            <TouchableOpacity
              style={styles.railMenuItem}
              onPress={() => {
                closeSettings();
                onSwitchToOwner();
              }}
              activeOpacity={0.7}
              testID="ws-switch-owner"
            >
              <IconModels size={18} color={colors.textSecondary} />
              <Text style={styles.railMenuText} numberOfLines={1}>切换至业主·创作者后台</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>
    );
  }

  /* ------------------------------------------------------------------ *
   *  展开态（264px）
   * ------------------------------------------------------------------ */
  return (
    <View style={styles.sidebar} id="apx-ws-sidebar">
      {/* ---------------- ① 顶栏 ---------------- */}
      <View style={styles.brandRow}>
        <View style={styles.brandMark}>
          <IconBrand size={24} color={colors.accent} />
        </View>
        <Text style={styles.brandTitle} numberOfLines={1}>APIPaw</Text>
        <View style={styles.brandActions}>
          <TouchableOpacity
            style={[styles.iconBtn, mobile && styles.iconBtnMobile]}
            onPress={() => setSearchOpen((v) => !v)}
            activeOpacity={0.7}
            testID="ws-search-toggle"
            accessibilityLabel="搜索历史会话"
            id="apx-iconbtn-search"
          >
            <IconSearch size={20} color={colors.textSecondary} />
          </TouchableOpacity>
          {!mobile ? (
            <TouchableOpacity
              style={[styles.iconBtn, mobile && styles.iconBtnMobile]}
              onPress={onToggleCollapse}
              activeOpacity={0.7}
              testID="ws-collapse-toggle"
              accessibilityLabel="折叠侧边栏"
              id="apx-iconbtn-collapse"
            >
              <IconSidebarToggle size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {/* ---------------- 搜索框（默认收起）---------------- */}
      {searchOpen ? (
        <View style={styles.searchWrap}>
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="搜索历史会话"
            placeholderTextColor={colors.placeholder}
            autoCapitalize="none"
            autoCorrect={false}
            testID="ws-search-input"
          />
          {query.length > 0 ? (
            <TouchableOpacity
              style={styles.searchClear}
              onPress={() => setQuery('')}
              activeOpacity={0.7}
              testID="ws-search-clear"
              accessibilityLabel="清空搜索"
              id="apx-iconbtn-search-clear"
            >
              <IconClose size={16} color={colors.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {/* ---------------- ② 主行动（去噪：透明轻量行）---------------- */}
      <TouchableOpacity
        style={styles.newChatBtn}
        onPress={onNewChat}
        activeOpacity={0.75}
        id="apx-ws-newchat"
        testID="ws-new-chat"
        accessibilityLabel="发起新对话"
      >
        <IconNewChat size={20} color={colors.textBody} />
        <Text style={styles.newChatText} numberOfLines={1}>
          发起新对话
        </Text>
      </TouchableOpacity>

      {/* ---------------- ③ 功能导航（4 项）---------------- */}
      <View style={styles.navWrap}>
        {NAV_ITEMS.map((item) => (
          <TouchableOpacity
            key={item.key}
            style={styles.navItem}
            onPress={navHandler[item.key]}
            activeOpacity={0.75}
            id={`apx-ws-navitem-${item.key}`}
            testID={item.testID}
            accessibilityLabel={item.label}
          >
            {navIcon(item.key)}
            <Text style={styles.navLabel} numberOfLines={1}>
              {item.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* ---------------- ④ 历史会话 ---------------- */}
      <Text style={styles.sectionTitle} numberOfLines={1}>
        历史会话
      </Text>
      <ScrollView
        style={styles.sessionsScroll}
        contentContainerStyle={styles.sessionsContent}
        showsVerticalScrollIndicator={false}
      >
        {visibleSessions.length === 0 ? (
          <Text style={styles.sessionsEmpty}>
            {query ? '没有匹配的会话' : '还没有会话 —— 点「发起新对话」开始'}
          </Text>
        ) : null}
        {visibleSessions.map((s) => {
          const active = s.id === activeId;
          return (
            <View
              key={s.id}
              style={styles.sessionRow}
              id={`apx-ws-session-row-${s.id}`}
            >
              <TouchableOpacity
                style={[styles.sessionItem, active && styles.sessionItemActive]}
                onPress={() => onSelectSession(s.id)}
                activeOpacity={0.75}
                id={active ? 'apx-ws-session-active' : 'apx-ws-session'}
                testID={`ws-session-${s.id}`}
                accessibilityLabel={s.title}
              >
                <Text
                  style={[styles.sessionTitle, active && styles.sessionTitleActive]}
                  numberOfLines={1}
                >
                  {s.title}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.sessionDelete}
                onPress={() => onDeleteSession(s.id)}
                activeOpacity={0.7}
                testID={`ws-session-delete-${s.id}`}
                accessibilityLabel="删除会话"
                id={`apx-ws-session-del-${s.id}`}
              >
                <IconClose size={16} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
          );
        })}
      </ScrollView>

      {/* ---------------- ⑤ 底部账户条（无框融合）---------------- */}
      <View style={styles.accountBar} id="apx-ws-account">
        <TouchableOpacity
          style={styles.accountLeft}
          onPress={onOpenBalance}
          activeOpacity={0.75}
          testID="ws-topup-btn"
          accessibilityLabel="余额与充值码"
        >
          <View style={styles.accountAvatar}>
            <IconWalletCard size={16} color={colors.accentInk} />
          </View>
          <View style={styles.accountTextCol}>
            <Text style={styles.accountBalance} testID="ws-account-balance" numberOfLines={1}>
              ${balanceUsd.toFixed(2)} USD
            </Text>
            <Text style={styles.accountKey} testID="ws-account-key" numberOfLines={1}>
              {hasKey ? maskedKey : '点击配置密钥'}
            </Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.iconBtn, mobile && styles.iconBtnMobile]}
          onPress={() => togglePopover('sidebar-settings')}
          activeOpacity={0.7}
          testID="ws-settings-toggle"
          accessibilityLabel="设置"
          id="apx-iconbtn-settings"
        >
          <IconSettings size={20} color={colors.textSecondary} />
        </TouchableOpacity>

        {/* 设置菜单（向上弹出） */}
        {settingsOpen ? (
          <View
            style={styles.settingsMenu}
            id="apx-popover-sidebar-settings"
            testID="ws-settings-panel"
          >
            <TouchableOpacity
              style={styles.settingsItem}
              onPress={() => {
                closeSettings();
                onOpenBalance();
              }}
              activeOpacity={0.75}
              testID="ws-menu-balance"
            >
              <IconWalletCard size={18} color={colors.textSecondary} />
              <Text style={styles.settingsItemText} numberOfLines={1}>余额与兑换充值码</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.settingsItem}
              onPress={() => {
                closeSettings();
                toggleTheme();
              }}
              activeOpacity={0.75}
              testID="ws-theme-toggle"
              accessibilityLabel={themeMode === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
            >
              {themeMode === 'dark' ? (
                <IconSun size={18} color={colors.textSecondary} />
              ) : (
                <IconMoon size={18} color={colors.textSecondary} />
              )}
              <Text style={styles.settingsItemText} numberOfLines={1}>
                {themeMode === 'dark' ? '浅色外观' : '深色外观'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.settingsItem}
              onPress={() => {
                closeSettings();
                onOpenApiKey();
              }}
              activeOpacity={0.75}
              testID="ws-menu-apikey"
            >
              <IconKey size={18} color={colors.textSecondary} />
              <Text style={styles.settingsItemText} numberOfLines={1}>API 密钥设置</Text>
            </TouchableOpacity>
            <View style={styles.menuDivider} />
            <TouchableOpacity
              style={styles.settingsItem}
              onPress={() => {
                closeSettings();
                onSwitchToOwner();
              }}
              activeOpacity={0.75}
              testID="ws-switch-owner"
            >
              <IconModels size={18} color={colors.textSecondary} />
              <Text style={styles.settingsItemText} numberOfLines={1}>切换至业主·创作者后台</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.settingsItem}
              onPress={() => {
                closeSettings();
                onOpenPasskey();
              }}
              activeOpacity={0.75}
              testID="ws-menu-passkey"
            >
              <IconKey size={18} color={colors.textSecondary} />
              <Text style={styles.settingsItemText} numberOfLines={1}>
                {ownerUnlocked ? '退出业主口令' : '业主口令解锁'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.settingsItem}
              onPress={() => {
                closeSettings();
                onOpenDeveloper();
              }}
              activeOpacity={0.75}
              testID="ws-open-developer"
            >
              <IconModels size={18} color={colors.textSecondary} />
              <Text style={styles.settingsItemText} numberOfLines={1}>开发者面板（用量 / 账本 / 风控）</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  sidebar: {
    width: 264,
    height: '100%',
    borderRightWidth: 1,
    borderRightColor: colors.border,
    backgroundColor: colors.card,
    paddingHorizontal: spacing.sm,
    paddingTop: 0,
    paddingBottom: spacing.sm,
    gap: spacing.sm,
    overflow: 'hidden',
  },
  /** 桌面收起轨道：68px，**只放图标** */
  sidebarCollapsed: {
    width: 68,
    paddingHorizontal: spacing.xs,
    alignItems: 'center',
    gap: spacing.xs,
    paddingTop: spacing.sm,
    /**
     * ⚠️ 收起态必须允许浮层溢出轨道 ——
     *    设置菜单（232px）要挂在轨道**右侧**，若沿用展开态的 `overflow:hidden`
     *    就会被裁成 64px 宽的一条 ⇒ 经典「半截菜单」穿帮。
     */
    overflow: 'visible',
  },

  /* ---- ① 顶栏 ---- */
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    height: 56,
    paddingHorizontal: spacing.xs,
  },
  brandMark: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '700', flexShrink: 1 },
  brandActions: { flexDirection: 'row', alignItems: 'center', gap: 2, marginLeft: 'auto' },
  /** 36×36 圆形命中区（移动端 ≥ 40px） */
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  /** 移动端（抽屉态）触控命中区放大到 40×40 */
  iconBtnMobile: { width: 40, height: 40 },

  /* ---- 搜索 ---- */
  searchWrap: { position: 'relative' },
  searchInput: {
    backgroundColor: colors.cardSolid,
    borderWidth: 1,
    borderColor: colors.capsuleBorder,
    borderRadius: radius.pill,
    paddingLeft: spacing.md,
    paddingRight: 36,
    paddingVertical: 7,
    color: colors.textPrimary,
    fontSize: fontSize.sm,
    // @ts-expect-error RN Web 专属：去掉浏览器默认聚焦描边
    outlineStyle: 'none',
  },
  searchClear: {
    position: 'absolute',
    right: 4,
    top: 4,
    width: 28,
    height: 28,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* ---- ② 主行动（透明轻量行）---- */
  newChatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    height: 40,
    borderRadius: 999,
    paddingHorizontal: spacing.md,
  },
  newChatText: { color: colors.textBody, fontSize: fontSize.md, fontWeight: '600', flexShrink: 1 },

  /* ---- ③ 功能导航 ---- */
  navWrap: { gap: 2 },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    height: 40,
    paddingHorizontal: spacing.md,
    borderRadius: 999,
  },
  navLabel: { color: colors.textBody, fontSize: fontSize.md, fontWeight: '600', flexShrink: 1 },

  /* ---- ④ 历史会话 ---- */
  sectionTitle: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: 6,
  },
  sessionsScroll: { flex: 1, minHeight: 60 },
  sessionsContent: { gap: 2, paddingBottom: spacing.sm },
  sessionsEmpty: {
    color: colors.textMuted,
    fontSize: fontSize.xs,
    lineHeight: 18,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  sessionRow: { flexDirection: 'row', alignItems: 'center' },
  sessionItem: {
    flex: 1,
    height: 38,
    paddingHorizontal: spacing.md,
    borderRadius: 999,
    justifyContent: 'center',
  },
  sessionItemActive: { backgroundColor: colors.sessionActive },
  sessionTitle: { color: colors.textBody, fontSize: fontSize.sm, fontWeight: '600' },
  sessionTitleActive: { color: colors.sessionActiveInk, fontWeight: '800' },
  sessionDelete: {
    width: 28,
    height: 28,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* ---- ⑤ 底部账户条（无框融合）---- */
  accountBar: {
    borderTopWidth: 1,
    borderTopColor: colors.sideDivider,
    paddingTop: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  accountLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 2,
    borderRadius: 999,
    paddingHorizontal: 2,
    minWidth: 0,
  },
  accountAvatar: {
    width: 32,
    height: 32,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accentSoft,
  },
  accountTextCol: { flex: 1, minWidth: 0 },
  accountBalance: { color: colors.textPrimary, fontSize: 13, fontWeight: '700' },
  accountKey: { color: colors.textMuted, fontSize: 11 },

  /* ---- 设置菜单（向上弹出）---- */
  settingsMenu: {
    position: 'absolute',
    bottom: 56,
    right: spacing.sm,
    width: 244,
    backgroundColor: colors.menuBg,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.capsuleBorder,
    paddingVertical: 6,
    gap: 2,
    zIndex: 90,
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  settingsItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    height: 44,
    paddingHorizontal: spacing.md,
  },
  settingsItemText: { color: colors.textBody, fontSize: 14, fontWeight: '600', flexShrink: 1 },
  menuDivider: {
    height: 1,
    backgroundColor: colors.divider,
    marginVertical: 4,
    marginHorizontal: spacing.md,
  },

  /* ---- 收起轨道 ---- */
  railGroup: { alignItems: 'center', gap: spacing.xs, marginTop: spacing.sm },
  railBtn: {
    width: 40,
    height: 40,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  railSpacer: { flex: 1 },
  railMenu: {
    position: 'absolute',
    bottom: 8,
    /** 挂在 68px 轨道**右侧**（不裁切） */
    left: 72,
    width: 232,
    backgroundColor: colors.menuBg,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.capsuleBorder,
    paddingVertical: 6,
    gap: 2,
    zIndex: 90,
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  railMenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    height: 44,
    paddingHorizontal: spacing.md,
  },
  railMenuText: { color: colors.textBody, fontSize: 14, fontWeight: '600', flexShrink: 1 },
});

export default Sidebar;
