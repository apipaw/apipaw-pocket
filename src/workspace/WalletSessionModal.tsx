import React from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import WalletPanel from '../components/WalletPanel';
import { colors, fontSize, radius, spacing } from '../theme';

/**
 * 阶段二十八 P0 · 钱包会话弹窗（**懒加载 chunk**）
 * ---------------------------------------------
 * 为什么单独拆出去：
 *   `WalletPanel` → `wallet/connectWallet` → `wallet/eth` → `ethers/crypto`，
 *   会把 secp256k1 / keccak 一整套密码学实现拖进首屏 bundle。
 *   而绝大多数访客**从不点「连接钱包」** —— 把它按需加载，
 *   entry bundle 直接省下几十 KB gzip。
 *
 * 契约（e2e 依赖）：`wallet-modal-close` / `open-wallet-modal`（在 App 顶栏）。
 */

export interface WalletSessionModalProps {
  visible: boolean;
  onClose: () => void;
  /** 会话建立后回调（刷新余额 / 网络状态）*/
  onConnected?: () => void;
}

const WalletSessionModal: React.FC<WalletSessionModalProps> = ({
  visible,
  onClose,
  onConnected,
}) => (
  <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
    <View style={styles.modalBackdrop} id="apx-modal">
      <View style={styles.modalCard} id="apx-modal-card">
        <Text style={styles.modalTitle}>钱包登录</Text>
        <Text style={styles.modalHint}>
          钱包私钥始终留在你的设备里，APIPaw 只拿到「签名者地址」与一份 2 小时有效的会话令牌。
        </Text>
        <WalletPanel onConnected={onConnected} />
        <View style={styles.modalActions}>
          <TouchableOpacity
            style={[styles.modalBtn, styles.modalBtnGhost]}
            onPress={onClose}
            testID="wallet-modal-close"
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

export default WalletSessionModal;
