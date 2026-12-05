import React, { useMemo, useState } from 'react';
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

/**
 * 阶段二十八 P1 · 左侧边栏（Gemini 式）
 * ------------------------------------
 * 结构（自上而下）：
 *   ① 顶栏   —— Logo + 品牌名 + 「搜索历史」+「折叠侧边栏」
 *   ② 主行动 —— 「+ 发起新对话」（醒目圆角按钮）
 *   ③ 功能导航 —— 4 项（模型市场 / API 密钥与接入 / 余额与充值码 / 全网节点与分账公示）
 *   ④ 历史会话 —— 独立 overflow-y 滚动区，激活项用柔和胶囊高亮
 *   ⑤ 底部账户条 —— 余额 + 密钥尾号 + 充值 + 主题切换 + 更多
 *
 * 纪律：
 *   · 底部账户条**吸底**，不随会话列表滚动；
 *   · 所有可点元素都有 `testID`（e2e 契约）；
 *   · 移动端（< 1024px）由父级以抽屉形式呈现，本组件只负责内容。
 */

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
  onSwitchToOwner: () => void;
  balanceUsd: number;
  maskedKey: string;
  /** 当前密钥是否已配置（未配置时账户条要给出提示） */
  hasKey: boolean;
}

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
  onSwitchToOwner,
  balanceUsd,
  maskedKey,
  hasKey,
}) => {
  const themeMode = useThemeStore((s) => s.mode);
  const toggleTheme = useThemeStore((s) => s.toggle);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);

  const navItems = useMemo(
    () => [
      { key: 'models', label: '模型市场', glyph: '◈', testID: 'ws-nav-models', onPress: onOpenModels },
      { key: 'apikey', label: 'API 密钥与接入', glyph: '⚿', testID: 'ws-nav-apikey', onPress: onOpenApiKey },
      { key: 'balance', label: '余额与充值码', glyph: '◎', testID: 'ws-nav-balance', onPress: onOpenBalance },
      { key: 'network', label: '全网节点与分账公示', glyph: '⬡', testID: 'ws-nav-network', onPress: onOpenNetwork },
    ],
    [onOpenModels, onOpenApiKey, onOpenBalance, onOpenNetwork],
  );

  /** 搜索过滤：命中标题或消息正文（取前几条消息的摘要） */
  const visibleSessions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((s) => {
      if (s.title.toLowerCase().includes(q)) return true;
      return s.messages.some((m) => m.content.toLowerCase().includes(q));
    });
  }, [sessions, query]);

  const body = (
    <>
      {/* ---------------- ① 顶栏 ---------------- */}
      <View style={styles.brandRow}>
        <View style={styles.brandMark}>
          <Text style={styles.brandMarkText}>◆</Text>
        </View>
        {!collapsed && (
          <View style={styles.brandTextCol}>
            <Text style={styles.brandTitle} numberOfLines={1}>APIPaw Pocket</Text>
            <Text style={styles.brandSub} numberOfLines={1}>DECENTRALIZED COMPUTE</Text>
          </View>
        )}
        <View style={styles.brandActions}>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => setSearchOpen((v) => !v)}
            activeOpacity={0.75}
            testID="ws-search-toggle"
          >
            <Text style={styles.iconBtnText}>⌕</Text>
          </TouchableOpacity>
          {!mobile && (
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={onToggleCollapse}
              activeOpacity={0.75}
              testID="ws-collapse-toggle"
            >
              <Text style={styles.iconBtnText}>{collapsed ? '»' : '«'}</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* ---------------- 搜索框（默认收起）---------------- */}
      {searchOpen && (
        <View style={styles.searchWrap}>
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="搜索历史会话"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            testID="ws-search-input"
          />
          {query.length > 0 && (
            <TouchableOpacity
              style={styles.searchClear}
              onPress={() => setQuery('')}
              activeOpacity={0.75}
              testID="ws-search-clear"
            >
              <Text style={styles.searchClearText}>✕</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* ---------------- ② 主行动 ---------------- */}
      <TouchableOpacity
        style={[styles.newChatBtn, collapsed && styles.newChatBtnCollapsed]}
        onPress={onNewChat}
        activeOpacity={0.85}
        id="apx-ws-newchat"
        testID="ws-new-chat"
      >
        <Text style={styles.newChatText} numberOfLines={1}>
          {collapsed ? '+' : '+ 发起新对话'}
        </Text>
      </TouchableOpacity>

      {/* ---------------- ③ 功能导航（4 项）---------------- */}
      <View style={styles.navWrap}>
        {navItems.map((item) => (
          <TouchableOpacity
            key={item.key}
            style={[styles.navItem, collapsed && styles.navItemCollapsed]}
            onPress={item.onPress}
            activeOpacity={0.75}
            id={`apx-ws-navitem-${item.key}`}
            testID={item.testID}
          >
            <Text style={styles.navGlyph}>{item.glyph}</Text>
            {!collapsed && (
              <Text style={styles.navLabel} numberOfLines={1}>
                {item.label}
              </Text>
            )}
          </TouchableOpacity>
        ))}
      </View>

      {/* ---------------- ④ 历史会话 ---------------- */}
      {!collapsed && (
        <Text style={styles.sectionTitle} numberOfLines={1}>
          历史会话
        </Text>
      )}
      <ScrollView
        style={styles.sessionsScroll}
        contentContainerStyle={styles.sessionsContent}
        showsVerticalScrollIndicator={false}
      >
        {visibleSessions.length === 0 && !collapsed ? (
          <Text style={styles.sessionsEmpty}>
            {query ? '没有匹配的会话' : '还没有会话 —— 点「发起新对话」开始'}
          </Text>
        ) : null}
        {visibleSessions.map((s) => {
          const active = s.id === activeId;
          return (
            <View key={s.id} style={styles.sessionRow}>
              <TouchableOpacity
                style={[
                  styles.sessionItem,
                  active && styles.sessionItemActive,
                ]}
                onPress={() => onSelectSession(s.id)}
                activeOpacity={0.75}
                id={active ? 'apx-ws-session-active' : 'apx-ws-session'}
                testID={`ws-session-${s.id}`}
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
                activeOpacity={0.75}
                testID={`ws-session-delete-${s.id}`}
              >
                <Text style={styles.sessionDeleteText}>✕</Text>
              </TouchableOpacity>
            </View>
          );
        })}
      </ScrollView>

      {/* ---------------- ⑤ 底部账户条（吸底）---------------- */}
      <View style={styles.accountBar} id="apx-ws-account">
        {!collapsed && (
          <>
            <View style={styles.accountTop}>
              <Text style={styles.accountBalance} testID="ws-account-balance">
                ${balanceUsd.toFixed(2)} USD
              </Text>
              <TouchableOpacity
                style={styles.topupBtn}
                onPress={onOpenBalance}
                activeOpacity={0.8}
                testID="ws-topup-btn"
              >
                <Text style={styles.topupText}>充值</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.accountKey} testID="ws-account-key" numberOfLines={1}>
              {hasKey ? maskedKey : '未配置密钥'}
            </Text>
          </>
        )}
        <View style={styles.accountActions}>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={toggleTheme}
            activeOpacity={0.75}
            testID="ws-theme-toggle"
            accessibilityLabel={themeMode === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
          >
            <Text style={styles.iconBtnText}>{themeMode === 'dark' ? '🌙' : '☀'}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => setMoreOpen((v) => !v)}
            activeOpacity={0.75}
            testID="ws-more-menu"
          >
            <Text style={styles.iconBtnText}>⋯</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* 更多菜单 */}
      {moreOpen && (
        <View style={styles.moreMenu} testID="ws-more-menu-panel">
          <TouchableOpacity
            style={styles.moreItem}
            onPress={() => {
              setMoreOpen(false);
              onSwitchToOwner();
            }}
            activeOpacity={0.75}
            testID="ws-switch-owner"
          >
            <Text style={styles.moreItemText}>切换至业主/创作者后台</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.moreItem}
            onPress={() => {
              setMoreOpen(false);
              onOpenDeveloper();
            }}
            activeOpacity={0.75}
            testID="ws-open-developer"
          >
            <Text style={styles.moreItemText}>开发者面板（用量 / 账本 / 风控）</Text>
          </TouchableOpacity>
        </View>
      )}
    </>
  );

  return (
    <View style={[styles.sidebar, collapsed && styles.sidebarCollapsed]} id="apx-ws-sidebar">
      {body}
    </View>
  );
};

