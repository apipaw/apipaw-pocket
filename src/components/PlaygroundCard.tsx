import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { usePawStore } from '../store/usePawStore';
import {
  ChatMessageItem,
  RunStats,
  selectActiveMessages,
  useChatStore,
} from '../store/useChatStore';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import {
  CLOUD_BASE_URL,
  CapacityError,
  ModelInfo,
  StreamChatHandle,
  capacityErrorOf,
  chatOnce,
  describeCloudError,
  fetchModels,
  fetchRecommendedModels,
  streamChat,
  submitFeedback,
} from '../api/cloudClient';
import { colors, fontSize, radius, spacing } from '../theme';
import Slider from './Slider';
import { useIsMobile } from '../hooks/useIsMobile';
import {
  AUTO_MODEL_ID,
  MOA_MODEL_ID,
  isMoaModel,
  isVirtualModel,
  royaltyRateOf,
  scenarioOf,
} from '../hooks/useModelCatalog';
import type { ExportSnippets, ExporterTab } from '../workspace/ExportCodeModal';
import {
  IconAlert,
  IconArrowUp,
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconCode,
  IconCopy,
  IconNodes,
  IconPlus,
  IconSliders,
  IconSparkles,
  IconStop,
  IconThumbDown,
  IconThumbUp,
} from './Icons';
import { usePopoverDismiss } from '../hooks/usePopoverDismiss';

/**
 * 阶段二十八 P1 · 类 Gemini 买家对话面板
 * ======================================
 *
 * 本文件是**买家对话台的主体**（首帧只有「干净的对话画布 + 底部悬浮输入舱」）。
 *
 * 结构
 * ----
 *   ① 对话流   —— `flex: 1` 独立滚动，内容列宽 820px，用户气泡右对齐、AI 回复左对齐
 *   ② 回执条   —— 每条 AI 回复正下方：默认折叠成一行胶囊，点开看三方分账明细
 *   ③ 悬浮输入舱 —— 底部居中大圆角卡片：多行输入 + 采样参数 / 黄金记忆 / 模型下拉 / 发送
 *
 * 已被本轮**移除**的东西（任务书明确要求）
 * ----------------------------------------
 *   · 伪终端外壳（三点红黄绿灯 + `apipaw://playground` 标题栏）；
 *   · 内嵌固定高度黑色终端盒；
 *   · 首屏巨型余额卡与重复的今日消费 / 单日上限 KPI 卡。
 *
 * 契约（e2e 依赖，**一个都不能少**）
 * -----------------------------------
 *   `playground-card` / `playground-model-selector` / `playground-model-item-<id>` /
 *   `playground-offline-models-toggle` / `playground-params-toggle` / `playground-params-panel` /
 *   `playground-params-summary` / `playground-golden-boost-toggle` / `playground-golden-boost-state` /
 *   `playground-send` / `playground-stat-*` / `playground-cost-*` / `playground-receipt-*` /
 *   `playground-tier-*` / `playground-feedback-*` / `playground-answer-source` /
 *   `playground-cot-*` / `playground-capacity-*` / `playground-meta-badges` /
 *   `#apx-playground-input` / `#apx-model-selector-value` / `#apx-model-meta` / `#apx-term-hint`
 *
 * ⚠️ 阶段二十四 P1 的源码形态闸门（`e2e/unit-playground-timer.mjs`）仍然有效：
 *    父组件**不得**出现 120ms 定时器；计时只在 `ReasoningCard` / `LiveRunStats`
 *    两个微组件内部（各一处 `setInterval`）。
 */

/** 「导出代码」弹窗 —— 懒加载独立 chunk（首屏用不到，别让 entry bundle 背它）。 */
const LazyExportCodeModal = lazy(() => import('../workspace/ExportCodeModal'));

// ----------------- 阶段二十八补丁 P28.1 · 黄金记忆开关（默认关闭） -----------------

/**
 * 黄金记忆开关的持久化键（**带版本后缀**）。
 *
 * ⚠️ 为什么带版本后缀：旧的默认值是"开"，旧键里可能已经写着 `true` ⇒
 *    升级后光改默认值没用，老用户刷新还是"开"。所以**换键名**：旧键一律作废，
 *    新键缺失 ⇒ 默认关闭。
 */
const GOLDEN_BOOST_STORAGE_KEY = 'apipaw_golden_boost_v2';
/** 旧键（无版本后缀）—— 升级后**直接作废并清掉**。 */
const GOLDEN_BOOST_LEGACY_KEY = 'apipaw_golden_boost';

/**
 * 读用户的**显式**选择；没有记录 ⇒ **默认关闭**。
 *
 * ⚠️ localStorage 是用户可编辑的外部输入 ⇒ 坏数据一律当"没记录"（⇒ 关闭），
 *    绝不能因为一个脏值就把无关语料又塞回模型。
 */
const readGoldenBoostSetting = (): boolean => {
  if (typeof localStorage === 'undefined') return false;
  try {
    localStorage.removeItem(GOLDEN_BOOST_LEGACY_KEY);
    const raw = localStorage.getItem(GOLDEN_BOOST_STORAGE_KEY);
    return raw === 'true';
  } catch (e) {
    console.warn('[golden-boost] 读取开关状态失败，按关闭处理', e);
    return false;
  }
};

/** 持久化用户的显式选择（隐私模式 / 配额满时只影响持久化，不影响本次会话）。 */
const writeGoldenBoostSetting = (on: boolean): void => {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(GOLDEN_BOOST_STORAGE_KEY, on ? 'true' : 'false');
  } catch (e) {
    console.warn('[golden-boost] 写入开关状态失败（本次会话仍生效）', e);
  }
};

// ----------------- 工具函数 -----------------

const stripThinkTags = (text: string): string => text.replace(/<\/?think>/g, '');

/**
 * RNW 的 `dataSet` ⇒ DOM 的 `data-*` 属性。
 *
 * ⚠️ 直接写 `data-on="1"` 是**无效**的：react-native-web 的 View 只透传白名单里的
 *    prop（testID / id / aria-* / dataSet …），裸的 `data-*` 会被丢掉 ——
 *    于是 CSS 里的 `[data-ready="1"]` 选择器永远命中不了。
 *    而 RN 的 `ViewProps` 里又没有 `dataSet` 这个字段 ⇒ 这里统一强转。
 */
const dataAttr = (attrs: Record<string, string>) =>
  ({ dataSet: attrs } as unknown as React.ComponentProps<typeof View>);

/** 粗略 token 估算（与服务端 estimate_tokens 口径一致） */
const estimateTokens = (text: string): number => {
  if (!text) return 0;
  const cjk = Array.from(text).filter((ch) => ch >= '\u4e00' && ch <= '\u9fff').length;
  const other = Array.from(text).length - cjk;
  return Math.max(1, Math.round(cjk + other / 3.6));
};

const copyToClipboard = async (text: string): Promise<boolean> => {
  try {
    await Clipboard.setStringAsync(text);
    return true;
  } catch {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      /* ignore */
    }
    return false;
  }
};

