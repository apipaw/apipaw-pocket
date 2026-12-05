import { create } from 'zustand';
import type { CapacityError } from '../api/cloudClient';

/**
 * 阶段二十八 P1 · 本地多会话（聊天历史）存储
 * ==============================================
 *
 * 目标（任务书 P1 §「中部历史会话列表」）
 * ------------------------------------
 *   · 多个会话各自独立保存上下文，**点击无缝切换**；
 *   · 持久化到 localStorage（键 `apipaw_chat_sessions_v1`）；
 *   · 按最新活跃时间倒序；
 *   · 最多保留 50 条（防止 localStorage 爆容量）；
 *   · 支持新建 / 删除 / 搜索 / 按首条提问自动命名。
 *
 * 为什么用 zustand 而不是组件内 state
 * -----------------------------------
 * 侧边栏（会话列表）与中间对话流（消息本体）是**两个平级组件**，
 * 必须共享同一份消息数据。若把消息留在 PlaygroundCard 的局部 state 里，
 * 侧边栏就无从读取「每个会话各有多少条消息」。
 *
 * ⚠️ 关键设计：`setMessages` 的签名**刻意**与 React 的
 *     `Dispatch<SetStateAction<T>>` 完全一致 ——
 *     于是 PlaygroundCard 里现存的 `setMessages(prev => prev.map(...))`
 *     一行都不用改，逻辑整体搬家、行为零漂移。
 */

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

export interface ChatSession {
  id: string;
  /** 首条提问自动生成的短标题 */
  title: string;
  createdAt: number;
  /** 最后一次活跃时间 —— 列表按它倒序 */
  updatedAt: number;
  messages: ChatMessageItem[];
}

/** localStorage 键名（任务书约定） */
export const CHAT_SESSIONS_STORAGE_KEY = 'apipaw_chat_sessions_v1';

/** 最多保留的会话数 —— 防止 localStorage 被无限撑大 */
export const MAX_CHAT_SESSIONS = 50;

/** 空会话的默认标题（用户还没提问时显示） */
export const DEFAULT_SESSION_TITLE = '新对话';

/** 稳定的空数组引用 —— 避免 selector 每次返回新引用导致无限重渲染 */
const EMPTY_MESSAGES: ChatMessageItem[] = [];

/**
 * 由首条用户提问生成短标题。
 *
 * 口径：取第一条 user 消息，去掉换行与多余空白，截断到 22 字 + 省略号。
 */
export const deriveSessionTitle = (messages: ChatMessageItem[]): string | null => {
  const first = messages.find((m) => m.role === 'user' && m.content.trim());
  if (!first) return null;
  const flat = first.content.replace(/\s+/g, ' ').trim();
  if (!flat) return null;
  return flat.length > 22 ? `${flat.slice(0, 22)}…` : flat;
};

