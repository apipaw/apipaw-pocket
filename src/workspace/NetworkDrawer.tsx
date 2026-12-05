import React from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { colors, fontSize, radius, spacing } from '../theme';
import PublicNodeCard from '../components/PublicNodeCard';
import LiveSettlementFeed from '../components/LiveSettlementFeed';
import NodeLeaderboardCard from '../components/NodeLeaderboardCard';
import { IconClose } from '../components/Icons';

/**
 * 阶段二十八 P1 · 「全网节点与分账公示」抽屉
 * --------------------------------------------
 * 为什么是**抽屉**而不是首屏卡片：
 *   关心 DePIN 透明度的用户要能一键查到；不关心的人不该被它打扰对话。
 *   抽屉把「节点身份列表 + 全网实时推理与三方分账公示 + 贡献排行榜」收在一处，
 *   平时零占用。
 *
 * 为什么单独成文件（而不是塞进 App.tsx）：
 *   这三张卡各自会发自己的轮询请求。把它做成**独立异步 chunk**，
 *   买家首屏就完全不必下载它们 —— 这是阶段二十八 P0 体积目标的关键一环。
 */

export interface NetworkDrawerProps {
  visible: boolean;
  onClose: () => void;
}

const NetworkDrawer: React.FC<NetworkDrawerProps> = ({ visible, onClose }) => (
  <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
    <View style={styles.backdrop} id="apx-modal">
      <View style={styles.panel} testID="ws-network-drawer">
        <View style={styles.header}>
          <Text style={styles.title}>全网算力节点与三方分账公示</Text>
          <TouchableOpacity
            style={styles.closeBtn}
            onPress={onClose}
            activeOpacity={0.75}
            testID="ws-network-close"
          >
            <IconClose size={18} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <PublicNodeCard />
          <LiveSettlementFeed />
          <NodeLeaderboardCard />
        </ScrollView>
      </View>
    </View>
  </Modal>
);

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(32, 33, 36, 0.45)',
    alignItems: 'flex-end',
  },
  panel: {
    width: '100%',
    maxWidth: 520,
    height: '100%',
    backgroundColor: colors.bg,
    borderLeftWidth: 1,
    borderLeftColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    gap: spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  title: {
    color: colors.textPrimary,
    fontSize: fontSize.title,
    fontWeight: '800',
    flexShrink: 1,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.card,
  },
  closeText: { color: colors.textSecondary, fontSize: fontSize.md, fontWeight: '700' },
  scroll: { flex: 1 },
  scrollContent: { gap: spacing.lg, paddingBottom: spacing.xxl },
});

export default NetworkDrawer;