const formatMs = (ms: number): string => (ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${Math.round(ms)}ms`);

/**
 * 回答来源徽标（阶段五 P2 · D8）。
 *
 * ⚠️ 阶段六 P4：模拟回答模式降级为「演示开关」—— 它不是故障，
 *    也不是「平台在骗人」，而是一个显式的灰度开关（无真实节点在线时的兜底）。
 */
const SOURCE_META: Record<string, { label: string; color: string; hint: string }> = {
  node: {
    label: '真实节点',
    color: colors.accent,
    hint: '由去中心化节点实际推理产生',
  },
  simulated: {
    label: '演示模式',
    color: colors.warn,
    hint: '演示开关：当前没有可用算力节点，由平台生成演示回答，不产生算力费用',
  },
  fallback: {
    label: '演示模式·回退',
    color: colors.warn,
    hint: '演示开关：真实节点本次未接住，回退为平台演示回答，不产生算力费用',
  },
};

const sourceMetaOf = (mode?: string | null) => SOURCE_META[String(mode || '')] ?? null;

/** 节点硬件档位（阈值与后端 COMPUTE_CLASS_TIER_MAX_GB 保持一致） */
const TIER_META: Record<string, { label: string; hint: string }> = {
  C0: { label: 'C0 入门', hint: '≤8GB 显存' },
  C1: { label: 'C1 标准', hint: '≤16GB 显存' },
  C2: { label: 'C2 进阶', hint: '≤48GB 显存' },
  C3: { label: 'C3 高端', hint: '>48GB 显存' },
};

const tierTextOf = (tier?: string | null): string => {
  const meta = TIER_META[String(tier || '').toUpperCase()];
  if (meta) return `${meta.label}（${meta.hint}）`;
  return '未上报';
};

// ----------------- 思考链 (CoT) 卡片 -----------------

interface ReasoningCardProps {
  text: string;
  live: boolean;
  /** 兼容旧调用：直接给毫秒数（无起止时间时回落到它） */
  elapsedMs?: number;
  startedAt?: number;
  endedAt?: number;
  onToggle: () => void;
  sourceLabel?: string;
  sourceColor?: string;
}

const ReasoningCard: React.FC<ReasoningCardProps> = ({
  text,
  live,
  elapsedMs,
  startedAt,
  endedAt,
  onToggle,
  sourceLabel,
  sourceColor,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;
  const userToggled = useRef(false);

  // 阶段二十四 P1 · 耗时计时**下沉到本组件**（父组件不再有 120ms tick）
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 120);
    return () => clearInterval(timer);
  }, [live]);

  // 思考进行中默认展开以展示打字机效果, 用户手动折叠后不再自动展开
  useEffect(() => {
    if (live && !userToggled.current) {
      setExpanded(true);
      Animated.timing(progress, {
        toValue: 1,
        duration: 260,
        useNativeDriver: false,
      }).start();
    }
  }, [live, progress]);

  const toggle = () => {
    const next = !expanded;
    userToggled.current = true;
    setExpanded(next);
    Animated.timing(progress, {
      toValue: next ? 1 : 0,
      duration: 240,
      useNativeDriver: false,
    }).start();
    onToggle();
  };

  const handleCopy = async () => {
    const ok = await copyToClipboard(stripThinkTags(text));
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  };

  const maxHeight = progress.interpolate({ inputRange: [0, 1], outputRange: [0, 460] });
  const opacity = progress.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 0.4, 1] });

  const tokens = estimateTokens(stripThinkTags(text));
  const elapsedValue = startedAt
    ? (endedAt ?? now) - startedAt
    : elapsedMs ?? 0;
  const seconds = (elapsedValue / 1000).toFixed(1);

  return (
    <View style={styles.reasonCard}>
      <TouchableOpacity style={styles.reasonHeader} onPress={toggle} activeOpacity={0.75}>
        <View style={styles.reasonHeaderLeft}>
          {live ? (
            <IconSparkles size={14} color={colors.accentInk} />
          ) : (
            <IconCheck size={14} color={colors.accentInk} />
          )}
          <Text style={[styles.reasonTitle, live && styles.reasonTitleLive]}>
            {live
              ? `深度思考中... (耗时 ${seconds}s | ${tokens} Tokens)`
              : `思考完成 · 耗时 ${seconds}s · ${tokens} Tokens`}
          </Text>
          {sourceLabel ? (
            <View
              style={[styles.sourceBadge, { borderColor: `${sourceColor || colors.cyan}66` }]}
              testID="playground-cot-source"
            >
              <Text style={[styles.sourceBadgeText, { color: sourceColor || colors.cyan }]}>
                {sourceLabel}
              </Text>
            </View>
          ) : null}
        </View>
        <View style={styles.reasonHeaderRight}>
          <TouchableOpacity
            style={styles.reasonCopyBtn}
            onPress={handleCopy}
            activeOpacity={0.7}
            testID="playground-cot-copy"
          >
            <Text style={styles.reasonCopyText}>{copied ? '已复制' : '复制'}</Text>
          </TouchableOpacity>
          {expanded ? (
            <IconChevronDown size={16} color={colors.textMuted} />
          ) : (
            <IconChevronRight size={16} color={colors.textMuted} />
          )}
        </View>
      </TouchableOpacity>
      <Animated.View style={[styles.reasonBody, { maxHeight, opacity }]}>
        <Text style={styles.reasonText}>{stripThinkTags(text)}</Text>
      </Animated.View>
    </View>
  );
};

// ----------------- 阶段六 P1 · 严格模式容量错误视图 -----------------

const CapacityErrorView: React.FC<{ error: CapacityError }> = ({ error }) => {
  const timeout = error.code === 'dispatch_timeout';
  const title = timeout ? '算力节点响应超时' : '算力池当前没有可用节点';
  const fallback = timeout
    ? '算力节点响应超时，本次请求未产生服务、未产生费用，请稍后重试'
    : '算力池当前没有可用节点，本次请求未产生服务、未产生费用，请稍后重试';
  const retry = error.retryAfterSec ? `建议 ${error.retryAfterSec} 秒后重试` : '建议稍后重试';
  return (
    <View style={styles.capacityCard} testID="playground-capacity-error">
      <Text style={styles.capacityTitle} testID="playground-capacity-title">
        {title}
      </Text>
      <Text style={styles.capacityBody} testID="playground-capacity-message">
        {error.message || fallback}
      </Text>
      <Text style={styles.capacityHint} testID="playground-capacity-retry">
        {retry} · 本次未计费
      </Text>
      <Text style={styles.capacityCode} testID="playground-capacity-code">
        {error.code}
      </Text>
    </View>
  );
};

// ----------------- DePIN 实测回执条 -----------------

export interface StatsBarProps {
  stats: RunStats;
  /** 回执条上显示的模型标识（路由解析出的真实模型优先）*/
  modelLabel?: string;
}

/**
 * 阶段二十八 P1 · 「APIPaw DePIN 实测回执条」
 * ------------------------------------------------
 * 默认**折叠成一行胶囊**（克制但可信）：
 *   `🟢 真实节点 · qwen2.5:0.5b · TTFT 253ms · 127.6 tok/s · $0.0067 ▾`
 * 点开才展开完整的三方分账回执（输入/输出 token、算力费、15% 创作者版税、
 * 平台管理费、节点档位 / 模型需求档位）。
 *
 * ⚠️ 折叠态**不是**把明细从 DOM 里删掉 —— 明细始终渲染、只是 `display:none`。
 *    这样 e2e 依旧能读到各项费用（Chrome 对未渲染元素的 `innerText`
 *    按规范回落到 `textContent`），同时首屏 DOM 视觉上只有一行胶囊。
 */
const StatsBar: React.FC<StatsBarProps> = ({ stats, modelLabel }) => {
  const isMobile = useIsMobile();
  const [expanded, setExpanded] = useState(false);

  const source = sourceMetaOf(stats.answerSource);
  const isDemo = !source || source.label !== '真实节点';
  const dotColor = isDemo ? colors.warn : colors.accent;
  const label = source ? source.label : '演示模式';

  const capsule = [
    `${isDemo ? '🟡' : '🟢'} ${label}`,
    modelLabel || '',
    `TTFT ${formatMs(stats.ttftMs)}`,
    `${stats.tokensPerSec.toFixed(1)} tok/s`,
    `$${stats.costUsd.toFixed(6)}`,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <View style={styles.receiptBar} id="apx-ws-receipt" testID="playground-receipt-bar">
      <TouchableOpacity
        style={styles.receiptCapsule}
        onPress={() => setExpanded((v) => !v)}
        activeOpacity={0.75}
        testID="playground-receipt-toggle"
      >
        <View style={[styles.receiptDot, { backgroundColor: dotColor }]} />
        <Text style={styles.receiptCapsuleText} numberOfLines={1}>
          {capsule}
        </Text>
        {expanded ? (
          <IconChevronDown size={16} color={colors.textMuted} />
        ) : (
          <IconChevronRight size={16} color={colors.textMuted} />
        )}
      </TouchableOpacity>

      {/* 窄屏：折叠为一行紧凑摘要（明细全部保留在 DOM 里，点开即看） */}
      {isMobile && !stats.partial ? (
        <TouchableOpacity
          style={styles.receiptSummaryRow}
          onPress={() => setExpanded((v) => !v)}
          activeOpacity={0.75}
          testID="playground-cost-summary-mobile"
        >
          <Text style={styles.receiptSummaryText} numberOfLines={1}>
            {expanded
              ? '收起账单明细'
              : `账单明细：实付 $${stats.costUsd.toFixed(6)} · 展开明细`}
          </Text>
        </TouchableOpacity>
      ) : null}

      <View
        style={[styles.receiptPanel, !expanded && styles.receiptPanelHidden]}
        testID="playground-cost-breakdown"
      >
        <View style={styles.statTilesRow}>
          <View style={styles.statTileWrap} testID="playground-stat-ttft">
            <Text style={styles.receiptKpiLabel}>首字延迟 TTFT</Text>
            <Text style={styles.receiptKpiValue}>{formatMs(stats.ttftMs)}</Text>
            <Text style={styles.receiptKpiHint}>
              {stats.perfSource === 'node' ? '后端实测' : '本地计时'}
            </Text>
          </View>
          <View style={styles.statTileWrap} testID="playground-stat-tps">
            <Text style={styles.receiptKpiLabel}>吐字速度</Text>
            <Text style={styles.receiptKpiValue}>{stats.tokensPerSec.toFixed(1)}</Text>
            <Text style={styles.receiptKpiHint}>
              {stats.perfSource === 'node' ? '后端实测' : '本地计时'}
            </Text>
          </View>
          <View style={styles.statTileWrap} testID="playground-stat-tokens">
            <Text style={styles.receiptKpiLabel}>总 Tokens</Text>
            <Text style={styles.receiptKpiValue}>{String(stats.totalTokens)}</Text>
            <Text style={styles.receiptKpiHint}>
              {`输入 ${stats.promptTokens} / 输出 ${stats.completionTokens}`}
            </Text>
          </View>
        </View>

        {stats.partial ? (
          <Text style={styles.breakdownTitle} testID="playground-cost-pending">
            账单小票 · 结算中…
          </Text>
        ) : (
          <>
            <View style={styles.tierRow} testID="playground-receipt-tiers">
              <View style={styles.tierChip} testID="playground-tier-node">
                <Text style={styles.tierChipLabel}>节点档位</Text>
                <Text style={styles.tierChipValue}>{tierTextOf(stats.nodeTier)}</Text>
              </View>
              <View style={styles.tierChip} testID="playground-tier-model">
                <Text style={styles.tierChipLabel}>模型需求档位</Text>
                <Text style={styles.tierChipValue}>{tierTextOf(stats.modelCapabilityClass)}</Text>
              </View>
            </View>

            {stats.waived ? (
              <View style={styles.waivedRow} testID="playground-receipt-waived">
                <IconAlert size={14} color={colors.warn} />
                <Text style={styles.waivedText}>
                  本次免单 · $0（{stats.waiveReason || stats.streamError || '未产生可计费服务'}）
                </Text>
              </View>
            ) : null}

            <Text style={styles.breakdownItem} testID="playground-cost-compute">
              算力费 ${stats.baseComputeUsd.toFixed(6)}
            </Text>
            <Text style={styles.breakdownItem} testID="playground-cost-royalty">
              创作者版税 ${stats.creatorRoyaltyUsd.toFixed(6)}
            </Text>
            <Text style={styles.breakdownItem} testID="playground-cost-platform">
              平台管理费 ${stats.platformTotalUsd.toFixed(6)}
            </Text>
            <Text style={[styles.breakdownItem, styles.breakdownTotal]} testID="playground-receipt-total">
              买家实付 ${stats.costUsd.toFixed(6)} · {stats.cgas.toFixed(1)} CGas
              {stats.waived ? ' · 已免单' : ''}
            </Text>
          </>
        )}
      </View>
    </View>
  );
};

// ----------------- 阶段二十四 P1 · 流式性能微组件 -----------------

interface LiveRunSnapshot {
  startedAt: number;
  firstTokenAt: number;
  contentChars: number;
}

const LiveRunStats: React.FC<{ run: LiveRunSnapshot; modelLabel?: string }> = ({
  run,
  modelLabel,
}) => {
  const [, bump] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => bump((n) => n + 1), 120);
    return () => clearInterval(timer);
  }, []);

  const now = Date.now();
  const ttftMs = run.firstTokenAt ? run.firstTokenAt - run.startedAt : now - run.startedAt;
  const genMs = run.firstTokenAt ? now - run.firstTokenAt : 0;
  const completionTokens = estimateTokens('x'.repeat(run.contentChars));
  const tokensPerSec = genMs > 0 ? completionTokens / (genMs / 1000) : 0;

  const stats: RunStats = {
    ttftMs,
    tokensPerSec,
    costUsd: 0,
    cgas: 0,
    promptTokens: 0,
    completionTokens,
    totalTokens: completionTokens,
    baseComputeUsd: 0,
    nodeEarnUsd: 0,
    creatorRoyaltyUsd: 0,
    platformFeeUsd: 0,
    royaltyPoolUsd: 0,
    creatorShareUsd: 0,
    platformTotalUsd: 0,
    perfSource: 'local',
    partial: true,
  };

  return <StatsBar stats={stats} modelLabel={modelLabel} />;
};

// ----------------- 欢迎态（Gemini 式）-----------------

const SUGGESTIONS = [
  '解释 APIPaw 去中心化三方分账规则',
  '帮我写一段 Python 调用代码',
  '体验社区创作者模型',
];

// ----------------- 主组件 -----------------

const PlaygroundCard: React.FC = () => {
  const { apiKey, selectedModelId, setSelectedModelId } = usePawStore();
  const modelCatalogVersion = usePawStore((s) => s.modelCatalogVersion);

  // ---- 多会话（阶段二十八 P1）----
  const messages = useChatStore(selectActiveMessages);
  const setMessages = useChatStore((s) => s.setMessages);
  const activeSessionId = useChatStore((s) => s.activeId);
  const composerFocusTick = useWorkspaceStore((s) => s.composerFocusTick);
  const exportCodeTick = useWorkspaceStore((s) => s.exportCodeTick);

  const [models, setModels] = useState<ModelInfo[]>([]);
  const [modelsLoading, setModelsLoading] = useState(true);
  const [modelsError, setModelsError] = useState<string | null>(null);
  /** 导出代码弹窗 */
  const [exporterOpen, setExporterOpen] = useState(false);

  // ---- 浮层互斥（P28.2）----
  // 「+」工具菜单与「模型」菜单共用全局 `openPopover` ⇒ 同一时刻只可能开一个。
  const openPopover = useWorkspaceStore((s) => s.openPopover);
  const setOpenPopover = useWorkspaceStore((s) => s.setOpenPopover);
  const togglePopover = useWorkspaceStore((s) => s.togglePopover);
  const requestModelMarket = useWorkspaceStore((s) => s.requestModelMarket);
  const requestExportCode = useWorkspaceStore((s) => s.requestExportCode);
  const toolsOpen = openPopover === 'composer-tools';
  const modelMenuOpen = openPopover === 'composer-model';

  /**
   * 浮层最大可用高度（px）。
   *
   * ⚠️ 浮层是**绝对定位**在输入舱正上方（bottom: 100%），所以它的顶部高度
   *    完全取决于输入舱在视口里的 y 坐标。短屏（如 375×812）上输入舱居中偏下，
   *    上方空间不足 ⇒ 菜单顶部会被裁出视口（负 y）⇒ 用户看不到菜单头。
   *
   * 做法：菜单打开时用 `measureInWindow` 量出输入舱的窗口 y，
   *    再把「输入舱上方到视口顶」的距离作为菜单的 maxHeight 兜底。
   *    量不到（原生环境无此 API）时退化为不限高，由 CSS 的 60vh 兜底。
   */
  const composerStackRef = useRef<React.ElementRef<typeof View> | null>(null);
  const [popoverMaxH, setPopoverMaxH] = useState<number | undefined>(undefined);

  useEffect(() => {
    if (!toolsOpen && !modelMenuOpen) {
      setPopoverMaxH(undefined);
      return;
    }
    const measure = () => {
      const node = composerStackRef.current as unknown as {
        measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void;
      } | null;
      if (!node?.measureInWindow) return;
      node.measureInWindow((_x, y) => {
        /**
         * 可用高度 = 输入舱上方到**顶栏下沿**的距离。
         *
         * ⚠️ 不能只按视口顶(0)算：顶栏是 56px 高的常驻条，
         *    浮层若顶到 y=0 会被顶栏盖住 —— 列表项滚到顶部时正好压在顶栏下面，
         *    出现「看得见却点不到」（Playwright: topbar intercepts pointer events）。
         *    ⇒ 56px 顶栏 + 12px 间隙 = 68px 安全带。
         */
        const avail = Math.max(96, Math.floor(y - 68));
        setPopoverMaxH(avail);
      });
    };
    measure();
    if (typeof window === 'undefined') return;
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [toolsOpen, modelMenuOpen]);

  const isMobile = useIsMobile();
  /** 窄屏：模型弹窗里「离线模型」折叠分组默认收起；宽屏默认展开 */
  const [offlineGroupOpen, setOfflineGroupOpen] = useState(false);
  const userPickedModelRef = useRef(false);
  const autoPickedRef = useRef(false);

  const [onlineCounts, setOnlineCounts] = useState<Record<string, number>>({});

  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);

  // ---- 采样参数（阶段五 P0）----
  /** 「+」菜单里采样参数区块是否展开（默认收起，只显示一行摘要）*/
  const [paramsExpanded, setParamsExpanded] = useState(false);
  const [temperature, setTemperature] = useState(0.7);
  const [topP, setTopP] = useState(0.9);
  const [maxTokens, setMaxTokens] = useState(1024);
  const [systemPrompt, setSystemPrompt] = useState('');
  // 阶段五 P3 · 流式开关
  const [streamEnabled, setStreamEnabled] = useState(true);
  // 阶段二十八补丁 P28.1 · 黄金记忆增强（**默认关闭**，需用户主动开启）
  // ⚠️ 旧默认是 `true` ⇒ 买家问「你好」也会被后端注入 2 条无关的 APIPaw 分账
  //    语料当 Few-Shot（答非所问）。现在改成 opt-in：默认关，开关状态持久化。
  const [goldenBoost, setGoldenBoost] = useState(readGoldenBoostSetting);

  /**
   * 采样参数是否偏离默认值。
   *
   * ⚠️ 只有**偏离默认**时，工具条上才允许出现一枚轻量 chip ——
   *    默认态必须干干净净（任务书：输入舱默认态不得出现参数摘要）。
   */
  const paramsNonDefault =
    temperature !== 0.7 || topP !== 0.9 || maxTokens !== 1024 || systemPrompt.trim() !== '';

  /** 关闭当前浮层（点外部 / Esc 都走这里）*/
  const closePopover = useCallback(() => setOpenPopover(null), [setOpenPopover]);
  usePopoverDismiss(toolsOpen || modelMenuOpen, closePopover);

  const inputRef = useRef<React.ComponentRef<typeof TextInput> | null>(null);
  const streamRef = useRef<StreamChatHandle | null>(null);
  const runRef = useRef({
    startedAt: 0,
    firstTokenAt: 0,
    reasoningStartedAt: 0,
    contentChars: 0,
    usage: null as {
      completion_tokens: number;
      prompt_tokens: number;
      total_tokens?: number;
      cost_usd: number;
      cgas: number;
      base_compute_usd?: number;
      node_earn_usd?: number;
      creator_royalty_usd?: number;
      platform_fee_usd?: number;
      answer_source?: string;
      p_compute_usd?: number;
      p_royalty_usd?: number;
      node_share_usd?: number;
      creator_share_usd?: number;
      platform_compute_fee_usd?: number;
      platform_royalty_fee_usd?: number;
      platform_total_usd?: number;
      royalty_rate?: number;
      ttft_ms?: number;
      throughput_tps?: number;
      perf_source?: string;
      node_tier?: string;
      model_capability_class?: string;
      waived?: boolean;
      waive_reason?: string;
      stream_error?: string;
      usage_source?: string;
    } | null,
  });

  // ----------------- 模型目录 -----------------
  useEffect(() => {
    let active = true;
    fetchModels()
      .then((res) => {
        if (!active) return;
        setModelsError(null);
        // 阶段二十七 P0：**已下架（delisted）的模型一律不渲染**
        const visible = (res.data || []).filter(
          (m) => String(m.listing_status || 'active').toLowerCase() !== 'delisted',
        );
        setModels(visible);
        if (visible.length > 0 && !visible.some((m) => m.id === selectedModelId)) {
          setSelectedModelId(visible[0].id);
        }
      })
      .catch((e) => {
        if (!active) return;
        setModelsError(describeCloudError(e));
      })
      .finally(() => {
        if (active) setModelsLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelCatalogVersion]);

  // 拉取「推荐模型列表」—— 每个模型的在线可服务节点数
  useEffect(() => {
    let active = true;
    fetchRecommendedModels()
      .then((res) => {
        if (!active) return;
        const rows = Array.isArray(res?.models) ? res.models : [];
        if (rows.length === 0) return;
        const map: Record<string, number> = {};
        for (const row of rows) {
          const id = String(row?.model_id || '');
          if (!id) continue;
          map[id] = Number(row?.online_nodes || 0);
        }
        setOnlineCounts(map);
      })
      .catch(() => {
        /* 拿不到就当「全部未知」—— 不猜、不误判 */
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelCatalogVersion]);

  useEffect(() => {
    setOfflineGroupOpen(!isMobile);
  }, [isMobile]);

  /** 默认模型自动挑一个在线可跑的（纯展示层决策） */
  useEffect(() => {
    if (autoPickedRef.current || userPickedModelRef.current) return;
    if (models.length === 0) return;
    if (Object.keys(onlineCounts).length === 0) return;
    autoPickedRef.current = true;

    const current = models.find((m) => m.id === selectedModelId);
    if (!current) return;
    if (isVirtualModel(current)) return;
    const count = onlineCounts[current.id];
    if (count === undefined || count > 0) return;

    const onlineReal = models.find((m) => !isVirtualModel(m) && (onlineCounts[m.id] ?? 0) > 0);
    const fallbackVirtual =
      models.find((m) => m.id === AUTO_MODEL_ID) ?? models.find((m) => isVirtualModel(m));
    const next = onlineReal ?? fallbackVirtual;
    if (next && next.id !== current.id) {
      setSelectedModelId(next.id);
    }
  }, [models, onlineCounts, selectedModelId, setSelectedModelId]);

  useEffect(() => {
    return () => {
      streamRef.current?.abort();
    };
  }, []);

  /** 切换会话 ⇒ 中断在途流式（否则旧会话的 delta 会写进新会话）*/
  useEffect(() => {
    streamRef.current?.abort();
    streamRef.current = null;
    setStreaming(false);
  }, [activeSessionId]);

  /** 侧边栏 / 模型市场要求聚焦输入框 */
  useEffect(() => {
    if (!composerFocusTick) return;
    const t = setTimeout(() => inputRef.current?.focus(), 60);
    return () => clearTimeout(t);
  }, [composerFocusTick]);

  /** 顶栏「导出代码」按钮 ⇒ 打开懒加载弹窗 */
  useEffect(() => {
    if (!exportCodeTick) return;
    setExporterOpen(true);
  }, [exportCodeTick]);

  const activeModel = useMemo(
    () => models.find((m) => m.id === selectedModelId) ?? null,
    [models, selectedModelId],
  );

  const lastPrompt = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'user') return messages[i].content;
    }
    return '你好，请介绍一下 APIPaw 去中心化算力网络';
  }, [messages]);

  /** 本次预计花费（阶段五 P1）*/
  const costPreview = useMemo(() => {
    const model = activeModel;
    if (!model) return null;
    if (model.is_virtual) return null;
    const sys = systemPrompt.trim();
    const billingText = sys ? `${sys}\n${input}` : input;
    const promptTokens = estimateTokens(billingText || '你好');
    let completionTokens = 256;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const stats = messages[i].stats;
      if (stats && stats.completionTokens > 0) {
        completionTokens = stats.completionTokens;
        break;
      }
    }
    completionTokens = Math.min(completionTokens, maxTokens);
    const computeUsd =
      (promptTokens / 1000.0) * model.pricing.prompt_per_1k_usd +
      (completionTokens / 1000.0) * model.pricing.completion_per_1k_usd;
    const rate = royaltyRateOf(model);
    const royaltyUsd = computeUsd * rate;
    const totalUsd = computeUsd + royaltyUsd;
    return {
      promptTokens,
      completionTokens,
      computeUsd,
      royaltyUsd,
      totalUsd,
      rate,
      scenario: scenarioOf(model),
      cgas: totalUsd * (model.pricing.usd_to_cgas || 100),
    };
  }, [activeModel, input, systemPrompt, maxTokens, messages]);

  /** 模型分组（在线 / 离线）—— 口径与 `useModelCatalog` 完全一致 */
  const onlineModels = useMemo(() => {
    const list = models.filter((m) => isVirtualModel(m) || onlineCounts[m.id] !== 0);
    const virtual = list.filter((m) => isVirtualModel(m));
    const creator = list
      .filter((m) => !isVirtualModel(m) && m.is_creator_listed)
      .sort(
        (a, b) =>
          (onlineCounts[b.id] ?? 0) - (onlineCounts[a.id] ?? 0) ||
          a.id.localeCompare(b.id),
      );
    const rest = list.filter((m) => !isVirtualModel(m) && !m.is_creator_listed);
    return [...virtual, ...creator, ...rest];
  }, [models, onlineCounts]);
  const offlineModels = useMemo(
    () => models.filter((m) => !isVirtualModel(m) && onlineCounts[m.id] === 0),
    [models, onlineCounts],
  );

  /**
   * 模型条目渲染（在线组与离线组共用）。
   *
   * P28.2 · Gemini 式两行布局
   * -------------------------
   *   第一行：模型名 + **至多一枚**克制标签（`15% 版税` / `N 节点`）
   *   第二行：12px 灰色副标题（来源 · 单价 · 在线节点数）
   *   左侧固定 24px 勾选槽：选中项画 `IconCheck`（不是 Unicode `✓`）
   */
  const renderModelItem = (model: ModelInfo) => {
    const onlineCount = onlineCounts[model.id];
    const selected = model.id === selectedModelId;
    const creator = scenarioOf(model) === 'B';
    const price = `$${model.pricing.prompt_per_1k_usd}/$${model.pricing.completion_per_1k_usd} 每1K`;

    /** 至多一枚标签：场景 B 优先展示版税率，否则展示在线节点数 */
    const tag = creator
      ? `${(royaltyRateOf(model) * 100).toFixed(0)}% 版税`
      : onlineCount !== undefined && onlineCount > 0
        ? `${onlineCount} 节点`
        : '';

    const subtitle = isVirtualModel(model)
      ? isMoaModel(model)
        ? '多节点协同 · 出草稿后聚合'
        : '智能路由 · 自动优选在线节点'
      : creator
        ? `社区创作者 · ${price} · ${
            onlineCount === undefined ? '节点数未知' : `${onlineCount} 节点在线`
          }`
        : `开源基础 · ${price} · ${
            onlineCount === undefined ? '节点数未知' : `${onlineCount} 节点在线`
          }`;

    return (
      <TouchableOpacity
        key={model.id}
        testID={`playground-model-item-${model.id}`}
        style={[styles.pickerItem, selected && styles.pickerItemActive]}
        onPress={() => {
          userPickedModelRef.current = true;
          setSelectedModelId(model.id);
          setOpenPopover(null);
        }}
        activeOpacity={0.75}
      >
        <View style={styles.pickerCheckSlot}>
          {selected ? <IconCheck size={16} color={colors.accentInk} /> : null}
        </View>
        <View style={styles.pickerItemLeft}>
          <View style={styles.pickerItemTitleRow}>
            <Text style={styles.pickerItemTitle} numberOfLines={1}>
              {model.display_name}
            </Text>
            {tag ? (
              <View style={styles.pickerItemTag}>
                <Text style={styles.pickerItemTagText}>{tag}</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.pickerItemDesc} numberOfLines={1}>
            {subtitle}
          </Text>
        </View>
      </TouchableOpacity>
    );
  };

  // ----------------- 代码导出 -----------------

  const codeSnippets: ExportSnippets = useMemo(() => {
    const model = selectedModelId;
    const system = systemPrompt.trim();
    const prompt = input.trim() || lastPrompt;
    const exportMessages = system
      ? [
          { role: 'system', content: system },
          { role: 'user', content: prompt },
        ]
      : [{ role: 'user', content: prompt }];

    const payload = JSON.stringify(
      {
        model,
        messages: exportMessages,
        stream: streamEnabled,
        temperature,
        top_p: topP,
        max_tokens: maxTokens,
      },
      null,
      2,
    );
    const base = `${CLOUD_BASE_URL}/v1`;

    const curl = streamEnabled
      ? `curl -N ${base}/chat/completions \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer $APIPAW_API_KEY" \\
  -d '${payload.replace(/\n\s*/g, ' ')}'`
      : `curl ${base}/chat/completions \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer $APIPAW_API_KEY" \\
  -d '${payload.replace(/\n\s*/g, ' ')}'`;

    const python = streamEnabled
      ? `from openai import OpenAI

client = OpenAI(
    base_url="${base}",
    api_key="paw-sk-xxxxxx",  # 你的 APIPaw API Key
)

stream = client.chat.completions.create(
    model="${model}",
    messages=${JSON.stringify(exportMessages, null, 4).replace(/\n/g, '\n    ')},
    stream=True,
    temperature=${temperature},
    top_p=${topP},
    max_tokens=${maxTokens},
)

for chunk in stream:
    delta = chunk.choices[0].delta
    # deepseek-r1 等推理模型的思考链位于 reasoning_content
    if delta.reasoning_content:
        print(delta.reasoning_content, end="", flush=True)
    if delta.content:
        print(delta.content, end="", flush=True)`
      : `from openai import OpenAI

client = OpenAI(
    base_url="${base}",
    api_key="paw-sk-xxxxxx",  # 你的 APIPaw API Key
)

response = client.chat.completions.create(
    model="${model}",
    messages=${JSON.stringify(exportMessages, null, 4).replace(/\n/g, '\n    ')},
    stream=False,
    temperature=${temperature},
    top_p=${topP},
    max_tokens=${maxTokens},
)

print(response.choices[0].message.content)`;

    const javascript = streamEnabled
      ? `import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "${base}",
  apiKey: process.env.APIPAW_API_KEY,
});

