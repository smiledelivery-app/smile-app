import { AppText as Text } from '@makanza/mobile-ui';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Session } from '@makanza/mobile-core';
import { Ionicons } from '../components/AppIcon';
import type { AppColors } from '../theme/colors';
import { customerPalette, customerSpace } from '../theme/customer';

type Props = {
  session: Session;
  colors: AppColors;
  guest: boolean;
  onBack: () => void;
  onEdit: () => void;
  onPassword: () => void;
  onPrivacy: () => void;
  onDeleteAccount: () => void;
  onSignOut: () => void;
  onSignIn: () => void;
};

export default function AccountScreen({
  session,
  colors,
  guest,
  onBack,
  onEdit,
  onPassword,
  onPrivacy,
  onDeleteAccount,
  onSignOut,
  onSignIn,
}: Props) {
  const p = customerPalette(colors);
  const s = styles(p);

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: p.primary }}>
      <View style={s.screen}>
        <PageHeader title="Account" onBack={onBack} p={p} />
        <ScrollView contentContainerStyle={s.page} showsVerticalScrollIndicator={false}>
          <View style={s.identityGroup}>
            <InfoRow icon="person-outline" value={session.user.name} p={p} />
            <InfoRow icon="id-card-outline" value={`Customer ID · ${session.user.publicId ?? 'Loading readable ID…'}`} p={p} />
            <InfoRow icon="mail-outline" value={session.user.email || 'No email added'} p={p} last />
          </View>

          <View style={s.actionGroup}>
            <ActionRow
              icon="lock-closed-outline"
              title="Change password"
              onPress={onPassword}
              p={p}
            />
            <ActionRow
              icon="phone-portrait-outline"
              title="Change phone number"
              onPress={onEdit}
              p={p}
            />
            <ActionRow
              icon="megaphone-outline"
              title="Manage privacy"
              onPress={onPrivacy}
              p={p}
            />
            <ActionRow
              icon="trash-outline"
              title="Delete my account and data"
              onPress={onDeleteAccount}
              p={p}
            />
            {guest ? (
              <Pressable accessibilityRole="button" onPress={onSignIn} style={({ pressed }) => [s.actionRow, s.lastRow, pressed && s.pressed]}>
                <View style={s.actionIcon}><Ionicons name="log-in-outline" size={24} color={p.ink} /></View>
                <Text style={s.actionTitle}>Log in</Text>
              </Pressable>
            ) : (
              <Pressable accessibilityRole="button" onPress={onSignOut} style={({ pressed }) => [s.actionRow, s.lastRow, pressed && s.pressed]}>
                <Ionicons name="log-out-outline" size={19} color={p.ink} />
                <Text style={s.actionTitle}>Log out</Text>
              </Pressable>
            )}
          </View>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

function PageHeader({ title, onBack, p }: { title: string; onBack: () => void; p: ReturnType<typeof customerPalette> }) {
  const s = styles(p);
  return (
    <View style={s.header}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Back from ${title}`} onPress={onBack} style={({ pressed }) => [s.backButton, pressed && s.pressed]}>
        <Ionicons name="arrow-back" size={24} color={p.ink} />
      </Pressable>
      <Text style={s.headerTitle}>{title}</Text>
    </View>
  );
}

function InfoRow({
  icon,
  value,
  p,
  last = false,
}: {
  icon: string;
  value: string;
  p: ReturnType<typeof customerPalette>;
  last?: boolean;
}) {
  const s = styles(p);
  return (
    <View style={[s.infoRow, !last && s.divider]}>
      <View style={s.infoIcon}>
        <Ionicons name={icon} size={19} color={p.ink} />
      </View>
      <Text numberOfLines={1} style={s.infoValue}>{value}</Text>
    </View>
  );
}

function ActionRow({
  icon,
  title,
  onPress,
  p,
  last = false,
}: {
  icon: string;
  title: string;
  onPress: () => void;
  p: ReturnType<typeof customerPalette>;
  last?: boolean;
}) {
  const s = styles(p);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={`Opens ${title.toLowerCase()}`}
      onPress={onPress}
      style={({ pressed }) => [s.actionRow, !last && s.divider, last && s.lastRow, pressed && s.pressed]}
    >
      <View style={s.actionIcon}>
        <Ionicons name={icon} size={24} color={p.ink} />
      </View>
      <Text style={s.actionTitle}>{title}</Text>
      <Ionicons name="chevron-forward" size={19} color={p.muted} />
    </Pressable>
  );
}

const styles = (p: ReturnType<typeof customerPalette>) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: p.canvas },
    header: { height: 58, flexDirection: 'row', alignItems: 'center', gap: 18, paddingHorizontal: customerSpace.lg },
    backButton: { width: 32, height: 42, alignItems: 'center', justifyContent: 'center' },
    headerTitle: { fontSize: 16, fontWeight: '700', color: p.ink },
    page: { paddingBottom: customerSpace.xxl },
    identityGroup: { paddingHorizontal: customerSpace.lg },
    infoRow: { minHeight: 88, flexDirection: 'row', alignItems: 'center', gap: 18 },
    infoIcon: { width: 32, alignItems: 'center', justifyContent: 'center' },
    infoValue: { flex: 1, fontSize: 16, fontWeight: '500', color: p.ink },
    actionGroup: { marginTop: 2 },
    actionRow: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 18, paddingHorizontal: customerSpace.lg },
    actionIcon: { width: 32, alignItems: 'center', justifyContent: 'center' },
    actionTitle: { flex: 1, fontSize: 15, fontWeight: '500', color: p.ink },
    divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: p.border },
    lastRow: { borderBottomWidth: 0 },
    pressed: { opacity: 0.72 },
  });
