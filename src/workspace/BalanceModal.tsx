import React, { useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { colors, fontSize, radius, spacing } from '../theme';
import { usePawStore } from '../store/usePawStore';
import { Surface, StatusDot } from '../components/ui';
import AnalyticsCard from '../components/AnalyticsCard';
import VoucherRedeemCard from '../components/VoucherRedeemCard';
import { claimTrialFaucet, describeFaucetError } from '../api/cloudClient';
import { IconCheck, IconClose } from '../components/Icons';

/**
 * 阶段二十八 P1 · 「余额与充值码」弹窗
 * ------------------------------------
 * 任务书要求：把**原首屏**的这些内容整合进一处，消灭「左右重复展示同一数据」：
 *   · 可用余额；
 *   · `$0.50` 新手体验金领取；
 *   · `paw-topup-...` 充值码兑换；
 *   · 今日已消费；
 *   · 单日消费上限调整。
 *
 * 为什么不是又一张首屏大卡：首屏的第一帧必须只有「干净的聊天画布 + 悬浮输入舱」。
 * 这些数据在**侧边栏底部的账户条**上有一份极简摘要（余额 + 密钥尾号 + 充值按钮），
 * 点「充值」/「余额与充值码」才展开完整面板 —— 同一份数据**只有一个权威来源**。
 */

export interface BalanceModalProps {
  visible: boolean;
  onClose: () => void;
}

const BalanceModal: React.FC<BalanceModalProps> = ({ visible, onClose }) => {
  const apiKey = usePawStore((s) => s.apiKey);
  const balanceUsd = usePawStore((s) => s.balanceUsd);
  const spentTodayUsd = usePawStore((s) => s.spentTodayUsd);
  const dailyLimitUsd = usePawStore((s) => s.dailyLimitUsd);
  const setBalanceUsd = usePawStore((s) => s.setBalanceUsd);

  const [faucetBusy, setFaucetBusy] = useState(false);
  const [faucetMsg, setFaucetMsg] = useState<string | null>(null);
  const [faucetOk, setFaucetOk] = useState(false);

  const maskedKey = apiKey ? `${apiKey.substring(0, 6)}••••${apiKey.slice(-4)}` : '未配置';

  const handleClaimFaucet = async () => {
    if (!apiKey) return;
    setFaucetBusy(true);
    setFaucetMsg(null);
    try {
      const rec = await claimTrialFaucet(apiKey);
      setFaucetOk(true);
      setFaucetMsg(`已到账 $${(rec.amount_usd ?? 0).toFixed(2)}`);
      setBalanceUsd(rec.balance_usd ?? 0);
    } catch (e) {
      setFaucetOk(false);
      setFaucetMsg(describeFaucetError(e));
    } finally {
      setFaucetBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop} id="apx-modal">
        <View style={styles.sheet} testID="ws-balance-modal">
          <View style={styles.header}>
            <Text style={styles.title}>余额与充值码</Text>
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={onClose}
              activeOpacity={0.75}
              testID="ws-balance-close"
            >
              <IconClose size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            <Surface webId="apx-grad-border-balance" style={styles.balanceCard}>
              <View style={styles.balanceHead}>
                <Text style={styles.eyebrow} id="apx-eyebrow-balance">
                  API 账户余额与 Token 额度
                </Text>
                <View style={styles.balanceLive}>
                  <StatusDot variant="live" color={colors.accent} size={6} />
                  <Text style={styles.balanceLiveText}>CONNECTED</Text>
                </View>
              </View>

              <View style={styles.balanceAmountRow}>
                <Text style={styles.balanceValue} id="apx-grad-text-balance">
                  ${balanceUsd.toFixed(2)}
                </Text>
                <Text style={styles.balanceUnit}>USD</Text>
              </View>
              <Text style={styles.balanceCaption}>可用余额 · 可直接抵扣推理结算</Text>

              {/* 阶段八 P1 · 余额 $0 时给「一键领体验金」入口 ——
                  没有余额就发不出真实推理。领取成功后提示要留住，
                  所以条件里带上 faucetOk（否则「到账」提示会跟着余额一起消失）。 */}
              {apiKey && (balanceUsd <= 0 || faucetOk) ? (
                <View style={styles.faucetBox} testID="balance-faucet-box">
                  {faucetOk ? (
                    <View style={styles.faucetOkRow}>
                      <IconCheck size={14} color={colors.accentInk} />
                      <Text style={styles.faucetOkText} testID="balance-faucet-ok">
                        {faucetMsg}
                      </Text>
                    </View>
                  ) : (
                    <TouchableOpacity
                      style={[styles.faucetBtn, faucetBusy && styles.btnDisabled]}
                      onPress={() => void handleClaimFaucet()}
                      disabled={faucetBusy}
                      activeOpacity={0.8}
                      testID="balance-faucet-btn"
                    >
                      <Text style={styles.faucetBtnText}>免费领取 $0.50 新手体验金</Text>
                    </TouchableOpacity>
                  )}
                  {faucetMsg && !faucetOk ? (
                    <Text style={styles.faucetErrText} testID="balance-faucet-error">
                      {faucetMsg}
                    </Text>
                  ) : null}
                </View>
              ) : null}

              {/* 阶段九 P2：兑换充值码（买家自助储值入口）*/}
              <VoucherRedeemCard />

              <View style={styles.balanceMeta}>
                <View style={styles.balanceMetaCell}>
                  <Text style={styles.balanceMetaLabel}>当前密钥</Text>
                  <Text
                    style={styles.balanceMetaValue}
                    id="apx-mono-key apx-balance-meta-value"
                    numberOfLines={1}
                  >
                    {maskedKey}
                  </Text>
                </View>
                <View style={styles.balanceMetaCell}>
                  <Text style={styles.balanceMetaLabel}>今日消费</Text>
                  <Text style={styles.balanceMetaValue} id="apx-balance-meta-value">
                    ${spentTodayUsd.toFixed(4)}
                  </Text>
                </View>
                <View style={styles.balanceMetaCell}>
                  <Text style={styles.balanceMetaLabel}>单日上限</Text>
                  <Text style={styles.balanceMetaValue} id="apx-balance-meta-value">
                    ${dailyLimitUsd.toFixed(0)}
                  </Text>
                </View>
              </View>
            </Surface>

            {/* 单日消费上限调整 + 24h 用量（阶段九 P1）*/}
            <AnalyticsCard />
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
    maxWidth: 560,
    maxHeight: '88%',
    backgroundColor: colors.bg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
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
  scroll: { flexGrow: 0 },
  scrollContent: { gap: spacing.lg, paddingBottom: spacing.md },

  balanceCard: { gap: spacing.md },
  balanceHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  eyebrow: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.2,
    flexShrink: 1,
  },
  balanceLive: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.accentSoft,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: colors.accent,
  },
  balanceLiveText: { color: colors.accentInk, fontSize: fontSize.xs, fontWeight: '800', letterSpacing: 1 },
  balanceAmountRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  balanceValue: { fontSize: fontSize.hero, fontWeight: '800', letterSpacing: -1.5 },
  balanceUnit: { color: colors.textSecondary, fontSize: fontSize.title, fontWeight: '700' },
  balanceCaption: { color: colors.textSecondary, fontSize: fontSize.sm, marginTop: -spacing.sm },

  faucetBox: { marginTop: spacing.sm, gap: 4 },
  faucetBtn: {
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.accent,
    backgroundColor: colors.accentSoft,
  },
  faucetBtnText: { color: colors.accentInk, fontSize: fontSize.xs, fontWeight: '800' },
  faucetOkText: { color: colors.accentInk, fontSize: fontSize.xs, fontWeight: '700' },
  faucetOkRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  faucetErrText: { color: colors.dangerInk, fontSize: fontSize.xs },
  btnDisabled: { opacity: 0.5 },

  balanceMeta: {
    flexDirection: 'row',
    gap: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    flexWrap: 'wrap',
  },
  balanceMetaCell: { flexGrow: 1, flexShrink: 1, flexBasis: '30%', gap: 4, minWidth: 0 },
  balanceMetaLabel: { color: colors.textSecondary, fontSize: fontSize.sm, fontWeight: '700' },
  balanceMetaValue: { color: colors.textPrimary, fontSize: fontSize.title, fontWeight: '800' },
});

export default BalanceModal;
