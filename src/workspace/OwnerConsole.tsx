import React, { useCallback, useEffect, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { HostTab, usePawStore } from '../store/usePawStore';
import {
  fetchNetworkHealth,
  fetchOwnerDashboard,
  fetchOwnerRevenue,
  toggleNodeStatus,
  NetworkHealth,
  OwnerDashboard,
  OwnerRevenue,
} from '../api/cloudClient';
import ModelStudioCard from '../components/ModelStudioCard';
import CreatorListingEntryCard from '../components/CreatorListingEntryCard';
import GoldenDatasetCard from '../components/GoldenDatasetCard';
import PipelineMeshCard from '../components/PipelineMeshCard';
import RoyaltyCard from '../components/RoyaltyCard';
import NodeGovernanceCard from '../components/NodeGovernanceCard';
import NodePayoutCard from '../components/NodePayoutCard';
import PricingApprovalCard from '../components/PricingApprovalCard';
import LiveSettlementFeed from '../components/LiveSettlementFeed';
import ModelUpsertCard from '../components/ModelUpsertCard';
import VoucherIssueCard from '../components/VoucherIssueCard';
import WithdrawalApprovalCard from '../components/WithdrawalApprovalCard';
import EarningsWithdrawCard from '../components/EarningsWithdrawCard';
import ModerationBlocksCard from '../components/ModerationBlocksCard';
import PoiConsensusCard from '../components/PoiConsensusCard';
import DaoAndEnterpriseCard from '../components/DaoAndEnterpriseCard';
import MeshAndFederationCard from '../components/MeshAndFederationCard';
import NodeLeaderboardCard from '../components/NodeLeaderboardCard';
import LazyMount from '../components/LazyMount';
import { StatusDot, Surface, Toggle } from '../components/ui';
import { colors, fontSize, radius, spacing } from '../theme';

/**
 * 阶段二十八 P0 · 业主 / 创作者运营台（**懒加载独立 chunk**）
 * -----------------------------------------------------------
 * 为什么整块拆出去：
 *   这一屏要拉十几个 OWNER-only 接口，还挂 20+ 张重卡片（PoI 验真、DAO 治理、
 *   Mesh 联邦、合规大盘…）。而**绝大多数访客是买家**（`pocket.apipaw.com`），
 *   首屏根本不该为它下载代码。
 *   ⇒ 独立文件 + `React.lazy` ⇒ Metro 切出异步 chunk，entry bundle 不再背这份重量。
 *
 * 功能契约（阶段二十八 P2 · **一个都不能少**）：
 *   · 四个分段 NODES / STUDIO / ROYALTY / GOVERNANCE；
 *   · `CreatorListingEntryCard`（阶段二十七卖家自带模型上架入口）；
 *   · `RoyaltyCard` 四态徽标（自托管 / 公开分发 / 待审核 / 已下架）；
 *   · 节点远控、提现审批、卡密签发、账本审计全部保留原 testID。
 */

const HOST_TABS: Array<{ key: HostTab; label: string }> = [
  { key: 'NODES', label: '算力节点' },
  { key: 'STUDIO', label: '模型工作台' },
  { key: 'ROYALTY', label: '版税大盘' },
  { key: 'GOVERNANCE', label: '节点治理' },
];

export interface OwnerConsoleProps {
  /** 业主后台自带下拉刷新（移动端下拉手势）*/
  onRefreshSignal?: number;
}

const OwnerConsole: React.FC<OwnerConsoleProps> = ({ onRefreshSignal }) => {
  const hostTab = usePawStore((s) => s.hostTab);
  const setHostTab = usePawStore((s) => s.setHostTab);
  const sessionToken = usePawStore((s) => s.sessionToken);
  const sessionRole = usePawStore((s) => s.sessionRole);

  const [dashboard, setDashboard] = useState<OwnerDashboard | null>(null);
  const [revenue, setRevenue] = useState<OwnerRevenue | null>(null);
  const [network, setNetwork] = useState<NetworkHealth | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [withdrawRefreshKey, setWithdrawRefreshKey] = useState(0);
  const bumpWithdrawRefresh = useCallback(
    () => setWithdrawRefreshKey((v) => v + 1),
    [],
  );

  const loadData = useCallback(async () => {
    try {
      setDashboard(await fetchOwnerDashboard());
    } catch (e) {
      console.log('加载 Cloud API 失败:', e);
    }
  }, []);

  const loadNetwork = useCallback(async () => {
    try {
      setNetwork(await fetchNetworkHealth());
    } catch (e) {
      console.log('加载网络健康度失败:', e);
    }
  }, []);

  const loadRevenue = useCallback(async () => {
    if (!usePawStore.getState().sessionToken) {
      setRevenue(null);
      return;
    }
    try {
      setRevenue(await fetchOwnerRevenue());
    } catch (e) {
      console.log('加载本人节点收益失败:', e);
      setRevenue(null);
    }
  }, []);

  useEffect(() => {
    void loadData();
    void loadNetwork();
    void loadRevenue();
  }, [loadData, loadNetwork, loadRevenue]);

  useEffect(() => {
    if (!onRefreshSignal) return;
    void loadData();
    void loadNetwork();
    void loadRevenue();
  }, [onRefreshSignal, loadData, loadNetwork, loadRevenue]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadData();
    await loadNetwork();
    await loadRevenue();
    setRefreshing(false);
  };

  const handleToggleNode = async (nodeId: string) => {
    await toggleNodeStatus(nodeId);
    await loadData();
  };

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      testID="owner-console"
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />
      }
    >
      <View style={styles.segmentWrap} testID="host-tabs">
        {HOST_TABS.map((tab) => {
          const active = tab.key === hostTab;
          return (
            <TouchableOpacity
              key={tab.key}
              testID={`host-tab-${tab.key}`}
              style={[styles.segment, active && styles.segmentActive]}
              onPress={() => setHostTab(tab.key)}
              activeOpacity={0.75}
            >
              <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {hostTab === 'NODES' && (
        <View style={styles.column}>
          <View style={styles.dashRow}>
            <Surface webId="apx-glass-node-panel" style={styles.nodePanelCard}>
              <Text style={styles.eyebrow} id="apx-eyebrow-nodes">
                算力节点远控面板
              </Text>
              <View style={styles.nodePanelStats}>
                <View style={styles.nodePanelStat}>
                  <Text style={styles.nodePanelValue}>
                    {network?.online_nodes ?? dashboard?.active_nodes_online ?? 0}
                  </Text>
                  <Text style={styles.nodePanelLabel}>在线挂机节点数 (台)</Text>
                </View>
                <View style={styles.nodePanelDivider} />
                <View style={styles.nodePanelStat}>
                  <Text style={styles.nodePanelValue}>
                    {dashboard?.registered_nodes_total || 0}
                  </Text>
                  <Text style={styles.nodePanelLabel}>全网注册节点数 (台)</Text>
                </View>
              </View>
            </Surface>

            <Surface webId="apx-glass-node-hint" style={styles.nodeHintCard}>
              <Text style={styles.nodeHintTitle}>远程指令</Text>
              <Text style={styles.nodeHintText}>
                拨动节点卡片右侧的开关即可远程暂停 / 恢复接单，指令经 WebSocket 主通道直达节点，
                无需等待心跳周期。
              </Text>
            </Surface>
          </View>

          {/* 本人节点收益 —— 只认钱包会话 */}
          <Surface webId="apx-glass-my-nodes" style={styles.myNodesCard} testID="my-nodes-card">
            <View style={styles.myNodesHead}>
              <Text style={styles.eyebrow}>我的节点收益（钱包会话口径）</Text>
              {sessionRole === 'OWNER' ? <Text style={styles.myNodesOwner}>OWNER</Text> : null}
            </View>
            {!sessionToken ? (
              <Text style={styles.myNodesHint}>
                连接钱包后，这里只显示你名下的节点与收益（服务端按登录钱包过滤）。
              </Text>
            ) : !revenue ? (
              <Text style={styles.myNodesHint}>
                正在读取本人节点…（若长时间无数据，请确认该钱包在节点注册表里有归属）
              </Text>
            ) : revenue.nodes_total === 0 ? (
              <Text style={styles.myNodesHint}>
                该钱包名下暂无节点。节点归属写入注册表后，这里会立即出现。
              </Text>
            ) : (
              <>
                <View style={styles.myNodesStatRow}>
                  <View style={styles.myNodesStat}>
                    <Text style={styles.myNodesValue}>{revenue.nodes_total}</Text>
                    <Text style={styles.myNodesLabel}>名下节点（台）</Text>
                  </View>
                  <View style={styles.myNodesStat}>
                    <Text style={styles.myNodesValue}>
                      {revenue.total_earnings_paw.toFixed(4)}
                    </Text>
                    <Text style={styles.myNodesLabel}>累计收益（PAW）</Text>
                  </View>
                  <View style={styles.myNodesStat}>
                    <Text style={styles.myNodesValue}>
                      {revenue.total_tokens_processed.toLocaleString()}
                    </Text>
                    <Text style={styles.myNodesLabel}>累计 Token</Text>
                  </View>
                </View>
                {revenue.nodes.map((node) => (
                  <View key={node.node_id} style={styles.myNodeRow}>
                    <Text style={styles.myNodeId}>{node.node_id}</Text>
                    <Text style={styles.myNodeMeta}>
                      {node.total_tokens_processed.toLocaleString()} tokens ·{' '}
                      {node.total_earnings_paw.toFixed(4)} PAW
                      {node.is_paused ? ' · 已暂停' : ''}
                    </Text>
                  </View>
                ))}
              </>
            )}
          </Surface>

          <NodePayoutCard />

          {(dashboard?.nodes ?? []).map((node) => (
            <View
              key={node.node_id}
              style={styles.nodeCard}
              id={`apx-glass-node-${node.node_id}`}
            >
              <View style={styles.nodeHead}>
                <View style={styles.nodeHeadLeft}>
                  <Text style={styles.nodeIdText}>节点: {node.node_id}</Text>
                  <Text style={styles.nodeMetaText}>
                    {node.total_tokens_processed.toLocaleString()} tokens ·{' '}
                    {node.total_earnings_paw.toFixed(4)} PAW
                  </Text>
                </View>
                <Toggle
                  testID={`node-toggle-${node.node_id}`}
                  webId="apx-glow-node-toggle"
                  value={!node.is_paused}
                  onChange={() => handleToggleNode(node.node_id)}
                />
              </View>

              <View style={styles.nodeStatusRow}>
                <StatusDot color={node.is_paused ? colors.danger : colors.accent} size={7} />
                <Text
                  style={[
                    styles.nodeStatusText,
                    { color: node.is_paused ? colors.danger : colors.accentInk },
                  ]}
                >
                  {node.is_paused ? '已暂停接单' : '允许接单'}
                </Text>
              </View>
            </View>
          ))}
        </View>
      )}

      {hostTab === 'STUDIO' && (
        <View style={styles.column}>
          {/* 阶段二十七 P1：卖家自带模型上架入口（一键打开实战手册）*/}
          <CreatorListingEntryCard />
          <LazyMount fallbackMs={800}>
            <ModelStudioCard />
          </LazyMount>
          <LazyMount fallbackMs={900}>
            <ModelUpsertCard />
          </LazyMount>
          <LazyMount fallbackMs={1000}>
            <PipelineMeshCard />
          </LazyMount>
          <LazyMount fallbackMs={1100}>
            <GoldenDatasetCard />
          </LazyMount>
        </View>
      )}

      {hostTab === 'ROYALTY' && (
        <View style={styles.column}>
          <RoyaltyCard />
          <EarningsWithdrawCard onSubmitted={bumpWithdrawRefresh} />
        </View>
      )}

      {hostTab === 'GOVERNANCE' && (
        <View style={styles.column}>
          <LazyMount fallbackMs={800}>
            <NodeGovernanceCard />
          </LazyMount>
          <LazyMount fallbackMs={900}>
            <ModerationBlocksCard />
          </LazyMount>
          <LazyMount fallbackMs={1000}>
            <PoiConsensusCard owner />
          </LazyMount>
          <LazyMount fallbackMs={1100}>
            <DaoAndEnterpriseCard owner />
          </LazyMount>
          <LazyMount fallbackMs={1200}>
            <MeshAndFederationCard owner />
          </LazyMount>
          <LazyMount fallbackMs={1300}>
            <PricingApprovalCard />
          </LazyMount>
          <LazyMount fallbackMs={1400}>
            <VoucherIssueCard />
          </LazyMount>
          <LazyMount fallbackMs={1500}>
            <EarningsWithdrawCard onSubmitted={bumpWithdrawRefresh} refreshKey={withdrawRefreshKey} />
          </LazyMount>
          <LazyMount fallbackMs={1600}>
            <WithdrawalApprovalCard onDecided={bumpWithdrawRefresh} />
          </LazyMount>
          <LazyMount fallbackMs={1700}>
            <LiveSettlementFeed />
          </LazyMount>
          <LazyMount fallbackMs={1800}>
            <NodeLeaderboardCard />
          </LazyMount>
        </View>
      )}

      {/**
       * 阶段二十六 P2 · 封闭公测边界声明。
       *
       * ⚠️ 阶段二十八把 console.apipaw.com 切成了**纯业主后台**，
       *    而这条声明原本只挂在买家对话台里 ⇒ console 站上「找不到提示条」。
       *    合规口径要求**双站都能看到** ⇒ 这里在后台底部补一条同文案声明。
       */}
      <Text style={styles.betaNotice} testID="beta-boundary-notice">
        封闭公测期：单户储值上限 $100 · 不提供商用 SLA 承诺 · 由去中心化算力节点实时生成
      </Text>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl * 2,
    alignSelf: 'center',
    width: '100%',
    maxWidth: 1180,
  },
  column: { gap: spacing.lg },

  segmentWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 4,
    gap: 4,
  },
  segment: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '45%',
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
    alignItems: 'center',
  },
  segmentActive: { backgroundColor: colors.purpleSoft, borderWidth: 1, borderColor: colors.purple },
  segmentText: { color: colors.textSecondary, fontSize: fontSize.sm, fontWeight: '700' },
  segmentTextActive: { color: colors.purpleInk },

  dashRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg, alignItems: 'stretch' },
  nodePanelCard: { flexGrow: 1, flexBasis: '45%', gap: spacing.md },
  nodePanelStats: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.lg },
  nodePanelStat: { gap: 4, flexShrink: 1 },
  nodePanelValue: { color: colors.accentInk, fontSize: fontSize.xxl, fontWeight: '800' },
  nodePanelLabel: { color: colors.textSecondary, fontSize: fontSize.sm },
  nodePanelDivider: { width: 1, height: 38, backgroundColor: colors.divider },
  nodeHintCard: { flexGrow: 1, flexBasis: '45%', gap: spacing.sm, justifyContent: 'center' },
  nodeHintTitle: { color: colors.textSecondary, fontSize: fontSize.sm, fontWeight: '700' },
  nodeHintText: { color: colors.textSecondary, fontSize: fontSize.sm, lineHeight: 20 },

  nodeCard: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  myNodesCard: { gap: spacing.md },
  myNodesHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  myNodesOwner: { color: colors.accentInk, fontSize: fontSize.xs, fontWeight: '800', letterSpacing: 1 },
  myNodesHint: { color: colors.textSecondary, fontSize: fontSize.sm, lineHeight: 20 },
  myNodesStatRow: { flexDirection: 'row', gap: spacing.lg, flexWrap: 'wrap' },
  myNodesStat: { gap: 4 },
  myNodesValue: { color: colors.accentInk, fontSize: fontSize.xl, fontWeight: '800' },
  myNodesLabel: { color: colors.textSecondary, fontSize: fontSize.xs },
  myNodeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    paddingTop: spacing.sm,
  },
  myNodeId: { color: colors.textPrimary, fontSize: fontSize.md, fontWeight: '800' },
  myNodeMeta: { color: colors.textSecondary, fontSize: fontSize.sm },
  nodeHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  nodeHeadLeft: { flex: 1, gap: 4 },
  nodeIdText: { color: colors.textPrimary, fontSize: fontSize.title, fontWeight: '800' },
  nodeMetaText: { color: colors.textSecondary, fontSize: fontSize.sm },
  nodeStatusRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  nodeStatusText: { fontSize: fontSize.xs, fontWeight: '700' },
  eyebrow: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', letterSpacing: 1.2 },
  /** 阶段二十六 P2 · 封闭公测边界声明（与买家台同文案） */
  betaNotice: {
    color: colors.textMuted,
    fontSize: 11,
    lineHeight: 16,
    marginTop: spacing.lg,
    textAlign: 'center',
  },
});

export default OwnerConsole;