const styles = StyleSheet.create({
  sidebar: {
    width: 264,
    height: '100%',
    borderRightWidth: 1,
    borderRightColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    gap: spacing.md,
  },
  sidebarCollapsed: {
    width: 68,
    paddingHorizontal: spacing.sm,
    alignItems: 'center',
  },

  /* ---- ① 顶栏 ---- */
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 34 },
  brandMark: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accentSoft,
    borderWidth: 1,
    borderColor: colors.accent,
  },
  brandMarkText: { color: colors.accentInk, fontSize: 12 },
  brandTextCol: { flexShrink: 1, flex: 1 },
  brandTitle: { color: colors.textPrimary, fontSize: fontSize.lg, fontWeight: '800' },
  brandSub: {
    color: colors.textMuted,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  brandActions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  iconBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnText: { color: colors.textSecondary, fontSize: fontSize.md, fontWeight: '700' },

  /* ---- 搜索 ---- */
  searchWrap: { position: 'relative' },
  searchInput: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    color: colors.textPrimary,
    fontSize: fontSize.sm,
  },
  searchClear: { position: 'absolute', right: 8, top: 6 },
  searchClearText: { color: colors.textMuted, fontSize: fontSize.sm, fontWeight: '700' },

  /* ---- ② 主行动 ---- */
  newChatBtn: {
    backgroundColor: colors.accent,
    borderRadius: radius.pill,
    paddingVertical: 10,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
  },
  newChatBtnCollapsed: { paddingHorizontal: 0, width: 44 },
  newChatText: { color: colors.onAccent, fontSize: fontSize.md, fontWeight: '800' },

  /* ---- ③ 功能导航 ---- */
  navWrap: { gap: 2 },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 8,
    paddingHorizontal: spacing.md,
    borderRadius: 10,
  },
  navItemCollapsed: { paddingHorizontal: 0, width: 44, justifyContent: 'center' },
  navGlyph: { color: colors.textSecondary, fontSize: fontSize.md, width: 18, textAlign: 'center' },
  navLabel: { color: colors.textBody, fontSize: fontSize.md, fontWeight: '600', flexShrink: 1 },

  /* ---- ④ 历史会话 ---- */
  sectionTitle: {
    color: colors.textMuted,
    fontSize: fontSize.xs,
    fontWeight: '800',
    letterSpacing: 1,
    paddingHorizontal: spacing.md,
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
  sessionRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  sessionItem: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    justifyContent: 'center',
  },
  sessionItemActive: { backgroundColor: colors.pill },
  sessionTitle: { color: colors.textBody, fontSize: fontSize.sm, fontWeight: '600' },
  sessionTitleActive: { color: colors.pillInk, fontWeight: '800' },
  sessionDelete: {
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sessionDeleteText: { color: colors.textMuted, fontSize: fontSize.xs, fontWeight: '700' },

  /* ---- ⑤ 账户条 ---- */
  accountBar: {
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    paddingTop: spacing.sm,
    gap: 6,
  },
  accountTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  accountBalance: { color: colors.textPrimary, fontSize: fontSize.md, fontWeight: '800' },
  topupBtn: {
    backgroundColor: colors.accentSoft,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: colors.accent,
  },
  topupText: { color: colors.accentInk, fontSize: fontSize.xs, fontWeight: '800' },
  accountKey: { color: colors.textMuted, fontSize: fontSize.xs },
  accountActions: { flexDirection: 'row', alignItems: 'center', gap: 2 },

  /* ---- 更多菜单 ---- */
  moreMenu: {
    position: 'absolute',
    right: spacing.md,
    bottom: 92,
    minWidth: 230,
    backgroundColor: colors.cardSolid,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 4,
    gap: 2,
    zIndex: 40,
  },
  moreItem: { paddingVertical: 9, paddingHorizontal: spacing.md },
  moreItemText: { color: colors.textBody, fontSize: fontSize.sm, fontWeight: '600' },
});

export default Sidebar;
