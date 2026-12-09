import { AppText as Text, CancellationReasonModal, type CancellationReason } from '@makanza/mobile-ui';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, View, type ImageStyle, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import type { CustomerOrder, Product } from '@makanza/mobile-core';
import { Ionicons } from '../components/AppIcon';
import DeliveryRiderIllustration from '../components/DeliveryRiderIllustration';
import { api } from '../services/api';
import { darkColors, lightColors } from '../theme/colors';
import { customerPalette, customerRadius, customerSpace } from '../theme/customer';
import { formatOrderNumber } from '../utils/format';
import {
  canCancelCustomerOrder,
  filterHistoryOrders,
  filterOrdersByTab,
  formatCustomerOrderStatus,
  getOrderProgressStep,
  getOrderTabCounts,
  isOrderCancelled,
  isOrderCompleted,
  isOrderOngoing,
  type HistoryFilter,
  type OrderTab,
} from '../utils/orders';

type Props = {
  orders: CustomerOrder[];
  token: string | null;
  loading: boolean;
  error: string;
  hasAccount: boolean;
  dark: boolean;
  onRetry: () => void;
  onSignIn: () => void;
  onOpen: (order: CustomerOrder) => void;
  onCancel: (orderId: string, reason: CancellationReason, details: string) => void;
  onPayOrder: (order: CustomerOrder) => void;
};

const ORDER_TABS: ReadonlyArray<{ id: OrderTab; label: string }> = [
  { id: 'cart', label: 'Cart' },
  { id: 'ongoing', label: 'Ongoing' },
];

const HISTORY_FILTERS: ReadonlyArray<{ id: HistoryFilter; label: string }> = [
  { id: 'all', label: 'All history' },
  { id: 'completed', label: 'Completed' },
  { id: 'cancelled', label: 'Cancelled' },
];

const PROGRESS_STEPS = ['Paid', 'Preparing', 'Rider', 'On way'] as const;

const itemCount = (order: CustomerOrder) => order.items.reduce((total, item) => total + item.quantity, 0);
const money = (minor: number) => `₦${(minor / 100).toLocaleString('en-NG')}`;
const formatOrderDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function OrderItemThumbnail({
  uri,
  imageStyle,
  fallbackStyle,
  color,
}: {
  uri: string | null;
  imageStyle: StyleProp<ImageStyle>;
  fallbackStyle: StyleProp<ViewStyle>;
  color: string;
}) {
  const imageUri = uri?.trim();

  if (imageUri) {
    return <Image source={{ uri: imageUri }} resizeMode="cover" style={imageStyle} />;
  }

  return (
    <View style={fallbackStyle}>
      <Ionicons name="restaurant-outline" size={20} color={color} />
    </View>
  );
}

function statusTone(order: CustomerOrder) {
  if (order.status === 'PENDING_PAYMENT') return 'warning' as const;
  if (order.status === 'PAYMENT_FAILED' || order.status === 'DELIVERY_EXCEPTION' || isOrderCancelled(order)) {
    return 'danger' as const;
  }
  return 'primary' as const;
}

function emptyCopy(tab: OrderTab) {
  if (tab === 'cart') return { title: 'Your cart is clear', body: 'Orders awaiting payment will stay here so you can continue checkout or remove them.' };
  if (tab === 'ongoing') {
    return {
      title: 'No ongoing orders',
      body: 'Only orders with a confirmed payment that are still on the way appear here.',
    };
  }
  return { title: 'No ongoing orders', body: 'Paid orders being prepared or delivered will appear here.' };
}