const newSessionId = (): string =>
  `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

// ---------------------------------------------------------------------------
// 持久化
// ---------------------------------------------------------------------------

const readSessions = (): { sessions: ChatSession[]; activeId: string } => {
  const fallback = () => {
    const s: ChatSession = {
      id: newSessionId(),
      title: DEFAULT_SESSION_TITLE,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [],
    };
    return { sessions: [s], activeId: s.id };
  };

  if (typeof localStorage === 'undefined') return fallback();
  try {
    const raw = localStorage.getItem(CHAT_SESSIONS_STORAGE_KEY);
    if (!raw) return fallback();
    const parsed = JSON.parse(raw) as { sessions?: ChatSession[]; activeId?: string };
    if (!Array.isArray(parsed.sessions) || parsed.sessions.length === 0) return fallback();
    // 逐条校验 —— localStorage 是**用户可编辑**的外部输入，坏数据不能进内存
    const sessions = parsed.sessions
      .filter((s) => s && typeof s.id === 'string' && Array.isArray(s.messages))
      .slice(0, MAX_CHAT_SESSIONS)
      .map((s) => ({
        id: s.id,
        title: typeof s.title === 'string' && s.title ? s.title : DEFAULT_SESSION_TITLE,
        createdAt: Number(s.createdAt) || Date.now(),
        updatedAt: Number(s.updatedAt) || Number(s.createdAt) || Date.now(),
        messages: s.messages as ChatMessageItem[],
      }));
    if (sessions.length === 0) return fallback();
    const activeId = sessions.some((s) => s.id === parsed.activeId)
      ? (parsed.activeId as string)
      : sessions[0].id;
    return { sessions, activeId };
  } catch {
    return fallback();
  }
};

const writeSessions = (sessions: ChatSession[], activeId: string): void => {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      CHAT_SESSIONS_STORAGE_KEY,
      JSON.stringify({ sessions: sessions.slice(0, MAX_CHAT_SESSIONS), activeId }),
    );
  } catch {
    /* 配额满 / 隐私模式 —— 静默降级为「仅内存」 */
  }
};

// ---------------------------------------------------------------------------

interface ChatState {
  sessions: ChatSession[];
  activeId: string;

  /** 新建一条空会话并激活，返回其 id */
  createSession: () => string;
  /** 激活某个会话 */
  setActive: (id: string) => void;
  /** 删除某个会话（若删的是当前会话，自动落到相邻的一条；删空则新建一条） */
  deleteSession: (id: string) => void;
  /** 手动改标题（预留：侧边栏重命名） */
  renameSession: (id: string, title: string) => void;

  /**
   * 写入当前会话的消息 —— 签名与 React 的 `Dispatch<SetStateAction<T>>` 一致。
   */
  setMessages: (
    updater: ChatMessageItem[] | ((prev: ChatMessageItem[]) => ChatMessageItem[]),
  ) => void;
}

const initial = readSessions();

export const useChatStore = create<ChatState>((set, get) => ({
  sessions: initial.sessions,
  activeId: initial.activeId,

  createSession: () => {
    const session: ChatSession = {
      id: newSessionId(),
      title: DEFAULT_SESSION_TITLE,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [],
    };
    set((state) => ({
      sessions: [session, ...state.sessions].slice(0, MAX_CHAT_SESSIONS),
      activeId: session.id,
    }));
    return session.id;
  },

  setActive: (id) => {
    if (!get().sessions.some((s) => s.id === id)) return;
    set({ activeId: id });
  },

  deleteSession: (id) => {
    set((state) => {
      const remaining = state.sessions.filter((s) => s.id !== id);
      if (remaining.length === 0) {
        // 一条都不能留 ⇒ 现造一条空的，别让用户对着空白页发呆
        const fresh: ChatSession = {
          id: newSessionId(),
          title: DEFAULT_SESSION_TITLE,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          messages: [],
        };
        return { sessions: [fresh], activeId: fresh.id };
      }
      const activeId =
        state.activeId === id
          ? remaining[0].id
          : state.activeId;
      return { sessions: remaining, activeId };
    });
  },

  renameSession: (id, title) => {
    set((state) => ({
      sessions: state.sessions.map((s) =>
        s.id === id ? { ...s, title: title.trim() || DEFAULT_SESSION_TITLE } : s,
      ),
    }));
  },

  setMessages: (updater) => {
    set((state) => {
      const idx = state.sessions.findIndex((s) => s.id === state.activeId);
      if (idx < 0) return state;
      const current = state.sessions[idx].messages;
      const next = typeof updater === 'function' ? updater(current) : updater;
      if (next === current) return state;

      const sessions = state.sessions.slice();
      const target = sessions[idx];
      const autoTitle = deriveSessionTitle(next);
      sessions[idx] = {
        ...target,
        messages: next,
        updatedAt: Date.now(),
        // 只有在用户还没自定义过标题时，才用首条提问自动命名
        title:
          autoTitle && (target.title === DEFAULT_SESSION_TITLE || !target.title)
            ? autoTitle
            : target.title,
      };
      return { sessions };
    });
  },
}));

// ---------------------------------------------------------------------------
// 持久化订阅 —— 任何会话变更都落盘。
//
// 用 subscribe（而非在每个 action 里写）是因为 `setMessages` 是高频调用
// （流式吐字每个 delta 一次），集中在一处写盘能保证**只有一份**落盘逻辑。
// ---------------------------------------------------------------------------
let persistScheduled = false;
const schedulePersist = (): void => {
  if (persistScheduled) return;
  persistScheduled = true;
  // 微任务：把一次流式过程中的几十次 set 合并成一次写盘
  Promise.resolve().then(() => {
    persistScheduled = false;
    const { sessions, activeId } = useChatStore.getState();
    writeSessions(sessions, activeId);
  });
};

if (typeof window !== 'undefined') {
  useChatStore.subscribe(schedulePersist);
}

/** 便捷选择器：当前会话的消息（稳定引用） */
export const selectActiveMessages = (state: ChatState): ChatMessageItem[] => {
  const sess = state.sessions.find((s) => s.id === state.activeId);
  return sess ? sess.messages : EMPTY_MESSAGES;
};

/** 便捷选择器：当前会话对象 */
export const selectActiveSession = (state: ChatState): ChatSession | null =>
  state.sessions.find((s) => s.id === state.activeId) ?? null;
