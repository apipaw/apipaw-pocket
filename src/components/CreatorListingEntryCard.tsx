import React, { useCallback } from 'react';
import { Linking, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { colors, fontSize, radius, spacing } from '../theme';

/**
 * 创作者自带模型上架入口（阶段二十七 P1）。
 *
 * 此前「卖家自带模型上架」只有两条路：找运维手写 YAML，或直接改库。
 * 现在平台给出**公开、可复制、版本化**的实战手册（apipaw-spec 仓），
 * 本卡片只做一件事 —— 一键在新标签页打开那份手册。
 *
 * 设计约束（阶段二十七 P1 硬指标）：
 * - **不新增任何 npm 依赖**（只用 RN 内置 Linking / Platform）；
 * - Web 端必须 `target=_blank` + `noopener/noreferrer`（新标签页、不反向劫持 opener）；
 * - 移动端窄屏零横向溢出：文案用 flexWrap + gap 自适应换行；
 * - 体积敏感：本卡片不进任何条件分支的深层嵌套，整卡 gzip 增量 ≈ 0.4 KB。
 */
export const CREATOR_LISTING_GUIDE_URL =
  'https://github.com/apipaw/apipaw-spec/blob/main/CREATOR-LISTING-GUIDE.md';

const CreatorListingEntryCard: React.FC = () => {
  const openGuide = useCallback(async () => {
    try {
      if (Platform.OS === 'web') {
        // eslint-disable-next-line no-restricted-globals
        const w = typeof window !== 'undefined' ? window : undefined;
        if (w && typeof w.open === 'function') {
          w.open(CREATOR_LISTING_GUIDE_URL, '_blank', 'noopener,noreferrer');
          return;
        }
      }
      await Linking.openURL(CREATOR_LISTING_GUIDE_URL);
    } catch (e) {
      console.log('打开上架指南失败:', e);
    }
  }, []);

  return (
    <View style={styles.card} testID="creator-listing-entry-card" id="apx-glass-creator-listing">
      <View style={styles.headerRow}>
        <View style={styles.titleWrap}>
          <View style={styles.titleDot} />
          <Text style={styles.title}>卖家自带模型上架</Text>
        </View>
        <View style={styles.royaltyChip}>
          <Text style={styles.royaltyChipText}>15% 版税分润</Text>
        </View>
      </View>

      <Text style={styles.desc}>
        自带模型上架 · 15% 版税分润（支持自托管零泄密）→ 查看提交指南
      </Text>

      <Text style={styles.hint}>
        两种托管方式可选：自托管（权重不出你的机器，仅路由分发）或公开分发
        （贡献权重换取更多节点在线）。提交后由业主审核上架，审核通过即进入买家模型目录。
      </Text>

      <TouchableOpacity
        testID="creator-listing-guide-btn"
        style={styles.btn}
        onPress={openGuide}
        activeOpacity={0.8}
      >
        <Text style={styles.btnText}>查看提交指南 ↗</Text>
      </TouchableOpacity>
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
    gap: spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  titleWrap: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  titleDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.purple,
    shadowColor: colors.purple,
    shadowOpacity: 0.9,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 0 },
  },
  title: { color: colors.textPrimary, fontSize: fontSize.title, fontWeight: '800' },
  royaltyChip: {
    backgroundColor: colors.purpleSoft,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.purple,
    paddingHorizontal: spacing.md,
    paddingVertical: 2,
  },
  royaltyChipText: { color: colors.purple, fontSize: fontSize.xs, fontWeight: '800' },
  desc: { color: colors.textBody, fontSize: fontSize.sm, fontWeight: '700', lineHeight: 20 },
  hint: { color: colors.textMuted, fontSize: fontSize.xs, lineHeight: 17 },
  btn: {
    alignSelf: 'flex-start',
    backgroundColor: colors.purple,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  btnText: { color: '#1B1233', fontSize: fontSize.sm, fontWeight: '800' },
});

export default CreatorListingEntryCard;
