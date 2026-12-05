import React, { useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import {
  claimTrialFaucet,
  describeCloudError,
  describeFaucetError,
  issueApiKey,
  IssuedApiKey,
} from '../api/cloudClient';
import { usePawStore } from '../store/usePawStore';
import { colors, fontSize, monoFont, radius, spacing } from '../theme';
import { IconCheck } from './Icons';

/**
 * 买家签发台（阶段四 P2）
 *
 * 挂在「设置 API Key」弹窗内 —— 没有密钥的人不必去别处找入口。
 *
 * 三条硬约束必须在界面上说清楚（不是可选文案，是**契约**）:
 *   1. 明文 Key **只显示这一次** —— 服务端只存 sha256 哈希，关闭后无法再查看；
 *   2. 新账户余额恒为 **$0** —— 想发起推理必须先充值（充值走后端充值接口，
 *      公开页**不提供**充值按钮，见 P2 决策）；
 *   3. 限流 5 把/小时 —— 超限返回 429，要给出明确的下一步动作。
 *
 * 因此结果区必须**先勾选「我已保存」才能保存并使用** —— 避免用户误关弹窗丢密钥。
 *
 * 阶段二十七 P27.1 · **钱包会话绑 Key**：
 *   已连钱包时，签发请求自动带上钱包会话（由 ``cloudClient`` 的
 *   ``JWT_ONLY_PATHS`` 注入）⇒ 后端为**当前钱包账户**补发一把专属 Key
 *   （不新建账号、不改余额），并回吐 ``binding_mode='wallet'``。
 *   钱包账户已经「有身份」，明文丢了随时能再签 ⇒ 这一路**自动落盘**，
 *   用户签完立刻就能兑换充值码 / 发起推理。
 *   未连钱包时**完全保持原样**（匿名访客 + 显式「我已保存」确认）。
 */

type Props = {
  /** 用户确认保存后回调（父组件负责写入 localStorage 并关闭弹窗） */
  onAdopt: (apiKey: string) => void;
  /** 体验金到账后回调（父组件刷新余额显示） */
  onFaucet?: (balanceUsd: number) => void;
  /**
   * 钱包绑 Key 场景的**自动落盘**回调（阶段二十七 P27.1）。
   *
   * 与 ``onAdopt`` 的区别：**不关弹窗**（明文还要让人看到 / 复制），
   * 只负责写入 localStorage、更新输入框与余额卡片。
   */
  onAutoSave?: (apiKey: string) => void;
};

/** 从错误响应里取后端的中文 detail（后端已经把「待审核 / 已过期」说清楚了） */
const readBackendDetail = (e: unknown): string => {
  const err = e as { response?: { data?: { detail?: unknown } } };
  const detail = err?.response?.data?.detail;
  return typeof detail === 'string' ? detail : '';
};

export default function KeyIssuePanel({ onAdopt, onFaucet, onAutoSave }: Props) {
  // 阶段二十七 P27.1：钱包会话存在与否决定这一跳是「钱包绑 Key」还是「匿名访客」
  const sessionToken = usePawStore((s) => s.sessionToken);
  const sessionHandle = usePawStore((s) => s.sessionHandle);
  const walletBound = !!sessionToken;

  const [issuing, setIssuing] = useState(false);
  const [result, setResult] = useState<IssuedApiKey | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  // 阶段二十七 P27.1：钱包绑 Key 成功后已自动落盘
  const [autoSaved, setAutoSaved] = useState(false);
  // 阶段八 P1：新手体验金（终身一次）
  const [faucetBusy, setFaucetBusy] = useState(false);
  const [faucetMsg, setFaucetMsg] = useState<string | null>(null);
  const [faucetOk, setFaucetOk] = useState(false);

  const handleIssue = async () => {
    setIssuing(true);
    setError(null);
    setResult(null);
    setCopied(false);
    setConfirmed(false);
    setAutoSaved(false);
    try {
      const rec = await issueApiKey();
      setResult(rec);
      // 阶段二十七 P27.1：归属钱包账户的 Key **自动落盘**（明文丢了能重签，
      // 而匿名访客号丢了就只能重签一个新号 —— 两者风险不同，所以口径不同）。
      if (rec.binding_mode === 'wallet' && rec.api_key) {
        onAutoSave?.(rec.api_key);
        setAutoSaved(true);
      }
    } catch (e) {
      const status = (e as { response?: { status?: number } })?.response?.status;
      const detail = readBackendDetail(e);
      if (status === 429) {
        // 「单账户活跃 Key 上限」也走 429 —— 那条提示必须原样透出（含上限说明）
        setError(
          detail.includes('上限')
            ? detail
            : '签发过于频繁（每个 IP 每小时最多 5 次），请稍后再试。',
        );
      } else if (status === 401) {
        // 会话过期 / 已登出 —— 展示后端原话，**不动**本地已有的有效密钥配置
        setError(detail || '钱包会话已失效，请重新连接钱包并签名后再试');
      } else if (status === 403) {
        // 账户待审核 / 被停用
        setError(detail || '当前账户暂不可签发 API Key');
      } else {
        setError(describeCloudError(e));
      }
    } finally {
      setIssuing(false);
    }
  };

  const handleCopy = async () => {
    if (!result) return;
    try {
      await Clipboard.setStringAsync(result.api_key);
      setCopied(true);
    } catch {
      // 剪贴板不可用（非安全上下文 / 权限被拒）—— 明文仍在界面上, 手动选中即可
      setCopied(false);
    }
  };

  /**
   * 领取新手体验金 $0.50（阶段八 P1）。
   *
   * 走到这一步的用户手里只有一把 $0 余额的 Key —— 没有一分钱可花，
   * 于是「真流式推理」根本跑不起来。这个按钮把最后一块拼图补上：
   * **点一下 → 到账 $0.50 → 立刻能跑一次真推理**。
   */
  const handleFaucet = async () => {
    if (!result) return;
    setFaucetBusy(true);
    setFaucetMsg(null);
    try {
      const rec = await claimTrialFaucet(result.api_key);
      setFaucetOk(true);
      setFaucetMsg(`已到账 $${(rec.amount_usd ?? 0).toFixed(2)} —— 现在就能发起真实推理了`);
      onFaucet?.(rec.balance_usd ?? 0);
    } catch (e) {
      setFaucetOk(false);
      setFaucetMsg(describeFaucetError(e));
    } finally {
      setFaucetBusy(false);
    }
  };

  return (
    <View style={styles.wrap} testID="key-issue-panel">
      <View style={styles.headRow}>
        <Text style={styles.headTitle}>自助签发</Text>
        {walletBound ? (
          <Text style={styles.headTag} testID="issue-key-head-wallet">
            已连钱包 · 绑定当前账户
          </Text>
        ) : (
          <Text style={styles.headTag}>30 秒 · 无需邮箱</Text>
        )}
      </View>

      {/* 阶段二十七 P27.1：绑定状态必须说清楚 —— 钱包已连 ⇒ 签的是「当前账户的专属
          Key」（不新建匿名号、不动余额）；未连 ⇒ 沿用匿名访客体验。 */}
      {walletBound && (
        <View style={styles.bindBox} testID="issue-key-wallet-binding">
          <View style={styles.bindDot} />
          <Text style={styles.bindText}>
            已连钱包，将为当前账户{' '}
            <Text style={styles.bindHandle}>{sessionHandle || '未知账户'}</Text>{' '}
            签发专属 API Key（不新建账号、不改余额）
          </Text>
        </View>
      )}

      {!result && (
        <>
          <Text style={styles.desc}>
            {walletBound
              ? '点一下即刻为当前钱包账户签发一把专属 API Key。'
              : '没有现成密钥？点一下即刻签发一把专属 API Key。'}
          </Text>
          <TouchableOpacity
            style={[styles.btn, styles.btnPrimary]}
            onPress={handleIssue}
            disabled={issuing}
            activeOpacity={0.8}
            testID="issue-key-btn"
          >
            {issuing ? (
              <ActivityIndicator size="small" color="#052E21" />
            ) : (
              <Text style={styles.btnPrimaryText}>
                {walletBound ? '为当前账户签发专属 Key' : '签发新 Key'}
              </Text>
            )}
          </TouchableOpacity>
        </>
      )}

      {error !== null && (
        <View style={styles.errorBox} testID="issue-key-error">
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      {result !== null && (
        <View style={styles.resultBox} testID="issue-key-result">
          <View style={styles.warnRow}>
            <Text style={styles.warnDot}>▲</Text>
            <Text style={styles.warnText} testID="issue-key-once-warning">
              明文密钥只显示这一次，关闭后无法再次查看
            </Text>
          </View>

          <View style={styles.keyBox}>
            <Text style={styles.keyText} testID="issue-key-plaintext" selectable>
              {result.api_key}
            </Text>
          </View>

          {/* 阶段二十七 P27.1：钱包绑 Key 这一路**自动落盘**（钱包账户有身份，
              明文丢了随时能再签）⇒ 明确告诉用户「已经替你存好了」，
              免得他又以为必须手动保存。 */}
          {autoSaved && (
            <View style={styles.autoSaveBox} testID="issue-key-autosaved">
              <IconCheck size={14} color={colors.accentInk} />
              <Text style={styles.autoSaveText}>
                已自动写入本地并设为当前密钥，余额与账户状态已刷新
              </Text>
            </View>
          )}

          <View style={styles.metaRow}>
            <Text style={styles.metaText} testID="issue-key-meta">
              账户 {result.account_handle} · 前缀 {result.key_prefix} · 后四位 {result.key_last4}
            </Text>
          </View>
          <Text style={styles.balanceNote} testID="issue-key-balance-note">
            初始余额 ${result.balance_usd.toFixed(2)} —— 领完新手体验金或充值后即可发起真实推理
          </Text>

          {/* 阶段八 P1 · 新手体验金水龙头 —— 签发成功弹窗内的领取入口 */}
          {faucetOk ? (
            <View style={styles.faucetOkRow}>
              <IconCheck size={14} color={colors.accentInk} />
              <Text style={styles.faucetOk} testID="issue-key-faucet-ok">
                {faucetMsg}
              </Text>
            </View>
          ) : (
            <TouchableOpacity
              style={[styles.btn, styles.btnGhost, styles.faucetBtn]}
              onPress={handleFaucet}
              disabled={faucetBusy}
              activeOpacity={0.8}
              testID="issue-key-faucet-btn"
            >
              {faucetBusy ? (
                <ActivityIndicator size="small" color={colors.textSecondary} />
              ) : (
                <Text style={styles.btnGhostText}>免费领取 $0.50 新手体验金</Text>
              )}
            </TouchableOpacity>
          )}
          {faucetMsg && !faucetOk ? (
            <Text style={styles.faucetErr} testID="issue-key-faucet-error">
              {faucetMsg}
            </Text>
          ) : null}

          <View style={styles.actionRow}>
            <TouchableOpacity
              style={[styles.btn, styles.btnGhost, styles.actionBtn]}
              onPress={handleCopy}
              activeOpacity={0.8}
              testID="issue-key-copy"
            >
              <Text style={styles.btnGhostText}>{copied ? '已复制' : '复制密钥'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.btn, styles.btnGhost, styles.actionBtn]}
              onPress={handleIssue}
              disabled={issuing}
              activeOpacity={0.8}
              testID="issue-key-again"
            >
              <Text style={styles.btnGhostText}>重新签发</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={styles.confirmRow}
            onPress={() => setConfirmed((v) => !v)}
            activeOpacity={0.8}
            testID="issue-key-confirm"
          >
            <View style={[styles.checkbox, confirmed && styles.checkboxOn]}>
              {confirmed ? <IconCheck size={14} color={colors.accentInk} /> : null}
            </View>
            <Text style={styles.confirmText}>我已保存以上密钥</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.btn, styles.btnPrimary, !confirmed && !autoSaved && styles.btnDisabled]}
            onPress={() => onAdopt(result.api_key)}
            disabled={!confirmed && !autoSaved}
            activeOpacity={0.8}
            testID="issue-key-save"
          >
            <Text style={styles.btnPrimaryText}>保存并使用此密钥</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: colors.cardAlt,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headTitle: { color: colors.textPrimary, fontSize: fontSize.md, fontWeight: '800' },
  headTag: {
    color: colors.accent,
    fontSize: fontSize.xs,
    fontWeight: '700',
    backgroundColor: colors.accentSoft,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  desc: { color: colors.textSecondary, fontSize: fontSize.sm, lineHeight: 20 },

  bindBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: colors.accentSoft,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.accent,
    padding: spacing.sm,
  },
  bindDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent },
  bindText: { color: colors.textPrimary, fontSize: fontSize.xs, lineHeight: 18, flex: 1 },
  bindHandle: { color: colors.accent, fontFamily: monoFont, fontWeight: '800' },

  autoSaveBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.accentSoft,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.accent,
    padding: spacing.sm,
  },
  autoSaveText: { color: colors.accent, fontSize: fontSize.xs, fontWeight: '700', lineHeight: 18 },

  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: 9,
    borderRadius: radius.md,
  },
  btnPrimary: { backgroundColor: colors.accent },
  btnPrimaryText: { color: '#052E21', fontSize: fontSize.sm, fontWeight: '800' },
  btnGhost: { backgroundColor: colors.bgElevated, borderWidth: 1, borderColor: colors.border },
  btnGhostText: { color: colors.textSecondary, fontSize: fontSize.sm, fontWeight: '600' },
  btnDisabled: { opacity: 0.4 },

  errorBox: {
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.danger,
    padding: spacing.sm,
  },
  errorText: { color: colors.danger, fontSize: fontSize.sm, lineHeight: 18 },

  resultBox: { gap: spacing.sm },
  warnRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  warnDot: { color: colors.warn, fontSize: fontSize.xs },
  warnText: { color: colors.warn, fontSize: fontSize.xs, fontWeight: '700', flex: 1 },

  keyBox: {
    backgroundColor: colors.bgElevated,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.accent,
    padding: spacing.sm,
  },
  keyText: {
    color: colors.accent,
    fontSize: fontSize.xs,
    fontFamily: monoFont,
    lineHeight: 18,
  },

  metaRow: { flexDirection: 'row', alignItems: 'center' },
  metaText: { color: colors.textMuted, fontSize: fontSize.xs, fontFamily: monoFont, flex: 1 },
  balanceNote: { color: colors.warn, fontSize: fontSize.xs, fontWeight: '700' },

  faucetBtn: { width: '100%' },
  faucetOk: { color: colors.accentInk, fontSize: fontSize.xs, fontWeight: '700' },
  faucetOkRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  faucetErr: { color: colors.danger, fontSize: fontSize.xs },

  actionRow: { flexDirection: 'row', gap: spacing.sm },
  actionBtn: { flex: 1 },

  confirmRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 2 },
  checkbox: {
    width: 16,
    height: 16,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  checkboxMark: { color: '#052E21', fontSize: 11, fontWeight: '900' },
  confirmText: { color: colors.textBody, fontSize: fontSize.sm },
});
