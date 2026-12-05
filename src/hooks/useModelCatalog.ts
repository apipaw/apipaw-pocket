import { useEffect, useMemo, useState } from 'react';
import {
  ModelInfo,
  describeCloudError,
  fetchModels,
  fetchRecommendedModels,
} from '../api/cloudClient';

/**
 * 模型目录 hook —— 「有哪些模型、哪些现在有节点、怎么排序」。
 *
 * 口径（与阶段二十七一致，**不得**漂移）
 * ---------------------------------------
 *   · `delisted`（已下架）模型**一律不渲染**；
 *   · **虚拟条目**（Smart Router `apipaw-auto` / MoA `apipaw-moa`）恒在最前；
 *   · **社区创作者模型**（`is_creator_listed`）在在线组内按**在线节点数降序**，
 *     节点多的排前面（省得买家逐个试）；
 *   · **在线节点数 = 0** 的真实模型归入「离线」分组，折叠；
 *   · 查不到在线节点数的模型按「**未知**」处理 —— 留在主列表，
 *     **绝不因为数据缺失而误判离线**。
 *
 * 为什么独立成 hook：Playground 的选择器与「模型市场」弹窗要**同一份口径**，
 * 复制两遍必然漂移。
 */

export interface ModelCatalog {
  models: ModelInfo[];
  onlineCounts: Record<string, number>;
  /** 在线组（虚拟 → 创作者降序 → 其余） */
  onlineModels: ModelInfo[];
  /** 离线组（在线节点数明确为 0 的真实模型） */
  offlineModels: ModelInfo[];
  loading: boolean;
  error: string | null;
}

export const isVirtualModel = (model?: ModelInfo | null): boolean =>
  !!model && (!!model.is_virtual || isMoaModel(model));

export const AUTO_MODEL_ID = 'apipaw-auto';
export const MOA_MODEL_ID = 'apipaw-moa';
export const isMoaModel = (model?: ModelInfo | null): boolean =>
  !!model && (model.id || '').toLowerCase() === MOA_MODEL_ID;

/**
 * 阶段五 P1 · 场景推导：A = 开源基础模型 / B = 社区创作者模型。
 * 老网关不下发 scenario 字段时按 tier 兜底。
 */
export const scenarioOf = (model?: ModelInfo | null): 'A' | 'B' =>
  model?.scenario ?? (model?.tier === 'CREATOR' ? 'B' : 'A');

/**
 * 阶段五 P1 · 版税率（**只有场景 B 才有**；老网关按决策 D4 的固定 15% 兜底）。
 *
 * ⚠️ 网关对场景 A 的模型也会下发 royalty_rate=0.15（那是 models 表的列默认值），
 *    前端必须按**场景**判定，否则场景 A 会被凭空加上 15% 的版税。
 */
export const royaltyRateOf = (model?: ModelInfo | null): number => {
  if (!model) return 0;
  if (scenarioOf(model) !== 'B') return 0;
  if (typeof model.royalty_rate === 'number') return model.royalty_rate;
  return 0.15;
};

export const SCENARIO_LABEL: Record<'A' | 'B', string> = {
  A: '场景 A · 开源基础模型',
  B: '场景 B · 社区创作者模型',
};

export const useModelCatalog = (version = 0): ModelCatalog => {
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [onlineCounts, setOnlineCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // ---- 目录 ----
  useEffect(() => {
    let active = true;
    fetchModels()
      .then((res) => {
        if (!active) return;
        setError(null);
        const visible = (res.data || []).filter(
          (m) => String(m.listing_status || 'active').toLowerCase() !== 'delisted',
        );
        setModels(visible);
      })
      .catch((e) => {
        if (!active) return;
        setError(describeCloudError(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [version]);

  // ---- 在线节点数（失败不阻塞任何功能）----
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
  }, [version]);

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

  return { models, onlineCounts, onlineModels, offlineModels, loading, error };
};
