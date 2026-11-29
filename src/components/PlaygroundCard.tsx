import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Modal,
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
import { StatTile } from './ui';
import Slider from './Slider';
import { useIsMobile } from '../hooks/useIsMobile';

// ----------------- 类型 -----------------

export interface RunStats {
  ttftMs: number;
  tokensPerSec: number;
  costUsd: number;
  cgas: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  /** 阶段五 P0 · 费用拆解（后端 usage 载荷已下发，前端此前没接） */
  baseComputeUsd: number;
  nodeEarnUsd: number;
  creatorRoyaltyUsd: number;
  platformFeeUsd: number;
  /** 阶段五 P2 · v2 分账明细（切正后的权威口径） */
  royaltyPoolUsd: number;
  creatorShareUsd: number;
  platformTotalUsd: number;
  /** 阶段五 P2 · 回答来源（node / simulated / fallback） */
  answerSource?: string;
  /** 阶段五 P4 · 性能读数来源：node=后端实测 / local=前端本地计时 */
  perfSource?: string;
  /** 阶段五 P2 · D9：流式过程中的临时统计（费用尚未结算，不展示小票） */
  partial?: boolean;
  /** 阶段六 D10 · 节点硬件档位（C0~C3；空串 = 节点未上报显存） */
  nodeTier?: string;
  /** 阶段六 D10 · 模型需求档位（C0~C3） */
  modelCapabilityClass?: string;
  /** 阶段六 D5/D6 · 本次免单（模拟回答 / 断流 ⇒ $0） */
  waived?: boolean;
  /** 阶段六 · 免单原因（后端回传） */
  waiveReason?: string;
  /** 阶段六 D6 · 断流原因 */
  streamError?: string;
  /** 阶段六 P1 · 用量来源：node=节点真实上报 / estimate=估算 */
  usageSource?: string;
}

export interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  reasoningStartedAt?: number;
  reasoningEndedAt?: number;
  stats?: RunStats;
  error?: string;
  /** 阶段五 P2 · 本次回答来源（流开始时就能拿到，用于来源徽标） */
  answerSource?: string;
  /** 阶段六 P1 · 严格模式容量错误（503 no_capacity / 504 dispatch_timeout） */
  capacityError?: CapacityError;
  /** 阶段十二 P1 · 本次推理的 request_id（评价采集的幂等键） */
  requestId?: string;
  /** 阶段十二 P1 · 本次提问内容（随评价一起上报，作为语料的 prompt） */
  promptText?: string;
  /** 阶段十二 P1 · 已提交的评价：1=👍 / -1=👎 / 0=已采纳 */
  feedbackRating?: number;
  /** 阶段十二 P1 · 反馈回执提示 */
  feedbackNotice?: string;
  /** 阶段十二 P1 · 是否是「apipaw-auto」路由出来的回答 */
  autoRouted?: boolean;
  /** 阶段十二 P3 · 智能路由解析出的真实模型（apipaw-auto / apipaw-moa 才有） */
  resolvedModelId?: string;
  /** 阶段十三 P0 · MoA 协同模式：multi_node / self_refine / simulated */
  moaMode?: string;
  /** 阶段十四 P1 · 本次注入的黄金记忆条数（0 = 未开启 / 无命中） */
  goldenBoostCount?: number;
}

type ExporterTab = 'curl' | 'python' | 'javascript' | 'client';

// ----------------- 工具函数 -----------------

const stripThinkTags = (text: string): string => text.replace(/<\/?think>/g, '');

/** 粗略 token 估算（与服务端 estimate_tokens 口径一致） */
const estimateTokens = (text: string): number => {
  if (!text) return 0;
  const cjk = Array.from(text).filter((ch) => ch >= '\u4e00' && ch <= '\u9fff').length;
  const other = Array.from(text).length - cjk;
  return Math.max(1, Math.round(cjk + other / 3.6));
};

/** 阶段五 P1 · 场景推导：A = 开源基础模型 / B = 社区创作者模型。
 *  老网关不下发 scenario 字段时按 tier 兜底。 */
const scenarioOf = (model?: ModelInfo | null): 'A' | 'B' =>
  model?.scenario ?? (model?.tier === 'CREATOR' ? 'B' : 'A');

/** 阶段五 P1 · 版税率（**只有场景 B 才有**；老网关按决策 D4 的固定 15% 兜底）。
 *  注意：网关对场景 A 的模型也会下发 royalty_rate=0.15（那是 models 表的列默认值），
 *  前端必须按**场景**判定，否则场景 A 会被凭空加上 15% 的版税。 */
const royaltyRateOf = (model?: ModelInfo | null): number => {
  if (!model) return 0;
  if (scenarioOf(model) !== 'B') return 0;
  if (typeof model.royalty_rate === 'number') return model.royalty_rate;
  return 0.15;
};

/** 阶段十三 P0 · ``apipaw-moa`` 多节点协同深度思考元模型判定。
 *  它是**虚拟条目**（不进 models 表），计费按最终聚合节点命中的模型。 */
export const MOA_MODEL_ID = 'apipaw-moa';
export const isMoaModel = (model?: ModelInfo | null): boolean =>
  !!model && (model.id || '').toLowerCase() === MOA_MODEL_ID;

const SCENARIO_LABEL: Record<'A' | 'B', string> = {
  A: '场景 A · 开源基础模型',
  B: '场景 B · 社区创作者模型',
};

/** 阶段十二 P3 · ``apipaw-auto`` 智能路由元模型（**虚拟条目**，不进 models 表）。
 *  它按「在线节点的可服务模型」择优派单 ⇒ 只要有节点在线它就能跑。 */
export const AUTO_MODEL_ID = 'apipaw-auto';

/** 虚拟条目（智能路由 / MoA）—— 永远归入「在线可用」分组。 */
const isVirtualModel = (model?: ModelInfo | null): boolean =>
  !!model && (!!model.is_virtual || isMoaModel(model));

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
 * 阶段五 P2 · D8 · 回答来源徽标：让买家一眼看出这答案是真节点跑的还是平台模拟的。
 *
 * ⚠️ 阶段六 P4：**模拟回答模式降级为"演示开关"** —— 它不是故障、也不是"平台在骗人"，
 *    而是一个**显式的灰度开关**（无真实节点在线时的兜底）。所以文案改成"演示模式"，
 *    并明确告知"不产生算力费用"（对应后端 ``APIPAW_SIMULATED_FREE=1`` 的零计费语义）。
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

// ----------------- 阶段六 D10 · 算力档位 -----------------

/**
 * 档位文案（阈值与后端 ``COMPUTE_CLASS_TIER_MAX_GB`` 保持一致）：
 *   C0 ≤8GB / C1 ≤16GB / C2 ≤48GB / C3 >48GB。
 *
 * ⚠️ **节点档位**（``node_tier``）与**模型需求档位**（``model_capability_class``）
 * 是两回事：前者是"这台机器多能打"，后者是"这个模型要多大显存才跑得动"。
 */
const TIER_META: Record<string, { label: string; hint: string }> = {
  C0: { label: 'C0 入门', hint: '≤8GB 显存' },
  C1: { label: 'C1 标准', hint: '≤16GB 显存' },
  C2: { label: 'C2 进阶', hint: '≤48GB 显存' },
  C3: { label: 'C3 高端', hint: '>48GB 显存' },
};

const tierMetaOf = (tier?: string | null) => TIER_META[String(tier || '').toUpperCase()] ?? null;

/** 档位展示文本（未上报时明确说"未上报"，不猜）。 */
const tierTextOf = (tier?: string | null): string => {
  const meta = tierMetaOf(tier);
  if (meta) return `${meta.label}（${meta.hint}）`;
  return '未上报';
};

// ----------------- 思考链 (CoT) 卡片 -----------------

interface ReasoningCardProps {
  text: string;
  live: boolean;
  /** 兼容旧调用：直接给毫秒数（无起止时间时回落到它） */
  elapsedMs?: number;
  /** 阶段二十四 P1 · 思考耗时由**本组件自己**计时（见下） */
  startedAt?: number;
  endedAt?: number;
  onToggle: () => void;
  /** 阶段五 P2 · D8：来源徽标（真实节点 / 模拟回答） */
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

  // 阶段二十四 P1 · 耗时计时**下沉到本组件**
  // 旧实现：父组件每 120ms setTick ⇒ 整个 2200 行卡片重渲染一次，
  // 而这里只需要刷新一句"耗时 x.x s" ⇒ 局部 state 足够，
  // 且**不思考时定时器根本不启动**（live=false ⇒ 直接 return）。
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

  // 阶段五 P2 · D8：思考链一键复制（折叠状态下也能复制）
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
  // 阶段二十四 P1 · 耗时来源优先级：起止时间（自己算，会随 120ms 局部 tick 走）
  // > 父组件传入的毫秒数（兼容旧调用）。
  const elapsedValue = startedAt
    ? (endedAt ?? now) - startedAt
    : elapsedMs ?? 0;
  const seconds = (elapsedValue / 1000).toFixed(1);


