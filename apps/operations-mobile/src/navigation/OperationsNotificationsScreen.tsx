import { AppText as Text } from '@makanza/mobile-ui';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '../components/AppIcon';
import { formatOrderNumber, type NotificationInboxItem } from '@makanza/mobile-core';
import type { AppColors } from '../theme/colors';
import { vendorRadius } from '../theme/vendor';

export type OperationsNotification = NotificationInboxItem;
type DateGroup = 'today' | 'yesterday' | 'older';

function groupNotifications(items: OperationsNotification[]) {
  const today: OperationsNotification[] = [];
  const yesterday: OperationsNotification[] = [];
  const older: OperationsNotification[] = [];

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;

  for (const item of items) {
    const itemTime = new Date(item.createdAt).getTime();
    if (Number.isNaN(itemTime)) {
      older.push(item);
    } else if (itemTime >= startOfToday) {
      today.push(item);
    } else if (itemTime >= startOfYesterday) {
      yesterday.push(item);
    } else {
      older.push(item);
    }
  }

  return { today, yesterday, older };
}

function formatNotificationTime(value: string, group: DateGroup): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  if (group === 'today') {
    return date.toLocaleTimeString('en-NG', { hour: 'numeric', minute: '2-digit', hour12: true });
  }
  if (group === 'yesterday') {
    return date.toLocaleTimeString('en-NG', { hour: 'numeric', minute: '2-digit', hour12: true });
  }
  return date.toLocaleString('en-NG', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

function NotificationCard({
  item,
  group,
  colors: c,
  onPress,
}: {
  item: OperationsNotification;
  group: DateGroup;
  colors: AppColors;
  onPress: () => void;
}) {
  const isUnread = !item.readAt;
  const orderRef = item.orderId ? formatOrderNumber(item.displayNumber, item.orderId) : null;
  const timeText = formatNotificationTime(item.createdAt, group);
  const s = cardStyles(c);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${isUnread ? 'Unread: ' : ''}${item.title}. ${item.body}`}
      onPress={onPress}
      style={({ pressed }) => [
        s.card,
        isUnread && s.unread,
        pressed && s.pressed,
      ]}
    >
      <View style={[s.unreadDot, !isUnread && s.readDot]} />
      <View style={s.copy}>
        <View style={s.topRow}>
          <Text style={s.title}>{item.title}</Text>
          <Text style={s.time}>{timeText}</Text>
        </View>
        <Text style={s.body}>{item.body}</Text>
        {orderRef ? (
          <Text style={s.orderRef}>{orderRef}</Text>
        ) : null}
      </View>
    </Pressable>
  );
}

export default function OperationsNotificationsScreen({
  items,
  unreadCount,
  loading,
  error,
  colors: c,
  onBack,
  onRefresh,
  onReadAll,
  onOpen,
}: {
  items: OperationsNotification[];
  unreadCount: number;
  loading: boolean;
  error: string;
  colors: AppColors;
  onBack: () => void;
  onRefresh: () => void;
  onReadAll: () => void;
  onOpen: (item: OperationsNotification) => void;
}) {
  const s = screenStyles(c);

  const { today, yesterday, older } = useMemo(() => groupNotifications(items), [items]);

  const sections = useMemo(() => [
    { key: 'today' as const, title: 'Today', items: today },
    { key: 'yesterday' as const, title: 'Yesterday', items: yesterday },
    { key: 'older' as const, title: 'Older', items: older },
  ].filter(section => section.items.length > 0), [today, yesterday, older]);

  return (
    <View style={s.screen}>
      <View style={s.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={s.headerButton}>
          <Ionicons name="chevron-back" size={21} color={c.ink} />
        </Pressable>
        <View style={s.headerTitleWrap}>
          <Text style={s.title}>Notifications</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Refresh notifications" onPress={onRefresh} style={s.headerButton}>
          <Ionicons name="refresh-outline" size={20} color={c.green} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        {unreadCount > 0 && (
          <Pressable accessibilityRole="button" accessibilityLabel="Mark all notifications as read" onPress={onReadAll} style={s.markAllAction}>
            <Ionicons name="checkmark-done-outline" size={16} color={c.green} />
            <Text style={[s.markAllActionText, { color: c.green }]}>Mark all read</Text>
          </Pressable>
        )}

        {loading && !items.length ? (
          <View style={s.stateBox}>
            <ActivityIndicator color={c.green} />
            <Text style={s.stateBody}>Loading notifications…</Text>
          </View>
        ) : error && !items.length ? (
          <View style={s.stateBox}>
            <Text style={s.stateTitle}>Couldn’t load notifications</Text>
            <Text style={s.stateBody}>{error}</Text>
            <Pressable accessibilityRole="button" onPress={onRefresh} style={s.retryButton}>
              <Text style={s.retryButtonText}>Try again</Text>
            </Pressable>
          </View>
        ) : !items.length ? (
          <View style={s.stateBox}>
            <Text style={s.stateTitle}>You’re all caught up</Text>
            <Text style={s.stateBody}>New updates will appear here.</Text>
          </View>
        ) : (
          sections.map(section => (
            <View key={section.key} style={s.sectionBlock}>
              <View style={s.sectionHeader}>
                <Text style={s.sectionTitle}>{section.title}</Text>
              </View>

              <View style={s.sectionCards}>
                {section.items.map(item => (
                  <NotificationCard
                    key={item.id}
                    item={item}
                    group={section.key}
                    colors={c}
                    onPress={() => onOpen(item)}
                  />
                ))}
              </View>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const cardStyles = (c: AppColors) => StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: c.line,
  },
  unread: { backgroundColor: c.isDark ? c.cream : c.mint },
  unreadDot: { width: 7, height: 7, marginTop: 5, borderRadius: 4, backgroundColor: c.green },
  readDot: { backgroundColor: 'transparent' },
  copy: { flex: 1, minWidth: 0 },
  topRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  title: { flex: 1, fontSize: 14, fontWeight: '800', lineHeight: 19, color: c.ink },
  time: { fontSize: 10, color: c.muted },
  body: { fontSize: 12, lineHeight: 17, color: c.muted, marginTop: 4 },
  orderRef: { fontSize: 10, fontWeight: '700', color: c.green, marginTop: 6 },
  pressed: { opacity: 0.7 },
});

const screenStyles = (c: AppColors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.paper },
  header: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: c.line,
  },
  headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitleWrap: { flex: 1, minWidth: 0 },
  title: { fontSize: 20, fontWeight: '800', color: c.ink },
  content: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 24 },
  markAllAction: {
    alignSelf: 'flex-end',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  markAllActionText: { fontSize: 12, fontWeight: '700' },
  sectionBlock: { marginBottom: 16 },
  sectionHeader: { marginBottom: 4, paddingVertical: 8 },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: c.muted },
  sectionCards: { width: '100%' },
  stateBox: { alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 32 },
  stateTitle: { fontSize: 15, fontWeight: '800', color: c.ink, textAlign: 'center' },
  stateBody: { fontSize: 12, lineHeight: 18, color: c.muted, textAlign: 'center', maxWidth: 280 },
  retryButton: { marginTop: 8, paddingHorizontal: 16, paddingVertical: 10, borderRadius: vendorRadius.sm, backgroundColor: c.green },
  retryButtonText: { fontSize: 12, fontWeight: '800', color: c.isDark ? '#0a120e' : '#ffffff' },
});
