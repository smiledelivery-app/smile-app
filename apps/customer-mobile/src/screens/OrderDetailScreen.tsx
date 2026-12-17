import { AppText as Text, AppTextInput as TextInput } from '@makanza/mobile-ui';
import { useEffect, useState } from 'react';
import {
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type ImageStyle,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { BackHeader } from '../components/ui';
import { Ionicons } from '../components/AppIcon';
import type { CustomerOrder, DeliveryRoute, OrderTracking } from '@makanza/mobile-core';
import type { AppColors } from '../theme/colors';
import { api } from '../services/api';
import OrderTrackingMap from './OrderTrackingMap';
import { customerPalette, customerRadius, customerSpace } from '../theme/customer';
import { formatOrderNumber } from '../utils/format';
import { formatCustomerOrderStatus } from '../utils/orders';

type Props = {
  order: CustomerOrder;
  colors: AppColors;
  token: string | null;
  demoMode: boolean;
  onBack: () => void;
  onMessageRider:(rider:{id:string;name:string;phone:string|null;online:boolean})=>void;
};

const timeline = [
  ['CONFIRMED', 'Order received'],
  ['ACCEPTED_BY_VENDOR', 'Kitchen confirmed'],
  ['PREPARING', 'Being prepared'],
  ['READY_FOR_PICKUP', 'Ready · finding a rider'],
  ['RIDER_ASSIGNED', 'Rider assigned'],
  ['PICKED_UP', 'On the way'],
  ['DELIVERED', 'Delivered'],
] as const;

const step = (status: string) =>
  ({
    PENDING_PAYMENT: 0,
    CONFIRMED: 0,
    ACCEPTED_BY_VENDOR: 1,
    PREPARING: 2,
    READY_FOR_PICKUP: 3,
    RIDER_ASSIGNED: 4,
    PICKED_UP: 5,
    DELIVERED: 6,
  })[status] ?? -1;

const money = (minor: number) => `₦${(minor / 100).toLocaleString('en-NG')}`;
const itemCount = (order: CustomerOrder) => order.items.reduce((total, item) => total + item.quantity, 0);
const formatDate = (iso: string) =>
  new Date(iso).toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function OrderItemImage({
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
  const [failed, setFailed] = useState(false);

  if (uri && !failed) {
    return <Image source={{ uri }} style={imageStyle} accessibilityLabel="Ordered item" onError={() => setFailed(true)} />;
  }

  return (
    <View style={fallbackStyle}>
      <Ionicons name="restaurant-outline" size={20} color={color} />
    </View>
  );
}

export default function OrderDetailScreen({ order, colors, token, demoMode, onBack, onMessageRider }: Props) {
  const c = customerPalette(colors);
  const s = styles(colors);
  const active = step(order.status);
  const wait = order.status === 'READY_FOR_PICKUP' && ['OFFERING', 'UNASSIGNED'].includes(order.delivery?.status ?? '');
  const showTracking = ['RIDER_ASSIGNED', 'PICKED_UP'].includes(order.status);
  const statusLabel = formatCustomerOrderStatus(order);
  const dangerStatus = ['CANCELLED', 'REJECTED', 'REFUND_PENDING', 'REFUNDED', 'PAYMENT_FAILED', 'DELIVERY_EXCEPTION'].includes(order.status);
  const warningStatus = order.status === 'PENDING_PAYMENT';
  const itemCountTotal = itemCount(order);
  const showProgress = active >= 0 && !['PENDING_PAYMENT', 'PAYMENT_FAILED'].includes(order.status);
  const [tracking, setTracking] = useState<OrderTracking | null>(order.tracking ?? null);
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [trackingError, setTrackingError] = useState('');
  const [route, setRoute] = useState<DeliveryRoute | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState('');
  const [reviewRating,setReviewRating]=useState(0);const [riderRating,setRiderRating]=useState(0);const [reviewComment,setReviewComment]=useState('');const [riderComment,setRiderComment]=useState('');const [reviewSaved,setReviewSaved]=useState(false);const [reviewBusy,setReviewBusy]=useState(false);const [reviewError,setReviewError]=useState('');
  const rider =
    tracking?.riderContact ??
    (order.delivery?.riderName
      ? {
          name: order.delivery.riderName,
          phone: order.delivery.riderPhone ?? null,
          vehicleType: order.delivery.riderVehicleType ?? null,
        }
      : null);
  const chatRiderId=order.delivery?.riderId??tracking?.riderId??null;

  const callRider = () => {
    if (rider?.phone) void Linking.openURL(`tel:${rider.phone}`).catch(() => undefined);
  };
  const messageRider = () => {
    if (!rider?.phone) return;
    const phone = whatsAppNumber(rider.phone);
    if (phone) void Linking.openURL(`https://wa.me/${phone}`).catch(() => undefined);
  };

  useEffect(()=>{if(order.status!=='DELIVERED'||demoMode||!token)return;let active=true;void api.get<{id:string;vendorRating:number;riderRating:number|null;vendorComment:string|null;riderComment:string|null}|null>(`/orders/${encodeURIComponent(order.id)}/review`,token).then(review=>{if(active&&review){setReviewRating(review.vendorRating);setRiderRating(review.riderRating??0);setReviewComment(review.vendorComment??'');setRiderComment(review.riderComment??'');setReviewSaved(true);}}).catch(()=>{});return()=>{active=false;};},[order.id,order.status,demoMode,token]);
  const submitReview=async()=>{if(!token||reviewRating<1||(order.delivery?.riderId&&riderRating<1))return;setReviewBusy(true);setReviewError('');try{await api.post(`/orders/${encodeURIComponent(order.id)}/review`,{vendorRating:reviewRating,vendorComment:reviewComment,riderRating:order.delivery?.riderId?riderRating:null,riderComment:riderComment||undefined},token);setReviewSaved(true);}catch(error){setReviewError(error instanceof Error?error.message:'Could not save your review.');}finally{setReviewBusy(false);}};

  useEffect(() => {
    if (!showTracking) return;
    if (demoMode) {
      setTracking(order.tracking ?? null);
      setTrackingLoading(false);
      setTrackingError('');
      return;
    }
    if (!token) {
      setTrackingError('Sign in to view your rider’s location.');
      return;
    }
    let current = true;
    const refresh = async () => {
      if (current) setTrackingLoading(true);
      try {
        const result = await api.get<OrderTracking>(`/orders/${encodeURIComponent(order.id)}/tracking`, token);
        if (current) {
          setTracking(result);
          setTrackingError('');
        }
      } catch (reason) {
        if (current) setTrackingError(reason instanceof Error ? reason.message : 'Rider location is unavailable.');
      } finally {
        if (current) setTrackingLoading(false);
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 10000);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [demoMode, order.id, order.tracking, showTracking, token]);

  useEffect(() => {
    if (!showTracking) {
      setRoute(null);
      setRouteLoading(false);
      setRouteError('');
      return;
    }
    if (demoMode) {
      setRoute(null);
      setRouteLoading(false);
      setRouteError('');
      return;
    }
    if (!token) {
      setRoute(null);
      setRouteLoading(false);
      setRouteError('Sign in to view the live delivery route.');
      return;
    }
    let current = true;
    setRoute(null);
    setRouteError('');
    const refresh = async () => {
      if (current) setRouteLoading(true);
      try {
        const result = await api.get<DeliveryRoute>(`/orders/${encodeURIComponent(order.id)}/tracking/route`, token);
        if (current) {
          setRoute(result);
          setRouteError('');
        }
      } catch (reason) {
        if (current) {
          setRoute(null);
          setRouteError(reason instanceof Error ? reason.message : 'Delivery route is unavailable.');
        }
      } finally {
        if (current) setRouteLoading(false);
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 60000);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [demoMode, order.id, showTracking, token]);

  return (
    <View style={s.screen}>
      <BackHeader title="Order details" subtitle="Your order at a glance" colors={colors} onBack={onBack} />
      <ScrollView style={s.scroll} contentContainerStyle={s.page} showsVerticalScrollIndicator={false}>
        <View style={s.hero}>
          <View style={s.heroTop}>
            <View style={s.heroIcon}>
              <Ionicons name="receipt-outline" size={21} color={c.primary} />
            </View>
            <View style={s.heroCopy}>
              <Text numberOfLines={1} style={s.vendorName}>
                {order.vendor?.name ?? 'Your order'}
              </Text>
              <Text style={s.orderMeta}>
                #{formatOrderNumber(order.displayNumber, order.id)} · {formatDate(order.createdAt)}
              </Text>
              {order.vendor?.publicId&&<Text selectable style={s.orderMeta}>Vendor ID · {order.vendor.publicId}</Text>}
              {order.delivery?.riderPublicId&&<Text selectable style={s.orderMeta}>Rider ID · {order.delivery.riderPublicId}</Text>}
            </View>
          </View>
          <View style={s.heroBottom}>
            <View style={[s.statusBadge, dangerStatus && s.statusDanger, warningStatus && s.statusWarning]}>
              <View style={[s.statusDot, dangerStatus && s.dotDanger, warningStatus && s.dotWarning]} />
              <Text style={[s.statusText, dangerStatus && s.statusTextDanger, warningStatus && s.statusTextWarning]}>
                {statusLabel}
              </Text>
            </View>
            <View style={s.orderSummary}>
              <Text style={s.summaryItems}>
                {itemCountTotal} {itemCountTotal === 1 ? 'item' : 'items'}
              </Text>
              <Text style={s.summaryPrice}>{money(order.totalMinor)}</Text>
            </View>
          </View>
        </View>

        {order.status === 'PICKED_UP' ? (
          <View style={s.pickupDetailsCard}>
            <Text style={s.sectionEyebrow}>PICKUP ORDER DETAILS</Text>
            <Text style={s.pickupVendor}>{order.vendor?.name ?? 'Restaurant order'}</Text>
            <View style={s.pickupItems}>
              {order.items.map((item, index) => (
                <View key={item.id} style={[s.pickupItem, index > 0 && s.pickupItemDivider]}>
                  <Text style={s.pickupQuantity}>{item.quantity}×</Text>
                  <View style={s.pickupItemCopy}>
                    <Text style={s.pickupItemName}>{item.nameSnapshot}</Text>
                    {(item.addons ?? []).map(addon => (
                      <Text key={addon.id} style={s.pickupAddon}>{addon.quantity > 1 ? `${addon.quantity}× ` : ''}{addon.nameSnapshot}</Text>
                    ))}
                  </View>
                </View>
              ))}
            </View>
          </View>
        ) : showTracking && (
          <View style={s.mapWrap}>
            <Text style={s.sectionEyebrow}>LIVE DELIVERY</Text>
            <OrderTrackingMap
              tracking={tracking}
              route={route}
              routeLoading={routeLoading}
              routeError={routeError}
              loading={trackingLoading}
              error={trackingError}
              colors={colors}
            />
          </View>
        )}

        {showTracking && rider && (
          <View style={s.riderCard}>
            <View style={s.riderTop}>
              <View style={s.riderAvatar}>
                <Text style={s.avatarText}>{rider.name.trim().slice(0, 1).toUpperCase()}</Text>
              </View>
              <View style={s.riderCopy}>
                <Text style={s.cardEyebrow}>YOUR RIDER</Text>
                <Text style={s.riderName}>{rider.name}</Text>
                {chatRiderId&&<Text selectable style={s.riderMeta}>Rider ID · {order.delivery?.riderPublicId??tracking?.riderPublicId??chatRiderId}</Text>}
                <Text style={s.riderMeta}>
                  {rider.vehicleType ? `${rider.vehicleType.replace(/_/g, ' ').toLowerCase()} · ` : ''}
                  On the way with your order
                </Text>
              </View>
            </View>
            {rider.phone && (
              <View style={s.contactActions}>
                <Pressable accessibilityRole="button" onPress={callRider} style={s.contactButton}>
                  <Ionicons name="call-outline" size={16} color="white" />
                  <Text style={s.contactButtonText}>Call rider</Text>
                </Pressable>
                <Pressable accessibilityRole="button" onPress={messageRider} style={s.messageButton}>
                  <Ionicons name="logo-whatsapp" size={16} color={c.primary} />
                  <Text style={s.messageButtonText}>WhatsApp</Text>
                </Pressable>
              </View>
            )}
            {token&&!demoMode&&chatRiderId&&<Pressable accessibilityRole="button" accessibilityLabel={`Message ${rider.name} about this order`} onPress={()=>onMessageRider({id:chatRiderId,name:rider.name,phone:rider.phone,online:Boolean(tracking?.rider)})} style={s.chatButton}>
              <Ionicons name="chatbubble-ellipses-outline" size={18} color={c.primary}/>
              <Text style={s.chatButtonText}>Message rider</Text>
            </Pressable>}
          </View>
        )}

        {order.status==='DELIVERED'&&!demoMode&&token&&<View style={s.riderCard}>
          <Text style={s.cardEyebrow}>YOUR FEEDBACK</Text><Text style={s.riderName}>Rate the vendor</Text>
          <View style={{flexDirection:'row',gap:8,marginTop:7}}>{[1,2,3,4,5].map(value=><Pressable key={`vendor-${value}`} accessibilityRole="button" accessibilityLabel={`Rate vendor ${value} stars`} onPress={()=>!reviewSaved&&setReviewRating(value)}><Ionicons name={value<=reviewRating?'star':'star-outline'} size={27} color={c.accent}/></Pressable>)}</View>
          <TextInput editable={!reviewSaved} value={reviewComment} onChangeText={setReviewComment} placeholder="Comment about the vendor (optional)" multiline maxLength={1000} style={{minHeight:42,marginTop:8,padding:9,borderWidth:1,borderColor:c.border,borderRadius:9,color:c.ink}}/>
          {order.delivery?.riderId&&<><Text style={[s.riderMeta,{marginTop:12}]}>Rate your rider</Text><View style={{flexDirection:'row',gap:8,marginTop:7}}>{[1,2,3,4,5].map(value=><Pressable key={`rider-${value}`} accessibilityRole="button" accessibilityLabel={`Rate rider ${value} stars`} onPress={()=>!reviewSaved&&setRiderRating(value)}><Ionicons name={value<=riderRating?'star':'star-outline'} size={27} color={c.accent}/></Pressable>)}</View><TextInput editable={!reviewSaved} value={riderComment} onChangeText={setRiderComment} placeholder="Comment about the rider (optional)" multiline maxLength={1000} style={{minHeight:42,marginTop:8,padding:9,borderWidth:1,borderColor:c.border,borderRadius:9,color:c.ink}}/></>}
          {reviewError?<Text style={{color:'#a44232',marginTop:8}}>{reviewError}</Text>:null}
          {reviewSaved?<Text style={[s.riderMeta,{marginTop:10}]}>Thanks, your review has been saved.</Text>:<Pressable accessibilityRole="button" disabled={reviewBusy||reviewRating<1||Boolean(order.delivery?.riderId&&riderRating<1)} onPress={()=>void submitReview()} style={{minHeight:43,alignItems:'center',justifyContent:'center',marginTop:12,borderRadius:10,backgroundColor:c.primary,opacity:reviewBusy||reviewRating<1||Boolean(order.delivery?.riderId&&riderRating<1)?0.55:1}}><Text style={{color:'white',fontWeight:'800'}}>{reviewBusy?'Saving review…':'Submit review'}</Text></Pressable>}
        </View>}

        {showProgress && (
          <View style={s.card}>
            <View style={s.sectionHeader}>
              <View>
                <Text style={s.sectionTitle}>Delivery progress</Text>
                <Text style={s.sectionSubtitle}>
                  {wait ? 'We’re finding a nearby rider for your order.' : 'We’ll keep this updated as your order moves.'}
                </Text>
              </View>
              {showTracking && (
                <View style={s.liveBadge}>
                  <View style={s.liveDot} />
                  <Text style={s.liveText}>LIVE</Text>
                </View>
              )}
            </View>
            <View style={s.timeline}>
              {timeline.map(([key, label], index) => {
                const reached = index < active;
                const current = index === active;
                const detail = current
                  ? wait
                    ? 'Your order is ready while we find a nearby rider.'
                    : key === 'RIDER_ASSIGNED'
                      ? `Rider assigned${order.delivery?.riderName ? `: ${order.delivery.riderName}` : ''}.`
                      : key === 'PICKED_UP'
                        ? 'The rider has collected your order and is on the way.'
                        : key === 'DELIVERED'
                          ? 'Your order has been handed over.'
                          : `${label}.`
                  : null;
                return (
                  <View key={key} style={s.stage}>
                    <View style={s.stageTrack}>
                      <View style={[s.stageDot, reached && s.stageDotDone, current && s.stageDotCurrent]}>
                        {reached && <Ionicons name="checkmark" size={10} color="white" />}
                      </View>
                      {index < timeline.length - 1 && <View style={[s.stageLine, reached && s.stageLineDone]} />}
                    </View>
                    <View style={s.stageCopy}>
                      <Text style={[s.stageTitle, !reached && !current && s.stageFuture]}>{label}</Text>
                      {detail && <Text style={s.stageDetail}>{detail}</Text>}
                    </View>
                  </View>
                );
              })}
            </View>
          </View>
        )}

        {order.deliveryCode && (
          <View style={s.codeCard}>
            <View style={s.codeHeader}>
              <View style={s.codeIcon}>
                <Ionicons name="shield-checkmark-outline" size={19} color={c.primary} />
              </View>
              <View style={s.codeCopy}>
                <Text style={s.sectionTitle}>Delivery code</Text>
                <Text style={s.codeHint}>Share this with your rider only when your order arrives.</Text>
              </View>
            </View>
            <Text style={s.codeValue}>{order.deliveryCode}</Text>
          </View>
        )}

        <View style={s.card}>
          <View style={s.sectionHeader}>
            <View>
              <Text style={s.sectionTitle}>Your items</Text>
              <Text style={s.sectionSubtitle}>
                {itemCountTotal} {itemCountTotal === 1 ? 'item' : 'items'} from {order.vendor?.name ?? 'this kitchen'}
              </Text>
            </View>
          </View>
          {order.items.map((item, index) => {
            const addonsTotal = (item.addons ?? []).reduce((sum, addon) => sum + addon.unitPriceMinor * addon.quantity, 0);
            return (
              <View key={item.id} style={[s.productRow, index > 0 && s.productDivider]}>
                <OrderItemImage
                  uri={item.product?.imageUrl ?? null}
                  imageStyle={s.itemImage}
                  fallbackStyle={s.itemImageFallback}
                  color={c.primary}
                />
                <View style={s.productCopy}>
                  <View style={s.productHeading}>
                    <Text numberOfLines={2} style={s.productName}>
                      {item.quantity} × {item.nameSnapshot}
                    </Text>
                    <Text style={s.productPrice}>{money((item.unitPriceMinor + addonsTotal) * item.quantity)}</Text>
                  </View>
                  {item.addons?.map(addon => (
                    <Text key={addon.id} style={s.addonText}>
                      + {addon.quantity * item.quantity} × {addon.nameSnapshot}
                    </Text>
                  ))}
                </View>
              </View>
            );
          })}
          <View style={s.feeBreakdown}>
            {order.subtotalMinor !== undefined && <PriceRow label="Items subtotal" value={money(order.subtotalMinor)} style={s} />}
            {order.deliveryFeeMinor !== undefined && (
              <PriceRow
                label={`Rider delivery fee${typeof order.deliveryDistanceMeters === 'number' ? ` · ${(order.deliveryDistanceMeters / 1000).toFixed(1)} km` : ''}`}
                value={money(order.deliveryFeeMinor)}
                style={s}
              />
            )}
            {order.serviceFeeMinor !== undefined && order.serviceFeeMinor > 0 && (
              <PriceRow label="Service charge" value={money(order.serviceFeeMinor)} style={s} />
            )}
            <View style={s.totalRow}>
              <Text style={s.totalLabel}>Order total</Text>
              <Text style={s.totalPrice}>{money(order.totalMinor)}</Text>
            </View>
          </View>
        </View>

        {order.events.length > 0 && (
          <View style={s.card}>
            <View style={s.sectionHeader}>
              <View>
                <Text style={s.sectionTitle}>Order activity</Text>
                <Text style={s.sectionSubtitle}>Updates from the kitchen and delivery team</Text>
              </View>
            </View>
            {order.events.map((event, index) => (
              <View key={event.id} style={[s.eventRow, index > 0 && s.productDivider]}>
                <View style={s.eventIcon}>
                  <Ionicons name="checkmark" size={12} color={index === order.events.length - 1 ? 'white' : c.primary} />
                </View>
                <View style={s.eventCopy}>
                  <Text style={s.eventTitle}>{event.status.replace(/_/g, ' ').toLowerCase()}</Text>
                  <Text style={s.eventDate}>{formatDate(event.createdAt)}</Text>
                  {event.note && <Text style={s.eventNote}>{event.note}</Text>}
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function PriceRow({
  label,
  value,
  style,
}: {
  label: string;
  value: string;
  style: ReturnType<typeof styles>;
}) {
  return (
    <View style={style.feeRow}>
      <Text style={style.feeLabel}>{label}</Text>
      <Text style={style.feeValue}>{value}</Text>
    </View>
  );
}

const styles = (colors: AppColors) => {
  const c = customerPalette(colors);
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.canvas },
    scroll: { flex: 1 },
    page: { padding: customerSpace.lg, paddingBottom: customerSpace.xxl, gap: customerSpace.sm },
    hero: { padding: 14, borderRadius: customerRadius.lg, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
    heroTop: { flexDirection: 'row', alignItems: 'center', gap: 11 },
    heroIcon: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: customerRadius.md, backgroundColor: c.primarySoft },
    heroCopy: { flex: 1, minWidth: 0 },
    vendorName: { fontSize: 16, fontWeight: '900', color: c.ink },
    orderMeta: { fontSize: 10, lineHeight: 15, fontWeight: '600', color: c.muted, marginTop: 3 },
    heroBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 13, paddingTop: 11, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
    statusBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1, paddingHorizontal: 9, paddingVertical: 6, borderRadius: customerRadius.pill, backgroundColor: c.primarySoft },
    statusDanger: { backgroundColor: c.accentSoft },
    statusWarning: { backgroundColor: c.accentSoft },
    statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: c.primary },
    dotDanger: { backgroundColor: c.danger },
    dotWarning: { backgroundColor: c.warning },
    statusText: { flexShrink: 1, fontSize: 9, fontWeight: '900', color: c.primary },
    statusTextDanger: { color: c.danger },
    statusTextWarning: { color: c.warning },
    orderSummary: { alignItems: 'flex-end' },
    summaryItems: { fontSize: 9, fontWeight: '700', color: c.muted },
    summaryPrice: { fontSize: 16, fontWeight: '900', color: c.ink, marginTop: 1 },
    mapWrap: { gap: 8 },
    pickupDetailsCard: { gap: 7, padding: 14, borderRadius: customerRadius.lg, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
    pickupVendor: { fontSize: 15, fontWeight: '900', color: c.ink },
    pickupItems: { marginTop: 4 },
    pickupItem: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 9 },
    pickupItemDivider: { borderTopWidth: 1, borderTopColor: c.border },
    pickupQuantity: { minWidth: 30, fontSize: 12, fontWeight: '900', color: c.primary },
    pickupItemCopy: { flex: 1, gap: 3 },
    pickupItemName: { fontSize: 12, fontWeight: '800', color: c.ink },
    pickupAddon: { fontSize: 10, color: c.muted },
    sectionEyebrow: { fontSize: 9, fontWeight: '900', letterSpacing: 1, color: c.primary, marginTop: 3 },
    card: { padding: 14, borderWidth: 1, borderColor: c.border, borderRadius: customerRadius.lg, backgroundColor: c.surface },
    sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 12 },
    sectionTitle: { fontSize: 14, fontWeight: '900', color: c.ink },
    sectionSubtitle: { fontSize: 10, lineHeight: 15, color: c.muted, marginTop: 3 },
    liveBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 5, borderRadius: customerRadius.pill, backgroundColor: c.primarySoft },
    liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: c.primary },
    liveText: { fontSize: 8, fontWeight: '900', letterSpacing: 0.6, color: c.primary },
    timeline: { paddingTop: 1 },
    stage: { flexDirection: 'row', gap: 10, minHeight: 34 },
    stageTrack: { width: 16, alignItems: 'center' },
    stageDot: { width: 11, height: 11, alignItems: 'center', justifyContent: 'center', borderRadius: customerRadius.pill, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface, zIndex: 2 },
    stageDotDone: { backgroundColor: c.primary, borderColor: c.primary },
    stageDotCurrent: { width: 13, height: 13, borderRadius: customerRadius.pill, backgroundColor: c.accent, borderColor: c.accent },
    stageLine: { position: 'absolute', top: 11, width: 2, height: 26, backgroundColor: c.border },
    stageLineDone: { backgroundColor: c.primary },
    stageCopy: { flex: 1, paddingBottom: 8 },
    stageTitle: { fontSize: 11, fontWeight: '800', color: c.ink },
    stageFuture: { color: c.muted, fontWeight: '600' },
    stageDetail: { fontSize: 10, lineHeight: 15, color: c.muted, marginTop: 3 },
    riderCard: { padding: 13, borderRadius: customerRadius.lg, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface },
    riderTop: { flexDirection: 'row', alignItems: 'center', gap: 11 },
    riderAvatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: c.primarySoft },
    avatarText: { fontSize: 18, fontWeight: '900', color: c.primary },
    riderCopy: { flex: 1, minWidth: 0 },
    cardEyebrow: { fontSize: 8, fontWeight: '900', letterSpacing: 0.8, color: c.primary },
    riderName: { fontSize: 14, fontWeight: '900', color: c.ink, marginTop: 2 },
    riderMeta: { fontSize: 10, lineHeight: 14, color: c.muted, marginTop: 2 },
    contactActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
    contactButton: { flex: 1, minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: customerRadius.sm, backgroundColor: c.primary },
    contactButtonText: { fontSize: 10, fontWeight: '900', color: 'white' },
    messageButton: { flex: 1, minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: customerRadius.sm, backgroundColor: c.primarySoft },
    messageButtonText: { fontSize: 10, fontWeight: '900', color: c.primary },
    chatButton:{minHeight:44,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:8,marginTop:8,borderRadius:customerRadius.sm,backgroundColor:c.primarySoft},
    chatButtonText:{fontSize:12,fontWeight:'900',color:c.primary},
    codeCard: { padding: 14, borderRadius: customerRadius.lg, backgroundColor: c.accentSoft },
    codeHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    codeIcon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: customerRadius.sm, backgroundColor: c.surface },
    codeCopy: { flex: 1 },
    codeHint: { fontSize: 10, lineHeight: 14, color: c.muted, marginTop: 2 },
    codeValue: { fontSize: 28, lineHeight: 34, fontWeight: '900', letterSpacing: 6, color: c.ink, marginTop: 9 },
    productRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 10 },
    productDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
    itemImage: { width: 48, height: 48, borderRadius: customerRadius.sm, backgroundColor: c.surfaceAlt },
    itemImageFallback: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: customerRadius.sm, backgroundColor: c.primarySoft },
    productCopy: { flex: 1, minWidth: 0 },
    productHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
    productName: { flex: 1, fontSize: 11, lineHeight: 16, fontWeight: '800', color: c.ink },
    productPrice: { fontSize: 11, fontWeight: '900', color: c.ink },
    addonText: { fontSize: 9, lineHeight: 14, color: c.muted, marginTop: 3 },
    feeBreakdown: { paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
    feeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, paddingVertical: 5 },
    feeLabel: { flex: 1, fontSize: 10, color: c.muted },
    feeValue: { fontSize: 10, fontWeight: '700', color: c.ink },
    totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 10, marginTop: 4, borderTopWidth: 1, borderTopColor: c.border },
    totalLabel: { fontSize: 12, fontWeight: '900', color: c.ink },
    totalPrice: { fontSize: 16, fontWeight: '900', color: c.primary },
    eventRow: { flexDirection: 'row', gap: 10, paddingVertical: 10 },
    eventIcon: { width: 22, height: 22, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: c.primarySoft },
    eventCopy: { flex: 1 },
    eventTitle: { fontSize: 11, fontWeight: '800', color: c.ink, textTransform: 'capitalize' },
    eventDate: { fontSize: 9, color: c.muted, marginTop: 2 },
    eventNote: { fontSize: 10, lineHeight: 14, color: c.muted, marginTop: 3 },
  });
};

const whatsAppNumber = (phone: string) => {
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('0')) digits = `234${digits.slice(1)}`;
  return digits.length >= 10 ? digits : '';
};