  return (
    <View style={styles.reasonCard}>
      <TouchableOpacity style={styles.reasonHeader} onPress={toggle} activeOpacity={0.75}>
        <View style={styles.reasonHeaderLeft}>
          <Text style={styles.reasonIcon}>{live ? '🧠' : '✅'}</Text>
          <Text style={[styles.reasonTitle, live && styles.reasonTitleLive]}>
            {live ? `深度思考中... (耗时 ${seconds}s | ${tokens} Tokens)` : `思考完成 · 耗时 ${seconds}s · ${tokens} Tokens`}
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
          <Text style={styles.reasonChevron}>{expanded ? '▾' : '▸'}</Text>
        </View>
      </TouchableOpacity>
      <Animated.View style={[styles.reasonBody, { maxHeight, opacity }]}>
        <Text style={styles.reasonText}>{stripThinkTags(text)}</Text>
      </Animated.View>
    </View>
  );
};

// ----------------- 阶段六 P1 · 严格模式容量错误视图 -----------------

/**
 * 严格模式下的 503 ``no_capacity`` / 504 ``dispatch_timeout`` 友好视图。
 *
 * 关键口径：**本次未产生服务、未产生费用**（网关已把预扣按 WAIVED 原路释放），
 * 所以文案不能吓唬用户，也不能让他以为钱被扣了。
 */
