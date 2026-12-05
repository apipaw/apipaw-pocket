import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import {
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { hydrateSession, usePawStore } from './src/store/usePawStore';
import { useChatStore } from './src/store/useChatStore';
import { useWorkspaceStore } from './src/store/useWorkspaceStore';
import {
  fetchCreatorIdentity,
  fetchNetworkHealth,
  fetchUserUsage,
  NetworkHealth,
} from './src/api/cloudClient';
import PlaygroundCard from './src/components/PlaygroundCard';
import LazyMount from './src/components/LazyMount';
import { StatusDot, Toast } from './src/components/ui';
import { IconMenu, IconMoreVert } from './src/components/Icons';
import Sidebar from './src/workspace/Sidebar';
import { colors, fontSize, radius, spacing } from './src/theme';
import { usePopoverDismiss } from './src/hooks/usePopoverDismiss';
import { injectWebTheme } from './src/ui/webTheme';

/**
 * 阶段二十八 P1 · APIPaw Pocket 工作台外壳
 * ======================================
 *
 * 本文件只负责**外壳与路由**：
 *
 *   ┌ #apx-root ────────────────────────────────────────────┐
 *   │  #apx-ws  (100vh · overflow:hidden · 零外层滚动条)      │
 *   │   ├ #apx-ws-sidebar   264px 固定（可折叠）/ 移动端抽屉 │
 *   │   └ #apx-ws-main      flex:1                            │
 *   │     ├ #apx-ws-topbar  56px 极简顶栏                    │
 *   │     └ 内容区：买家 = PlaygroundCard / 业主 = OwnerConsole│
 *   └──────────────────────────────────────────────────────┘
 *
 * 为什么把业主后台整块拆出去
 * --------------------------
 * 那一屏要拉十几个 OWNER-only 接口、挂 20+ 张重卡片，而**绝大多数访客是买家**。
 * ⇒ `React.lazy` 切成异步 chunk，entry bundle 不再背这份重量（任务书 P0 体积闸门）。
 *
 * 双站默认入口分流（同一份 bundle）
 * --------------------------------
 *   · `console.apipaw.com`（或 `?view=console`）→ 业主/创作者后台；
 *   · `pocket.apipaw.com`（及本地 localhost）→ 买家对话台；
 *   · 两边都能一键互切，**不刷新、不跳域名**。
 *   判定逻辑见 `src/store/useWorkspaceStore.ts` 的 `resolveInitialWorkspaceView`。
 *
 * 阶段二十八补丁 P28.2 · 顶栏极简
 * ------------------------------
 *   右侧**严格只留两个元素**：
 *     ① 钱包胶囊（未连接 = 「连接钱包」软 pill；已连接 = 地址 pill）；
 *     ② 一枚 `IconMoreVert`（⋮）下拉，收纳全部低频入口
 *        （导出 API 代码 / 设置 API 密钥 / 切换后台 / 业主口令 / 开发者面板）。
 *   ⇒ 旧版直接摊在顶栏的「设置密钥 / 切换业主 / 口令解锁」三枚按钮**全部下沉**。
 *
 * CSP 纪律
 * --------
 * 本文件不产生任何内联 <script> 或内联事件处理器 —— 主题切换走 CSS 变量表
 * （`src/ui/webTheme.ts` 注入的 <style>，`style-src 'unsafe-inline'` 允许）。
 */

injectWebTheme();

// ----------------- 懒加载 chunk -----------------

const LazyOwnerConsole = lazy(() => import('./src/workspace/OwnerConsole'));
const LazyModelMarketModal = lazy(() => import('./src/workspace/ModelMarketModal'));
const LazyApiKeyModal = lazy(() => import('./src/workspace/ApiKeyModal'));
const LazyBalanceModal = lazy(() => import('./src/workspace/BalanceModal'));
const LazyNetworkDrawer = lazy(() => import('./src/workspace/NetworkDrawer'));
const LazyDeveloperDrawer = lazy(() => import('./src/workspace/DeveloperDrawer'));
const LazyWalletSessionModal = lazy(() => import('./src/workspace/WalletSessionModal'));
const LazyPasskeyModal = lazy(() => import('./src/workspace/PasskeyModal'));

/** 桌面侧栏固定宽度（任务书 P1）*/
const SIDEBAR_WIDTH = 264;
/** 抽屉 / 侧栏的折叠断点：窄于此宽度即进入「抽屉模式」*/
const NARROW_BREAKPOINT = 1024;
/** 顶栏高度（P28.2：52 → 56）*/
const TOPBAR_HEIGHT = 56;

export default function App() {
  const { width } = useWindowDimensions();
  const narrow = width < NARROW_BREAKPOINT;

  // ---- 身份 / 凭证 / 余额 ----
  const apiKey = usePawStore((s) => s.apiKey);
  const setApiKey = usePawStore((s) => s.setApiKey);
  const balanceUsd = usePawStore((s) => s.balanceUsd);
  const setBalanceUsd = usePawStore((s) => s.setBalanceUsd);
  const setDailyLimitUsd = usePawStore((s) => s.setDailyLimitUsd);
  const setCreatorIdentity = usePawStore((s) => s.setCreatorIdentity);
  const setRoleMode = usePawStore((s) => s.setRoleMode);
  const sessionToken = usePawStore((s) => s.sessionToken);
  const sessionWallet = usePawStore((s) => s.sessionWallet);
  const sessionRole = usePawStore((s) => s.sessionRole);

  // ---- 工作台外壳状态 ----
  const view = useWorkspaceStore((s) => s.view);
  const setView = useWorkspaceStore((s) => s.setView);
  const requestExportCode = useWorkspaceStore((s) => s.requestExportCode);
  const modelMarketTick = useWorkspaceStore((s) => s.modelMarketTick);
  const openPopover = useWorkspaceStore((s) => s.openPopover);
  const togglePopover = useWorkspaceStore((s) => s.togglePopover);
  const setOpenPopover = useWorkspaceStore((s) => s.setOpenPopover);

  // ---- 多会话 ----
  const sessions = useChatStore((s) => s.sessions);
  const activeId = useChatStore((s) => s.activeId);
  const setActive = useChatStore((s) => s.setActive);
  const deleteSession = useChatStore((s) => s.deleteSession);
  const createSession = useChatStore((s) => s.createSession);

  // ---- 局部 UI 状态 ----
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [keyModalVisible, setKeyModalVisible] = useState(false);
  const [walletModalVisible, setWalletModalVisible] = useState(false);
  const [passkeyModalVisible, setPasskeyModalVisible] = useState(false);
  const [modelsModalVisible, setModelsModalVisible] = useState(false);
  const [balanceModalVisible, setBalanceModalVisible] = useState(false);
  const [networkDrawerVisible, setNetworkDrawerVisible] = useState(false);
  const [developerDrawerVisible, setDeveloperDrawerVisible] = useState(false);
  const [network, setNetwork] = useState<NetworkHealth | null>(null);

  const maskedKey = apiKey ? `${apiKey.substring(0, 6)}••••${apiKey.slice(-4)}` : '未配置';

  // ----------------- 浮层（P28.2：全局互斥 + 外部点击 / Esc 关闭）-----------------

  const moreOpen = openPopover === 'topbar-more';
  const closeMore = useCallback(() => setOpenPopover(null), [setOpenPopover]);
  usePopoverDismiss(moreOpen, closeMore);

  // ----------------- 数据加载 -----------------

  const loadNetwork = useCallback(async () => {
    try {
      setNetwork(await fetchNetworkHealth());
    } catch (e) {
      console.log('加载网络健康度失败:', e);
    }
  }, []);

  const loadUsage = useCallback(async () => {
    try {
      const usage = await fetchUserUsage();
      setBalanceUsd(usage.balance_usd);
      setDailyLimitUsd(usage.daily_limit_usd);
    } catch (e) {
      console.log('加载账户额度失败:', e);
    }
  }, [setBalanceUsd, setDailyLimitUsd]);

  useEffect(() => {
    // 先恢复会话（原生端从 Keychain 读 JWT），再拉数据
    hydrateSession().then(() => {
      void loadUsage();
      void loadNetwork();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 挂载后把主题样式表挪到 <head> 末尾，保证与 RNW 原子类同优先级时本表胜出
  useEffect(() => {
    injectWebTheme();
  }, []);

  /**
   * **创作者身份绑定（阶段六 P3-3 · D3）** —— 钱包即身份。
   *
   * 会话一建立就把 `creatorWallet` / `creatorId` 换成**服务端权威**回填值，
   * 不再是本地硬编码的演示地址。
   */
  useEffect(() => {
    if (!sessionToken) {
      setCreatorIdentity('', '');
      return;
    }
    let cancelled = false;
    fetchCreatorIdentity()
      .then((identity) => {
        if (cancelled) return;
        setCreatorIdentity(identity.author_wallet, identity.creator_id);
      })
      .catch((e) => {
        if (!cancelled) {
          setCreatorIdentity('', '');
          console.log('创作者身份读取失败:', e);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [sessionToken, setCreatorIdentity]);

  // 输入舱的「浏览全部模型市场」⇒ 打开懒加载的完整市场弹窗
  useEffect(() => {
    if (!modelMarketTick) return;
    setModelsModalVisible(true);
  }, [modelMarketTick]);

  // ----------------- 视图切换 -----------------

  const switchView = useCallback(
    (next: 'buyer' | 'owner') => {
      setView(next);
      setRoleMode(next === 'owner' ? 'HOST' : 'BUYER');
      setOpenPopover(null);
      setDrawerOpen(false);
    },
    [setView, setRoleMode, setOpenPopover],
  );

  const handleNewChat = useCallback(() => {
    createSession();
    setDrawerOpen(false);
  }, [createSession]);

  const handleSelectSession = useCallback(
    (id: string) => {
      setActive(id);
      setDrawerOpen(false);
    },
    [setActive],
  );

  const handleDeleteSession = useCallback(
    (id: string) => {
      deleteSession(id);
    },
    [deleteSession],
  );

  const handleAdoptIssuedKey = useCallback(
    (issued: string) => {
      setApiKey(issued);
      setKeyModalVisible(false);
      void loadUsage();
    },
    [setApiKey, loadUsage],
  );

  const handleAutoSaveIssuedKey = useCallback(
    (issued: string) => {
      setApiKey(issued);
      void loadUsage();
    },
    [setApiKey, loadUsage],
  );

  const handleFaucetGranted = useCallback(
    (balance: number) => {
      setBalanceUsd(balance);
      void loadUsage();
    },
    [setBalanceUsd, loadUsage],
  );

  // ----------------- 派生数据 -----------------

  const onlineNodes = network?.online_nodes ?? 0;
  const depinText = useMemo(
    () => (onlineNodes > 0 ? `${onlineNodes} 节点在线` : '演示模式'),
    [onlineNodes],
  );

  const isOwner = view === 'owner';

  // ----------------- 侧栏 -----------------

  const sidebarNode = (mobile: boolean) => (
    <Sidebar
      collapsed={mobile ? false : sidebarCollapsed}
      mobile={mobile}
      sessions={sessions}
      activeId={activeId}
      onSelectSession={handleSelectSession}
      onDeleteSession={handleDeleteSession}
      onNewChat={handleNewChat}
      onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
      onOpenModels={() => setModelsModalVisible(true)}
      onOpenApiKey={() => setKeyModalVisible(true)}
      onOpenBalance={() => setBalanceModalVisible(true)}
      onOpenNetwork={() => setNetworkDrawerVisible(true)}
      onOpenDeveloper={() => setDeveloperDrawerVisible(true)}
      onOpenPasskey={() => setPasskeyModalVisible(true)}
      onSwitchToOwner={() => switchView('owner')}
      ownerUnlocked={sessionRole === 'OWNER'}
      balanceUsd={balanceUsd}
      maskedKey={maskedKey}
      hasKey={!!apiKey}
    />
  );

  return (
    <SafeAreaView style={styles.root} id="apx-root">
      <StatusBar barStyle="light-content" />

      {/* ================= 工作台外壳 ================= */}
      <View style={styles.shell} id="apx-ws">
        {/* ---- 桌面侧栏（固定 264px，可折叠）---- */}
        {!narrow ? sidebarNode(false) : null}

        {/* ---- 移动端抽屉 ---- */}
        {narrow && drawerOpen ? (
          <>
            <TouchableOpacity
              style={styles.drawerBackdrop}
              onPress={() => setDrawerOpen(false)}
              activeOpacity={1}
              testID="ws-drawer-backdrop"
            />
            <View style={styles.drawer} testID="ws-drawer">
              {sidebarNode(true)}
            </View>
          </>
        ) : null}

        {/* ---- 主区域 ---- */}
        <View style={styles.main} id="apx-ws-main">
          {/* ---------- 极简顶栏（56px）---------- */}
          <View style={styles.topbar} id="apx-ws-topbar">
            <View style={styles.topbarLeft}>
              {/* 移动端唯一的抽屉入口（桌面收起态的展开入口在侧栏轨道顶部，不重复出现）*/}
              {narrow ? (
                <TouchableOpacity
                  style={[styles.iconBtn, narrow && styles.iconBtnMobile]}
                  onPress={() => setDrawerOpen(true)}
                  activeOpacity={0.75}
                  testID="ws-hamburger"
                  accessibilityLabel="打开侧边栏"
                  id="apx-iconbtn-menu"
                >
                  <IconMenu size={20} color={colors.textSecondary} />
                </TouchableOpacity>
              ) : null}

              {/* DePIN 状态胶囊 —— 点开看全网节点与分账公示 */}
              <TouchableOpacity
                style={styles.depinCapsule}
                onPress={() => setNetworkDrawerVisible(true)}
                activeOpacity={0.8}
                testID="ws-depin-status"
                accessibilityLabel="全网节点与分账公示"
              >
                <StatusDot
                  variant={onlineNodes > 0 ? 'live' : 'static'}
                  color={onlineNodes > 0 ? colors.accent : colors.warn}
                  size={7}
                />
                <Text style={styles.depinText}>{depinText}</Text>
              </TouchableOpacity>
            </View>

            {/* 右侧严格只留两个元素：钱包胶囊 + 「⋯」 */}
            <View style={styles.topbarRight} id="apx-ws-topbar-right">
              <TouchableOpacity
                style={styles.walletBtn}
                onPress={() => setWalletModalVisible(true)}
                activeOpacity={0.8}
                testID="open-wallet-modal"
                id="apx-glow-wallet"
                accessibilityLabel="连接钱包"
              >
                <StatusDot
                  variant={sessionToken ? 'live' : 'static'}
                  color={sessionToken ? colors.accent : colors.cyan}
                  size={7}
                />
                <Text style={styles.walletText} testID="wallet-chip" numberOfLines={1}>
                  {sessionToken
                    ? `${sessionWallet.slice(0, 6)}…${sessionWallet.slice(-4)}`
                    : '连接钱包'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.iconBtn, narrow && styles.iconBtnMobile]}
                onPress={() => togglePopover('topbar-more')}
                activeOpacity={0.75}
                testID="ws-topbar-more"
                accessibilityLabel="更多"
                id="apx-iconbtn-more"
              >
                <IconMoreVert size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {/* 顶栏「⋯」菜单（低频入口全在这里） */}
            {moreOpen ? (
              <View style={styles.topMoreMenu} id="apx-popover-topbar-more" testID="ws-topbar-more-panel">
                {!isOwner ? (
                  <TouchableOpacity
                    style={styles.topMoreItem}
                    onPress={() => {
                      closeMore();
                      requestExportCode();
                    }}
                    activeOpacity={0.75}
                    testID="ws-export-code"
                  >
                    <Text style={styles.topMoreItemText}>导出 OpenAI API 代码</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  style={styles.topMoreItem}
                  onPress={() => {
                    closeMore();
                    setKeyModalVisible(true);
                  }}
                  activeOpacity={0.75}
                  testID="open-key-modal"
                >
                  <Text style={styles.topMoreItemText}>设置 API 密钥</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.topMoreItem}
                  onPress={() => switchView(isOwner ? 'buyer' : 'owner')}
                  activeOpacity={0.75}
                  testID="switch-role"
                >
                  <Text style={styles.topMoreItemText}>
                    {isOwner ? '切换至买家对话台' : '切换至业主·创作者后台'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.topMoreItem}
                  onPress={() => {
                    closeMore();
                    setPasskeyModalVisible(true);
                  }}
                  activeOpacity={0.75}
                  testID="open-passkey-modal"
                >
                  <Text style={styles.topMoreItemText}>
                    {sessionRole === 'OWNER' ? '退出业主口令' : '业主口令解锁'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.topMoreItem}
                  onPress={() => {
                    closeMore();
                    setDeveloperDrawerVisible(true);
                  }}
                  activeOpacity={0.75}
                  testID="ws-open-developer"
                >
                  <Text style={styles.topMoreItemText}>开发者面板（用量 / 账本 / 风控）</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>

          {/* ---------- 内容区 ---------- */}
          {isOwner ? (
            <View style={styles.contentArea}>
              <LazyMount fallbackMs={0} testID="owner-console-lazy">
                <Suspense fallback={<View style={styles.ownerSkeleton} testID="owner-console-loading" />}>
                  <LazyOwnerConsole />
                </Suspense>
              </LazyMount>
            </View>
          ) : (
            <View style={styles.contentArea}>
              <PlaygroundCard />
            </View>
          )}
        </View>
      </View>

      {/* ================= 右上角 Toast ================= */}
      <Toast
        visible={!apiKey && !sessionToken}
        tone="warn"
        title="尚未配置 API 凭证"
        message="点击右上角按钮填入 Key，即可连接云端网关拉取余额、节点与用量数据。"
        actionLabel="立即配置"
        onAction={() => setKeyModalVisible(true)}
      />

      {/* ================= 弹窗 / 抽屉 ================= */}
      <Suspense fallback={null}>
        {modelsModalVisible ? (
          <LazyModelMarketModal visible onClose={() => setModelsModalVisible(false)} />
        ) : null}
        {keyModalVisible ? (
          <LazyApiKeyModal
            visible
            onClose={() => setKeyModalVisible(false)}
            onAdopt={handleAdoptIssuedKey}
            onFaucet={handleFaucetGranted}
            onAutoSave={handleAutoSaveIssuedKey}
          />
        ) : null}
        {balanceModalVisible ? (
          <LazyBalanceModal visible onClose={() => setBalanceModalVisible(false)} />
        ) : null}
        {networkDrawerVisible ? (
          <LazyNetworkDrawer visible onClose={() => setNetworkDrawerVisible(false)} />
        ) : null}
        {developerDrawerVisible ? (
          <LazyDeveloperDrawer visible onClose={() => setDeveloperDrawerVisible(false)} />
        ) : null}
        {walletModalVisible ? (
          <LazyWalletSessionModal
            visible
            onClose={() => setWalletModalVisible(false)}
            onConnected={() => {
              void loadUsage();
              void loadNetwork();
            }}
          />
        ) : null}
        {passkeyModalVisible ? (
          <LazyPasskeyModal
            visible
            onClose={() => setPasskeyModalVisible(false)}
            onUnlocked={() => {
              void loadUsage();
              void loadNetwork();
            }}
          />
        ) : null}
      </Suspense>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },

  /* ---- 工作台外壳 ---- */
  shell: { flex: 1, flexDirection: 'row', minHeight: 0 },

  main: { flex: 1, minWidth: 0, minHeight: 0 },
  contentArea: { flex: 1, minHeight: 0 },

  /* ---- 移动端抽屉 ---- */
  drawerBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(32, 33, 36, 0.35)',
    zIndex: 60,
  },
  drawer: {
    position: 'absolute',
    top: 0,
    left: 0,
    bottom: 0,
    width: SIDEBAR_WIDTH,
    zIndex: 70,
    backgroundColor: colors.card,
    borderRightWidth: 1,
    borderRightColor: colors.border,
  },

  /* ---- 顶栏 ---- */
  topbar: {
    height: TOPBAR_HEIGHT,
    minHeight: TOPBAR_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.bg,
    zIndex: 30,
  },
  topbarLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 },
  topbarRight: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 },

  /** 36×36 圆形命中区 */
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  /** 移动端触控命中区放大到 40×40（手指比鼠标粗） */
  iconBtnMobile: { width: 40, height: 40 },

  depinCapsule: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    backgroundColor: colors.cardAlt,
    flexShrink: 1,
  },
  depinText: { color: colors.textSecondary, fontSize: fontSize.xs, fontWeight: '700' },

  /** 钱包胶囊（顶栏唯一的"主按钮"） */
  walletBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    backgroundColor: colors.cardAlt,
    maxWidth: 210,
  },
  walletText: { color: colors.textSecondary, fontSize: fontSize.xs, fontWeight: '700' },

  topMoreMenu: {
    position: 'absolute',
    top: TOPBAR_HEIGHT - 4,
    right: spacing.md,
    minWidth: 240,
    backgroundColor: colors.menuBg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.capsuleBorder,
    paddingVertical: 4,
    gap: 2,
    zIndex: 80,
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  topMoreItem: { paddingVertical: 9, paddingHorizontal: spacing.md },
  topMoreItemText: { color: colors.textBody, fontSize: fontSize.sm, fontWeight: '600' },

  /* ---- 业主后台占位 ---- */
  ownerSkeleton: { flex: 1, minHeight: 0, backgroundColor: colors.bg },
});