const stream = await client.chat.completions.create({
  model: "${model}",
  messages: ${JSON.stringify(exportMessages, null, 2).replace(/\n/g, '\n  ')},
  stream: true,
  temperature: ${temperature},
  top_p: ${topP},
  max_tokens: ${maxTokens},
});

for await (const chunk of stream) {
  const delta = chunk.choices[0]?.delta;
  if (delta?.reasoning_content) process.stdout.write(delta.reasoning_content);
  if (delta?.content) process.stdout.write(delta.content);
}`
      : `import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "${base}",
  apiKey: process.env.APIPAW_API_KEY,
});

const response = await client.chat.completions.create({
  model: "${model}",
  messages: ${JSON.stringify(exportMessages, null, 2).replace(/\n/g, '\n  ')},
  stream: false,
  temperature: ${temperature},
  top_p: ${topP},
  max_tokens: ${maxTokens},
});

console.log(response.choices[0].message.content);`;

    const client = `# ===== APIPaw 第三方客户端一键接入（OpenAI 兼容）=====
# Base URL（注意：客户端要填到 /v1 这一层，不要带 /chat/completions）
OPENAI_BASE_URL=${base}
OPENAI_API_KEY=paw-sk-xxxxxx
APIPAW_MODEL=${model}

# --- Cursor（Settings → Models → OpenAI API Key / Override OpenAI Base URL）---
# Base URL : ${base}
# API Key  : paw-sk-xxxxxx
# Model    : ${model}

