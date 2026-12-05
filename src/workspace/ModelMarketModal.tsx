import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { colors, fontSize, radius, spacing } from '../theme';
import { usePawStore } from '../store/usePawStore';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import {
  IconAlert,
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconClose,
} from '../components/Icons';
import {
  isMoaModel,
  isVirtualModel,
  royaltyRateOf,
  scenarioOf,
  SCENARIO_LABEL,
  useModelCatalog,
} from '../hooks/useModelCatalog';

/**
 * 阶段二十八 P1 · 「模型市场」弹窗
 * --------------------------------
 * 展示**全部可用模型**，并把选型所需的三件事摆在明面上：
 *   · 场景（A 开源基础 / B 社区创作者 15% 版税）；
 *   · **实时在线节点数**（决定「现在能不能跑」）；
 *   · 单价（输入 / 输出 每 1K token）。
 *
 * 排序与折叠口径与 Playground 的选择器**完全一致**（共用 `useModelCatalog`）：
 *   虚拟路由条目最前 → 创作者模型按在线节点降序 → 其余；
 *   在线节点数为 0 的真实模型折叠在「暂未上线 / 离线模型」分组里。
 *
 * 「点击即可选中该模型开始对话」：点条目 = 选中 + 关闭 + 聚焦输入框。
 */

export interface ModelMarketModalProps {
  visible: boolean;
  onClose: () => void;
}

