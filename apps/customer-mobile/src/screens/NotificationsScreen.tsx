import { AppText as Text } from '@makanza/mobile-ui';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Ionicons } from '../components/AppIcon';
import type { NotificationInboxItem } from '@makanza/mobile-core';
import type { AppColors } from '../theme/colors';
import { customerPalette, customerRadius, customerSpace } from '../theme/customer';
import { formatOrderNumber } from '../utils/format';

type Props = {
  items: NotificationInboxItem[];
  unreadCount: number;
  loading: boolean;
  error: string;
  hasAccount: boolean;
  colors: AppColors;
  onRetry: () => void;
  onSignIn: () => void;
  onOpen: (item: NotificationInboxItem) => void;
  onRemove: (item: NotificationInboxItem) => void;
  onReadAll: () => void;
  onBack: () => void;
};

export type NotificationSectionKey = 'today' | 'yesterday' | 'older';

type NotificationTypeStyle = {
  icon: string;
  bgColor: string;
  iconColor: string;
  badgeLabel: string;
};

/**
 * Safely parse a date string into a Date object or null.
 */
export function parseDate(dateStr: string): Date | null {
  const d = new Date(dateStr);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Categorize a notification's creation timestamp into 'today', 'yesterday', or 'older'.
 */
export function getSectionKey(dateStr: string, now: Date = new Date()): NotificationSectionKey {
  const d = parseDate(dateStr);
  if (!d) return 'older';

  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yesterdayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime();
  const itemMidnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

  if (itemMidnight >= todayMidnight) {
    return 'today';
  }
  if (itemMidnight >= yesterdayMidnight) {
    return 'yesterday';
  }
  return 'older';
}

/**
 * Format timestamp display tailored to the section context.
 */
export function formatNotificationTime(
  dateStr: string,
  section: NotificationSectionKey,
  now: Date = new Date()
): string {
  const d = parseDate(dateStr);
  if (!d) return '';

  const timeStr = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });

  if (section === 'today') {
    const diffMs = now.getTime() - d.getTime();
    const diffMinutes = Math.floor(diffMs / 60000);
    if (diffMinutes < 1) return 'Just now';
    if (diffMinutes < 60) return `${diffMinutes}m ago`;
    const diffHours = Math.floor(diffMinutes / 60);
    if (diffHours < 6) return `${diffHours}h ago · ${timeStr}`;
    return timeStr;
  }

  if (section === 'yesterday') {
    return timeStr;
  }

  // older
  const dateFormatted = d.toLocaleDateString('en-NG', { day: 'numeric', month: 'short' });
  return `${dateFormatted} · ${timeStr}`;
}

/**
 * Resolve icon, background tint, accent color, and badge label for a notification type.
 */
function getNotificationTypeStyle(
  type: string,
  p: ReturnType<typeof customerPalette>
): NotificationTypeStyle {
  const upper = (type || '').toUpperCase();

  if (upper.includes('DELIVERED') || upper.includes('SUCCESS')) {
    return {
      icon: 'checkmark-circle-outline',
      bgColor: p.primarySoft,
      iconColor: p.primary,
      badgeLabel: 'Delivered',
    };
  }

  if (
    upper.includes('PICKED_UP') ||
    upper.includes('RIDER_ASSIGNED') ||
    upper.includes('RIDER_OFFER') ||
    upper.includes('ON_THE_WAY') ||
    upper.includes('TRANSIT')
  ) {
    return {
      icon: 'bicycle-outline',
      bgColor: p.primarySoft,
      iconColor: p.primary,
      badgeLabel: 'Delivery',
    };
  }

  if (
    upper.includes('PREPARING') ||
    upper.includes('READY_FOR_PICKUP') ||
    upper.includes('CONFIRMED') ||
    upper.includes('ACCEPTED') ||
    upper.includes('ORDER')
  ) {
    return {
      icon: 'restaurant-outline',
      bgColor: p.accentSoft,
      iconColor: p.accent,
      badgeLabel: 'Order update',
    };
  }

  if (
    upper.includes('CANCELLED') ||
    upper.includes('REJECTED') ||
    upper.includes('FAILED') ||
    upper.includes('EXCEPTION') ||
    upper.includes('ALERT')
  ) {
    return {
      icon: 'alert-circle-outline',
      bgColor: p.accentSoft,
      iconColor: p.danger,
      badgeLabel: 'Attention',
    };
  }

  if (upper.includes('REFUND') || upper.includes('WALLET')) {
    return {
      icon: 'wallet-outline',
      bgColor: p.primarySoft,
      iconColor: p.primary,
      badgeLabel: 'Refund',
    };
  }

  if (upper.includes('PAYMENT')) {
    return {
      icon: 'card-outline',
      bgColor: p.accentSoft,
      iconColor: p.warning,
      badgeLabel: 'Payment',
    };
  }

  return {
    icon: 'notifications-outline',
    bgColor: p.primarySoft,
    iconColor: p.primary,
    badgeLabel: 'Update',
  };
}

