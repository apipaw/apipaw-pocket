import React, { useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { CLOUD_BASE_URL } from '../api/cloudClient';
import { usePawStore } from '../store/usePawStore';
import KeyIssuePanel from '../components/KeyIssuePanel';
import { colors, fontSize, monoFont, radius, spacing } from '../theme';
import { IconCheck, IconClose, IconCopy } from '../components/Icons';

/**
 * 阶段二十八 P1 · 侧边栏第 ② 项：「API 密钥与接入」
 * --------------------------------------------------
 * 内容 = 阶段二十七 P27.1 的**完整签发台**（钱包感知 / 401·403 原样透传 /
 * 绝不覆盖既有配置），外加**三段一键复制的接入代码**（OpenAI / Cursor / Python）。
 *
 * 纪律：
 *   · 签发台原样嵌进来 —— `issue-key-*` / `key-issue-panel` 等 testID 一个不少；
 *   · 手动输入框仍是兜底（`api-key-input` / `api-key-clear` / `api-key-save`）；
 *   · 接入代码里的 Key 用**当前密钥**（没有就写占位符），复制即可用。
 */

export interface ApiKeyModalProps {
  visible: boolean;
  onClose: () => void;
  /** 签发成功并被用户确认保存后回调（写盘 + 关闭）*/
  onAdopt: (apiKey: string) => void;
  /** 体验金到账后回调 */
  onFaucet?: (balanceUsd: number) => void;
  /** 钱包绑 Key 的自动落盘回调（不关弹窗）*/
  onAutoSave?: (apiKey: string) => void;
}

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

const ApiKeyModal: React.FC<ApiKeyModalProps> = ({
  visible,
  onClose,
  onAdopt,
  onFaucet,
  onAutoSave,
}) => {
  const apiKey = usePawStore((s) => s.apiKey);
  const setApiKey = usePawStore((s) => s.setApiKey);
  const [keyInput, setKeyInput] = useState(apiKey);
  const [copiedTag, setCopiedTag] = useState<string | null>(null);

  const effectiveKey = apiKey || 'paw-sk-你的密钥';

  const snippets: Array<{ key: string; label: string; code: string }> = [
    {
      key: 'openai',
      label: 'OpenAI 兼容',
      code: `from openai import OpenAI

client = OpenAI(
    base_url="${CLOUD_BASE_URL}/v1",
    api_key="${effectiveKey}",
)
print(client.chat.completions.create(
    model="apipaw-auto",
    messages=[{"role": "user", "content": "你好"}],
).choices[0].message.content)`,
    },
    {
      key: 'cursor',
      label: 'Cursor',
      code: `# Cursor → Settings → Models → OpenAI API Key
# Base URL : ${CLOUD_BASE_URL}/v1
# API Key  : ${effectiveKey}
# Model    : apipaw-auto`,
    },
    {
      key: 'python',
      label: 'Python cURL',
      code: `curl -N ${CLOUD_BASE_URL}/v1/chat/completions \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${effectiveKey}" \\
  -d '{"model":"apipaw-auto","messages":[{"role":"user","content":"你好"}],"stream":true}'`,
    },
  ];

  const handleCopy = async (key: string, code: string) => {
    const ok = await copyToClipboard(code);
    if (ok) {
      setCopiedTag(key);
      setTimeout(() => setCopiedTag(null), 1600);
    }
  };

  const handleSaveKey = () => {
    const next = keyInput.trim();
    setApiKey(next);
    onClose();
  };

  const handleClearKey = () => {
    setApiKey('');
    setKeyInput('');
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop} id="apx-modal">
        <View style={styles.sheet} testID="ws-apikey-modal">
          <View style={styles.header}>
            <Text style={styles.title}>API 密钥与接入</Text>
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={onClose}
              activeOpacity={0.75}
              testID="ws-apikey-close"
            >
              <IconClose size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            <Text style={styles.hint}>
              密钥保存在本机浏览器 (localStorage)，仅用于向云端网关 {CLOUD_BASE_URL} 发起请求。
              已连钱包时签发的密钥会自动绑定当前钱包账户（不新建账号、不改余额）。
            </Text>

            {/* ---------------- 签发台（阶段二十七 P27.1 完整逻辑）---------------- */}
            <KeyIssuePanel onAdopt={onAdopt} onFaucet={onFaucet} onAutoSave={onAutoSave} />

            {/* ---------------- 手动输入（兜底）---------------- */}
            <TextInput
              style={styles.input}
              value={keyInput}
              onChangeText={setKeyInput}
              placeholder="paw_xxx / paw-sk-xxx"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              testID="api-key-input"
            />
            <View style={styles.actions}>
              <TouchableOpacity
                style={[styles.btn, styles.btnGhost]}
                onPress={handleClearKey}
                testID="api-key-clear"
              >
                <Text style={styles.btnGhostText}>清除</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btn, styles.btnGhost]}
                onPress={onClose}
              >
                <Text style={styles.btnGhostText}>取消</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btn, styles.btnPrimary]}
                onPress={handleSaveKey}
                testID="api-key-save"
              >
                <Text style={styles.btnPrimaryText}>保存</Text>
              </TouchableOpacity>
            </View>

            {/* ---------------- 一键接入代码 ---------------- */}
            <Text style={styles.sectionTitle}>快速接入（OpenAI 兼容协议）</Text>
            {snippets.map((s) => (
              <View key={s.key} style={styles.snippet}>
                <View style={styles.snippetHead}>
                  <Text style={styles.snippetLabel}>{s.label}</Text>
                  <TouchableOpacity
                    style={styles.snippetCopy}
                    onPress={() => void handleCopy(s.key, s.code)}
                    activeOpacity={0.75}
                    testID={`ws-access-copy-${s.key}`}
                  >
                    {copiedTag === s.key ? (
                      <IconCheck size={14} color={colors.accentInk} />
                    ) : (
                      <IconCopy size={14} color={colors.textSecondary} />
                    )}
                    <Text style={styles.snippetCopyText}>
                      {copiedTag === s.key ? '已复制' : '复制'}
                    </Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.snippetCode} numberOfLines={6}>
                  {s.code}
                </Text>
              </View>
            ))}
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
  scrollContent: { gap: spacing.md, paddingBottom: spacing.md },
  hint: { color: colors.textSecondary, fontSize: fontSize.sm, lineHeight: 20 },
  sectionTitle: {
    color: colors.textSecondary,
    fontSize: fontSize.sm,
    fontWeight: '800',
    letterSpacing: 1,
    marginTop: spacing.sm,
  },
  input: {
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    color: colors.textPrimary,
    fontSize: fontSize.md,
    fontFamily: monoFont,
  },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  btn: { paddingHorizontal: spacing.lg, paddingVertical: 9, borderRadius: radius.md },
  btnGhost: { backgroundColor: colors.bgElevated, borderWidth: 1, borderColor: colors.border },
  btnGhostText: { color: colors.textSecondary, fontSize: fontSize.sm, fontWeight: '600' },
  btnPrimary: { backgroundColor: colors.accent },
  btnPrimaryText: { color: colors.onAccent, fontSize: fontSize.sm, fontWeight: '800' },
  snippet: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.codeBg,
    padding: spacing.md,
    gap: 6,
  },
  snippetHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  snippetLabel: { color: colors.textPrimary, fontSize: fontSize.sm, fontWeight: '800' },
  snippetCopy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
  },
  snippetCopyText: { color: colors.textSecondary, fontSize: fontSize.xs, fontWeight: '700' },
  snippetCode: {
    color: colors.textSecondary,
    fontSize: fontSize.xs,
    lineHeight: 17,
    fontFamily: monoFont,
  },
});

export default ApiKeyModal;
