import { AppText as Text } from '@makanza/mobile-ui';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, View } from 'react-native';
import type { DeliveryRoute, RiderDelivery } from '@makanza/mobile-core';
import { api } from '../services/api';
import type { AppColors } from '../theme/colors';

function ActiveDeliveryRouteMap({ routeUrl, status, token, colors: c }: { routeUrl: string; status: string; token: string; colors: AppColors }) {
  const [route, setRoute] = useState<DeliveryRoute | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setRoute(null);
    const refresh = async () => {
      try {
        const result = await api.get<DeliveryRoute>(routeUrl, token);
        if (active) { setRoute(result); setError(''); }
      } catch (reason) {
        if (active) {
          setRoute(null);
          setError(reason instanceof Error ? reason.message : 'Route details are unavailable.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 60000);
    return () => { active = false; clearInterval(timer); };
  }, [routeUrl, status, token]);

  const destination = route?.destination;
  const leg = route?.leg ?? (status === 'PICKED_UP' ? 'DROPOFF' : 'PICKUP');

  return <View style={[styles.wrap, { backgroundColor: c.cream, borderColor: c.line }]}>
    <View style={styles.mapFallback}>
      <Text style={[styles.fallbackTitle, { color: c.ink }]}>Route map</Text>
      <Text style={[styles.fallbackCopy, { color: c.muted }]}>Interactive Google Maps are available in the iOS and Android apps.</Text>
    </View>
    <View style={styles.routeMeta}>
      <View style={styles.routeCopy}>
        <Text style={[styles.leg, { color: c.green }]}>{leg === 'DROPOFF' ? 'TO CUSTOMER' : 'TO PICKUP'}</Text>
        <Text style={[styles.distance, { color: c.ink }]}>{route ? `${(route.distanceMeters / 1000).toFixed(1)} km · ${route.durationSeconds === null ? 'ETA unavailable' : `${Math.max(1, Math.round(route.durationSeconds / 60))} min`}` : loading ? 'Calculating Google route…' : error || 'Route details unavailable.'}</Text>
      </View>
      {destination && <Pressable accessibilityRole="button" onPress={() => void Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${destination.latitude},${destination.longitude}&travelmode=driving`)} style={[styles.navigate, { backgroundColor: c.green }]}><Text style={styles.navigateText}>Navigate</Text></Pressable>}
    </View>
    {loading && <ActivityIndicator style={styles.loader} color={c.green}/>}
  </View>;
}

export default function DeliveryMap({ delivery, token, colors }: { delivery: RiderDelivery; token: string; colors: AppColors }) {
  return <ActiveDeliveryRouteMap routeUrl={`/rider/deliveries/${encodeURIComponent(delivery.id)}/route`} status={delivery.status} token={token} colors={colors} />;
}

export function VendorDeliveryRouteMap({ orderId, status, token, colors }: { orderId: string; status: string; token: string; colors: AppColors }) {
  return <ActiveDeliveryRouteMap routeUrl={`/vendor/orders/${encodeURIComponent(orderId)}/route`} status={status} token={token} colors={colors} />;
}

const styles = StyleSheet.create({
  wrap: { overflow: 'hidden', borderWidth: 1, borderRadius:0, marginTop: 5 },
  mapFallback: { minHeight: 112, padding: 15, justifyContent: 'center' },
  fallbackTitle: { fontSize: 15, fontWeight: '900' },
  fallbackCopy: { fontSize: 12, lineHeight: 18, marginTop: 4 },
  routeMeta: { minHeight: 52, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  routeCopy: { flex: 1 },
  leg: { fontSize: 10, fontWeight: '900', letterSpacing: .8 },
  distance: { fontSize: 12, fontWeight: '700', marginTop: 3 },
  navigate: { borderRadius:0, paddingHorizontal: 13, paddingVertical: 10 },
  navigateText: { color: 'white', fontSize: 11, fontWeight: '900' },
  loader: { position: 'absolute', top: 12, right: 12 },
});