const ModelMarketModal: React.FC<ModelMarketModalProps> = ({ visible, onClose }) => {
  const { models, onlineCounts, onlineModels, offlineModels, loading, error } = useModelCatalog();
  const selectedModelId = usePawStore((s) => s.selectedModelId);
  const setSelectedModelId = usePawStore((s) => s.setSelectedModelId);
  const requestComposerFocus = useWorkspaceStore((s) => s.requestComposerFocus);
  const [offlineOpen, setOfflineOpen] = useState(false);

  const pick = (id: string) => {
    setSelectedModelId(id);
    onClose();
    requestComposerFocus();
  };

  const renderItem = (model: (typeof onlineModels)[number]) => {
    const count = onlineCounts[model.id];
    const rate = royaltyRateOf(model);
    const selected = model.id === selectedModelId;
    return (
      <TouchableOpacity
        key={model.id}
        style={[styles.item, selected && styles.itemActive]}
        onPress={() => pick(model.id)}
        activeOpacity={0.8}
        testID={`market-model-${model.id}`}
      >
        <View style={styles.itemLeft}>
          <Text style={styles.itemTitle} numberOfLines={1}>
            {model.display_name}
          </Text>
          <Text style={styles.itemDesc} numberOfLines={2}>
            {SCENARIO_LABEL[scenarioOf(model)]}
            {rate > 0 ? ` · 版税 ${(rate * 100).toFixed(0)}%` : ''}
            {' · '}
            {model.description}
          </Text>
          <Text style={styles.itemMeta} numberOfLines={1}>
            {isVirtualModel(model)
              ? '路由条目 · 按当前在线节点动态派单'
              : count === undefined
                ? '在线节点数未知'
                : count > 0
                  ? `${count} 个在线节点`
                  : '暂无在线节点（选中后将排队等待节点上线）'}
            {model.is_creator_listed
              ? ` · ${model.hosting_policy === 'creator_only' ? '卖家自托管' : '公开分发'}`
              : ''}
          </Text>
        </View>
        <View style={styles.itemRight}>
          <View
            style={[
              styles.badge,
              model.tier === 'CREATOR' ? styles.badgeCreator : styles.badgeBase,
            ]}
          >
            <Text style={styles.badgeText}>
              {isMoaModel(model)
                ? '协同'
                : model.is_virtual
                  ? '路由'
                  : model.tier === 'CREATOR'
                    ? '创作者'
                    : '基础'}
            </Text>
          </View>
          {rate > 0 ? (
            <View style={styles.royaltyBadge}>
              <Text style={styles.royaltyBadgeText}>{`${(rate * 100).toFixed(0)}% 版税`}</Text>
            </View>
          ) : null}
          {!model.is_virtual ? (
            <Text style={styles.price}>
              {`$${model.pricing.prompt_per_1k_usd}/1K · $${model.pricing.completion_per_1k_usd}/1K`}
            </Text>
          ) : null}
          {selected ? <IconCheck size={16} color={colors.accentInk} /> : null}
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop} id="apx-modal">
        <View style={styles.sheet} testID="ws-model-market">
          <View style={styles.header}>
            <Text style={styles.title}>模型市场</Text>
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={onClose}
              activeOpacity={0.75}
              testID="ws-model-market-close"
            >
              <IconClose size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>
          <Text style={styles.subtitle}>
            {loading
              ? '正在拉取模型目录…'
              : `在线可推理 ${onlineModels.length} 个${offlineModels.length > 0 ? ` · 离线 ${offlineModels.length} 个` : ''}`}
          </Text>
          {error ? (
            <View style={styles.errorRow}>
              <IconAlert size={14} color={colors.dangerInk} />
              <Text style={styles.error}>{error}</Text>
            </View>
          ) : null}

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            {loading && models.length === 0 ? (
              <View style={styles.loadingBox}>
                <ActivityIndicator color={colors.accent} />
                <Text style={styles.itemDesc}>模型目录加载中或网关未启动</Text>
              </View>
            ) : null}
            {onlineModels.map(renderItem)}
            {offlineModels.length > 0 ? (
              <>
                <TouchableOpacity
                  style={styles.groupToggle}
                  onPress={() => setOfflineOpen((v) => !v)}
                  activeOpacity={0.75}
                  testID="market-offline-toggle"
                >
                  {offlineOpen ? (
                    <IconChevronDown size={16} color={colors.textMuted} />
                  ) : (
                    <IconChevronRight size={16} color={colors.textMuted} />
                  )}
                  <Text style={styles.groupToggleText}>
                    {`展开 ${offlineModels.length} 个离线模型`}
                  </Text>
                  <Text style={styles.groupToggleHint}>
                    {offlineOpen ? '点击收起' : '点击展开选择'}
                  </Text>
                </TouchableOpacity>
                {offlineOpen ? offlineModels.map(renderItem) : null}
              </>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(32, 33, 36, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  sheet: {
    width: '100%',
    maxWidth: 640,
    maxHeight: '86%',
    backgroundColor: colors.cardSolid,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: { color: colors.textPrimary, fontSize: fontSize.title, fontWeight: '800' },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.card,
  },
  closeText: { color: colors.textSecondary, fontSize: fontSize.md, fontWeight: '700' },
  subtitle: { color: colors.textSecondary, fontSize: fontSize.sm },
  error: { color: colors.dangerInk, fontSize: fontSize.sm, flexShrink: 1 },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  scroll: { flexGrow: 0 },
  scrollContent: { gap: spacing.sm, paddingBottom: spacing.md },
  loadingBox: { paddingVertical: spacing.lg, alignItems: 'center', gap: spacing.sm },
  item: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'flex-start',
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.cardAlt,
  },
  itemActive: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  itemLeft: { flex: 1, gap: 3, minWidth: 0 },
  itemTitle: { color: colors.textPrimary, fontSize: fontSize.md, fontWeight: '800' },
  itemDesc: { color: colors.textSecondary, fontSize: fontSize.xs, lineHeight: 17 },
  itemMeta: { color: colors.textMuted, fontSize: fontSize.xs },
  itemRight: { alignItems: 'flex-end', gap: 4 },
  badge: {
    borderRadius: radius.pill,
    borderWidth: 1,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  badgeCreator: { borderColor: colors.purple, backgroundColor: colors.purpleSoft },
  badgeBase: { borderColor: colors.border, backgroundColor: colors.card },
  badgeText: { color: colors.textSecondary, fontSize: 10, fontWeight: '800' },
  royaltyBadge: {
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.purple,
    backgroundColor: colors.purpleSoft,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  royaltyBadgeText: { color: colors.purpleInk, fontSize: 10, fontWeight: '800' },
  price: { color: colors.textMuted, fontSize: 10 },
  check: { color: colors.accentInk, fontSize: fontSize.md, fontWeight: '800' },
  groupToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.card,
  },
  groupToggleText: { color: colors.textBody, fontSize: fontSize.sm, fontWeight: '700' },
  groupToggleHint: { color: colors.textMuted, fontSize: fontSize.xs },
});

export default ModelMarketModal;
