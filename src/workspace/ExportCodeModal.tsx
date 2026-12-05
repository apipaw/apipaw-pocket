import React, { useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { colors, fontSize, radius, spacing } from '../theme';
import { IconCheck, IconClose, IconCopy } from '../components/Icons';

/**
 * 阶段二十八 P0 · 「导出 OpenAI API 代码」弹窗（**懒加载独立 chunk**）
 * ---------------------------------------------------------------
 * 为什么单独拆一个文件：
 *   这个弹窗**首屏永远用不到**（只有用户主动点「导出代码」才出现），
 *   而它要携带 4 段模板字符串 + 复制逻辑。
 *   独立成文件 + `React.lazy` ⇒ Metro 会把它切成一个**异步 chunk**，
 *   首屏 entry bundle 不再为它买单。
 *
 * 契约：`playground-export-open/-close/-code/-copy/-copy-state/-tab-*`
 *      全部保留（阶段五以来 e2e 一直依赖）。
 */

export type ExporterTab = 'curl' | 'python' | 'javascript' | 'client';

export type ExportSnippets = Record<ExporterTab, string>;

export interface ExportCodeModalProps {
  visible: boolean;
  onClose: () => void;
  snippets: ExportSnippets;
}

const TABS: Array<{ key: ExporterTab; label: string }> = [
  { key: 'curl', label: 'cURL' },
  { key: 'python', label: 'Python' },
  { key: 'javascript', label: 'JavaScript' },
  { key: 'client', label: '客户端接入' },
];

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

const ExportCodeModal: React.FC<ExportCodeModalProps> = ({ visible, onClose, snippets }) => {
  const [tab, setTab] = useState<ExporterTab>('curl');
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const ok = await copyToClipboard(snippets[tab]);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop} id="apx-modal">
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>一键代码导出器</Text>
            <TouchableOpacity onPress={onClose} testID="playground-export-close">
              <IconClose size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <View style={styles.tabRow}>
            {TABS.map((t) => (
              <TouchableOpacity
                key={t.key}
                style={[styles.tab, tab === t.key && styles.tabActive]}
                onPress={() => {
                  setTab(t.key);
                  // 切 tab 时清掉「已复制」提示 —— 否则会把上一段代码的复制反馈
                  // 错认成当前这段。
                  setCopied(false);
                }}
                testID={`playground-export-tab-${t.key}`}
              >
                <Text style={[styles.tabText, tab === t.key && styles.tabTextActive]}>
                  {t.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <ScrollView style={styles.codeScroll} contentContainerStyle={styles.codeContent}>
            <Text style={styles.codeText} testID="playground-export-code">
              {snippets[tab]}
            </Text>
          </ScrollView>

          <TouchableOpacity style={styles.copyBtn} onPress={handleCopy} testID="playground-export-copy">
            {copied ? (
              <IconCheck size={16} color={colors.onAccent} />
            ) : (
              <IconCopy size={16} color={colors.onAccent} />
            )}
            <Text style={styles.copyBtnText} testID="playground-export-copy-state">
              {copied ? '已复制到剪贴板' : '一键复制'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(4, 4, 9, 0.82)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  sheet: {
    width: '100%',
    maxWidth: 720,
    maxHeight: '86%',
    backgroundColor: colors.cardSolid,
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
  close: { color: colors.textSecondary, fontSize: fontSize.lg, fontWeight: '700' },
  tabRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  tab: {
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.cardAlt,
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
  },
  tabActive: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  tabText: { color: colors.textSecondary, fontSize: fontSize.sm, fontWeight: '700' },
  tabTextActive: { color: colors.accentInk },
  codeScroll: { flexGrow: 0 },
  codeContent: {
    backgroundColor: colors.codeBg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  codeText: {
    color: colors.textPrimary,
    fontSize: fontSize.xs,
    lineHeight: 18,
    fontFamily: 'monospace',
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: colors.accent,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.lg,
    paddingVertical: 8,
  },
  copyBtnText: { color: colors.onAccent, fontSize: fontSize.sm, fontWeight: '800' },
});

export default ExportCodeModal;
