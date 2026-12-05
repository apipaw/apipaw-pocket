import React from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { colors, fontSize, spacing } from '../theme';
import AnalyticsCard from '../components/AnalyticsCard';
import SmartAlertCard from '../components/SmartAlertCard';
import ApiKeyPolicyCard from '../components/ApiKeyPolicyCard';
import BuyerLedgerCard from '../components/BuyerLedgerCard';
import PoiConsensusCard from '../components/PoiConsensusCard';
import DaoAndEnterpriseCard from '../components/DaoAndEnterpriseCard';
import MeshAndFederationCard from '../components/MeshAndFederationCard';
import { IconClose } from '../components/Icons';

/**
 * 阶段二十八 P1 · 「开发者面板」抽屉
 * ---------------------------------
 * 阶段二十八之前的买家首页是「一长条卡片流」：余额大卡 + 11 张重卡片。
 * 新形态把首屏让给对话 —— 但这些卡片承载的是**真实功能**
 * （用量分析 / 风控告警 / 密钥四重锁 / 个人账本 / PoI 验真 / 企业与 DAO / Mesh 联邦），
 * 不能凭空消失，于是整体收进这个**按需加载**的抽屉。
 *
 * 入口在侧边栏底部的「⋯」菜单里 —— 低调、不喧哗，但随时可查。
 * 独立成文件 = 独立异步 chunk，首屏不下载。
 */

export interface DeveloperDrawerProps {
  visible: boolean;
  onClose: () => void;
}

const DeveloperDrawer: React.FC<DeveloperDrawerProps> = ({ visible, onClose }) => (
  <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
    <View style={styles.backdrop} id="apx-modal">
      <View style={styles.panel} testID="ws-developer-drawer">
        <View style={styles.header}>
          <Text style={styles.title}>开发者面板</Text>
          <TouchableOpacity
            style={styles.closeBtn}
            onPress={onClose}
            activeOpacity={0.75}
            testID="ws-developer-close"
          >
            <IconClose size={18} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <AnalyticsCard />
          <SmartAlertCard />
          <ApiKeyPolicyCard />
          <BuyerLedgerCard />
          <PoiConsensusCard />
          <DaoAndEnterpriseCard />
          <MeshAndFederationCard />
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
    maxWidth: 560,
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
  scroll: { flex: 1 },
  scrollContent: { gap: spacing.lg, paddingBottom: spacing.xxl },
});

export default DeveloperDrawer;