export default function OrdersScreen({
  orders,
  token,
  loading,
  error,
  hasAccount,
  dark,
  onRetry,
  onSignIn,
  onOpen,
  onCancel,
  onPayOrder,
}: Props) {
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<OrderTab>('cart');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');
  const [cancelOrderId, setCancelOrderId] = useState<string | null>(null);
  const [productImages, setProductImages] = useState<Record<string, string>>({});
  const [imageLookupError, setImageLookupError] = useState('');
  const requestedImageVendors = useRef(new Set<string>());

  const colors = dark ? darkColors : lightColors;
  const c = customerPalette(colors);
  const s = styles(c);

  const tabCounts = useMemo(() => getOrderTabCounts(orders), [orders]);
  const visibleOrders = useMemo(() => filterOrdersByTab(orders, activeTab), [orders, activeTab]);
  const historyOrders = useMemo(() => filterHistoryOrders(orders, historyFilter), [orders, historyFilter]);
  const cancelTarget = useMemo(() => orders.find(order => order.id === cancelOrderId) ?? null, [orders, cancelOrderId]);

  useEffect(() => {
    let active = true;
    const vendorIds = [...new Set(orders.flatMap(order => {
      const vendorId = order.vendor?.id;
      return vendorId && order.items.some(item => !item.product?.imageUrl?.trim() && item.productId) ? [vendorId] : [];
    }))]
      .filter(vendorId => !requestedImageVendors.current.has(vendorId));
    if (!vendorIds.length) return () => { active = false; };

    vendorIds.forEach(vendorId => requestedImageVendors.current.add(vendorId));
    void Promise.all(vendorIds.map(async vendorId => {
      try {
        return { vendorId, products: await api.get<Product[]>(`/vendors/${encodeURIComponent(vendorId)}/products`, token ?? undefined) };
      } catch (reason) {
        return { vendorId, error: reason instanceof Error ? reason.message : 'Could not load product images.' };
      }
    })).then(results => {
      if (!active) return;
      const nextImages: Record<string, string> = {};
      const errors: string[] = [];
      for (const result of results) {
        if (result.products) {
          for (const product of result.products) {
            if (product.imageUrl?.trim()) nextImages[`${result.vendorId}:${product.id}`] = product.imageUrl;
          }
        } else {
          errors.push(result.error ?? 'Could not load product images.');
          requestedImageVendors.current.delete(result.vendorId);
        }
      }
      setProductImages(current => ({ ...current, ...nextImages }));
      setImageLookupError(errors.length ? `Could not refresh some product images: ${errors[0]}` : '');
    });
    return () => { active = false; };
  }, [orders, token]);

  const openHistory = () => {
    setHistoryFilter('all');
    setHistoryOpen(true);
  };

  const deleteFromCart = (order:CustomerOrder) => Alert.alert('Remove unpaid order?', 'This cancels the unpaid order and moves it to Order history.', [
    {text:'Keep in cart',style:'cancel'},
    {text:'Remove order',style:'destructive',onPress:()=>onCancel(order.id,'OTHER','Removed from cart')},
  ]);

  const renderOrderCard = (order: CustomerOrder, fromHistory = false) => {
    const tone = statusTone(order);
    const paymentDue = order.status === 'PENDING_PAYMENT';
    const paymentFailed = order.status === 'PAYMENT_FAILED';
    const paymentRetryable = paymentDue || paymentFailed;
    const ongoing = isOrderOngoing(order);
    const completed = isOrderCompleted(order);
    const compact = ongoing || completed;
    const cancelled = isOrderCancelled(order);
    const statusLabel = formatCustomerOrderStatus(order);
    const progressStep = getOrderProgressStep(order.status);
    const canCancel = canCancelCustomerOrder(order);
    const getItemImage = (productId?: string | null, imageUrl?: string | null) =>
      imageUrl?.trim() || (order.vendor?.id && productId ? productImages[`${order.vendor.id}:${productId}`] ?? null : null);
    const displayedItem = order.items.find(item => getItemImage(item.productId, item.product?.imageUrl)) ?? order.items[0];
    const itemImage = displayedItem ? getItemImage(displayedItem.productId, displayedItem.product?.imageUrl) : null;

    const ctaLabel = paymentDue
      ? 'Complete payment'
      : paymentFailed
        ? 'Retry payment'
        : 'View details';

    const handlePrimaryPress = () => {
      if (fromHistory) setHistoryOpen(false);
      if (paymentRetryable) onPayOrder(order);
      else onOpen(order);
    };

    return (
      <View key={order.id} style={[s.orderWrap, fromHistory && s.historyOrderWrap]}>
        <View style={[s.orderCard, fromHistory && s.historyOrderCard]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${order.vendor?.name ?? 'Kitchen order'}, ${statusLabel}`}
            accessibilityHint={
              paymentDue
                ? 'Opens payment options for this order.'
                : ongoing
                  ? 'Opens live delivery tracking.'
                  : 'Opens order details and receipt.'
            }
            onPress={handlePrimaryPress}
            style={({ pressed }) => [s.orderMain, compact && s.orderMainCompact, fromHistory && s.historyOrderMain, pressed && s.pressed]}
          >
            <View style={s.cardTop}>
              <View style={s.vendorCopy}>
                <Text numberOfLines={1} style={s.vendor}>
                  {order.vendor?.name ?? 'Kitchen order'}
                </Text>
                <Text style={s.orderId}>
                  {formatOrderNumber(order.displayNumber, order.id)} · {formatOrderDate(order.createdAt)}
                </Text>
              </View>
              <View
                style={[
                  s.statusPill,
                  tone === 'danger' && s.statusDanger,
                  tone === 'warning' && s.statusWarning,
                ]}
              >
                <View
                  style={[
                    s.statusDot,
                    tone === 'danger' && s.dotDanger,
                    tone === 'warning' && s.dotWarning,
                  ]}
                />
                <Text
                  numberOfLines={1}
                  style={[
                    s.statusText,
                    tone === 'danger' && s.statusTextDanger,
                    tone === 'warning' && s.statusTextWarning,
                  ]}
                >
                  {statusLabel}
                </Text>
              </View>
            </View>

            {fromHistory ? (
              <>
                <View style={s.historyItemRow}>
                  <OrderItemThumbnail
                    key={itemImage ?? order.id}
                    uri={itemImage}
                    imageStyle={s.historyItemThumbnail}
                    fallbackStyle={s.historyItemThumbnailFallback}
                    color={c.primary}
                  />
                  <View style={s.historyItemCopy}>
                    <Text numberOfLines={1} style={s.historyItemName}>
                      {displayedItem ? `${displayedItem.quantity} × ${displayedItem.nameSnapshot}${order.items.length > 1 ? ` + ${order.items.length - 1} more` : ''}` : 'Your order'}
                    </Text>
                    <Text style={s.historyItemMeta}>
                      {itemCount(order)} {itemCount(order) === 1 ? 'item' : 'items'} · {money(order.totalMinor)}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={17} color={c.muted} />
                </View>
                <View style={s.historyCardAction}>
                  <Text style={[s.historyCardActionText, tone === 'danger' && s.historyCardActionDanger, tone === 'warning' && s.historyCardActionWarning]}>
                    {paymentRetryable ? ctaLabel : 'View order details'}
                  </Text>
                  <Ionicons name="arrow-forward" size={15} color={tone === 'danger' ? c.danger : tone === 'warning' ? c.warning : c.primary} />
                </View>
              </>
            ) : cancelled ? (
              <View style={s.cancelledDetails}>
                <View style={s.cancelledCopy}>
                  <Text style={s.cancelledMeta}>
                    {itemCount(order)} {itemCount(order) === 1 ? 'item' : 'items'}
                  </Text>
                  <Text style={s.cancelledPrice}>{money(order.totalMinor)}</Text>
                </View>
                <Ionicons name="chevron-forward" size={17} color={c.muted} />
              </View>
            ) : (
              <>
                {compact ? (
                  <View style={s.compactItem}>
                    <OrderItemThumbnail
                      key={itemImage ?? order.id}
                      uri={itemImage}
                      imageStyle={s.itemThumbnail}
                      fallbackStyle={s.itemThumbnailFallback}
                      color={c.primary}
                    />
                    <View style={s.compactItemCopy}>
                      <Text numberOfLines={1} style={s.compactItemName}>
                        {displayedItem ? `${displayedItem.quantity} × ${displayedItem.nameSnapshot}` : 'Your order'}
                        {order.items.length > 1 ? ` + ${order.items.length - 1} more` : ''}
                      </Text>
                      <Text style={s.compactItemMeta}>
                        {itemCount(order)} {itemCount(order) === 1 ? 'item' : 'items'} · {money(order.totalMinor)}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={c.muted} />
                  </View>
                ) : (
                  <Text numberOfLines={2} style={s.items}>
                    {order.items.map(item => `${item.quantity} × ${item.nameSnapshot}`).join(' · ')}
                  </Text>
                )}

                {!fromHistory && ongoing && progressStep > 0 && (
                  <View style={s.progressWrap}>
                    <View style={s.progressTrack}>
                      {PROGRESS_STEPS.map((label, index) => {
                        const reached = index + 1 <= progressStep;
                        return (
                          <View key={label} style={s.progressSegment}>
                            <View style={[s.progressBar, reached && s.progressBarActive]} />
                          </View>
                        );
                      })}
                    </View>
                  </View>
                )}

                {!fromHistory && !compact && <View style={s.cardBottom}>
                  <Text style={s.meta}>{itemCount(order)} {itemCount(order) === 1 ? 'item' : 'items'}</Text>
                  <Text style={s.price}>{money(order.totalMinor)}</Text>
                </View>}

                {!fromHistory && paymentDue && (
                  <Text style={s.paymentHint}>Payment has not been completed. Complete payment to send this order to the kitchen.</Text>
                )}
                {!fromHistory && paymentFailed && (
                  <Text style={s.failedHint}>Payment was not completed for this initiated order.</Text>
                )}

                {!fromHistory && !compact && (
                  <View style={[s.trackAction, paymentDue && s.trackActionPending]}>
                    <Text style={[s.trackText, paymentDue && s.trackTextPending]}>{ctaLabel}</Text>
                    <Ionicons name="arrow-forward" size={17} color={paymentDue ? 'white' : c.primary} />
                  </View>
                )}
              </>
            )}
          </Pressable>

          {!fromHistory && activeTab === 'cart' && paymentRetryable ? (
            <View style={s.cardFooter}>
              <Text style={s.footerLabel}>Payment incomplete</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Remove unpaid order from cart" onPress={() => deleteFromCart(order)} style={({ pressed }) => [s.cancelAction, pressed && s.pressed]}>
                <Ionicons name="trash-outline" size={15} color={c.danger} />
                <Text style={s.cancelText}>Delete</Text>
              </Pressable>
            </View>
          ) : (canCancel || ongoing) && (ongoing || fromHistory) && (
            <View style={s.cardFooter}>
              <Text style={s.footerLabel}>{ongoing&&!canCancel?'Need to report an issue?':paymentDue ? 'No longer want this order?' : 'Need to change your plans?'}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Cancel order from ${order.vendor?.name ?? 'kitchen'}`}
                onPress={() => setCancelOrderId(order.id)}
                style={({ pressed }) => [s.cancelAction, pressed && s.pressed]}
              >
                <Ionicons name="close-circle-outline" size={15} color={c.danger} />
                <Text style={s.cancelText}>Cancel order</Text>
              </Pressable>
            </View>
          )}
        </View>
      </View>
    );
  };

  const empty = emptyCopy(activeTab);

  return (
    <View style={s.screen}>
      <View style={s.header}>
        <View style={s.headerLeft}>
          <View style={s.headerIcon}>
            <Ionicons name="receipt-outline" size={20} color={c.primary} />
          </View>
          <View style={s.headerCopy}>
            <Text style={s.headerTitle}>Your orders</Text>
            <Text numberOfLines={1} style={s.headerSubtitle}>
              {hasAccount && orders.length
                ? `${tabCounts.cart} in cart · ${tabCounts.ongoing} ongoing`
                : 'Track paid deliveries and past orders'}
            </Text>
          </View>
        </View>
        <View style={s.headerActions}>
          {hasAccount && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Refresh orders"
              disabled={loading}
              onPress={onRetry}
              style={({ pressed }) => [s.headerActionButton, pressed && s.pressed]}
            >
              {loading ? <ActivityIndicator size="small" color={c.primary} /> : <Ionicons name="refresh-outline" size={20} color={c.primary} />}
            </Pressable>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Order history"
            accessibilityHint="Shows completed and cancelled orders"
            onPress={openHistory}
            style={({ pressed }) => [s.headerActionButton, s.historyActionButton, pressed && s.pressed]}
          >
            <MaterialCommunityIcons name="history" size={21} color={c.primary} />
          </Pressable>
        </View>
      </View>

      <View style={s.content}>
        {imageLookupError?<Text style={s.imageLookupError}>{imageLookupError}</Text>:null}
        <View style={s.segment} accessibilityRole="tablist">
          {ORDER_TABS.map(tab => {
            const selected = activeTab === tab.id;
            const count = tabCounts[tab.id];
            return (
              <Pressable
                key={tab.id}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => setActiveTab(tab.id)}
                style={[s.segmentItem, selected && s.segmentActive]}
              >
                <Text numberOfLines={1} style={[s.segmentText, selected && s.segmentTextActive]}>
                  {tab.label}
                </Text>
                {hasAccount && count > 0 && (
                  <View style={[s.segmentCount, selected && s.segmentCountActive]}>
                    <Text style={[s.segmentCountText, selected && s.segmentCountTextActive]}>{count}</Text>
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>

        {!hasAccount ? (
          <View style={s.state}>
            <View style={s.stateIcon}>
              <Ionicons name="receipt-outline" size={24} color={c.primary} />
            </View>
            <Text style={s.stateTitle}>Your orders live here</Text>
            <Text style={s.stateCopy}>Sign in to follow paid deliveries, completed receipts, and cancelled orders.</Text>
            <Pressable accessibilityRole="button" onPress={onSignIn} style={s.primary}>
              <Text style={s.primaryText}>Sign in</Text>
            </Pressable>
          </View>
        ) : loading && !orders.length ? (
          <ActivityIndicator color={c.primary} style={s.loader} />
        ) : error && !orders.length ? (
          <View style={s.state}>
            <View style={[s.stateIcon, { backgroundColor: c.accentSoft }]}>
              <Ionicons name="alert-circle-outline" size={24} color={c.danger} />
            </View>
            <Text style={s.stateTitle}>Orders couldn’t load</Text>
            <Text style={s.stateCopy}>{error}</Text>
            <Pressable accessibilityRole="button" onPress={onRetry} style={s.primary}>
              <Text style={s.primaryText}>Try again</Text>
            </Pressable>
          </View>
        ) : visibleOrders.length === 0 ? (
          <View style={s.emptyState}>
            <View accessibilityRole="image" accessibilityLabel="Food delivery scooter illustration" style={s.emptyIllustration}>
              <DeliveryRiderIllustration primary={c.primary} size={74} />
            </View>
            <Text style={s.emptyTitle}>{empty.title}</Text>
            <Text style={s.stateCopy}>{empty.body}</Text>
            {orders.some(order=>isOrderCompleted(order)||isOrderCancelled(order)) && (
              <Pressable accessibilityRole="button" onPress={openHistory} style={s.secondaryButton}>
                <MaterialCommunityIcons name="history" size={17} color={c.primary} />
                <Text style={s.secondaryButtonText}>View order history</Text>
              </Pressable>
            )}
          </View>
        ) : (
          <>
            {error ? (
              <Pressable accessibilityRole="button" onPress={onRetry} style={s.warning}>
                <Text style={s.warningText}>Couldn’t refresh. Showing your last update.</Text>
                <Text style={s.warningAction}>Retry</Text>
              </Pressable>
            ) : null}

            <View style={s.listHeading}>
              <View>
                <Text style={s.listTitle}>
                  {activeTab === 'cart' ? 'AWAITING PAYMENT' : 'PAID & IN PROGRESS'}
                </Text>
                <Text style={s.listSubtitle}>
                  {visibleOrders.length} {visibleOrders.length === 1 ? 'order' : 'orders'}
                  {activeTab === 'ongoing' ? ' · updated automatically' : ''}
                </Text>
              </View>
              <View style={s.countBadge}>
                <Ionicons
                  name={activeTab === 'ongoing' ? 'radio-button-on' : 'cart-outline'}
                  size={13}
                  color={c.primary}
                />
                <Text style={s.countText}>{visibleOrders.length}</Text>
              </View>
            </View>

            <ScrollView
              style={s.list}
              contentContainerStyle={s.listContent}
              showsVerticalScrollIndicator={false}
              refreshControl={<RefreshControl refreshing={loading} onRefresh={onRetry} tintColor={c.primary} />}
            >
              {visibleOrders.map(order => renderOrderCard(order, false))}
            </ScrollView>
          </>
        )}
      </View>

      <Modal visible={historyOpen} animationType="slide" onRequestClose={() => setHistoryOpen(false)}>
        <SafeAreaView style={s.historySafe}>
          <View style={s.historyHeader}>
            <Pressable accessibilityRole="button" accessibilityLabel="Back to orders" onPress={() => setHistoryOpen(false)} style={s.historyBack}>
              <Ionicons name="chevron-back" size={21} color={c.primary}/>
            </Pressable>
            <View style={s.historyHeaderCopy}>
              <Text style={s.historyHeaderTitle}>Order history</Text>
              <Text style={s.historyHeaderSubtitle}>Completed and cancelled orders</Text>
            </View>
          </View>
          <View style={s.historyBody}>
            {!hasAccount ? (
              <View style={s.state}>
                <View style={s.stateIcon}>
                  <MaterialCommunityIcons name="history" size={24} color={c.primary} />
                </View>
                <Text style={s.stateTitle}>Sign in to view history</Text>
                <Text style={s.stateCopy}>Every order you initiate is recorded in your Smile account.</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setHistoryOpen(false);
                    onSignIn();
                  }}
                  style={s.primary}
                >
                  <Text style={s.primaryText}>Sign in</Text>
                </Pressable>
              </View>
            ) : (
              <>
                <View style={s.historyBanner}>
                  <View style={s.historyBannerIcon}>
                    <MaterialCommunityIcons name="history" size={20} color={c.primary} />
                  </View>
                  <View style={s.historyBannerCopy}>
                    <Text style={s.historyBannerTitle}>
                      {historyOrders.length} {historyOrders.length === 1 ? 'order' : 'orders'}
                    </Text>
                    <Text style={s.historyBannerText}>
                      Completed and cancelled orders are kept here for reference.
                    </Text>
                  </View>
                </View>
                {imageLookupError?<Text style={s.imageLookupError}>{imageLookupError}</Text>:null}

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={s.filterBar}
                  contentContainerStyle={s.filterBarContent}
                >
                  {HISTORY_FILTERS.map(chip => {
                    const selected = historyFilter === chip.id;
                    return (
                      <Pressable
                        key={chip.id}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() => setHistoryFilter(chip.id)}
                        style={[s.filterChip, selected && s.filterChipActive]}
                      >
                        <Text style={[s.filterChipText, selected && s.filterChipTextActive]}>{chip.label}</Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                {historyOrders.length === 0 ? (
                  <View style={s.emptyState}>
                    <View accessibilityRole="image" accessibilityLabel="Food delivery scooter illustration" style={s.emptyIllustration}>
                      <DeliveryRiderIllustration primary={c.primary} size={74} />
                    </View>
                    <Text style={s.emptyTitle}>
                      {historyOrders.length === 0 ? 'No completed or cancelled orders yet' : 'No matching orders'}
                    </Text>
                    <Text style={s.stateCopy}>
                      {historyOrders.length === 0
                        ? 'Delivered and cancelled orders will appear here.'
                        : 'Try another filter to inspect your order history.'}
                    </Text>
                  </View>
                ) : (
                  <ScrollView
                    style={s.list}
                    contentContainerStyle={s.listContent}
                    showsVerticalScrollIndicator={false}
                    refreshControl={<RefreshControl refreshing={loading} onRefresh={onRetry} tintColor={c.primary} />}
                  >
                    {historyOrders.map(order => renderOrderCard(order, true))}
                  </ScrollView>
                )}
              </>
            )}
          </View>
          <CancellationReasonModal
            visible={Boolean(cancelTarget && historyOpen)}
            role="CUSTOMER"
            reportOnly={Boolean(cancelTarget&&!canCancelCustomerOrder(cancelTarget))}
            dark={dark}
            bottomInset={insets.bottom}
            onClose={() => setCancelOrderId(null)}
            onSubmit={(reason, details) => {
              if (!cancelTarget) return;
              setCancelOrderId(null);
              onCancel(cancelTarget.id, reason, details);
            }}
          />
        </SafeAreaView>
      </Modal>

      <CancellationReasonModal
        visible={Boolean(cancelTarget && !historyOpen)}
        role="CUSTOMER"
        reportOnly={Boolean(cancelTarget&&!canCancelCustomerOrder(cancelTarget))}
        dark={dark}
        bottomInset={insets.bottom}
        onClose={() => setCancelOrderId(null)}
        onSubmit={(reason, details) => {
          if (!cancelTarget) return;
          setCancelOrderId(null);
          onCancel(cancelTarget.id, reason, details);
        }}
      />
    </View>
  );
}

const styles = (c: ReturnType<typeof customerPalette>) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.canvas },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      paddingHorizontal: customerSpace.lg,
      paddingVertical: customerSpace.md,
      backgroundColor: c.canvas,
    },
    headerLeft: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12 },
    headerIcon: {
      width: 42,
      height: 42,
      borderRadius: customerRadius.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.primarySoft,
    },
    headerCopy: { flex: 1, minWidth: 0 },
    headerTitle: { fontSize: 24, lineHeight: 29, fontWeight: '900', letterSpacing: -0.7, color: c.ink },
    headerSubtitle: { fontSize: 12, lineHeight: 16, color: c.muted, marginTop: 2 },
    headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    headerActionButton: {
      position: 'relative',
      width: 42,
      height: 42,
      borderRadius: customerRadius.md,
      borderWidth: 1,
      borderColor: c.border,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.surface,
    },
    historyActionButton: { backgroundColor: c.primarySoft, borderColor: c.primarySoft },
    historyBadgeDot: {
      position: 'absolute',
      top: 8,
      right: 8,
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: c.warning,
      borderWidth: 1.5,
      borderColor: c.surface,
    },
    content: { flex: 1, paddingHorizontal: customerSpace.lg, paddingBottom: customerSpace.md },
    segment: {
      minHeight: 48,
      flexDirection: 'row',
      gap: 4,
      padding: 4,
      borderRadius: customerRadius.md,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surfaceAlt,
    },
    segmentItem: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      paddingHorizontal: 6,
      borderRadius: customerRadius.sm,
    },
    segmentActive: {
      backgroundColor: c.surface,
      shadowColor: '#173323',
      shadowOpacity: 0.08,
      shadowRadius: 5,
      shadowOffset: { width: 0, height: 2 },
      elevation: 2,
    },
    segmentText: { fontSize: 12, fontWeight: '700', color: c.muted },
    segmentTextActive: { color: c.primary, fontWeight: '900' },
    segmentCount: {
      minWidth: 18,
      height: 18,
      paddingHorizontal: 5,
      borderRadius: 9,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.border,
    },
    segmentCountActive: { backgroundColor: c.primarySoft },
    segmentCountText: { fontSize: 10, fontWeight: '800', color: c.muted },
    segmentCountTextActive: { color: c.primary },
    listHeading: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: customerSpace.md,
      marginBottom: customerSpace.xs,
    },
    listTitle: { fontSize: 10, fontWeight: '900', letterSpacing: 1.1, color: c.ink },
    listSubtitle: { fontSize: 10, color: c.muted, marginTop: 3 },
    countBadge: {
      minWidth: 36,
      height: 30,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      paddingHorizontal: 8,
      borderRadius: customerRadius.pill,
      backgroundColor: c.primarySoft,
    },
    countText: { fontSize: 11, fontWeight: '900', color: c.primary },
    list: { flex: 1, marginTop: customerSpace.xs },
    listContent: { paddingBottom: customerSpace.xxl },
    orderWrap: { marginTop: 8 },
    orderCard: {
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: customerRadius.md,
      backgroundColor: c.surface,
    },
    historyOrderWrap: { marginTop: 7 },
    historyOrderCard: { borderRadius: customerRadius.sm },
    orderMain: { padding: 12, backgroundColor: c.surface },
    orderMainCompact: { padding: 10 },
    historyOrderMain: { paddingHorizontal: 11, paddingVertical: 10 },
    historyItemRow: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 9 },
    historyItemThumbnail: { width: 54, height: 54, borderRadius: customerRadius.sm, backgroundColor: c.surfaceAlt },
    historyItemThumbnailFallback: {
      width: 54,
      height: 54,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: customerRadius.sm,
      backgroundColor: c.surfaceAlt,
    },
    historyItemCopy: { flex: 1, minWidth: 0 },
    historyItemName: { fontSize: 11, lineHeight: 15, fontWeight: '800', color: c.ink },
    historyItemMeta: { fontSize: 9, fontWeight: '600', color: c.muted, marginTop: 3 },
    historyCardAction: {
      minHeight: 30,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingTop: 7,
      marginTop: 8,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: c.border,
    },
    historyCardActionText: { fontSize: 10, fontWeight: '800', color: c.primary },
    historyCardActionDanger: { color: c.danger },
    historyCardActionWarning: { color: c.warning },
    cardTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    vendorCopy: { flex: 1, minWidth: 0 },
    vendor: { fontSize: 13, fontWeight: '900', color: c.ink },
    orderId: { fontSize: 9, lineHeight: 13, fontWeight: '700', color: c.muted, marginTop: 2 },
    statusPill: {
      maxWidth: '50%',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 8,
      paddingVertical: 5,
      borderRadius: customerRadius.pill,
      backgroundColor: c.primarySoft,
    },
    statusDanger: { backgroundColor: c.accentSoft },
    statusWarning: { backgroundColor: c.accentSoft },
    statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: c.primary },
    dotDanger: { backgroundColor: c.danger },
    dotWarning: { backgroundColor: c.warning },
    statusText: { fontSize: 9, fontWeight: '900', color: c.primary, flexShrink: 1 },
    statusTextDanger: { color: c.danger },
    statusTextWarning: { color: c.warning },
    cancelledDetails: {
      minHeight: 30,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: 7,
      paddingTop: 6,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: c.border,
    },
    cancelledCopy: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingRight: 10 },
    cancelledMeta: { fontSize: 9, color: c.muted },
    cancelledPrice: { fontSize: 12, fontWeight: '900', color: c.ink },
    items: { fontSize: 11, lineHeight: 16, color: c.muted, marginTop: 9 },
    compactItem: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
    itemThumbnail: { width: 54, height: 54, borderRadius: customerRadius.sm, backgroundColor: c.surfaceAlt },
    itemThumbnailFallback: {
      width: 54,
      height: 54,
      borderRadius: customerRadius.sm,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.surfaceAlt,
    },
    compactItemCopy: { flex: 1, minWidth: 0 },
    compactItemName: { fontSize: 12, lineHeight: 16, fontWeight: '800', color: c.ink },
    compactItemMeta: { fontSize: 10, fontWeight: '600', color: c.muted, marginTop: 3 },
    progressWrap: { marginTop: 8 },
    progressTrack: { flexDirection: 'row', gap: 5 },
    progressSegment: { flex: 1 },
    progressBar: { height: 2, borderRadius: 2, backgroundColor: c.border },
    progressBarActive: { backgroundColor: c.primary },
    cardBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 9 },
    meta: { fontSize: 9, color: c.muted },
    price: { fontSize: 14, fontWeight: '900', color: c.ink },
    paymentHint: { fontSize: 9, lineHeight: 13, color: c.warning, marginTop: 7 },
    failedHint: { fontSize: 9, lineHeight: 13, color: c.danger, marginTop: 7 },
    trackAction: {
      minHeight: 32,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 10,
      marginTop: 7,
      borderRadius: customerRadius.sm,
      backgroundColor: c.primarySoft,
    },
    trackActionPending: { backgroundColor: c.primary },
    trackText: { fontSize: 10, fontWeight: '900', color: c.primary },
    trackTextPending: { color: 'white' },
    cardFooter: {
      minHeight: 34,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      paddingHorizontal: 12,
      borderTopWidth: 1,
      borderTopColor: c.border,
      backgroundColor: c.surface,
    },
    footerLabel: { fontSize: 9, color: c.muted },
    cancelAction: {
      minHeight: 28,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      paddingHorizontal: 9,
      borderRadius: customerRadius.pill,
      backgroundColor: c.surface,
    },
    cancelText: { fontSize: 9, fontWeight: '800', color: c.danger },
    warning: {
      minHeight: 46,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      paddingHorizontal: 12,
      marginTop: 10,
      borderRadius: customerRadius.sm,
      backgroundColor: c.accentSoft,
    },
    warningText: { flex: 1, fontSize: 10, lineHeight: 15, color: c.danger },
    warningAction: { fontSize: 10, fontWeight: '900', color: c.danger },
    imageLookupError: { fontSize: 10, lineHeight: 14, color: c.danger, marginTop: 7 },
    state: {
      alignItems: 'center',
      padding: 24,
      marginTop: customerSpace.xl,
      borderRadius: customerRadius.lg,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    stateIcon: {
      width: 48,
      height: 48,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: customerRadius.md,
      backgroundColor: c.primarySoft,
    },
    emptyState: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 24,
      paddingBottom: customerSpace.xxl,
    },
    emptyIllustration: {
      width: 76,
      height: 76,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: customerRadius.xl,
      backgroundColor: c.primarySoft,
    },
    emptyTitle: { fontSize: 19, fontWeight: '900', letterSpacing: -0.4, color: c.ink, marginTop: 16, textAlign: 'center' },
    stateTitle: { fontSize: 15, fontWeight: '800', color: c.ink, marginTop: 12, textAlign: 'center' },
    stateCopy: { fontSize: 11, lineHeight: 17, color: c.muted, textAlign: 'center', marginTop: 5, maxWidth: 290 },
    primary: {
      minHeight: 43,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 18,
      borderRadius: customerRadius.sm,
      backgroundColor: c.primary,
      marginTop: 14,
    },
    primaryText: { fontSize: 11, fontWeight: '900', color: 'white' },
    secondaryButton: {
      minHeight: 42,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      paddingHorizontal: 16,
      marginTop: 16,
      borderRadius: customerRadius.pill,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    secondaryButtonText: { fontSize: 11, fontWeight: '800', color: c.primary },
    historySafe: { flex: 1, backgroundColor: c.canvas },
    historyHeader: { minHeight: 70, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: customerSpace.lg, borderBottomWidth: 1, borderBottomColor: c.border, backgroundColor: c.canvas },
    historyBack: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: customerRadius.sm, backgroundColor: c.primarySoft },
    historyHeaderCopy: { flex: 1 },
    historyHeaderTitle: { fontSize: 18, fontWeight: '900', color: c.ink },
    historyHeaderSubtitle: { fontSize: 10, color: c.muted, marginTop: 2 },
    historyBody: { flex: 1, paddingHorizontal: customerSpace.lg, paddingTop: customerSpace.sm, paddingBottom: customerSpace.md },
    historyBanner: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 11,
      padding: 13,
      borderRadius: customerRadius.md,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    historyBannerIcon: {
      width: 38,
      height: 38,
      borderRadius: customerRadius.sm,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.primarySoft,
    },
    historyBannerCopy: { flex: 1, minWidth: 0 },
    historyBannerTitle: { fontSize: 13, fontWeight: '900', color: c.ink },
    historyBannerText: { fontSize: 11, lineHeight: 16, color: c.muted, marginTop: 2 },
    filterBar: { flexGrow: 0, marginTop: 12, marginBottom: 4 },
    filterBarContent: { gap: 8, paddingRight: 8 },
    filterChip: {
      minHeight: 34,
      paddingHorizontal: 12,
      borderRadius: customerRadius.pill,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    filterChipActive: { backgroundColor: c.primary, borderColor: c.primary },
    filterChipText: { fontSize: 11, fontWeight: '800', color: c.muted },
    filterChipTextActive: { color: 'white' },
    loader: { margin: 30 },
    pressed: { opacity: 0.82 },
  });