function NotificationPreview({
  uri,
  typeConfig,
}: {
  uri?: string | null;
  typeConfig: NotificationTypeStyle;
}) {
  const [failed, setFailed] = useState(false);
  const previewStyle = {
    width: 40,
    height: 40,
    borderRadius: customerRadius.sm + 2,
    marginTop: 2,
  };
  if (uri && !failed) {
    return <Image source={{ uri }} style={previewStyle} onError={() => setFailed(true)} />;
  }
  return (
    <View style={[previewStyle, { backgroundColor: typeConfig.bgColor, alignItems: 'center', justifyContent: 'center' }]}>
      <Ionicons name={typeConfig.icon} size={18} color={typeConfig.iconColor} />
    </View>
  );
}

export default function NotificationsScreen({
  items,
  unreadCount,
  loading,
  error,
  hasAccount,
  colors: c,
  onRetry,
  onSignIn,
  onOpen,
  onRemove,
  onReadAll,
  onBack,
}: Props) {
  const p = customerPalette(c);
  const s = styles(p);
  const [activeView, setActiveView] = useState<'today' | 'history'>('today');

  // Group notifications into Today, Yesterday, and Older sections
  const sections = useMemo(() => {
    const filtered = items;

    // Sort newest first
    const sorted = [...filtered].sort((a, b) => {
      const timeA = new Date(a.createdAt).getTime() || 0;
      const timeB = new Date(b.createdAt).getTime() || 0;
      return timeB - timeA;
    });

    const groups: Record<NotificationSectionKey, NotificationInboxItem[]> = {
      today: [],
      yesterday: [],
      older: [],
    };

    for (const item of sorted) {
      const sectionKey = getSectionKey(item.createdAt);
      groups[sectionKey].push(item);
    }

    const sectionConfigs: Array<{
      key: NotificationSectionKey;
      title: string;
      items: NotificationInboxItem[];
      unreadCount: number;
    }> = [];

    const visibleGroups = activeView === 'today'
      ? [{key:'today' as const,title:'Today',items:groups.today}]
      : [{key:'older' as const,title:'History',items:[...groups.yesterday,...groups.older]}];

    for (const section of visibleGroups) {
      if (!section.items.length) continue;
      sectionConfigs.push({
        key: section.key,
        title: section.title,
        items: section.items,
        unreadCount: section.items.filter(item => !item.readAt).length,
      });
    }

    return sectionConfigs;
  }, [items, activeView]);

  const totalFilteredCount = sections.reduce((sum, sec) => sum + sec.items.length, 0);
  const todayCount = items.filter(item => getSectionKey(item.createdAt) === 'today').length;
  const historyCount = items.length - todayCount;

  return (
    <View style={s.screen}>
      {/* Header with back button, titles, and mark all action */}
      <View style={s.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back from Notifications"
          onPress={onBack}
          style={({ pressed }) => [s.backButton, pressed && s.pressed]}
        >
          <Ionicons name="chevron-back" size={21} color={p.primary} />
        </Pressable>

        <View style={s.headerCopy}>
          <Text style={s.headerTitle}>Notifications</Text>
          <Text style={s.headerSubtitle}>
            {unreadCount > 0
              ? `${unreadCount} unread update${unreadCount === 1 ? '' : 's'}`
              : 'Updates about your orders & delivery'}
          </Text>
        </View>

        {unreadCount > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Mark all notifications as read"
            onPress={onReadAll}
            style={({ pressed }) => [s.headerAction, pressed && s.pressed]}
          >
            <Ionicons name="checkmark" size={17} color={p.primary} />
          </Pressable>
        ) : (
          <View style={s.headerActionPlaceholder} />
        )}
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={s.page}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={onRetry}
            tintColor={p.primary}
            colors={[p.primary]}
          />
        }
      >
        {/* State: Not Signed In */}
        {!hasAccount ? (
          <View style={s.empty}>
            <View style={s.emptyIcon}>
              <Ionicons name="notifications-outline" size={26} color={p.primary} />
            </View>
            <Text style={s.emptyTitle}>Sign in to see notifications</Text>
            <Text style={s.emptyCopy}>
              Your order updates, delivery tracking alerts, and account activity will appear here once you sign in.
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Sign in"
              onPress={onSignIn}
              style={({ pressed }) => [s.primaryBtn, pressed && s.pressed]}
            >
              <Text style={s.primaryBtnText}>Sign in</Text>
            </Pressable>
          </View>
        ) : loading && !items.length ? (
          /* State: Initial Loading */
          <View style={s.loadingContainer}>
            <ActivityIndicator size="large" color={p.primary} />
            <Text style={s.loadingText}>Loading notifications...</Text>
          </View>
        ) : error && !items.length ? (
          /* State: Error */
          <View style={s.empty}>
            <View style={[s.emptyIcon, { backgroundColor: p.accentSoft }]}>
              <Ionicons name="alert-circle-outline" size={26} color={p.danger} />
            </View>
            <Text style={s.emptyTitle}>Notifications couldn’t load</Text>
            <Text style={s.emptyCopy}>{error}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Try again"
              onPress={onRetry}
              style={({ pressed }) => [s.primaryBtn, pressed && s.pressed]}
            >
              <Text style={s.primaryBtnText}>Try again</Text>
            </Pressable>
          </View>
        ) : items.length === 0 ? (
          /* State: No notifications at all */
          <View style={s.empty}>
            <View style={s.emptyIcon}>
              <Ionicons name="notifications-outline" size={28} color={p.primary} />
            </View>
            <Text style={s.emptyTitle}>You’re all caught up</Text>
            <Text style={s.emptyCopy}>
              We’ll notify you when your order status changes, riders are assigned, or fresh offers drop.
            </Text>
          </View>
        ) : (
          /* State: Notifications List */
          <>
            {/* Filter and Overview Bar */}
            <View style={s.filterRow}>
              <View style={s.filterChips}>
                <Pressable accessibilityRole="tab" accessibilityState={{selected:activeView==='today'}} onPress={()=>setActiveView('today')} style={({pressed})=>[s.filterChip,activeView==='today'&&s.filterChipActive,pressed&&s.pressed]}>
                  <Text
                    style={[
                      s.filterChipText,
                      activeView === 'today' && s.filterChipTextActive,
                    ]}
                  >
                    Today ({todayCount})
                  </Text>
                </Pressable>

                <Pressable accessibilityRole="tab" accessibilityState={{selected:activeView==='history'}} onPress={()=>setActiveView('history')} style={({pressed})=>[s.filterChip,activeView==='history'&&s.filterChipActive,pressed&&s.pressed]}>
                  <Text
                    style={[
                      s.filterChipText,
                      activeView === 'history' && s.filterChipTextActive,
                    ]}
                  >
                    History ({historyCount})
                  </Text>
                </Pressable>
              </View>

            </View>

            {/* Empty Unread Filter View */}
            {totalFilteredCount === 0 ? (
              <View style={s.emptyFilter}>
                <View style={s.emptyFilterIcon}>
                  <Ionicons name="checkmark-circle-outline" size={28} color={p.primary} />
                </View>
                <Text style={s.emptyFilterTitle}>{activeView==='today'?'Nothing new today':'No notification history'}</Text>
                <Text style={s.emptyFilterCopy}>
                  You’re all caught up with your updates. Switch back to view your full history.
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setActiveView(activeView==='today'?'history':'today')}
                  style={({ pressed }) => [s.filterSwitchBtn, pressed && s.pressed]}
                >
                  <Text style={s.filterSwitchText}>View {activeView==='today'?'history':'today’s notifications'}</Text>
                </Pressable>
              </View>
            ) : (
              /* Grouped Sections: Today, Yesterday, Older */
              sections.map(section => (
                <View key={section.key} style={s.section}>
                  {/* Section Header */}
                  <View style={s.sectionHeader}>
                    <View style={s.sectionHeaderLeft}>
                      <Text style={s.sectionTitle}>{section.title}</Text>
                      <View style={s.sectionBadge}>
                        <Text style={s.sectionBadgeText}>{section.items.length}</Text>
                      </View>
                    </View>

                    {section.unreadCount > 0 && (
                      <View style={s.sectionUnreadBadge}>
                        <View style={s.sectionUnreadDot} />
                        <Text style={s.sectionUnreadText}>
                          {section.unreadCount} new
                        </Text>
                      </View>
                    )}
                  </View>

                  {/* Section Cards */}
                  <View style={s.sectionCards}>
                    {section.items.map(item => {
                      const isRead = !!item.readAt;
                      const typeConfig = getNotificationTypeStyle(item.type, p);
                      const timeFormatted = formatNotificationTime(item.createdAt, section.key);

                      return (
                        <View key={item.id} style={[s.card, !isRead && s.cardUnread]}>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`${item.title}${isRead ? '' : ', unread'}`}
                            accessibilityHint={
                              item.orderId
                                ? `Opens order ${formatOrderNumber(item.displayNumber, item.orderId)}`
                                : 'Opens this notification'
                            }
                            onPress={() => onOpen(item)}
                            style={({ pressed }) => [s.cardOpen, pressed && s.pressed]}
                          >
                            <NotificationPreview uri={item.orderImageUrl} typeConfig={typeConfig} />
                            <View style={s.cardBodyContainer}>
                              <View style={s.cardMetaRow}>
                                <Text numberOfLines={1} style={s.typeLabel}>
                                  {item.orderId
                                    ? `Order ${formatOrderNumber(item.displayNumber, item.orderId)}`
                                    : typeConfig.badgeLabel}
                                </Text>
                                <Text style={s.timestamp}>{timeFormatted}</Text>
                              </View>
                              <Text style={[s.cardTitle, !isRead && s.cardTitleUnread]} numberOfLines={1}>
                                {item.title}
                              </Text>
                              <Text style={s.cardMessage} numberOfLines={2}>{item.body}</Text>
                            </View>
                          </Pressable>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Delete notification: ${item.title}`}
                            onPress={() => onRemove(item)}
                            style={({ pressed }) => [s.deleteButton, pressed && s.pressed]}
                          >
                            <Ionicons name="trash-outline" size={17} color={p.danger} />
                          </Pressable>
                        </View>
                      );
                    })}
                  </View>
                </View>
              ))
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = (p: ReturnType<typeof customerPalette>) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: p.canvas,
    },
    header: {
      minHeight: 70,
      paddingHorizontal: customerSpace.lg,
      paddingVertical: customerSpace.sm,
      flexDirection: 'row',
      alignItems: 'center',
      gap: customerSpace.md,
      borderBottomWidth: 1,
      borderBottomColor: p.border,
      backgroundColor: p.canvas,
    },
    backButton: {
      width: 42,
      height: 42,
      borderRadius: customerRadius.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: p.surfaceAlt,
    },
    headerCopy: {
      flex: 1,
    },
    headerTitle: {
      fontSize: 18,
      lineHeight: 23,
      fontWeight: '900',
      color: p.ink,
      letterSpacing: -0.4,
    },
    headerSubtitle: {
      fontSize: 11,
      lineHeight: 16,
      color: p.muted,
      marginTop: 2,
    },
    headerAction: {
      width: 42,
      height: 42,
      borderRadius: customerRadius.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: p.primarySoft,
    },
    headerActionPlaceholder: {
      width: 42,
    },
    page: {
      paddingHorizontal: customerSpace.lg,
      paddingTop: customerSpace.md,
      paddingBottom: customerSpace.xxl + 20,
    },
    filterRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: customerSpace.lg,
      gap: 8,
    },
    filterChips: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    filterChip: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 13,
      paddingVertical: 7,
      borderRadius: customerRadius.pill,
      backgroundColor: p.surfaceAlt,
      borderWidth: 1,
      borderColor: p.border,
      gap: 6,
    },
    filterChipActive: {
      backgroundColor: p.primarySoft,
      borderColor: p.primary,
    },
    filterChipText: {
      fontSize: 11,
      fontWeight: '700',
      color: p.muted,
    },
    filterChipTextActive: {
      color: p.primary,
      fontWeight: '900',
    },
    unreadPillDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: p.accent,
    },
    markAllInline: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingVertical: 6,
      paddingHorizontal: 8,
    },
    markAllInlineText: {
      fontSize: 11,
      fontWeight: '800',
      color: p.primary,
    },
    section: {
      marginBottom: customerSpace.xl,
    },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: customerSpace.sm + 2,
      paddingHorizontal: 2,
    },
    sectionHeaderLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
    },
    sectionTitle: {
      fontSize: 13,
      fontWeight: '900',
      color: p.ink,
      letterSpacing: 0.3,
      textTransform: 'uppercase',
    },
    sectionBadge: {
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: customerRadius.pill,
      backgroundColor: p.surfaceAlt,
      borderWidth: 1,
      borderColor: p.border,
    },
    sectionBadgeText: {
      fontSize: 9,
      fontWeight: '800',
      color: p.muted,
    },
    sectionUnreadBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: customerRadius.pill,
      backgroundColor: p.accentSoft,
    },
    sectionUnreadDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: p.accent,
    },
    sectionUnreadText: {
      fontSize: 10,
      fontWeight: '800',
      color: p.accent,
    },
    sectionCards: {
      gap: 0,
    },
    card: {
      position: 'relative',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      paddingHorizontal: 2,
      paddingVertical: 8,
      borderRadius: 0,
      borderWidth: 0,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: p.border,
      backgroundColor: 'transparent',
      overflow: 'hidden',
    },
    cardUnread: {
      backgroundColor: 'transparent',
    },
    cardOpen: {
      flex: 1,
      minWidth: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    cardBodyContainer: {
      flex: 1,
      minWidth: 0,
    },
    typeLabel: {
      flex: 1,
      fontSize: 9,
      fontWeight: '800',
      color: p.primary,
    },
    deleteButton: {
      width: 28,
      height: 28,
      borderRadius: 0,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'transparent',
    },
    cardMetaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      marginBottom: 5,
    },
    timestamp: {
      fontSize: 10,
      color: p.muted,
      fontWeight: '600',
    },
    cardTitle: {
      fontSize: 13,
      fontWeight: '700',
      lineHeight: 18,
      color: p.ink,
      letterSpacing: -0.2,
    },
    cardTitleUnread: {
      fontWeight: '900',
    },
    cardMessage: {
      fontSize: 11,
      lineHeight: 16,
      color: p.muted,
      marginTop: 4,
    },
    emptyFilter: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 40,
      paddingHorizontal: 20,
    },
    emptyFilterIcon: {
      width: 52,
      height: 52,
      borderRadius: customerRadius.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: p.primarySoft,
      marginBottom: 12,
    },
    emptyFilterTitle: {
      fontSize: 15,
      fontWeight: '900',
      color: p.ink,
      textAlign: 'center',
    },
    emptyFilterCopy: {
      fontSize: 11,
      lineHeight: 16,
      color: p.muted,
      textAlign: 'center',
      marginTop: 5,
      maxWidth: 260,
    },
    filterSwitchBtn: {
      marginTop: 14,
      paddingHorizontal: 16,
      paddingVertical: 9,
      borderRadius: customerRadius.sm,
      backgroundColor: p.surfaceAlt,
      borderWidth: 1,
      borderColor: p.border,
    },
    filterSwitchText: {
      fontSize: 11,
      fontWeight: '800',
      color: p.primary,
    },
    empty: {
      flex: 1,
      minHeight: 320,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 24,
    },
    emptyIcon: {
      width: 56,
      height: 56,
      borderRadius: customerRadius.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: p.primarySoft,
    },
    emptyTitle: {
      fontSize: 16,
      fontWeight: '900',
      color: p.ink,
      textAlign: 'center',
      marginTop: 14,
      letterSpacing: -0.3,
    },
    emptyCopy: {
      fontSize: 11,
      lineHeight: 17,
      color: p.muted,
      textAlign: 'center',
      marginTop: 6,
      maxWidth: 280,
    },
    primaryBtn: {
      minHeight: 42,
      paddingHorizontal: 20,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: customerRadius.sm,
      backgroundColor: p.primary,
      marginTop: 16,
    },
    primaryBtnText: {
      fontSize: 12,
      fontWeight: '900',
      color: 'white',
    },
    loadingContainer: {
      paddingVertical: 60,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 12,
    },
    loadingText: {
      fontSize: 12,
      fontWeight: '700',
      color: p.muted,
    },
    pressed: {
      opacity: 0.76,
    },
  });