const CapacityErrorView: React.FC<{ error: CapacityError }> = ({ error }) => {
  const timeout = error.code === 'dispatch_timeout';
  const title = timeout ? '⏳ 算力节点响应超时' : '🧊 算力池当前没有可用节点';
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

// ----------------- 性能统计条 -----------------

const StatsBar: React.FC<{ stats: RunStats }> = ({ stats }) => {
  // 窄屏（< 768px）专用形态：① KPI 三块改 2+1 换行 + 紧凑字号（零省略号）
  // ②「账单小票」折叠为一行紧凑摘要（否则它会把 AI 正文顶出视口）。
  const isMobile = useIsMobile();
  const [receiptOpen, setReceiptOpen] = useState(false);
  const receiptCollapsed = isMobile && !receiptOpen;

  return (
    <View style={styles.statsBar}>
      {/* 阶段五 P2 · D9：三块 StatTile —— 首字延迟 / 吐字速度 / 总 token。
        阶段五 P4 起：TTFT 与 tok/s **优先用后端实测值**（跨设备可比、可回溯），
        后端没给（模拟回答 / 老网关）时才回退**前端本地计时**。 */}
      <View style={[styles.statTilesRow, isMobile && styles.statTilesRowMobile]}>
        <View style={[styles.statTileWrap, isMobile && styles.statTileWrapMobile]} testID="playground-stat-ttft">
          <StatTile
            label="首字延迟 TTFT"
            value={formatMs(stats.ttftMs)}
            tone="cyan"
            hint={stats.perfSource === 'node' ? '后端实测' : '本地计时'}
            compact={isMobile}
          />
        </View>
        <View style={[styles.statTileWrap, isMobile && styles.statTileWrapMobile]} testID="playground-stat-tps">
          <StatTile
            label="吐字速度"
            value={stats.tokensPerSec.toFixed(1)}
            unit="tok/s"
            tone="emerald"
            hint={stats.perfSource === 'node' ? '后端实测' : '本地计时'}
            compact={isMobile}
          />
        </View>
        <View style={[styles.statTileWrap, isMobile && styles.statTileWrapMobile]} testID="playground-stat-tokens">
          <StatTile
            label="总 Tokens"
            value={String(stats.totalTokens)}
            tone="violet"
            hint={`输入 ${stats.promptTokens} / 输出 ${stats.completionTokens}`}
            compact={isMobile}
          />
        </View>
      </View>

      {/* 阶段五 P2 · D9：「账单小票」—— 单次请求的四项费用，结算后一目了然。
        口径优先用 v2 明细（切正后的权威口径），老网关不下发时回落旧字段。
        流式过程中费用尚未结算（partial）→ 小票等结算完成再出现。 */}
      {stats.partial ? (
        <Text style={styles.breakdownTitle} testID="playground-cost-pending">
          账单小票 · 结算中…
        </Text>
      ) : (
        <>
          {/* 窄屏：默认只显示一行紧凑摘要（明细全部保留在 DOM 里，点开即看）。 */}
          {isMobile ? (
            <TouchableOpacity
              style={styles.receiptSummaryRow}
              onPress={() => setReceiptOpen((v) => !v)}
              activeOpacity={0.75}
              testID="playground-cost-summary-mobile"
            >
              <Text style={styles.receiptSummaryText} numberOfLines={1}>
                {receiptOpen
                  ? '▴ 收起账单明细'
                  : `账单明细：实付 $${stats.costUsd.toFixed(6)} · 展开 ▾`}
              </Text>
            </TouchableOpacity>
          ) : null}
          <View
            style={[styles.breakdownRow, receiptCollapsed && styles.collapsedOnMobile]}
            testID="playground-cost-breakdown"
          >
            <Text style={styles.breakdownTitle}>账单小票</Text>

            {/* 阶段六 D10 · 档位拆开展示：节点硬件档位 ≠ 模型需求档位。
            两个都可能是空串（节点未上报显存 / 模型无显存门槛）⇒ 明确写「未上报」。 */}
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

            {/* 阶段六 D5/D6 · 免单（模拟回答 / 断流）⇒ 本次 $0，必须说清楚「为什么是 0」 */}
            {stats.waived ? (
              <View style={styles.waivedRow} testID="playground-receipt-waived">
                <Text style={styles.waivedText}>
                  ⚠️ 本次免单 · $0（{stats.waiveReason || stats.streamError || '未产生可计费服务'}）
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
          </View>
        </>
      )}
    </View>
  );
};

// ----------------- 阶段二十四 P1 · 流式性能微组件 -----------------

/**
 * 流式过程中的**实时**性能读数（TTFT / tok/s / 总 token）。
 *
 * 为什么要独立成组件（这是"120ms 重渲染风暴"的根治点）
 * --------------------------------------------------
 * 旧实现：父组件持有 ``tick``，每 120ms ``setTick`` 一次 ⇒
 *   * 整个 PlaygroundCard（2200+ 行、含模型选择器/导出弹窗/消息列表）
 *     每 120ms 完整重渲染一次；
 *   * 并且每次都 ``setMessages(prev => prev.map(...))`` 重建**整个消息数组**
 *     —— 即"一个数字在跳 ⇒ 全站重排"。
 *
 * 新实现：计时与统计**下沉到本组件**，只有本组件（几十行）重渲染；
 * 父组件在流式期间**完全不动**（不再有任何 120ms 定时器）。
 * 组件只在 ``live`` 为真时挂载 ⇒ **不流式 ⇒ 定时器根本不存在**。
 *
 * 口径与旧实现逐字一致（TTFT=首 token - 发起时刻；tok/s 按已产出字符估算），
 * 结算后仍由后端 usage 校准（``finalizeRun``）。
 */
interface LiveRunSnapshot {
  startedAt: number;
  firstTokenAt: number;
  contentChars: number;
}

const LiveRunStats: React.FC<{ run: LiveRunSnapshot }> = ({ run }) => {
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
    // 流式过程中还没有后端实测值 ⇒ 明确标成「本地计时」
    perfSource: 'local',
    partial: true,
  };

  return <StatsBar stats={stats} />;
};

// ----------------- 主组件 -----------------

const PlaygroundCard: React.FC = () => {
  const { apiKey, selectedModelId, setSelectedModelId } = usePawStore();
  // 阶段九 P1：OWNER 在网页上架新模型后 bump 版本号 —— Playground 当场重拉目录，
  // 不必刷新整页才能看到新模型。
  const modelCatalogVersion = usePawStore((s) => s.modelCatalogVersion);

  const [models, setModels] = useState<ModelInfo[]>([]);
  const [modelsLoading, setModelsLoading] = useState(true);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [exporterOpen, setExporterOpen] = useState(false);
  const [exporterTab, setExporterTab] = useState<ExporterTab>('curl');
  const [copied, setCopied] = useState(false);

  // ----------------- 窄屏（< 768px）体验 -----------------
  const isMobile = useIsMobile();
  /** 窄屏：把「本次预计花费 / 采样参数 / 黄金记忆增强」收成一行摘要 */
  const [mobileConfigOpen, setMobileConfigOpen] = useState(false);
  /** 窄屏：模型弹窗里「离线模型」折叠分组默认收起；宽屏默认展开（保持桌面观感不变） */
  const [offlineGroupOpen, setOfflineGroupOpen] = useState(false);
  /** 用户是否**手动**选过模型 —— 手动选择后不再被「自动挑在线模型」覆盖 */
  const userPickedModelRef = useRef(false);
  /** 自动挑选只做一次（避免与用户操作打架） */
  const autoPickedRef = useRef(false);

  /**
   * 每个模型的**在线可服务节点数**（来自公开只读的
   * ``/api/v1/network/recommended-models``）。
   *
   * ⚠️ ``/v1/models`` 目录**不下发**这个字段 ⇒ 没有它前端无法判断
   * 「这个模型现在有没有节点在跑」。取不到时保持空表 ⇒ 一切按「未知」处理
   * （不折叠、不改默认值），**绝不因为数据缺失而误判模型离线**。
   */
  const [onlineCounts, setOnlineCounts] = useState<Record<string, number>>({});

  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [streaming, setStreaming] = useState(false);
  // 阶段二十四 P1：父组件**不再持有 120ms 定时器**（旧的 tick state 已删除）。
  // 流式计时/性能读数下沉到 LiveRunStats 微组件 ⇒ 父组件在流式期间零重渲染。

  // ----------------- 阶段五 P0 · 参数面板 -----------------
  // 此前 Playground 只能改模型，采样参数一概不可调 —— 即便调了也不会生效
  // （后端既不接收 top_p，也从不下发任何采样参数）。
  const [paramsOpen, setParamsOpen] = useState(false);
  const [temperature, setTemperature] = useState(0.7);
  const [topP, setTopP] = useState(0.9);
  const [maxTokens, setMaxTokens] = useState(1024);
  const [systemPrompt, setSystemPrompt] = useState('');
  // 阶段五 P3 · 流式开关：默认开（保持既有行为），关掉走非流式一次性请求。
  const [streamEnabled, setStreamEnabled] = useState(true);
  // 阶段十四 P1 · 黄金记忆增强（Live Golden Few-Shot Boost）：**默认开**。
  // 注入的范例由网关从黄金语料池按当前提问检索，**不向买家额外收输入费**。
  const [goldenBoost, setGoldenBoost] = useState(true);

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
      // 阶段五 P2 · v2 分账明细
      answer_source?: string;
      p_compute_usd?: number;
      p_royalty_usd?: number;
      node_share_usd?: number;
      creator_share_usd?: number;
      platform_compute_fee_usd?: number;
      platform_royalty_fee_usd?: number;
      platform_total_usd?: number;
      royalty_rate?: number;
      // 阶段五 P4 · 性能读数（后端实测；缺省时前端回退本地计时）
      ttft_ms?: number;
      throughput_tps?: number;
      perf_source?: string;
      // 阶段六 D10 · 档位（节点硬件档位 / 模型需求档位）
      node_tier?: string;
      model_capability_class?: string;
      // 阶段六 D5/D6 · 免单（模拟回答 / 断流 ⇒ $0）
      waived?: boolean;
      waive_reason?: string;
      stream_error?: string;
      usage_source?: string;
    } | null,
  });

  // 加载模型目录（阶段九 P1：随 modelCatalogVersion 变化重拉 —— 上架即生效）
  useEffect(() => {
    let active = true;
    fetchModels()
      .then((res) => {
        if (!active) return;
        setModelsError(null);
        // 阶段二十七 P0：**已下架（delisted）的模型一律不渲染**。
        // 网关侧 ``/v1/models`` 已经过滤过一次，这里是**前端兜底** ——
        // 万一老网关/缓存把下架模型带下来，也不能让它出现在选择器里。
        const visible = (res.data || []).filter(
          (m) => String(m.listing_status || 'active').toLowerCase() !== 'delisted',
        );
        setModels(visible);
        if (visible.length > 0 && !visible.some((m) => m.id === selectedModelId)) {
          setSelectedModelId(visible[0].id);
        }
      })
      .catch((e) => {
        /* 模型目录不可用时给出可读提示，便于判断是网关还是密钥问题 */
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

  // 拉取「推荐模型列表」—— 拿到每个模型的**在线可服务节点数**。
  //
  // 为什么必须单独拉：``/v1/models`` 只下发目录（id / 单价 / 场景），
  // 不含在线节点数；没有它前端既选不出「现在真能跑」的默认模型，
  // 也无法把离线模型折叠分组。
  //
  // ⚠️ 失败**不阻塞**任何功能：表为空 ⇒ 一律按「未知」处理
  //    （不折叠、不改默认值），保持旧行为。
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

  // 宽屏 ⇒ 离线分组默认展开；窄屏 ⇒ 默认收起（桌面观感与既有 E2E 行为不变）
  useEffect(() => {
    setOfflineGroupOpen(!isMobile);
  }, [isMobile]);

  /**
   * 默认模型**自动挑一个在线可跑的**（纯展示层决策，不碰后端、不碰 DB）。
   *
   * 背景：store 的默认值是 ``deepseek-r1``，而它当前**没有在线节点** ⇒
   * 用户一进 Playground 就撞「算力池当前没有可用节点」。
   *
   * 规则（依次）：
   *   1. 本次会话内用户**手动**选过 ⇒ 不动（尊重显式选择）；
   *      （``selectedModelId`` 本就不落盘，刷新后回到 store 默认值，
   *        所以「刷新后重新挑一个在线模型」与既有行为一致，不算覆盖用户设置）
   *   2. 当前模型是虚拟路由（Smart Router / MoA）⇒ 不动；
   *   3. 当前模型在线（online_nodes > 0）或**状态未知** ⇒ 不动；
   *   4. 否则切到「第一个在线模型」；没有在线模型则退回 Smart Router。
   */
  useEffect(() => {
    if (autoPickedRef.current || userPickedModelRef.current) return;
    if (models.length === 0) return;
    // 还没拿到在线数据 ⇒ 先不下结论（避免误判）
    if (Object.keys(onlineCounts).length === 0) return;
    autoPickedRef.current = true;

    const current = models.find((m) => m.id === selectedModelId);
    if (!current) return;
    if (isVirtualModel(current)) return;
    const count = onlineCounts[current.id];
    // 未知（目录里有、在线表里没有）⇒ 保持原样
    if (count === undefined || count > 0) return;

    const onlineReal = models.find((m) => !isVirtualModel(m) && (onlineCounts[m.id] ?? 0) > 0);
    const fallbackVirtual =
      models.find((m) => m.id === AUTO_MODEL_ID) ?? models.find((m) => isVirtualModel(m));
    const next = onlineReal ?? fallbackVirtual;
    if (next && next.id !== current.id) {
      setSelectedModelId(next.id);
    }
  }, [models, onlineCounts, selectedModelId, setSelectedModelId]);

  // 阶段二十四 P1：原先这里有一个**常驻**的 120ms 思考链计时器
  // （``setInterval(() => setTick(...), 120)``）—— 它在**不流式时也在跑**
  // （只要 streaming 曾为 true 就重建，且每次 tick 都让整卡重渲染）。
  // 现已删除：计时下沉到 ReasoningCard / LiveRunStats 两个微组件，
  // 不流式时**根本没有定时器**。

  useEffect(() => {
    return () => {
      streamRef.current?.abort();
    };
  }, []);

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

  // ----------------- 阶段五 P1 · 本次预计花费 -----------------
  // 按「当前输入内容 + 系统提示词 + 当前模型单价」实时估算本次开销，
  // 让买家在按下发送之前就知道这一单大概要花多少钱。
  //
  // 口径（与后端 settle_cost 对齐）：
  //   算力费 = 输入 tok/1000×输入单价 + 输出 tok/1000×输出单价
  //   场景 B：买家实付 = 算力费 × (1 + 版税率)；场景 A：无版税。
  const costPreview = useMemo(() => {
    const model = activeModel;
    if (!model) return null;
    // 阶段十二 P3：``apipaw-auto`` 是虚拟元模型，计价取决于**路由出来的真实模型**，
    // 前端给不出准确预估 ⇒ 不显示（显示 $0.00 会被误读成"免费"）。
    if (model.is_virtual) return null;
    const sys = systemPrompt.trim();
    const billingText = sys ? `${sys}\n${input}` : input;
    // 空输入时按一个占位词估算，避免显示 $0.00 造成"免费"的错觉
    const promptTokens = estimateTokens(billingText || '你好');
    // 输出 token：优先用上一轮实际值，没有历史就用 256 的保守估计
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

  // ----------------- 模型分组（在线 / 离线）-----------------
  //
  // 口径：**只有明确查到 online_nodes === 0 的真实模型**才归入「离线」分组；
  // 查不到（不在推荐列表里）⇒ 视为「未知」，留在主列表 —— 绝不误伤。
  // 虚拟条目（Smart Router / MoA）恒在主列表（它们按在线节点动态派单）。
  //
  // 阶段二十七 P0 · 卖家自带模型（``is_creator_listed``）：
  //   · **在线组**里，创作者模型按「在线节点数」**从多到少**排前面 ——
  //     节点多的卖家模型才是真的"现在就能跑"，排前面省得买家逐个试；
  //   · **离线组**（在线节点数 = 0）保持折叠，创作者模型同样归入其中
  //     —— 与其它离线模型一致，不单独开一堆分组。
  //   · 虚拟条目永远在最前（行为不变）。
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

  /** 模型条目渲染（在线组与离线组共用） */
  const renderModelItem = (model: ModelInfo) => {
    const onlineCount = onlineCounts[model.id];
    return (
      <TouchableOpacity
        key={model.id}
        testID={`playground-model-item-${model.id}`}
        style={[
          styles.pickerItem,
          model.id === selectedModelId && styles.pickerItemActive,
        ]}
        onPress={() => {
          // 阶段五 P1：切换模型**保留会话与参数状态**（只换 model_id）
          userPickedModelRef.current = true;
          setSelectedModelId(model.id);
          setPickerOpen(false);
        }}
      >
        <View style={styles.pickerItemLeft}>
          <Text style={styles.pickerItemTitle}>{model.display_name}</Text>
          <Text style={styles.pickerItemDesc}>
            {SCENARIO_LABEL[scenarioOf(model)]}
            {scenarioOf(model) === 'B'
              ? ` · 版税 ${(royaltyRateOf(model) * 100).toFixed(0)}%`
              : ''}
            {' · '}
            {model.description}
          </Text>
          <Text style={styles.pickerItemStatus}>
            {isVirtualModel(model)
              ? '路由条目 · 按当前在线节点动态派单'
              : onlineCount === undefined
                ? '在线节点数未知'
                : onlineCount > 0
                  ? `${onlineCount} 个在线节点`
                  : '暂无在线节点（选中后将排队等待节点上线）'}
            {/* 阶段二十七 P0：卖家自带模型的托管方式（自托管 / 公开分发）*/}
            {model.is_creator_listed
              ? ` · ${model.hosting_policy === 'creator_only' ? '卖家自托管' : '公开分发'}`
              : ''}
          </Text>
        </View>
        <View style={styles.pickerItemRight}>
          <View
            style={[
              styles.tierBadge,
              model.tier === 'CREATOR' ? styles.tierBadgeCreator : styles.tierBadgeBase,
            ]}
          >
            <Text style={styles.tierBadgeText}>
              {isMoaModel(model) ? '协同' : model.tier === 'CREATOR' ? '创作者' : '基础'}
            </Text>
          </View>
          {model.id === selectedModelId ? <Text style={styles.pickerCheck}>✓</Text> : null}
        </View>
      </TouchableOpacity>
    );
  };

  // ----------------- 代码导出 -----------------

  const codeSnippets = useMemo(() => {
    const model = selectedModelId;
    // 阶段五 P0：导出代码必须与界面上的实际参数一致，否则用户复制出去就跑偏
    // 阶段五 P3：再往前推一步 —— 导出的是**当前实时状态**：
    //   当前输入框内容（有输入用输入框，没输入才回落到上一条已发送的消息）、
    //   当前模型、四个采样参数、System Prompt、以及**流式开关**。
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

    // 流式开关关闭时，示例代码也必须**一次性返回** —— 复制出去跑出来的行为
    // 与界面上看到的一致（否则用户会拿到一段会打印半截就结束的示例）。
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

    // 阶段十一 P2：第三方客户端接入配置（Cursor / Continue / Cline / LiteLLM）
    // —— 这些客户端都走 OpenAI 兼容协议，填 Base URL + Key 即可。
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

    return { curl, python, javascript, client } as Record<ExporterTab, string>;
  }, [selectedModelId, lastPrompt, input, temperature, topP, maxTokens, systemPrompt, streamEnabled]);

  const handleCopy = useCallback(async () => {
    const ok = await copyToClipboard(codeSnippets[exporterTab]);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  }, [codeSnippets, exporterTab]);

  // ----------------- 发起推理 -----------------

  const finalizeRun = useCallback((botId: string) => {
    const run = runRef.current;
    const endedAt = Date.now();
    const localTtftMs = run.firstTokenAt ? run.firstTokenAt - run.startedAt : endedAt - run.startedAt;
    const generationMs = run.firstTokenAt ? endedAt - run.firstTokenAt : 0;
    const completionTokens = run.usage?.completion_tokens ?? estimateTokens('x'.repeat(run.contentChars));
    // 极端情况下（首字与结束同毫秒）generationMs 会是 0 → 退回整段耗时，
    // 否则吐字速度会显示 0.0，给用户「没跑起来」的错觉。
    const effectiveMs = generationMs > 0 ? generationMs : Math.max(1, endedAt - run.startedAt);
    const localTokensPerSec = completionTokens / (effectiveMs / 1000);
    const usage = run.usage;

    // 阶段五 P4 · 模块 C（决策 D9）：**后端实测优先，缺省时回退本地计时**。
    // 后端值来自真实节点的分片时序 —— 跨设备可比、可回溯；
    // 老网关（不下发这两个字段）或模拟回答（后端记 0 = 无意义）⇒ 用本地计时。
    const backendTtftMs =
      typeof usage?.ttft_ms === 'number' && usage.ttft_ms > 0 ? usage.ttft_ms : 0;
    const backendTokensPerSec =
      typeof usage?.throughput_tps === 'number' && usage.throughput_tps > 0 ? usage.throughput_tps : 0;
    const ttftMs = backendTtftMs > 0 ? backendTtftMs : localTtftMs;
    const tokensPerSec = backendTokensPerSec > 0 ? backendTokensPerSec : localTokensPerSec;
    const perfSource = backendTtftMs > 0 || backendTokensPerSec > 0 ? 'node' : 'local';

    // 阶段五 P2 · v2 明细优先、老网关回落旧字段（字段缺失时前端自己兜底）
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
                // 费用拆解：后端直接下发算力基价；老网关没这个字段时用「实付 - 版税」反推
                baseComputeUsd,
                nodeEarnUsd: nodeShareUsd,
                creatorRoyaltyUsd: creatorShareUsd,
                platformFeeUsd: platformTotalUsd,
                royaltyPoolUsd,
                creatorShareUsd,
                platformTotalUsd,
                answerSource: usage?.answer_source ?? m.answerSource,
                perfSource,
                // 阶段六 D10 · 档位（空串 = 未上报，前端显示「未上报」）
                nodeTier: usage?.node_tier ?? '',
                modelCapabilityClass: usage?.model_capability_class ?? '',
                // 阶段六 D5/D6 · 免单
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
  }, []);

  const handleSend = useCallback(() => {
    const text = input.trim();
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
      // 阶段五 P3 · 流式开关关闭 → 走**非流式**一次性请求。
      // 导出代码里的 stream 也是 false ⇒ 界面与复制出去的代码行为一致。
      chatOnce({
        model: selectedModelId,
        messages: [...history, { role: 'user', content: text }],
        temperature,
        topP,
        maxTokens,
        systemPrompt,
        // 阶段十四 P1：显式下发黄金记忆增强开关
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
                    // 阶段十二 P1/P3：request_id（评价幂等键）+ 路由解析结果
                    requestId: res.requestId || m.requestId,
                    autoRouted: !!res.resolvedModelId,
                    // 阶段十三 P0 / 阶段十四 P1：MoA 模式 + 黄金记忆注入条数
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
                    // 阶段六 P1 · 严格模式容量错误（503/504）⇒ 渲染友好视图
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
      // 阶段五 P0：采样参数 + 系统提示词真正下发到网关
      temperature,
      topP,
      maxTokens,
      systemPrompt,
      // 阶段十四 P1：显式下发黄金记忆增强开关
      goldenBoost,
      // 阶段五 P2 · D8：响应头 X-APIPaw-Dispatch 到达即知来源 → 立刻点亮徽标
      onDispatch: (mode) => {
        setMessages((prev) =>
          prev.map((m) => (m.id === botId ? { ...m, answerSource: mode } : m)),
        );
      },
      // 阶段十二 P1：request_id 到达即记录（评价采集的幂等键）
      onRequestId: (requestId) => {
        setMessages((prev) =>
          prev.map((m) => (m.id === botId ? { ...m, requestId } : m)),
        );
      },
      // 阶段十二 P3：智能路由解析出的真实模型（徽标）
      onResolvedModel: (modelId) => {
        setMessages((prev) =>
          prev.map((m) => (m.id === botId ? { ...m, resolvedModelId: modelId } : m)),
        );
      },
      // 阶段十三 P0：MoA 协同模式（徽标）
      onMoaMode: (mode) => {
        setMessages((prev) =>
          prev.map((m) => (m.id === botId ? { ...m, moaMode: mode } : m)),
        );
      },
      // 阶段十四 P1：本次注入了几条黄金记忆（徽标）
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
          prev.map((m) => (m.id === botId ? { ...m, content: m.content + delta } : m)),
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
  }, [input, messages, streaming, selectedModelId, temperature, topP, maxTokens, systemPrompt, streamEnabled, goldenBoost]);

  const handleStop = () => {
    streamRef.current?.abort();
    streamRef.current = null;
    setStreaming(false);
  };

  // ----------------- 阶段十二 P1 · 回答质量打分（RLHF 语料采集） -----------------
  //
  // 三个动作：
  //   👍 有用    ⇒ rating=1，服务端自动把这条标成黄金样本（is_golden=1）
  //   👎 需改进  ⇒ rating=-1，进负向池（可与同 prompt 的 👍 配成 DPO 偏好对）
  //   复制回答   ⇒ rating=0 且 copied=1（"仅采纳"，不计好评也不算差评）
  // 服务端按 request_id **幂等**：同一条回答改主意 = 更新同一条记录，不新增。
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
                    ? '✓ 已记录 · 进入黄金语料池'
                    : '✓ 已记录你的评价',
                }
              : m,
          ),
        );
      } catch (e: unknown) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === message.id
              ? { ...m, feedbackNotice: `⚠️ ${describeCloudError(e)}` }
              : m,
          ),
        );
      }
    },
    [selectedModelId],
  );

  const handleCopyAnswer = useCallback(
    async (message: ChatMessageItem) => {
      const ok = await copyToClipboard(message.content);
      if (!ok) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === message.id ? { ...m, feedbackNotice: '⚠️ 复制失败' } : m,
          ),
        );
        return;
      }
      // 复制 = 采纳（copied=1），但**不算好评** —— 采纳与好评是两件事
      await submitMessageFeedback(message, 0, 1);
    },
    [submitMessageFeedback],
  );

  const lastMessageId = messages.length > 0 ? messages[messages.length - 1].id : '';

  // ----------------- 阶段五 P2 · D9：流式性能实时刷新 -----------------
  // TTFT 与 tok/s 都是**前端本地计时**：请求发出 → 第一个有效 delta 为 TTFT，
  // 之后按已产出字符估算流式 tok/s，随流推进实时跳动（流结束后由后端 usage 校准）。
  //
  // 阶段二十四 P1：这段逻辑**整体搬到 LiveRunStats 微组件**去了。
  // 旧写法每 120ms 就 ``setMessages(prev => prev.map(...))`` 一次 ——
  // 即"一个数字在跳 ⇒ 整个消息数组被重建 ⇒ 整卡重渲染"。
  // 现在：流式期间父组件**完全不动**，只有几十行的微组件自己跳。

  /**
   * 窄屏（< 768px）折叠块：**本次预计花费 / 采样参数 / 黄金记忆增强** 三块控件
   * 在移动端原本平铺占掉半屏 ⇒ 对话区只剩 4 行可读。这里把它们收成一行摘要，
   * 展开后是**原封不动的原控件**（功能与 testID 一个不少）。
   */
  const configBlock = (
    <>
      {/* 阶段五 P1 · 本次预计花费（按当前输入 + 当前模型单价实时估算） */}
      {activeModel && costPreview && (
        <View style={styles.costPreviewRow} testID="playground-cost-preview">
          <Text style={styles.costPreviewLabel}>本次预计花费</Text>
          <Text style={styles.costPreviewValue} testID="playground-cost-preview-value">
            ≈ ${costPreview.totalUsd.toFixed(6)} / {costPreview.cgas.toFixed(2)} CGas
          </Text>
          <Text style={styles.costPreviewDetail} testID="playground-cost-preview-detail">
            输入 {costPreview.promptTokens} tok · 输出 ~{costPreview.completionTokens} tok ·
            算力 ${costPreview.computeUsd.toFixed(6)}
            {costPreview.rate > 0
              ? ` · 版税 ${(costPreview.rate * 100).toFixed(0)}% $${costPreview.royaltyUsd.toFixed(6)}`
              : ' · 无版税'}
          </Text>
        </View>
      )}

      {/* 阶段五 P0 · 采样参数面板
          此前 Playground 只能选模型，采样参数一概不可调 —— 即便调了也不会生效
          （后端既不接收 top_p，也从不下发任何采样参数）。 */}
      <View style={styles.paramsBar}>
        <TouchableOpacity
          style={styles.paramsToggle}
          onPress={() => setParamsOpen((v) => !v)}
          activeOpacity={0.75}
          testID="playground-params-toggle"
        >
          <Text style={styles.paramsToggleText}>
            {paramsOpen ? '▾ 采样参数' : '▸ 采样参数'}
          </Text>
        </TouchableOpacity>
        <Text style={styles.paramsSummary} testID="playground-params-summary">
          T={temperature.toFixed(2)} · top_p={topP.toFixed(2)} · max={maxTokens}
          {systemPrompt.trim() ? ' · system✓' : ''}
        </Text>
      </View>

      {/* 阶段十四 P1 · 黄金记忆增强开关（默认 ON）。
          网关会按当前提问从黄金语料池检索最相关的范例，作为 Few-Shot 注入系统提示；
          注入的 token **不向买家额外收费**（仍按原始输入计费）。 */}
      <TouchableOpacity
        style={styles.goldenToggleRow}
        onPress={() => setGoldenBoost((v) => !v)}
        activeOpacity={0.75}
        testID="playground-golden-boost-toggle"
      >
        <View style={[styles.streamBox, goldenBoost && styles.streamBoxOn]}>
          <Text
            style={[styles.streamBoxText, goldenBoost && styles.streamBoxTextOn]}
            testID="playground-golden-boost-state"
          >
            {goldenBoost ? '✓' : ''}
          </Text>
        </View>
        <View style={styles.goldenToggleTextWrap}>
          <Text style={styles.goldenToggleTitle} testID="playground-golden-boost-label">
            ✨ 开启黄金记忆增强（Golden Boost）
          </Text>
          <Text style={styles.goldenToggleHint}>
            按当前提问自动检索黄金语料作为 Few-Shot 注入 · 不额外收费
          </Text>
        </View>
      </TouchableOpacity>

      {paramsOpen && (
        <View style={styles.paramsPanel} testID="playground-params-panel">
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
          {/* 阶段五 P3 · 流式开关 —— 关掉后走**非流式**一次性请求，
              导出代码里的 stream 也随之变成 false（复制出去就能跑出同样结果）。 */}
          <TouchableOpacity
            style={styles.streamRow}
            onPress={() => setStreamEnabled((v) => !v)}
            activeOpacity={0.75}
            testID="pg-stream-toggle"
          >
            <View style={[styles.streamBox, streamEnabled && styles.streamBoxOn]}>
              <Text style={[styles.streamBoxText, streamEnabled && styles.streamBoxTextOn]}>
                {streamEnabled ? '✓' : ''}
              </Text>
            </View>
            <Text style={styles.paramsLabel}>流式输出（关闭则一次性返回）</Text>
          </TouchableOpacity>
        </View>
      )}
    </>
  );

  // ---------------------------------------------------------------------------
  // 模型选择器的三块内容（窄屏两行版与宽屏并排版**共用同一份节点**，杜绝两处漂移）
  // ---------------------------------------------------------------------------
  const modelNameText = modelsLoading
    ? '加载中...'
    : activeModel
      ? activeModel.display_name
      : modelsError
        ? '模型目录不可用'
        : '未选择模型';

  const scenarioBadgeNode = activeModel ? (
    <View
      style={[
        styles.scenarioBadge,
        isMobile && styles.badgeNoMargin,
        scenarioOf(activeModel) === 'B' ? styles.scenarioBadgeB : styles.scenarioBadgeA,
      ]}
      testID="playground-scenario-badge"
    >
      <Text style={styles.scenarioBadgeText}>
        {scenarioOf(activeModel) === 'B'
          ? `场景B · 版税 ${(royaltyRateOf(activeModel) * 100).toFixed(0)}%`
          : isMoaModel(activeModel)
            ? '协同路由 · 多节点深度思考'
            : activeModel.is_virtual
              ? '智能路由 · 自动优选'
              : '场景A · 开源基础'}
      </Text>
    </View>
  ) : null;

  const tierBadgeNode = activeModel ? (
    <View style={[styles.tierBadge, activeModel.tier === 'CREATOR' ? styles.tierBadgeCreator : styles.tierBadgeBase]}>
      <Text style={styles.tierBadgeText}>
        {isMoaModel(activeModel)
          ? '多节点协同'
          : activeModel.is_virtual
            ? '智能优选路由'
            : activeModel.tier === 'CREATOR'
              ? '社区创作者'
              : '开源基础'}
      </Text>
    </View>
  ) : null;

  return (
    <View style={styles.card} testID="playground-card" id="apx-glass-playground">
      <View style={styles.cardHeader}>
        <View style={styles.cardTitleWrap}>
          <View style={styles.titleDot} />
          <Text style={styles.cardTitle}>掌上 Playground 试炼场</Text>
        </View>
        <TouchableOpacity
          style={styles.exportBtn}
          id="apx-glow-export"
          onPress={() => setExporterOpen(true)}
          activeOpacity={0.75}
          testID="playground-export-open"
        >
          <Text style={styles.exportBtnText}>导出代码</Text>
        </TouchableOpacity>
      </View>

      {/* 模型选择器 —— 窄屏（< 768px）改成**上下两行**：
            第一行 = 模型名称独占整行可用宽度（flex:1），最右侧只留 ▾；
            第二行 = 两个标签胶囊整体移到名称正下方，横向左对齐、可换行。
            宽屏沿用原「左名称 + 右胶囊」并排排版，零变化。 */}
      <TouchableOpacity
        style={[styles.modelSelector, isMobile && styles.modelSelectorMobile]}
        onPress={() => setPickerOpen(true)}
        activeOpacity={0.75}
        disabled={modelsLoading}
        testID="playground-model-selector"
      >
        {isMobile ? (
          <>
            <View style={styles.modelSelectorMobileTop}>
              <View style={styles.modelSelectorLeft}>
                <Text style={styles.modelSelectorLabel}>推理模型</Text>
                <Text style={styles.modelSelectorValue} id="apx-model-selector-value" numberOfLines={2}>
                  {modelNameText}
                </Text>
              </View>
              <Text style={styles.modelSelectorChevron}>▾</Text>
            </View>
            <View style={styles.modelSelectorBadges} testID="playground-model-selector-badges">
              {scenarioBadgeNode}
              {tierBadgeNode}
            </View>
          </>
        ) : (
          <>
            <View style={styles.modelSelectorLeft}>
              <Text style={styles.modelSelectorLabel}>推理模型</Text>
              <Text style={styles.modelSelectorValue} id="apx-model-selector-value">
                {modelNameText}
              </Text>
            </View>
            <View style={styles.modelSelectorRight} testID="playground-model-selector-right">
              {scenarioBadgeNode}
              {tierBadgeNode}
              <Text style={styles.modelSelectorChevron}>▾</Text>
            </View>
          </>
        )}
      </TouchableOpacity>

      {modelsError && (
        <Text style={styles.modelsError}>⚠️ {modelsError}</Text>
      )}

      {activeModel && (
        <Text style={styles.modelMeta} id="apx-model-meta">
          {SCENARIO_LABEL[scenarioOf(activeModel)]} · {activeModel.description} ·
          {activeModel.is_virtual ? (
            isMoaModel(activeModel)
              ? '多节点协同出草稿、主节点聚合；按最终聚合节点命中的模型计费'
              : '按实际路由到的模型计费'
          ) : (
            <>
              {' '}
              输入 ${activeModel.pricing.prompt_per_1k_usd}/1K ·
              输出 ${activeModel.pricing.completion_per_1k_usd}/1K · 上下文{' '}
              {activeModel.context_window}
            </>
          )}
        </Text>
      )}

      {/* 窄屏：三块次要配置收成一行摘要（默认收起），点开是**原封不动**的原控件。
          宽屏：直接铺开（与旧版完全一致，桌面端零变化）。 */}
      {isMobile ? (
        <View style={styles.mobileConfigWrap}>
          <TouchableOpacity
            style={styles.mobileConfigBar}
            onPress={() => setMobileConfigOpen((v) => !v)}
            activeOpacity={0.75}
            testID="playground-mobile-config-toggle"
          >
            <Text style={styles.mobileConfigBarText} numberOfLines={1}>
              {mobileConfigOpen
                ? '▴ 收起参数'
                : `预估 ${costPreview ? `$${costPreview.totalUsd.toFixed(6)}` : '—'} · 黄金增强${
                    goldenBoost ? '已开' : '已关'
                  } · 展开参数 ▾`}
            </Text>
          </TouchableOpacity>
          <View style={mobileConfigOpen ? styles.mobileConfigBodyOpen : styles.collapsedOnMobile}>
            {configBlock}
          </View>
        </View>
      ) : (
        configBlock
      )}

      {/* 对话区 —— 视觉上是一台真实终端（内阴影 + 顶部高光条）*/}
      <View style={[styles.conversation, isMobile && styles.conversationMobile]} id="apx-term">
        <View style={styles.termBar} id="apx-term-bar">
          <View style={styles.termDots}>
            <View style={[styles.termDot, { backgroundColor: colors.danger }]} />
            <View style={[styles.termDot, { backgroundColor: colors.warn }]} />
            <View style={[styles.termDot, { backgroundColor: colors.accent }]} />
          </View>
          <Text style={styles.termLabel}>apipaw://playground — streaming session</Text>
        </View>
        <ScrollView
          style={[styles.conversationScroll, isMobile && styles.conversationScrollMobile]}
          contentContainerStyle={styles.conversationContent}
          nestedScrollEnabled
        >
          {messages.length === 0 && (
            <View style={styles.emptyHint}>
              <Text style={styles.emptyHintTitle}>终端待命</Text>
              <Text style={styles.emptyHintText} id="apx-term-hint">
                选择模型后输入 Prompt，即可体验流式推理与思考链展示。
              </Text>
            </View>
          )}

          {messages.map((message) => {
            if (message.role === 'user') {
              return (
                <View key={message.id} style={styles.userBubble}>
                  <Text style={styles.userBubbleText}>{message.content}</Text>
                </View>
              );
            }

            const isLive = streaming && message.id === lastMessageId;
            // 阶段二十四 P1：耗时改由 ReasoningCard **自己**算（自带 120ms 局部 tick），
            // 父组件不再需要在每次渲染里读 Date.now()（那也拿不到"当下"的值）。

            const sourceMeta = sourceMetaOf(message.answerSource);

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
                    <Text style={styles.answerSourceHint}>
                      {sourceMeta.hint}
                    </Text>
                  </View>
                ) : null}

                {/* 阶段十三 P0 / 阶段十四 P1 · 智能路由与黄金记忆徽标 */}
                {message.moaMode || message.resolvedModelId || (message.goldenBoostCount ?? 0) > 0 ? (
                  <View style={styles.metaBadgeRow} testID="playground-meta-badges">
                    {message.moaMode ? (
                      <View style={[styles.metaBadge, styles.metaBadgePurple]} testID="playground-moa-badge">
                        <Text style={styles.metaBadgeTextPurple}>
                          🧠 MoA 路由: {message.moaMode}
                        </Text>
                      </View>
                    ) : null}
                    {message.resolvedModelId ? (
                      <View style={[styles.metaBadge, styles.metaBadgeCyan]} testID="playground-resolved-model-badge">
                        <Text style={styles.metaBadgeTextCyan}>
                          🎯 实际模型: {message.resolvedModelId}
                        </Text>
                      </View>
                    ) : null}
                    {(message.goldenBoostCount ?? 0) > 0 ? (
                      <View style={[styles.metaBadge, styles.metaBadgeAccent]} testID="playground-golden-boost-badge">
                        <Text style={styles.metaBadgeTextAccent}>
                          ✨ 已注入 {message.goldenBoostCount} 条黄金记忆
                        </Text>
                      </View>
                    ) : null}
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
                  <Text style={styles.errorText}>⚠️ {message.error}</Text>
                ) : null}

                {message.content ? (
                  <Text style={styles.answerText}>
                    {message.content}
                    {isLive ? <Text style={styles.cursor}>▋</Text> : null}
                  </Text>
                ) : null}

                {/* 阶段二十四 P1：流式期间用**微组件**渲染实时读数（自己跳，不拖累父级）；
                    流结束后回落到结算后的后端实测值（message.stats）。 */}
                {isLive && runRef.current ? (
                  <LiveRunStats run={runRef.current} />
                ) : message.stats ? (
                  <StatsBar stats={message.stats} />
                ) : null}

                {/* 阶段十二 P1 · 回答质量打分（👍 / 👎 / 复制） */}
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
                      <Text style={styles.feedbackBtnText}>👍 有用</Text>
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
                      <Text style={styles.feedbackBtnText}>👎 需改进</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.feedbackBtn}
                      onPress={() => void handleCopyAnswer(message)}
                      activeOpacity={0.75}
                      testID="playground-feedback-copy"
                    >
                      <Text style={styles.feedbackBtnText}>复制回答</Text>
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

      {/* 输入区 */}
      <View style={styles.inputRow}>
        <TextInput
          id="apx-playground-input"
          style={[styles.input, isMobile && styles.inputMobile]}
          value={input}
          onChangeText={setInput}
          placeholder="输入 Prompt，例如：解释一下 DePIN 的结算规则"
          placeholderTextColor={colors.textSecondary}
          multiline
          editable={!streaming}
          onSubmitEditing={handleSend}
        />
        {streaming ? (
          <TouchableOpacity style={[styles.sendBtn, styles.stopBtn]} onPress={handleStop}>
            <Text style={styles.sendBtnText}>停止</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={[styles.sendBtn, !input.trim() && styles.sendBtnDisabled]}
            id={input.trim() ? 'apx-send-btn' : 'apx-send-btn apx-send-disabled'}
            onPress={handleSend}
            disabled={!input.trim()}
            testID="playground-send"
          >
            <Text style={styles.sendBtnText}>发送</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* 模型下拉 Modal
          ⚠️ 此前弹层是**半透明**的（卡片底色 colors.card = rgba(255,255,255,0.035)），
             底层的「本次预计花费 / 掌上 Playground 试炼场」文字会透上来与模型条目混在一起。
             现在：全屏深色遮罩 + **完全不透明**的卡片体 + 卡内独立滚动。 */}
      <Modal visible={pickerOpen} transparent animationType="fade" onRequestClose={() => setPickerOpen(false)}>
        <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setPickerOpen(false)}>
          <TouchableOpacity style={styles.pickerSheet} activeOpacity={1}>
            <Text style={styles.modalTitle}>选择推理模型</Text>
            <Text style={styles.pickerSubtitle}>
              {onlineModels.length > 0
                ? `在线可推理 ${onlineModels.length} 个`
                : '在线可推理模型数未知'}
              {offlineModels.length > 0 ? ` · 离线 ${offlineModels.length} 个` : ''}
            </Text>
            <ScrollView
              style={styles.pickerScroll}
              contentContainerStyle={styles.pickerScrollContent}
              nestedScrollEnabled
            >
              {onlineModels.map(renderModelItem)}
              {offlineModels.length > 0 && (
                <>
                  <TouchableOpacity
                    style={styles.pickerGroupToggle}
                    onPress={() => setOfflineGroupOpen((v) => !v)}
                    activeOpacity={0.75}
                    testID="playground-offline-models-toggle"
                  >
                    <Text style={styles.pickerGroupToggleText}>
                      {offlineGroupOpen ? '▾' : '▸'} 暂未上线 / 离线模型 ({offlineModels.length})
                    </Text>
                    <Text style={styles.pickerGroupToggleHint}>
                      {offlineGroupOpen ? '点击收起' : '点击展开选择'}
                    </Text>
                  </TouchableOpacity>
                  {offlineGroupOpen ? offlineModels.map(renderModelItem) : null}
                </>
              )}
              {models.length === 0 && (
                <View style={styles.pickerEmpty}>
                  <ActivityIndicator color={colors.accent} />
                  <Text style={styles.pickerItemDesc}>模型目录加载中或网关未启动</Text>
                </View>
              )}
            </ScrollView>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* 代码导出 Modal */}
      <Modal visible={exporterOpen} transparent animationType="slide" onRequestClose={() => setExporterOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.exporterSheet}>
            <View style={styles.exporterHeader}>
              <Text style={styles.modalTitle}>一键代码导出器</Text>
              <TouchableOpacity onPress={() => setExporterOpen(false)} testID="playground-export-close">
                <Text style={styles.modalClose}>✕</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.tabRow}>
              {(
                [
                  { key: 'curl', label: 'cURL' },
                  { key: 'python', label: 'Python' },
                  { key: 'javascript', label: 'JavaScript' },
                  { key: 'client', label: '客户端接入' },
                ] as Array<{ key: ExporterTab; label: string }>
              ).map((tab) => (
                <TouchableOpacity
                  key={tab.key}
                  style={[styles.tab, exporterTab === tab.key && styles.tabActive]}
                  onPress={() => {
                    setExporterTab(tab.key);
                    // 切 tab 时清掉"已复制"提示 —— 否则会把上一段代码的复制反馈
                    // 错认成当前这段（这正是"状态化"最容易被抓到的小 bug）。
                    setCopied(false);
                  }}
                  testID={`playground-export-tab-${tab.key}`}
                >
                  <Text style={[styles.tabText, exporterTab === tab.key && styles.tabTextActive]}>
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <ScrollView style={styles.codeScroll} contentContainerStyle={styles.codeContent}>
              <Text style={styles.codeText} testID="playground-export-code">
                {codeSnippets[exporterTab]}
              </Text>
            </ScrollView>

            <TouchableOpacity style={styles.copyBtn} onPress={handleCopy} testID="playground-export-copy">
              <Text style={styles.copyBtnText} testID="playground-export-copy-state">
                {copied ? '✓ 已复制到剪贴板' : '📋 一键复制'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  cardTitleWrap: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  titleDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.cyan,
    shadowColor: colors.cyan,
    shadowOpacity: 0.9,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 0 },
  },
  cardTitle: {
    color: colors.textPrimary,
    fontSize: fontSize.title,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  exportBtn: {
    backgroundColor: colors.purpleSoft,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderWidth: 1,
    borderColor: colors.purple,
  },
  exportBtnText: {
    color: colors.purple,
    fontSize: fontSize.sm,
    fontWeight: '700',
  },

  modelSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.cardAlt,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  modelSelectorLeft: { flex: 1 },
  // ---- 窄屏（< 768px）模型选择器：上下两行 ----
  // 之前是「左名称 + 右胶囊」单行并排：两个长胶囊（协同路由 · 多节点深度思考 /
  // 多节点协同）会吃掉约 70% 宽度，把模型名挤成 3~4 行碎断字。
  // 现在第一行只放名称（flex:1）+ 最右 ▾，胶囊整体下沉到第二行横向左对齐。
  modelSelectorMobile: { flexDirection: 'column', alignItems: 'stretch' },
  modelSelectorMobileTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  modelSelectorBadges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: spacing.sm,
  },
  /** 窄屏胶囊间距交给 gap 管，去掉旧并排布局留下的右边距 */
  badgeNoMargin: { marginRight: 0 },
  modelSelectorLabel: {
    color: colors.textSecondary,
    fontSize: fontSize.sm,
    marginBottom: 2,
  },
  modelSelectorValue: {
    color: colors.textPrimary,
    fontSize: fontSize.title,
    fontWeight: '700',
  },
  modelSelectorRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  modelSelectorChevron: { color: colors.textSecondary, fontSize: fontSize.lg },
  tierBadge: {
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  tierBadgeBase: { backgroundColor: 'rgba(59, 130, 246, 0.18)' },
  tierBadgeCreator: { backgroundColor: colors.warnSoft },
  tierBadgeText: { color: colors.textBody, fontSize: fontSize.sm, fontWeight: '700' },
  // 阶段五 P1 · 场景徽标（A 开源基础 / B 社区创作者 + 版税率）
  scenarioBadge: {
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    marginRight: spacing.xs,
  },
  scenarioBadgeA: { backgroundColor: colors.cyanSoft },
  scenarioBadgeB: { backgroundColor: colors.purpleSoft },
  scenarioBadgeText: { color: colors.textBody, fontSize: fontSize.sm, fontWeight: '700' },
  modelMeta: {
    color: colors.textSecondary,
    fontSize: fontSize.md,
    marginTop: spacing.sm,
  },
  // 阶段五 P1 · 本次预计花费
  costPreviewRow: {
    marginTop: spacing.sm,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.cardAlt,
    borderWidth: 1,
    borderColor: colors.border,
  },
  costPreviewLabel: {
    color: colors.textSecondary,
    fontSize: fontSize.sm,
  },
  costPreviewValue: {
    color: colors.accent,
    fontSize: fontSize.lg,
    fontWeight: '700',
    marginTop: 2,
  },
  costPreviewDetail: {
    color: colors.textSecondary,
    fontSize: fontSize.sm,
    marginTop: 2,
  },
  modelsError: { color: colors.danger, fontSize: fontSize.sm, marginTop: spacing.xs },

  conversation: {
    marginTop: spacing.md,
    backgroundColor: colors.bgDeep,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    height: 340,
    overflow: 'hidden',
  },
  termBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  termDots: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  termDot: { width: 8, height: 8, borderRadius: 4, opacity: 0.85 },
  termLabel: {
    color: colors.textSecondary,
    fontSize: fontSize.sm,
    fontFamily: 'monospace',
    letterSpacing: 0.4,
  },
  conversationScroll: { flex: 1 },
  // 窄屏：对话区显著加大（min 340 / max 55vh）—— 此前固定 340px 高的容器里
  // 只有 4 行可读，AI 正文被顶到屏幕外。
  conversationMobile: {
    height: 'auto',
    minHeight: 380,
    maxHeight: '58vh',
  },
  conversationScrollMobile: {
    flexGrow: 0,
    flexShrink: 1,
    minHeight: 340,
    maxHeight: '55vh',
  },
  conversationContent: { padding: spacing.md, gap: spacing.md },
  emptyHint: { paddingVertical: spacing.xl, alignItems: 'center', gap: 6 },
  emptyHintTitle: {
    color: colors.cyan,
    fontSize: fontSize.lg,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  emptyHintText: {
    color: colors.textSecondary,
    fontSize: fontSize.md,
    textAlign: 'center',
    lineHeight: 20,
  },

  userBubble: {
    alignSelf: 'flex-end',
    maxWidth: '85%',
    backgroundColor: 'rgba(139, 92, 246, 0.18)',
    borderRadius: radius.md,
    borderBottomRightRadius: 4,
    padding: spacing.md,
  },
  userBubbleText: { color: colors.textPrimary, fontSize: fontSize.lg, lineHeight: 24 },

  assistantBlock: {
    backgroundColor: colors.cardAlt,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.divider,
    padding: spacing.md,
    gap: spacing.sm,
  },
  answerText: { color: colors.textBody, fontSize: fontSize.lg, lineHeight: 25 },
  cursor: { color: colors.accent },
  errorText: { color: colors.danger, fontSize: fontSize.md, lineHeight: 21 },

  reasonCard: {
    backgroundColor: colors.purpleSoft,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.45)',
    overflow: 'hidden',
  },
  reasonHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  reasonHeaderLeft: { flexDirection: 'row', alignItems: 'center', flex: 1, gap: spacing.sm },
  reasonHeaderRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  reasonCopyBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.cardAlt,
  },
  reasonCopyText: { color: colors.textSecondary, fontSize: fontSize.xs, fontWeight: '700' },
  // 阶段五 P2 · D8：来源徽标
  sourceBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  sourceBadgeText: { fontSize: fontSize.xs, fontWeight: '700' },
  answerSourceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.xs,
  },
  answerSourceHint: { color: colors.textMuted, fontSize: fontSize.xs, flexShrink: 1 },

  reasonIcon: { fontSize: fontSize.md },
  reasonTitle: { color: colors.purple, fontSize: fontSize.md, fontWeight: '700', flexShrink: 1 },
  reasonTitleLive: { color: colors.warn },
  reasonChevron: { color: colors.textSecondary, fontSize: fontSize.md, marginLeft: spacing.sm },
  reasonBody: { overflow: 'hidden', paddingHorizontal: spacing.md },
  reasonText: {
    color: colors.textSecondary,
    fontSize: fontSize.md,
    lineHeight: 22,
    paddingBottom: spacing.md,
  },

  statsBar: {
    marginTop: spacing.xs,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    paddingBottom: spacing.xs,
  },
  statRow: { flexDirection: 'row', alignItems: 'center' },
  statItem: { flex: 1, alignItems: 'center' },  statDivider: { width: 1, height: 26, backgroundColor: colors.divider },
  statLabel: { color: colors.textSecondary, fontSize: fontSize.xs, marginBottom: 3 },
  statValue: { color: colors.textPrimary, fontSize: fontSize.md, fontWeight: '700' },
  statValueAccent: { color: colors.accent },

  // 阶段十二 P1 · 回答质量打分按钮行
  feedbackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  feedbackBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.cardAlt,
  },
  feedbackBtnUp: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  feedbackBtnDown: { borderColor: colors.danger, backgroundColor: colors.dangerSoft },
  feedbackBtnText: { color: colors.textSecondary, fontSize: fontSize.xs, fontWeight: '700' },
  feedbackNotice: {
    color: colors.textMuted,
    fontSize: fontSize.xs,
    marginLeft: spacing.xs,
  },

  // 阶段五 P2 · D9：TTFT / 吐字速度 / 总 token 三块 StatTile
  statTilesRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  statTileWrap: { flex: 1 },
  // 窄屏：KPI 三块改 2+1 换行（每块 ≈ 半行宽）⇒ 数值与提示都放得下，零省略号
  statTilesRowMobile: { flexWrap: 'wrap' },
  statTileWrapMobile: { flexBasis: '47%', flexGrow: 1, minWidth: 140 },
  // 窄屏：账单小票折叠为一行紧凑摘要
  receiptSummaryRow: {
    marginTop: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.divider,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
  },
  receiptSummaryText: { color: colors.textSecondary, fontSize: fontSize.xs, fontWeight: '700' },
  // 窄屏折叠时「隐藏但不卸载」—— 功能与 testID 一个不少
  collapsedOnMobile: { display: 'none' },
  mobileConfigWrap: { marginTop: spacing.sm },
  mobileConfigBar: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.divider,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
  },
  mobileConfigBarText: { color: colors.textSecondary, fontSize: fontSize.xs, fontWeight: '700' },
  mobileConfigBodyOpen: { marginTop: spacing.sm },
  breakdownTotal: {
    color: colors.textPrimary,
    fontWeight: '700',
    marginTop: 3,
  },

  // 阶段五 P0 · 费用拆解行
  breakdownRow: {
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  breakdownTitle: {
    color: colors.textMuted,
    fontSize: fontSize.xs,
    fontWeight: '700',
    marginBottom: 3,
  },
  breakdownItem: { color: colors.textSecondary, fontSize: fontSize.xs, lineHeight: 16 },

  // 阶段六 D10 · 档位芯片（节点档位 / 模型需求档位）
  tierRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 4,
  },
  tierChip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    backgroundColor: colors.cardAlt,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginRight: spacing.sm,
    marginBottom: 4,
  },
  tierChipLabel: { color: colors.textMuted, fontSize: fontSize.xs },
  tierChipValue: {
    color: colors.cyan,
    fontSize: fontSize.xs,
    fontWeight: '700',
    marginTop: 1,
  },

  // 阶段六 D5/D6 · 免单提示（$0）
  waivedRow: {
    borderWidth: 1,
    borderColor: 'rgba(251, 191, 36, 0.45)',
    backgroundColor: colors.warnSoft,
    borderRadius: radius.sm,
    paddingHorizontal: 8,
    paddingVertical: 5,
    marginBottom: 4,
  },
  waivedText: { color: colors.warn, fontSize: fontSize.xs, lineHeight: 16 },

  // 阶段六 P1 · 严格模式容量错误视图
  capacityCard: {
    borderWidth: 1,
    borderColor: 'rgba(34, 211, 238, 0.40)',
    backgroundColor: colors.cyanSoft,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    marginVertical: spacing.xs,
  },
  capacityTitle: { color: colors.cyan, fontSize: fontSize.md, fontWeight: '700' },
  capacityBody: {
    color: colors.textSecondary,
    fontSize: fontSize.xs,
    lineHeight: 17,
    marginTop: 3,
  },
  capacityHint: { color: colors.textMuted, fontSize: fontSize.xs, marginTop: 3 },
  capacityCode: { color: colors.textMuted, fontSize: fontSize.xs, marginTop: 1 },

  // 阶段五 P0 · 采样参数面板
  paramsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.sm,
  },
  paramsToggle: { paddingVertical: 2, paddingRight: spacing.sm },
  paramsToggleText: { color: colors.textSecondary, fontSize: fontSize.sm, fontWeight: '700' },
  paramsSummary: { color: colors.textMuted, fontSize: fontSize.xs },
  paramsPanel: {
    marginTop: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    gap: spacing.md,
  },
  paramsLabel: { color: colors.textSecondary, fontSize: fontSize.sm, fontWeight: '700' },
  // 阶段五 P3 · 流式开关
  streamRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  streamBox: {
    width: 20,
    height: 20,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  streamBoxOn: { borderColor: colors.accent, backgroundColor: `${colors.accent}22` },
  streamBoxText: { color: colors.textPrimary, fontSize: fontSize.sm, fontWeight: '700' },
  streamBoxTextOn: { color: colors.accent },
  // 阶段十四 P1 · 黄金记忆增强开关
  goldenToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  goldenToggleTextWrap: { flex: 1 },
  goldenToggleTitle: { color: colors.textPrimary, fontSize: fontSize.xs, fontWeight: '700' },
  goldenToggleHint: { color: colors.textMuted, fontSize: fontSize.xs, marginTop: 1 },
  // 阶段十四 P1 · 智能路由 / 黄金记忆徽标
  metaBadgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  metaBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.cardAlt,
  },
  metaBadgeAccent: { borderColor: `${colors.accent}66`, backgroundColor: `${colors.accent}14` },
  metaBadgePurple: { borderColor: `${colors.purple}66`, backgroundColor: `${colors.purple}14` },
  metaBadgeCyan: { borderColor: `${colors.cyan}66`, backgroundColor: `${colors.cyan}14` },
  metaBadgeText: { color: colors.textSecondary, fontSize: fontSize.xs, fontWeight: '700' },
  metaBadgeTextAccent: { color: colors.accent, fontSize: fontSize.xs, fontWeight: '700' },
  metaBadgeTextPurple: { color: colors.purple, fontSize: fontSize.xs, fontWeight: '700' },
  metaBadgeTextCyan: { color: colors.cyan, fontSize: fontSize.xs, fontWeight: '700' },
  systemInput: {
    minHeight: 64,
    maxHeight: 140,
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.textPrimary,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: fontSize.md,
    textAlignVertical: 'top',
  },

  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  input: {
    flex: 1,
    minHeight: 48,
    maxHeight: 120,
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.textPrimary,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    fontSize: fontSize.lg,
  },
  // 窄屏：输入框支持 2~4 行自然输入（发送按钮底部对齐）
  inputMobile: {
    minHeight: 76,
    maxHeight: 150,
    fontSize: fontSize.md,
    paddingVertical: spacing.sm,
  },
  sendBtn: {
    height: 44,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.md,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: { backgroundColor: colors.textMuted },
  stopBtn: { backgroundColor: colors.dangerDark },
  sendBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: fontSize.md, letterSpacing: 0.5 },

  modalBackdrop: {
    flex: 1,
    // 深色遮罩：把底层页面内容彻底压暗，避免与弹层文字混读
    backgroundColor: 'rgba(5, 9, 18, 0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  pickerSheet: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '82vh',
    // ⚠️ 必须是**完全不透明**的深色底 —— 此前用 colors.card（rgba(255,255,255,0.035)）
    //    ⇒ 底层的「本次预计花费 / 掌上 Playground 试炼场」会透上来与模型条目重叠。
    backgroundColor: '#0B1120',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: spacing.lg,
  },
  pickerSubtitle: {
    color: colors.textMuted,
    fontSize: fontSize.xs,
    marginTop: spacing.xs,
  },
  // 卡内独立滚动区（弹层不撑破视口，底层页面也不跟着滚）
  pickerScroll: { marginTop: spacing.sm },
  pickerScrollContent: { paddingBottom: spacing.sm },
  pickerGroupToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.divider,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
  },
  pickerGroupToggleText: { color: colors.textSecondary, fontSize: fontSize.sm, fontWeight: '700' },
  pickerGroupToggleHint: { color: colors.textMuted, fontSize: fontSize.xs },
  modalTitle: { color: colors.textPrimary, fontSize: fontSize.lg, fontWeight: '700' },
  modalClose: { color: colors.textSecondary, fontSize: fontSize.lg, paddingHorizontal: spacing.sm },
  pickerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.divider,
    gap: spacing.md,
  },
  pickerItemActive: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  pickerItemLeft: { flex: 1 },
  pickerItemTitle: { color: colors.textPrimary, fontSize: fontSize.lg, fontWeight: '700' },
  pickerItemDesc: { color: colors.textSecondary, fontSize: fontSize.sm, marginTop: 3 },
  pickerItemStatus: { color: colors.textMuted, fontSize: fontSize.xs, marginTop: 2 },
  pickerItemRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  pickerCheck: { color: colors.accent, fontSize: fontSize.lg, fontWeight: '700' },
  pickerEmpty: { alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xl },

  exporterSheet: {
    width: '100%',
    maxWidth: 640,
    maxHeight: '84%',
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
  },
  exporterHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  tabRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md },
  tab: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.cardAlt,
    borderWidth: 1,
    borderColor: colors.divider,
  },
  tabActive: { backgroundColor: colors.accentSoft, borderColor: colors.accent },
  tabText: { color: colors.textSecondary, fontSize: fontSize.sm, fontWeight: '600' },
  tabTextActive: { color: colors.accent },
  codeScroll: {
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.divider,
    maxHeight: 340,
  },
  codeContent: { padding: spacing.md },
  codeText: {
    color: colors.textBody,
    fontSize: 13,
    lineHeight: 18,
    fontFamily: 'monospace',
  },
  copyBtn: {
    marginTop: spacing.md,
    backgroundColor: colors.accent,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  copyBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: fontSize.md },
});

export default PlaygroundCard;