# --- Continue（~/.continue/config.yaml）---
# name: APIPaw
# version: 1.0.0
# schema: v1
# models:
#   - name: ${model}
#     provider: openai
#     model: ${model}
#     apiBase: ${base}
#     apiKey: \${secrets.APIPAW_API_KEY}

# --- Cline / Roo Code（VS Code 插件设置）---
# API Provider : OpenAI Compatible
# Base URL     : ${base}
# API Key      : paw-sk-xxxxxx
# Model ID     : ${model}

# --- LiteLLM 代理（自建网关场景）---
# model_list:
#   - model_name: ${model}
#     litellm_params:
#       model: openai/${model}
#       api_base: ${base}
#       api_key: os.environ/APIPAW_API_KEY

# --- 环境变量（Node / Python / Shell 通用）---
export OPENAI_BASE_URL=${base}
export OPENAI_API_KEY=paw-sk-xxxxxx`;

    return { curl, python, javascript, client } as ExportSnippets;
  }, [selectedModelId, lastPrompt, input, temperature, topP, maxTokens, systemPrompt, streamEnabled]);

  // ----------------- 发起推理 -----------------

  const finalizeRun = useCallback(
    (botId: string) => {
      const run = runRef.current;
      const endedAt = Date.now();
      const localTtftMs = run.firstTokenAt ? run.firstTokenAt - run.startedAt : endedAt - run.startedAt;
      const generationMs = run.firstTokenAt ? endedAt - run.firstTokenAt : 0;
      const completionTokens =
        run.usage?.completion_tokens ?? estimateTokens('x'.repeat(run.contentChars));
      const effectiveMs = generationMs > 0 ? generationMs : Math.max(1, endedAt - run.startedAt);
      const localTokensPerSec = completionTokens / (effectiveMs / 1000);
      const usage = run.usage;

      const backendTtftMs =
        typeof usage?.ttft_ms === 'number' && usage.ttft_ms > 0 ? usage.ttft_ms : 0;
      const backendTokensPerSec =
        typeof usage?.throughput_tps === 'number' && usage.throughput_tps > 0
          ? usage.throughput_tps
          : 0;
      const ttftMs = backendTtftMs > 0 ? backendTtftMs : localTtftMs;
      const tokensPerSec = backendTokensPerSec > 0 ? backendTokensPerSec : localTokensPerSec;
      const perfSource = backendTtftMs > 0 || backendTokensPerSec > 0 ? 'node' : 'local';

      const baseComputeUsd =
        usage?.p_compute_usd ??
        usage?.base_compute_usd ??
        (usage ? Math.max(0, usage.cost_usd - (usage.creator_royalty_usd ?? 0)) : 0);
      const royaltyPoolUsd = usage?.p_royalty_usd ?? usage?.creator_royalty_usd ?? 0;
      const creatorShareUsd = usage?.creator_share_usd ?? usage?.creator_royalty_usd ?? 0;
      const nodeShareUsd = usage?.node_share_usd ?? usage?.node_earn_usd ?? 0;
      const platformTotalUsd = usage?.platform_total_usd ?? usage?.platform_fee_usd ?? 0;

      setMessages((prev) =>
        prev.map((m) =>
          m.id === botId
            ? {
                ...m,
                reasoningEndedAt: run.reasoningStartedAt ? endedAt : undefined,
                answerSource: usage?.answer_source ?? m.answerSource,
                stats: {
                  ttftMs,
                  tokensPerSec,
                  costUsd: usage?.cost_usd ?? 0,
                  cgas: usage?.cgas ?? 0,
                  promptTokens: usage?.prompt_tokens ?? 0,
                  completionTokens,
                  totalTokens:
                    usage?.total_tokens ?? (usage?.prompt_tokens ?? 0) + completionTokens,
                  baseComputeUsd,
                  nodeEarnUsd: nodeShareUsd,
                  creatorRoyaltyUsd: creatorShareUsd,
                  platformFeeUsd: platformTotalUsd,
                  royaltyPoolUsd,
                  creatorShareUsd,
                  platformTotalUsd,
                  answerSource: usage?.answer_source ?? m.answerSource,
                  perfSource,
                  nodeTier: usage?.node_tier ?? '',
                  modelCapabilityClass: usage?.model_capability_class ?? '',
                  waived: usage?.waived === true,
                  waiveReason: usage?.waive_reason ?? '',
                  streamError: usage?.stream_error ?? '',
                  usageSource: usage?.usage_source ?? '',
                },
              }
            : m,
        ),
      );
      setStreaming(false);
      streamRef.current = null;
    },
    [setMessages],
  );

  const handleSend = useCallback(
    (preset?: string) => {
      const text = (preset ?? input).trim();
      if (!text || streaming) return;

      const botId = `a-${Date.now()}`;
      const history = messages
        .filter((m) => m.role === 'user')
        .map((m) => ({ role: 'user' as const, content: m.content }));

      setMessages((prev) => [
        ...prev,
        { id: `u-${Date.now()}`, role: 'user', content: text },
        { id: botId, role: 'assistant', content: '', reasoning: '', promptText: text },
      ]);
      setInput('');
      setStreaming(true);

      runRef.current = {
        startedAt: Date.now(),
        firstTokenAt: 0,
        reasoningStartedAt: 0,
        contentChars: 0,
        usage: null,
      };

      if (!streamEnabled) {
        chatOnce({
          model: selectedModelId,
          messages: [...history, { role: 'user', content: text }],
          temperature,
          topP,
          maxTokens,
          systemPrompt,
          goldenBoost,
        })
          .then((res) => {
            const run = runRef.current;
            run.firstTokenAt = Date.now();
            run.contentChars = res.content.length;
            run.usage = res.usage;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === botId
                  ? {
                      ...m,
                      content: res.content,
                      reasoning: res.reasoning,
                      requestId: res.requestId || m.requestId,
                      autoRouted: !!res.resolvedModelId,
                      resolvedModelId: res.resolvedModelId || m.resolvedModelId,
                      moaMode: res.moaMode || m.moaMode,
                      goldenBoostCount: res.goldenBoostCount ?? m.goldenBoostCount,
                    }
                  : m,
              ),
            );
            finalizeRun(botId);
          })
          .catch((e) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === botId
                  ? {
                      ...m,
                      error: describeCloudError(e),
                      capacityError: capacityErrorOf(e) ?? undefined,
                    }
                  : m,
              ),
            );
            setStreaming(false);
            streamRef.current = null;
          });
        return;
      }

      const handle = streamChat({
        model: selectedModelId,
        messages: [...history, { role: 'user', content: text }],
        temperature,
        topP,
        maxTokens,
        systemPrompt,
        goldenBoost,
        onDispatch: (mode) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === botId ? { ...m, answerSource: mode } : m)),
          );
        },
        onRequestId: (requestId) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === botId ? { ...m, requestId } : m)),
          );
        },
        onResolvedModel: (modelId) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === botId ? { ...m, resolvedModelId: modelId } : m)),
          );
        },
        onMoaMode: (mode) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === botId ? { ...m, moaMode: mode } : m)),
          );
        },
        onGoldenBoost: (count) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === botId ? { ...m, goldenBoostCount: count } : m)),
          );
        },
        onReasoning: (delta) => {
          const run = runRef.current;
          if (!run.firstTokenAt) run.firstTokenAt = Date.now();
          if (!run.reasoningStartedAt) run.reasoningStartedAt = Date.now();
          setMessages((prev) =>
            prev.map((m) =>
              m.id === botId
                ? {
                    ...m,
                    reasoning: (m.reasoning ?? '') + delta,
                    reasoningStartedAt: m.reasoningStartedAt ?? run.reasoningStartedAt,
                  }
                : m,
            ),
          );
        },
        onContent: (delta) => {
          const run = runRef.current;
          if (!run.firstTokenAt) run.firstTokenAt = Date.now();
          run.contentChars += delta.length;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === botId ? { ...m, content: m.content + delta } : m,
            ),
          );
        },
        onUsage: (usage) => {
          runRef.current.usage = usage;
        },
        onDone: () => {
          finalizeRun(botId);
        },
        onError: (message, capacity) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === botId ? { ...m, error: message, capacityError: capacity ?? undefined } : m,
            ),
          );
          setStreaming(false);
          streamRef.current = null;
        },
      });

      streamRef.current = handle;
    },
    [
      input,
      messages,
      streaming,
      selectedModelId,
      temperature,
      topP,
      maxTokens,
      systemPrompt,
      streamEnabled,
      goldenBoost,
      setMessages,
      finalizeRun,
    ],
  );

  const handleStop = () => {
    streamRef.current?.abort();
    streamRef.current = null;
    setStreaming(false);
  };

  // ----------------- 阶段十二 P1 · 回答质量打分 -----------------

  const submitMessageFeedback = useCallback(
    async (message: ChatMessageItem, rating: number, copied: number) => {
      if (!message.content.trim()) return;
      try {
        const res = await submitFeedback({
          rating,
          request_id: message.requestId || '',
          prompt_text: message.promptText || '',
          completion_text: message.content,
          model_id: selectedModelId,
          copied,
          ttft_ms: message.stats?.ttftMs ?? 0,
          throughput_tps: message.stats?.tokensPerSec ?? 0,
        });
        setMessages((prev) =>
          prev.map((m) =>
            m.id === message.id
              ? {
                  ...m,
                  feedbackRating: res.rating,
                  feedbackNotice: res.is_golden
                    ? '已记录 · 进入黄金语料池'
                    : '已记录你的评价',
                }
              : m,
          ),
        );
      } catch (e: unknown) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === message.id ? { ...m, feedbackNotice: describeCloudError(e) } : m,
          ),
        );
      }
    },
    [selectedModelId, setMessages],
  );

  const handleCopyAnswer = useCallback(
    async (message: ChatMessageItem) => {
      const ok = await copyToClipboard(message.content);
      if (!ok) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === message.id ? { ...m, feedbackNotice: '复制失败' } : m,
          ),
        );
        return;
      }
      await submitMessageFeedback(message, 0, 1);
    },
    [submitMessageFeedback, setMessages],
  );

  const lastMessageId = messages.length > 0 ? messages[messages.length - 1].id : '';

  // ----------------- 采样参数（「+」菜单内联展开）-----------------
  const paramsPanel = (
    <View style={styles.paramsInline} testID="playground-params-panel">
      <Slider
        label="Temperature（随机性）"
        value={temperature}
        min={0}
        max={2}
        step={0.05}
        onChange={setTemperature}
        formatValue={(v) => v.toFixed(2)}
        hint="越高越发散，0 最确定"
        scaleLabels={['0', '2.0']}
        testID="pg-temp-slider"
        trackTestID="pg-temp-track"
        thumbTestID="pg-temp-thumb"
      />
      <Slider
        label="Top-P（核采样）"
        value={topP}
        min={0.05}
        max={1}
        step={0.05}
        onChange={setTopP}
        formatValue={(v) => v.toFixed(2)}
        hint="只从累计概率前 P 的候选词中采样"
        scaleLabels={['0.05', '1.0']}
        testID="pg-topp-slider"
        trackTestID="pg-topp-track"
        thumbTestID="pg-topp-thumb"
      />
      <Slider
        label="Max Tokens（生成长度上限）"
        value={maxTokens}
        min={128}
        max={8192}
        step={128}
        onChange={setMaxTokens}
        formatValue={(v) => `${v}`}
        hint="单次回复的最大 Token 数"
        scaleLabels={['128', '8192']}
        testID="pg-maxtokens-slider"
        trackTestID="pg-maxtokens-track"
        thumbTestID="pg-maxtokens-thumb"
      />
      <Text style={styles.paramsLabel}>System Prompt（系统提示词）</Text>
      <TextInput
        style={styles.systemInput}
        value={systemPrompt}
        onChangeText={setSystemPrompt}
        placeholder="可选，例如：你是一个严谨的分布式系统导师"
        placeholderTextColor={colors.textSecondary}
        multiline
        testID="pg-system-input"
      />
      <TouchableOpacity
        style={styles.streamRow}
        onPress={() => setStreamEnabled((v) => !v)}
        activeOpacity={0.75}
        testID="pg-stream-toggle"
      >
        <View style={[styles.streamBox, streamEnabled && styles.streamBoxOn]}>
          {streamEnabled ? <IconCheck size={12} color={colors.accentInk} /> : null}
        </View>
        <Text style={styles.paramsLabel}>流式输出（关闭则一次性返回）</Text>
      </TouchableOpacity>
    </View>
  );

  /**
   * 模型胶囊里显示的**短名**。
   *
   * P28.2：胶囊只放一个名字 + 一个下拉箭头 ⇒ 必须短。
   * 去掉尾部括号注解（`xxx (Base)` → `xxx`），过长则省略号截断。
   */
  const shortModelName = (model: ModelInfo | null): string => {
    if (!model) return '';
    if (isMoaModel(model)) return 'MoA 协同';
    if (model.id === AUTO_MODEL_ID || model.is_virtual) return 'Smart Router';
    const raw = (model.display_name || '').replace(/\s*[（(][^）)]*[）)]\s*$/g, '').trim();
    if (!raw) return model.id;
    return raw.length > 22 ? `${raw.slice(0, 21)}…` : raw;
  };

  const modelNameText = modelsLoading
    ? '加载中...'
    : activeModel
      ? shortModelName(activeModel)
      : modelsError
        ? '模型目录不可用'
        : '未选择模型';

  /**
   * 工具条上的「非默认」轻量 chip 文案。
   *
   * ⚠️ 默认态**不出现**任何参数摘要 —— 只有用户真的改过采样参数才提示。
   */
  const paramsChipText = useMemo(() => {
    const parts: string[] = [];
    if (temperature !== 0.7) parts.push(`T ${temperature.toFixed(2)}`);
    if (topP !== 0.9) parts.push(`top_p ${topP.toFixed(2)}`);
    if (maxTokens !== 1024) parts.push(`max ${maxTokens}`);
    if (systemPrompt.trim()) parts.push('system');
    return parts.join(' · ');
  }, [temperature, topP, maxTokens, systemPrompt]);

  // ----------------- 「+」工具菜单（向上弹出）-----------------
  const toolsMenuNode = (
    <ScrollView
      style={[styles.toolsPopover, popoverMaxH ? { maxHeight: popoverMaxH } : null]}
      contentContainerStyle={styles.toolsPopoverContent}
      showsVerticalScrollIndicator={false}
      id="apx-popover-composer-tools"
      testID="playground-tools-popover"
    >
      <TouchableOpacity
        style={styles.menuRow}
        activeOpacity={0.75}
        testID="playground-golden-boost-toggle"
        onPress={() => {
          const next = !goldenBoost;
          setGoldenBoost(next);
          writeGoldenBoostSetting(next);
        }}
      >
        <IconSparkles size={20} color={colors.textSecondary} />
        <Text style={styles.menuRowText}>黄金记忆增强</Text>
        <View style={styles.menuRowGap} />
        <View
          style={styles.menuState}
          testID="playground-golden-boost-state"
          {...dataAttr({ on: goldenBoost ? '1' : '0' })}
        >
          {goldenBoost ? <IconCheck size={16} color={colors.accentInk} /> : null}
        </View>
        <View style={[styles.switchTrack, goldenBoost && styles.switchTrackOn]}>
          <View style={[styles.switchKnob, goldenBoost && styles.switchKnobOn]} />
        </View>
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.menuRow}
        activeOpacity={0.75}
        testID="playground-params-toggle"
        onPress={() => setParamsExpanded((v) => !v)}
      >
        <IconSliders size={20} color={colors.textSecondary} />
        <Text style={styles.menuRowText}>采样参数调整</Text>
        <View style={styles.menuRowGap} />
        <Text style={styles.menuRowAside} testID="playground-params-aside">
          {temperature.toFixed(2)}
        </Text>
        <IconChevronDown
          size={16}
          color={colors.textMuted}
          style={paramsExpanded ? styles.chevronOpen : undefined}
        />
      </TouchableOpacity>

      {paramsExpanded ? (
        <View style={styles.paramsInlineWrap}>
          {paramsPanel}
          <View style={styles.paramsSummaryRow}>
            <Text style={styles.paramsSummary} testID="playground-params-summary">
              {`T=${temperature.toFixed(2)} · top_p=${topP.toFixed(2)} · max=${maxTokens}`}
              {systemPrompt.trim() ? ' · system' : ''}
            </Text>
            <TouchableOpacity
              style={styles.paramsReset}
              activeOpacity={0.75}
              testID="playground-params-reset"
              onPress={() => {
                setTemperature(0.7);
                setTopP(0.9);
                setMaxTokens(1024);
                setSystemPrompt('');
              }}
            >
              <Text style={styles.paramsResetText}>恢复默认</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      <View style={styles.menuDivider} />

      <TouchableOpacity
        style={styles.menuRow}
        activeOpacity={0.75}
        testID="playground-export-open"
        onPress={() => {
          setOpenPopover(null);
          requestExportCode();
        }}
      >
        <IconCode size={20} color={colors.textSecondary} />
        <Text style={styles.menuRowText}>导出 OpenAI API 代码</Text>
        <View style={styles.menuRowGap} />
        <IconChevronRight size={16} color={colors.textMuted} />
      </TouchableOpacity>
    </ScrollView>
  );

  // ----------------- 模型菜单（向上弹出）-----------------
  const modelMenuNode = (
    <View
      style={[styles.modelPopover, popoverMaxH ? { maxHeight: popoverMaxH } : null]}
      id="apx-popover-composer-model"
      testID="playground-model-popover"
    >
      <ScrollView
        style={[styles.pickerScroll, popoverMaxH ? { maxHeight: popoverMaxH - 56 } : null]}
        contentContainerStyle={styles.pickerScrollContent}
        showsVerticalScrollIndicator={false}
        id="apx-ws-modelscroll"
      >
        {modelsError ? (
          <Text style={styles.modelsError}>{modelsError}</Text>
        ) : null}
        {onlineModels.map(renderModelItem)}
        {offlineModels.length > 0 ? (
          <>
            <TouchableOpacity
              style={styles.pickerGroupToggle}
              onPress={() => setOfflineGroupOpen((v) => !v)}
              activeOpacity={0.75}
              testID="playground-offline-models-toggle"
            >
              {offlineGroupOpen ? (
                <IconChevronDown size={16} color={colors.textMuted} />
              ) : (
                <IconChevronRight size={16} color={colors.textMuted} />
              )}
              <Text style={styles.pickerGroupToggleText}>
                展开 {offlineModels.length} 个离线模型
              </Text>
            </TouchableOpacity>
            {offlineGroupOpen ? offlineModels.map(renderModelItem) : null}
          </>
        ) : null}
        {models.length === 0 ? (
          <View style={styles.pickerEmpty}>
            <ActivityIndicator color={colors.accent} />
            <Text style={styles.pickerItemDesc}>模型目录加载中或网关未启动</Text>
          </View>
        ) : null}
      </ScrollView>
      <View style={styles.menuDivider} />
      <TouchableOpacity
        style={styles.menuRow}
        activeOpacity={0.75}
        testID="playground-model-market"
        onPress={() => {
          setOpenPopover(null);
          requestModelMarket();
        }}
      >
        <Text style={styles.menuRowText}>浏览全部模型市场</Text>
        <View style={styles.menuRowGap} />
        <IconChevronRight size={16} color={colors.textMuted} />
      </TouchableOpacity>
    </View>
  );

  // ----------------- 悬浮输入舱（两层：输入层 + 工具条层）-----------------
  const capsuleStack = (
    <View style={styles.composerStack} ref={composerStackRef}>
      {/* 浮层层：两个菜单**互斥**，同一时刻最多渲染一个 */}
      <View style={styles.popoverLayer}>
        <View style={styles.popoverSlotLeft}>{toolsOpen ? toolsMenuNode : null}</View>
        <View style={styles.popoverSlotRight}>{modelMenuOpen ? modelMenuNode : null}</View>
      </View>

      <View style={styles.composer} id="apx-ws-composer">
        {/* 第一层：输入区（自增高度，1 行起，最多 180px 后滚动）*/}
        <TextInput
          ref={inputRef}
          id="apx-playground-input"
          style={[styles.input, isMobile && styles.inputMobile]}
          value={input}
          onChangeText={setInput}
          placeholder="问问 APIPaw..."
          placeholderTextColor={colors.placeholder}
          multiline
          editable={!streaming}
          onSubmitEditing={() => void handleSend()}
        />

        {/* 第二层：工具条 */}
        <View style={styles.toolbar}>
          <TouchableOpacity
            id="apx-iconbtn-tools"
            style={[styles.toolIconBtn, isMobile && styles.toolIconBtnMobile]}
            {...dataAttr({ open: toolsOpen ? '1' : '0' })}
            onPress={() => togglePopover('composer-tools')}
            activeOpacity={0.75}
            testID="playground-tools-toggle"
          >
            <IconPlus
              size={20}
              color={colors.textSecondary}
              style={toolsOpen ? styles.plusRotated : undefined}
            />
          </TouchableOpacity>

          {/* 只有"用户真的改过"才出现的轻量 chip */}
          {goldenBoost || paramsNonDefault ? (
            <View style={styles.toolChip} testID="playground-tool-chip">
              {goldenBoost ? (
                <View style={styles.toolChipItem}>
                  <IconSparkles size={14} color={colors.accentInk} />
                  <Text style={styles.toolChipText}>黄金记忆</Text>
                </View>
              ) : null}
              {paramsNonDefault ? (
                <Text style={styles.toolChipText} testID="playground-params-chip">
                  {paramsChipText}
                </Text>
              ) : null}
            </View>
          ) : null}

          <View style={styles.toolbarGap} />

          {/* 模型胶囊（短名 + 下拉箭头）*/}
          <TouchableOpacity
            id="apx-ws-modelchip"
            style={[styles.modelChip, isMobile && styles.modelChipMobile]}
            onPress={() => togglePopover('composer-model')}
            activeOpacity={0.75}
            disabled={modelsLoading}
            testID="playground-model-selector"
          >
            <Text style={styles.modelChipText} id="apx-model-selector-value" numberOfLines={1}>
              {modelNameText}
            </Text>
            <IconChevronDown size={16} color={colors.textMuted} />
          </TouchableOpacity>

          {streaming ? (
            <TouchableOpacity
              id="apx-ws-stop"
              style={[styles.sendBtn, styles.stopBtn]}
              onPress={handleStop}
              activeOpacity={0.8}
              testID="playground-stop"
            >
              <IconStop size={16} color="#FFFFFF" />
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              id="apx-ws-send"
              style={[styles.sendBtn, isMobile && styles.sendBtnMobile]}
              {...dataAttr({ ready: input.trim() ? '1' : '0' })}
              onPress={() => void handleSend()}
              disabled={!input.trim()}
              activeOpacity={0.85}
              testID="playground-send"
            >
              <IconArrowUp
                size={18}
                color={input.trim() ? colors.sendActiveInk : colors.sendIdleInk}
              />
            </TouchableOpacity>
          )}
        </View>
      </View>
    </View>
  );

  return (
    <View style={styles.root} testID="playground-card" id="apx-glass-playground">
      {messages.length === 0 ? (
        /* ================= ① 空会话首屏：欢迎语 + 输入舱 + 快捷问题，整体居中 ================= */
        /**
         * ⚠️ `apx-term` 这层壳在**空会话态**也保留 ——
         *    它是 webTheme 的旧样式钩子（`[id^="apx-term"]`），
         *    去掉会让依赖该钩子的旧回归脚本判红；对话流态同名壳见下方。
         */
        <View style={styles.emptyStage} id="apx-term">
          <View style={styles.emptyBlock}>
            <Text style={[styles.welcomeTitle, isMobile && styles.welcomeTitleMobile]}>
              你好，我是 APIPaw
            </Text>
            <Text style={styles.welcomeText} id="apx-term-hint">
              去中心化算力网络 —— 提问即由真实节点推理，费用按三方分账实时结算。
            </Text>
            {capsuleStack}
            <View style={styles.suggestions}>
              {SUGGESTIONS.map((s, i) => (
                <TouchableOpacity
                  key={s}
                  style={styles.suggestion}
                  onPress={() => void handleSend(s)}
                  activeOpacity={0.8}
                  testID={`ws-suggestion-${i}`}
                >
                  <Text style={styles.suggestionText}>{s}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
          <View style={styles.emptyFooter}>
            <Text style={styles.betaNotice} testID="beta-boundary-notice">
              封闭公测期：单户储值上限 $100 · 不提供商用 SLA 承诺 · 由去中心化算力节点实时生成
            </Text>
          </View>
        </View>
      ) : (
        <>
      {/* ================= ② 对话流 ================= */}
      {/* ⚠️ `apx-term` 这层壳只是**给旧样式钩子留的位置**（对话区不再伪装终端，
          所以那层视觉规则在 webTheme 里已被清空），业务断言靠 `apx-term-hint`。 */}
      <View style={styles.streamWrap} id="apx-term">
      <ScrollView
        style={styles.stream}
        contentContainerStyle={styles.streamContent}
        showsVerticalScrollIndicator={false}
        id="apx-ws-stream"
        testID="playground-stream"
      >
        {messages.map((message) => {
          if (message.role === 'user') {
            return (
              <View key={message.id} style={styles.userRow}>
                <View style={styles.userBubble} id="apx-ws-bubble-user">
                  <Text style={styles.userBubbleText}>{message.content}</Text>
                </View>
              </View>
            );
          }

          const isLive = streaming && message.id === lastMessageId;
          const sourceMeta = sourceMetaOf(message.answerSource);
          const modelLabel = message.resolvedModelId || selectedModelId;

          return (
            <View key={message.id} style={styles.assistantBlock}>
              {sourceMeta ? (
                <View style={styles.answerSourceRow}>
                  <View
                    style={[
                      styles.sourceBadge,
                      { borderColor: `${sourceMeta.color}66`, backgroundColor: `${sourceMeta.color}14` },
                    ]}
                    testID="playground-answer-source"
                  >
                    <Text style={[styles.sourceBadgeText, { color: sourceMeta.color }]}>
                      {sourceMeta.label}
                    </Text>
                  </View>
                  <Text style={styles.answerSourceHint}>{sourceMeta.hint}</Text>
                </View>
              ) : null}

              {message.reasoning ? (
                <ReasoningCard
                  text={message.reasoning}
                  live={isLive && !message.content}
                  startedAt={message.reasoningStartedAt}
                  endedAt={message.reasoningEndedAt}
                  onToggle={() => undefined}
                  sourceLabel={sourceMeta?.label}
                  sourceColor={sourceMeta?.color}
                />
              ) : null}

              {message.capacityError ? (
                <CapacityErrorView error={message.capacityError} />
              ) : null}

              {message.error && !message.capacityError ? (
                <View style={styles.errorRow}>
                  <IconAlert size={16} color={colors.dangerInk} />
                  <Text style={styles.errorText}>{message.error}</Text>
                </View>
              ) : null}

              {message.content ? (
                <Text style={styles.answerText}>
                  {message.content}
                  {isLive ? <Text style={styles.cursor}>|</Text> : null}
                </Text>
              ) : null}

              {/* 阶段十三 P0 / 阶段十四 P1 · 智能路由与黄金记忆徽标 */}
              {message.moaMode || message.resolvedModelId || (message.goldenBoostCount ?? 0) > 0 ? (
                <View style={styles.metaBadgeRow} testID="playground-meta-badges">
                  {message.moaMode ? (
                    <View style={[styles.metaBadge, styles.metaBadgePurple]} testID="playground-moa-badge">
                      <IconNodes size={12} color={colors.purpleInk} />
                      <Text style={styles.metaBadgeTextPurple}>MoA 路由: {message.moaMode}</Text>
                    </View>
                  ) : null}
                  {message.resolvedModelId ? (
                    <View
                      style={[styles.metaBadge, styles.metaBadgeCyan]}
                      testID="playground-resolved-model-badge"
                    >
                      <IconCheck size={12} color={colors.cyanInk} />
                      <Text style={styles.metaBadgeTextCyan}>
                        实际模型: {message.resolvedModelId}
                      </Text>
                    </View>
                  ) : null}
                  {(message.goldenBoostCount ?? 0) > 0 ? (
                    <View
                      style={[styles.metaBadge, styles.metaBadgeAccent]}
                      testID="playground-golden-boost-badge"
                    >
                      <IconSparkles size={12} color={colors.accentInk} />
                      <Text style={styles.metaBadgeTextAccent}>
                        已注入 {message.goldenBoostCount} 条黄金记忆
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* 阶段二十四 P1：流式期间用微组件渲染实时读数；流结束后回落到结算值 */}
              {isLive && runRef.current ? (
                <LiveRunStats run={runRef.current} modelLabel={modelLabel} />
              ) : message.stats ? (
                <StatsBar stats={message.stats} modelLabel={modelLabel} />
              ) : null}

              {/* 阶段十二 P1 · 回答质量打分（有用 / 需改进 / 复制） */}
              {message.content && !isLive ? (
                <View style={styles.feedbackRow} testID="playground-feedback-row">
                  <TouchableOpacity
                    style={[
                      styles.feedbackBtn,
                      message.feedbackRating === 1 && styles.feedbackBtnUp,
                    ]}
                    onPress={() => void submitMessageFeedback(message, 1, 0)}
                    activeOpacity={0.75}
                    testID="playground-feedback-up"
                  >
                    <IconThumbUp size={14} color={colors.textSecondary} />
                    <Text style={styles.feedbackBtnText}>有用</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.feedbackBtn,
                      message.feedbackRating === -1 && styles.feedbackBtnDown,
                    ]}
                    onPress={() => void submitMessageFeedback(message, -1, 0)}
                    activeOpacity={0.75}
                    testID="playground-feedback-down"
                  >
                    <IconThumbDown size={14} color={colors.textSecondary} />
                    <Text style={styles.feedbackBtnText}>需改进</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.feedbackBtn}
                    onPress={() => void handleCopyAnswer(message)}
                    activeOpacity={0.75}
                    testID="playground-feedback-copy"
                  >
                    <IconCopy size={14} color={colors.textSecondary} />
                    <Text style={styles.feedbackBtnText}>复制</Text>
                  </TouchableOpacity>
                  {message.feedbackNotice ? (
                    <Text style={styles.feedbackNotice} testID="playground-feedback-notice">
                      {message.feedbackNotice}
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </View>
          );
        })}
      </ScrollView>
      </View>

      {/* ================= ③ 悬浮输入舱（贴底） ================= */}
      <View style={styles.composerArea}>
        {capsuleStack}
        {/* 公测边界声明（一行小字，零网络开销）*/}
        <Text style={styles.betaNotice} testID="beta-boundary-notice">
          封闭公测期：单户储值上限 $100 · 不提供商用 SLA 承诺 · 由去中心化算力节点实时生成
        </Text>
      </View>
        </>
      )}

      {/* 懒加载的代码导出弹窗 */}
      <Suspense fallback={null}>
        <LazyExportCodeModal
          visible={exporterOpen}
          onClose={() => setExporterOpen(false)}
          snippets={codeSnippets}
        />
      </Suspense>
    </View>
  );
};

export { MOA_MODEL_ID, AUTO_MODEL_ID, isMoaModel };
export type { RunStats, ChatMessageItem, ExporterTab };

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0 },

  /* ---------- ① 对话流 ---------- */
  streamWrap: { flex: 1, minHeight: 0 },
  stream: { flex: 1, minHeight: 0 },
  streamContent: {
    width: '100%',
    maxWidth: 820,
    alignSelf: 'center',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xl,
    gap: spacing.lg,
  },

  /* ---------- 空会话首屏（整体垂直居中）---------- */
  emptyStage: { flex: 1, minHeight: 0, alignItems: 'center' },
  emptyBlock: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  emptyFooter: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  welcomeTitle: {
    color: colors.textPrimary,
    fontSize: 32,
    fontWeight: '700',
    textAlign: 'center',
  },
  welcomeTitleMobile: { fontSize: 24 },
  welcomeText: {
    color: colors.textSecondary,
    fontSize: fontSize.md,
    textAlign: 'center',
    lineHeight: 21,
    maxWidth: 520,
  },
  suggestions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'center' },
  suggestion: {
    borderRadius: radius.pill,
    backgroundColor: colors.chipBg,
    paddingHorizontal: spacing.lg,
    paddingVertical: 8,
  },
  suggestionText: { color: colors.textBody, fontSize: fontSize.sm, fontWeight: '600' },

  userRow: { flexDirection: 'row', justifyContent: 'flex-end' },
  userBubble: {
    maxWidth: '82%',
    backgroundColor: colors.pill,
    borderRadius: 18,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  userBubbleText: { color: colors.pillInk, fontSize: fontSize.md, lineHeight: 22 },

  assistantBlock: { gap: spacing.sm },
  answerSourceRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  sourceBadge: { borderRadius: radius.pill, borderWidth: 1, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  sourceBadgeText: { fontSize: 11, fontWeight: '800' },
  answerSourceHint: { color: colors.textMuted, fontSize: fontSize.xs, flexShrink: 1 },

  answerText: { color: colors.textPrimary, fontSize: fontSize.md, lineHeight: 25 },
  cursor: { color: colors.accentInk },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  errorText: { color: colors.dangerInk, fontSize: fontSize.md, flexShrink: 1 },

  metaBadgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  metaBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  metaBadgePurple: { backgroundColor: colors.purpleSoft },
  metaBadgeTextPurple: { color: colors.purpleInk, fontSize: 11, fontWeight: '800' },
  metaBadgeCyan: { backgroundColor: colors.cyanSoft },
  metaBadgeTextCyan: { color: colors.cyanInk, fontSize: 11, fontWeight: '800' },
  metaBadgeAccent: { backgroundColor: colors.accentSoft },
  metaBadgeTextAccent: { color: colors.accentInk, fontSize: 11, fontWeight: '800' },

  /* ---------- 回执条 ---------- */
  receiptBar: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.cardAlt,
    padding: spacing.sm,
    gap: 6,
  },
  receiptCapsule: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  receiptDot: { width: 8, height: 8, borderRadius: 4 },
  receiptCapsuleText: { color: colors.textSecondary, fontSize: fontSize.xs, flexShrink: 1 },
  receiptChevron: { color: colors.textMuted, fontSize: fontSize.xs },
  receiptSummaryRow: { paddingTop: 4 },
  receiptSummaryText: { color: colors.textSecondary, fontSize: fontSize.xs },
  receiptPanel: { gap: 6, paddingTop: 6 },
  receiptPanelHidden: { display: 'none' },
  statTilesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  statTileWrap: {
    flexGrow: 1,
    flexBasis: '28%',
    minWidth: 96,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    gap: 2,
  },
  receiptKpiLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '700' },
  receiptKpiValue: { color: colors.textPrimary, fontSize: fontSize.lg, fontWeight: '800' },
  receiptKpiHint: { color: colors.textMuted, fontSize: 11 },

  breakdownTitle: { color: colors.textSecondary, fontSize: fontSize.xs, fontWeight: '800' },
  breakdownItem: { color: colors.textSecondary, fontSize: fontSize.xs },
  breakdownTotal: { color: colors.textPrimary, fontWeight: '800' },
  tierRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tierChip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    gap: 2,
  },
  tierChipLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '700' },
  tierChipValue: { color: colors.textBody, fontSize: 11, fontWeight: '700' },
  waivedRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  waivedText: { color: colors.warnInk, fontSize: fontSize.xs, flexShrink: 1 },

  /* ---------- 思考链 ---------- */
  reasonCard: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.cardAlt,
    padding: spacing.sm,
    gap: 6,
  },
  reasonHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  reasonHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  reasonIcon: { fontSize: 12 },
  reasonTitle: { color: colors.textSecondary, fontSize: fontSize.xs, fontWeight: '700', flexShrink: 1 },
  reasonTitleLive: { color: colors.accentInk },
  reasonHeaderRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  reasonCopyBtn: { paddingHorizontal: 6, paddingVertical: 2 },
  reasonCopyText: { color: colors.textSecondary, fontSize: fontSize.xs, fontWeight: '700' },
  reasonChevron: { color: colors.textMuted, fontSize: fontSize.xs },
  reasonBody: { overflow: 'hidden' },
  reasonText: { color: colors.textSecondary, fontSize: fontSize.xs, lineHeight: 18 },

  /* ---------- 容量错误 ---------- */
  capacityCard: {
    borderWidth: 1,
    borderColor: colors.warn,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: 4,
    backgroundColor: colors.warnSoft,
  },
  capacityTitle: { color: colors.textPrimary, fontSize: fontSize.md, fontWeight: '800' },
  capacityBody: { color: colors.textSecondary, fontSize: fontSize.sm },
  capacityHint: { color: colors.textMuted, fontSize: fontSize.xs },
  capacityCode: { color: colors.textMuted, fontSize: 10, fontFamily: 'monospace' },

  /* ---------- 评价 ---------- */
  feedbackRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  feedbackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
  },
  feedbackBtnUp: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  feedbackBtnDown: { borderColor: colors.danger, backgroundColor: colors.dangerSoft },
  feedbackBtnText: { color: colors.textSecondary, fontSize: fontSize.xs, fontWeight: '700' },
  feedbackNotice: { color: colors.textMuted, fontSize: fontSize.xs },

  /* ---------- 悬浮输入舱（P28.2 · 两层胶囊）---------- */
  composerArea: {
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
    gap: spacing.sm,
  },
  /** 输入舱 + 浮层的整体容器（浮层在胶囊上方）*/
  composerStack: {
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
    position: 'relative',
    zIndex: 20,
  },
  /**
   * 浮层横向布局：左槽（左对齐）+ 右槽（右对齐）
   *
   * ⚠️ 整层必须**绝对定位**在输入舱正上方（bottom: 100% + 10px 间隙）——
   *    若留在文档流里，菜单一展开就把输入舱整体顶下去 ⇒
   *    ① 页面会跳；② 移动端「点模型胶囊」的落点会随布局漂移 ⇒ 点不中。
   */
  popoverLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: '100%',
    height: 0,
    marginBottom: 10,
    zIndex: 60,
  },
  popoverSlotLeft: { position: 'absolute', bottom: 0, left: 0, zIndex: 60 },
  popoverSlotRight: { position: 'absolute', bottom: 0, right: 0, zIndex: 60 },

  composer: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.capsuleBorder,
    backgroundColor: colors.cardSolid,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },

  input: {
    color: colors.textPrimary,
    fontSize: 15,
    lineHeight: 22,
    minHeight: 44,
    maxHeight: 180,
    paddingTop: 14,
    paddingHorizontal: 18,
    paddingBottom: 6,
    textAlignVertical: 'top',
    // @ts-expect-error RN Web 专属：去掉浏览器默认聚焦描边
    outlineStyle: 'none',
  },
  inputMobile: { paddingHorizontal: 14 },

  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: 12,
    paddingTop: 6,
    paddingBottom: 10,
  },
  /** 「+」按钮：36×36 圆形命中区 */
  toolIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  /** 移动端触控命中区放大到 40×40（手指比鼠标粗） */
  toolIconBtnMobile: { width: 40, height: 40, borderRadius: 20 },
  plusRotated: { transform: [{ rotate: '45deg' }] },
  /** 「非默认」轻量 chip */
  toolChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.chipBg,
    paddingHorizontal: 10,
    paddingVertical: 5,
    maxWidth: 220,
  },
  toolChipItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  toolChipText: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  toolbarGap: { flex: 1 },

  /** 模型胶囊（短名 + 下拉箭头）*/
  modelChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 36,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    backgroundColor: colors.chipBg,
    maxWidth: 180,
  },
  modelChipMobile: { maxWidth: 130, paddingHorizontal: 10 },
  modelChipText: { color: colors.textPrimary, fontSize: 14, fontWeight: '600', flexShrink: 1 },

  sendBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.sendIdle,
  },
  /** 移动端触控命中区放大到 40×40 */
  sendBtnMobile: { width: 40, height: 40, borderRadius: 20 },
  stopBtn: { backgroundColor: colors.danger },

  betaNotice: {
    color: colors.textFaint,
    fontSize: 11,
    textAlign: 'center',
    lineHeight: 16,
  },

  /* ---------- 浮层（向上弹出）---------- */
  /** 「+」工具菜单：宽 260 */
  toolsPopover: {
    width: 260,
    borderWidth: 1,
    borderColor: colors.capsuleBorder,
    borderRadius: 16,
    backgroundColor: colors.menuBg,
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: -4 },
    elevation: 8,
  },
  /** 「+」菜单内边距（挪到 ScrollView 内容层，好让菜单本体可被限高滚动）*/
  toolsPopoverContent: {
    padding: 6,
    gap: 2,
  },
  /** 模型菜单：宽 320（窄屏由 CSS 兜底收窄）*/
  modelPopover: {
    width: 320,
    maxWidth: '100%',
    borderWidth: 1,
    borderColor: colors.capsuleBorder,
    borderRadius: 16,
    backgroundColor: colors.menuBg,
    padding: 6,
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: -4 },
    elevation: 8,
  },
  /** 菜单行：44px 高，图标 20px + 文字 14px */
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 44,
    paddingHorizontal: 10,
    borderRadius: 10,
  },
  menuRowText: { color: colors.textBody, fontSize: 14, flexShrink: 1 },
  menuRowGap: { flex: 1 },
  menuRowAside: { color: colors.textMuted, fontSize: 12 },
  menuState: { width: 16, height: 16, alignItems: 'center', justifyContent: 'center' },
  menuDivider: { height: 1, backgroundColor: colors.divider, marginVertical: 4 },
  /** 开关（滑动）*/
  switchTrack: {
    width: 34,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.border,
    justifyContent: 'center',
    padding: 2,
  },
  switchTrackOn: { backgroundColor: colors.accent },
  switchKnob: { width: 16, height: 16, borderRadius: 8, backgroundColor: '#FFFFFF' },
  switchKnobOn: { alignSelf: 'flex-end' },
  chevronOpen: { transform: [{ rotate: '180deg' }] },

  pickerScroll: { flexGrow: 0 },
  pickerScrollContent: { gap: 2, paddingBottom: 4 },
  /** 模型行：左侧固定 24px 勾选槽 + 两行文字 */
  pickerItem: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 12,
  },
  pickerItemActive: { backgroundColor: colors.chipBg },
  pickerCheckSlot: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  pickerItemLeft: { flex: 1, gap: 2, minWidth: 0 },
  pickerItemTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pickerItemTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: '600', flexShrink: 1 },
  pickerItemTag: {
    borderRadius: radius.pill,
    backgroundColor: colors.cardAlt,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  pickerItemTagText: { color: colors.textSecondary, fontSize: 10, fontWeight: '700' },
  pickerItemDesc: { color: colors.textMuted, fontSize: 12, lineHeight: 16 },
  pickerGroupToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 12,
    backgroundColor: colors.cardAlt,
  },
  pickerGroupToggleText: { color: colors.textBody, fontSize: 12, fontWeight: '700' },
  pickerEmpty: { paddingVertical: spacing.lg, alignItems: 'center', gap: spacing.sm },
  modelsError: { color: colors.dangerInk, fontSize: 11, paddingHorizontal: 8, paddingVertical: 4 },

  /* ---------- 采样参数面板（「+」菜单内联）---------- */
  paramsInlineWrap: {
    gap: 8,
    paddingHorizontal: 4,
    paddingTop: 8,
    paddingBottom: 4,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    marginTop: 4,
  },
  paramsInline: { gap: 8 },
  paramsSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  paramsSummary: { color: colors.textMuted, fontSize: 11, flexShrink: 1 },
  paramsReset: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  paramsResetText: { color: colors.textSecondary, fontSize: 11, fontWeight: '700' },
  paramsLabel: { color: colors.textSecondary, fontSize: fontSize.sm, fontWeight: '700' },
  systemInput: {
    color: colors.textPrimary,
    fontSize: fontSize.sm,
    minHeight: 54,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.sm,
    backgroundColor: colors.cardAlt,
    textAlignVertical: 'top',
  },
  streamRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  streamBox: {
    width: 18,
    height: 18,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  streamBoxOn: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  streamBoxText: { color: colors.accentInk, fontSize: 11, fontWeight: '800' },
  streamBoxTextOn: { color: colors.accentInk },
});

export default PlaygroundCard;
