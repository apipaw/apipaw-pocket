import React from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import OwnerPasskeyCard from '../components/OwnerPasskeyCard';
import { colors, fontSize, radius, spacing } from '../theme';

/**
 * 阶段二十八 P0 · 业主管理口令解锁弹窗（**懒加载 chunk**）
 * --------------------------------------------------
 * 与钱包弹窗同理：业主后台绝大多数访客用不到，口令卡（KDF 派生）按需加载。
 *
 * 契约（e2e 依赖）：`passkey-modal-close` / `open-passkey-modal`（在 App 顶栏）。
 */

export interface PasskeyModalProps {
  visible: boolean;
  onClose: () => void;
  /** 解锁成功回调（刷新余额 / 网络状态）*/
  onUnlocked?: () => void;
}

const PasskeyModal: React.FC<PasskeyModalProps> = ({ visible, onClose, onUnlocked }) => (
  <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
    <View style={styles.modalBackdrop} id="apx-modal">
      <View style={styles.modalCard} id="apx-modal-card">
        <Text style={styles.modalTitle}>业主管理口令解锁</Text>
        <Text style={styles.modalHint}>
          没有钱包插件时的备用入口：输入管理口令换取一个标准 OWNER 会话
          （与钱包会话完全等价，服务端仍按数据库回查角色）。
        </Text>
        <OwnerPasskeyCard onUnlocked={onUnlocked} />
        <View style={styles.modalActions}>
          <TouchableOpacity
            style={[styles.modalBtn, styles.modalBtnGhost]}
            onPress={onClose}
            testID="passkey-modal-close"
          >
            <Text style={styles.modalBtnGhostText}>关闭</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  </Modal>
);

const styles = StyleSheet.create({
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(32, 33, 36, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  modalCard: {
    width: '100%',
    maxWidth: 560,
    backgroundColor: colors.cardSolid,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  modalTitle: { color: colors.textPrimary, fontSize: fontSize.title, fontWeight: '800' },
  modalHint: { color: colors.textSecondary, fontSize: fontSize.sm, lineHeight: 20 },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end' },
  modalBtn: { paddingHorizontal: spacing.lg, paddingVertical: 9, borderRadius: radius.md },
  modalBtnGhost: { backgroundColor: colors.bgElevated, borderWidth: 1, borderColor: colors.border },
  modalBtnGhostText: { color: colors.textSecondary, fontSize: fontSize.sm, fontWeight: '600' },
});

export default PasskeyModal;
