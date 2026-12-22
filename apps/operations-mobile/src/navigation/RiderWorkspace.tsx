import { AppText as Text } from '@makanza/mobile-ui';
import { CancellationReasonModal, type CancellationReason } from '@makanza/mobile-ui';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Animated, BackHandler, Easing, Image, Linking, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatOrderNumber, type RiderDelivery, type RiderOffer, type RiderProfile } from '@makanza/mobile-core';
import type { AppColors } from '../theme/colors';
import type { RiderTab } from './RoleTabBar';
import RoleTabBar from './RoleTabBar';
import RiderProfileScreen from './RiderProfileScreen';
import RiderWalletScreen from '../rider/RiderWalletScreen';
import RiderDeliverySummary from '../rider/RiderDeliverySummary';
import PrimaryButton from '../components/PrimaryButton';
import FormField from '../components/FormField';
import DeliveryRiderIllustration from '../components/DeliveryRiderIllustration';
import OfferCard from '../rider/OfferCard';
import DeliveryMap from '../rider/DeliveryMap';
import { Ionicons } from '../components/AppIcon';
import OperationsNotificationsScreen, { type OperationsNotification } from './OperationsNotificationsScreen';
import RiderChatScreen from '../rider/chat/ChatScreen';

type RiderApplicationDraft={dateOfBirth:string;nin:string;ninDocumentPublicId:string;ninDocumentVersion:string;ninDocumentName:string;profileImagePublicId:string;profileImageUrl:string;plateNumber:string;residentialAddress:string;guarantorName:string;guarantorNin:string;guarantorAddress:string;accountNumber:string;bankCode:string};
type PickupRequest={id:string;displayNumber:number;status:string;itemDescription:string;imageUrl:string|null;pickupAddress:string;deliveryAddress:string;pickupContactName:string;pickupContactPhone:string;deliveryContactName:string;deliveryContactPhone:string;deliveryFeeMinor:number;distanceMeters:number;deliveryOtpSentAt:string|null};
type Props = {
  token: string; user: import('@makanza/mobile-core').Session['user']; name: string; authorized: boolean; profile: RiderProfile | null; offers: RiderOffer[]; deliveries: RiderDelivery[];
  pickupRequests:PickupRequest[];onMarkPickupRequest:(id:string)=>void;onVerifyPickupRequest:(id:string,code:string)=>void;
  notifications:OperationsNotification[];unreadNotifications:number;notificationsLoading:boolean;notificationsError:string;notificationsOpenSignal:number;activeDeliverySignal?:number;
  onReloadNotifications:()=>void;onReadNotification:(item:OperationsNotification)=>void;onReadAllNotifications:()=>void;
  loading: boolean; busy: string; error: string; notice: string; applicationError:string; applicationNotice:string; locationMessage: string; locationSharing: boolean;
  locationPermissionNeeded: boolean; vehicleType: string; serviceArea: string; termsAccepted: boolean;
  riderApplication:RiderApplicationDraft;
  onRiderApplicationChange:(key:keyof RiderApplicationDraft,value:string)=>void;
  completionCodes: Record<string, string>; colors: AppColors;
  onCancel:(deliveryId:string,reason:CancellationReason,details:string)=>void;
  onReload: () => void; onAvailability: (available: boolean) => void; onAccept: (offer: RiderOffer) => void;
  onReject: (offer: RiderOffer) => void;
  onComplete: (delivery: RiderDelivery) => void; onPickup: (delivery: RiderDelivery) => void; onCode: (deliveryId: string, code: string) => void;
  onShareLocation: () => void; onOpenSettings: () => void; onVehicle: (value: string) => void;
  onArea: (value: string) => void; onTerms: () => void; onApply: () => void; onSignOut: () => void; onAccountDeleted: () => void;
  onTheme: () => void; autoRefresh: boolean; newsletter: boolean; onAutoRefresh: (value:boolean)=>void; onNewsletter: (value:boolean)=>void; onProfileSaved: (name: string, phone: string) => void;
};

export default function RiderWorkspace(p: Props) {
  const [tab, setTab] = useState<RiderTab>('home');
  const [activityTab,setActivityTab]=useState<'pending'|'ongoing'>('pending');
  const tabHistory=useRef<RiderTab[]>([]);
  const navigateToTab=(next:RiderTab)=>{if(next===tab)return;if(next==='home')tabHistory.current=[];else tabHistory.current=[...tabHistory.current.slice(-19),tab];setTab(next);};
  const [notificationsOpen,setNotificationsOpen]=useState(false);
  const [chatDeliveryId,setChatDeliveryId]=useState<string|null>(null);
  const [chatPeer,setChatPeer]=useState<'customer'|'vendor'>('customer');
  const [previewAvailable,setPreviewAvailable]=useState(false);
  const [pickupProofCodes,setPickupProofCodes]=useState<Record<string,string>>({});
  const c = p.colors; const s = styles(c);const dashboard=dashboardStyles(c);
  useEffect(()=>{const subscription=BackHandler.addEventListener('hardwareBackPress',()=>{if(notificationsOpen){setNotificationsOpen(false);return true;}const previous=tabHistory.current.pop();if(previous){setTab(previous);return true;}return false;});return()=>subscription.remove();},[notificationsOpen]);
  useEffect(()=>{if(p.notificationsOpenSignal>0)setNotificationsOpen(true);},[p.notificationsOpenSignal]);
  useEffect(()=>{if((p.activeDeliverySignal??0)>0)setTab('home');},[p.activeDeliverySignal]);
  const approved = p.profile?.status === 'APPROVED';
  const active = p.deliveries.filter(item => item.status === 'ASSIGNED' || item.status === 'PICKED_UP');
  const status = p.profile?.status ?? 'NOT APPLIED';
  const online=approved?Boolean(p.profile?.available):previewAvailable;
  if(notificationsOpen)return <OperationsNotificationsScreen items={p.notifications} unreadCount={p.unreadNotifications} loading={p.notificationsLoading} error={p.notificationsError} colors={c} onBack={()=>setNotificationsOpen(false)} onRefresh={p.onReloadNotifications} onReadAll={p.onReadAllNotifications} onOpen={item=>{
    p.onReadNotification(item);
    setNotificationsOpen(false);
    const chatDelivery=item.type==='CHAT_MESSAGE'?p.deliveries.find(delivery=>delivery.order.id===item.orderId):undefined;
    if(chatDelivery){setChatPeer(item.title.toLowerCase().includes('vendor')?'vendor':'customer');setChatDeliveryId(chatDelivery.id);return;}
    navigateToTab(item.type==='RIDER_OFFER'?'offers':'deliveries');
  }}/>;
  if(chatDeliveryId){
    const delivery=p.deliveries.find(item=>item.id===chatDeliveryId);
    if(delivery)return <RiderChatScreen
      token={p.token}
      orderId={delivery.order.id}
      peer={chatPeer}
      viewerRole="rider"
      customerName={chatPeer==='vendor'?delivery.order.vendor.name:delivery.order.customer?.name??'Customer'}
      customerPhone={chatPeer==='vendor'?null:delivery.order.customer?.phone??null}
      orderContext={`Order #${delivery.order.displayNumber??delivery.order.id.slice(-8)} · ${delivery.status.replaceAll('_',' ')}`}
      chatClosed={!['ASSIGNED','PICKED_UP'].includes(delivery.status)}
      colors={c}
      onBack={()=>setChatDeliveryId(null)}
    />;
    return <View style={[s.flex,{alignItems:'center',justifyContent:'center',gap:12,backgroundColor:c.paper}]}>
      <Text style={{color:c.muted,fontSize:13}}>This delivery is no longer available.</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Back to deliveries" onPress={()=>setChatDeliveryId(null)} style={{minHeight:44,justifyContent:'center',paddingHorizontal:16}}>
        <Text style={{color:c.green,fontSize:13,fontWeight:'800'}}>Back to deliveries</Text>
      </Pressable>
    </View>;
  }
  return <View style={s.flex}>
    {tab==='home'&&<RiderHomeHeader name={p.name} online={online} disabled={approved&&p.busy==='availability'} unreadCount={p.unreadNotifications} colors={c} onNotifications={()=>setNotificationsOpen(true)} onTheme={p.onTheme} onAvailability={()=>approved?p.onAvailability(!online):setPreviewAvailable(value=>!value)}/>}
    {tab==='offers'&&<View style={s.fixedHeading}><Heading eyebrow="DELIVERY OPPORTUNITIES" title="Offers" body="Offers sent to eligible riders nearby." c={c}/></View>}
    <View style={s.flex}>
      {tab==='home'&&<ScrollView contentContainerStyle={s.homeContent} refreshControl={<RefreshControl refreshing={p.loading} onRefresh={p.onReload} tintColor={c.green} colors={[c.green]}/> }>
        {p.notice?<Text style={s.notice}>{p.notice}</Text>:null}
        {p.locationPermissionNeeded?<LocationPermissionNote message={p.locationMessage} onOpenSettings={p.onOpenSettings} c={c}/>:null}
        {p.error?<OrderSectionNote text={p.error} c={c} error/>:null}
        <View style={{flexDirection:'row',padding:4,backgroundColor:c.mint,borderRadius:10}}>{(['pending','ongoing'] as const).map(key=><Pressable key={key} accessibilityRole="tab" accessibilityState={{selected:activityTab===key}} onPress={()=>setActivityTab(key)} style={{flex:1,minHeight:44,alignItems:'center',justifyContent:'center',borderRadius:7,backgroundColor:activityTab===key?c.green:'transparent'}}><Text style={{color:activityTab===key?'#FFFFFF':c.green,fontWeight:activityTab===key?'800':'600',fontSize:14}}>{key==='pending'?'Pending Orders':`Ongoing Orders (${active.length})`}</Text></Pressable>)}</View>
        {activityTab==='pending'&&!online&&<MotorbikeEmpty message="You are offline" c={c}/>}
        {activityTab==='pending'&&online&&!approved&&<MotorbikeEmpty message="Rider access is pending" c={c}/>}
        {activityTab==='pending'&&online&&approved&&p.loading&&<ActivityIndicator style={s.loader} color={c.green}/>}
        {activityTab==='pending'&&online&&approved&&!p.loading&&p.offers.map(offer=><OfferCard key={offer.id} offer={offer} busy={p.busy===offer.id} dark={c.isDark} colors={c} onAccept={p.onAccept} onReject={p.onReject}/>)}
        {activityTab==='pending'&&online&&approved&&!p.loading&&!p.offers.length&&<MotorbikeEmpty message="No Pending Orders" c={c} deliveryIllustration/>}
        {activityTab==='ongoing'&&active.length>0&&<><Text style={{color:c.muted,fontSize:11,fontWeight:'800',paddingHorizontal:8}}>ACTIVE DELIVERIES · {active.length}/5 · routes grouped by proximity</Text>{active.map(delivery=><OngoingOrderCard key={delivery.id} delivery={delivery} token={p.token} colors={c} busy={p.busy===delivery.id} completionCode={p.completionCodes[delivery.id]??''} onCompletionCode={value=>p.onCode(delivery.id,value)} onPickup={()=>p.onPickup(delivery)} onComplete={()=>p.onComplete(delivery)} onRefresh={p.onReload} onCancel={(reason,details)=>p.onCancel(delivery.id,reason,details)} onMessageCustomer={()=>{setChatPeer('customer');setChatDeliveryId(delivery.id);}} onMessageVendor={()=>{setChatPeer('vendor');setChatDeliveryId(delivery.id);}}/>)}</>}
        {activityTab==='ongoing'&&p.pickupRequests.map(request=>{const code=pickupProofCodes[request.id]??'';return <View key={request.id} style={{padding:14,borderRadius:12,borderWidth:1,borderColor:c.line,backgroundColor:c.card,gap:8}}><Text style={{color:c.green,fontSize:10,fontWeight:'900',letterSpacing:.7}}>CUSTOMER PICKUP #{request.displayNumber}</Text><Text style={{color:c.ink,fontSize:14,fontWeight:'900'}}>{request.itemDescription}</Text>{request.imageUrl?<Image accessibilityLabel="Pickup item photo" source={{uri:request.imageUrl}} resizeMode="cover" style={{width:160,height:120,borderRadius:10,backgroundColor:c.surfaceAlt}}/>:<Text style={{color:c.muted,fontSize:11}}>No item photo</Text>}<Text style={{color:c.muted,fontSize:11,lineHeight:17}}>Pickup contact: {request.pickupContactName} · {request.pickupContactPhone}{'\n'}{request.pickupAddress}{'\n'}Deliver to: {request.deliveryContactName} · {request.deliveryContactPhone}{'\n'}{request.deliveryAddress}</Text>{request.status==='RIDER_ASSIGNED'?<PrimaryButton title={p.busy===request.id?'Confirming pickup...':'Confirm pickup & text recipient'} disabled={p.busy===request.id} onPress={()=>p.onMarkPickupRequest(request.id)}/>:<><Text style={{color:c.green,fontSize:11,fontWeight:'700'}}>The system texted the delivery code to the recipient. It stays valid until delivery is verified.</Text><FormField label='Recipient delivery code' value={code} onChangeText={value=>setPickupProofCodes(current=>({...current,[request.id]:value.replace(/\D/g,'').slice(0,4)}))} placeholder='4-digit code' keyboardType='number-pad' dark={c.isDark}/><PrimaryButton title={p.busy===request.id?'Verifying...':'Verify delivery code'} disabled={p.busy===request.id||!/^\d{4}$/.test(code)} onPress={()=>p.onVerifyPickupRequest(request.id,code)}/></>}</View>;})}
        {activityTab==='ongoing'&&!active.length&&!p.pickupRequests.length&&<MotorbikeEmpty message="No Ongoing Orders" c={c} deliveryIllustration/>}
      </ScrollView>}
      {tab==='offers'&&<ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={p.loading} onRefresh={p.onReload} tintColor={c.green} colors={[c.green]}/> }><RiderDeliverySnapshot activeCount={active.length} offerCount={p.offers.length} deliveryCount={p.deliveries.length} loading={p.loading} onRefresh={p.onReload} colors={c}/>{p.notice?<Text style={s.notice}>{p.notice}</Text>:null}{p.locationPermissionNeeded?<LocationPermissionNote message={p.locationMessage} onOpenSettings={p.onOpenSettings} c={c}/>:null}{p.error?<OrderSectionNote text={p.error} c={c} error/>:null}{!online?<Empty title="You're offline" body="Go online to receive available offers." c={c}/>:approved&&p.loading?<ActivityIndicator style={s.loader} color={c.green}/>:approved&&p.offers.length?p.offers.map(offer=><OfferCard key={offer.id} offer={offer} busy={p.busy===offer.id} dark={c.isDark} colors={c} onAccept={p.onAccept} onReject={p.onReject}/>):approved?<SearchingForOrders c={c}/>:<Empty title="No new orders" body="New delivery offers will appear here when available." c={c}/>}</ScrollView>}
      {tab==='deliveries'&&<RiderDeliverySummary deliveries={approved?p.deliveries:[]} loading={approved&&p.loading} error={approved?p.error:''} colors={c} onRetry={p.onReload}/>}
      {tab==='wallet'&&<RiderWalletScreen token={p.token} colors={c}/>}
      {tab==='account'&&<RiderProfileScreen token={p.token} user={p.user} riderId={p.profile?.publicId??null} colors={c} dark={c.isDark} busy={p.busy} autoRefresh={p.autoRefresh} newsletter={p.newsletter} status={status} applicationError={p.applicationError} applicationNotice={p.applicationNotice} profileImageUrl={p.profile?.profileImageUrl} vehicleType={p.vehicleType} serviceArea={p.serviceArea} termsAccepted={p.termsAccepted} riderApplication={p.riderApplication} onRiderApplicationChange={p.onRiderApplicationChange} locationSharing={p.locationSharing} onTheme={p.onTheme} onAutoRefresh={p.onAutoRefresh} onNewsletter={p.onNewsletter} onSignOut={p.onSignOut} onAccountDeleted={p.onAccountDeleted} onVehicle={p.onVehicle} onArea={p.onArea} onTerms={p.onTerms} onApply={p.onApply} onProfileSaved={p.onProfileSaved}/>}
    </View>
    <RoleTabBar role="RIDER" active={tab} onSelect={value=>navigateToTab(value as RiderTab)} colors={c}/>
  </View>;
}

function RiderHomeHeader({name,online,disabled,unreadCount,colors,onNotifications,onTheme,onAvailability}:{name:string;online:boolean;disabled:boolean;unreadCount:number;colors:AppColors;onNotifications:()=>void;onTheme:()=>void;onAvailability:()=>void}){
  const s=dashboardStyles(colors);
  const firstName=name.trim().split(/\s+/)[0]||'Rider';
  return <View style={s.homeHeader}>
    <View style={s.homeHeaderTop}>
      <View style={s.riderMark}><Ionicons name="bicycle-outline" size={22} color={colors.green}/></View>
      <View style={s.greeting}>
        <Text style={s.greetingEyebrow}>RIDER DASHBOARD</Text>
        <Text numberOfLines={1} style={s.greetingTitle}>Hi, {firstName}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={`Notifications, ${unreadCount} unread`} onPress={onNotifications} style={s.iconButton}>
        <Ionicons name="notifications-outline" size={20} color={colors.ink}/>
        {unreadCount>0&&<View style={s.unreadDot}/>}
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={colors.isDark?'Switch to light mode':'Switch to dark mode'} onPress={onTheme} style={s.iconButton}>
        <Ionicons name={colors.isDark?'sunny-outline':'moon-outline'} size={19} color={colors.ink}/>
      </Pressable>
    </View>
    <View style={s.homeHeaderBottom}>
      <View style={s.liveCopy}>
        <Text style={s.liveTitle}>Go live</Text>
        <Text style={s.liveDescription}>{online?'You are available for delivery orders':'Turn on to receive delivery orders'}</Text>
      </View>
      <Text style={[s.liveState,online&&s.liveStateOn]}>{online?'LIVE':'OFFLINE'}</Text>
      <Switch
        accessibilityLabel="Go live"
        value={online}
        disabled={disabled}
        onValueChange={onAvailability}
        trackColor={{false:colors.line,true:colors.green}}
        thumbColor={colors.paper}
      />
    </View>
  </View>;
}

function RiderDeliverySnapshot({activeCount,offerCount,deliveryCount,loading,onRefresh,colors}:{activeCount:number;offerCount:number;deliveryCount:number;loading:boolean;onRefresh:()=>void;colors:AppColors}){
  const s=dashboardStyles(colors);
  const stats=[['ACTIVE',activeCount],['OFFERS',offerCount],['DELIVERED',deliveryCount]] as const;
  return <View style={s.snapshot}>
    <View style={s.snapshotHeading}>
      <View style={s.snapshotCopy}><Text style={s.snapshotEyebrow}>YOUR SHIFT</Text><Text style={s.snapshotTitle}>Delivery snapshot</Text></View>
      <Pressable accessibilityRole="button" accessibilityLabel="Refresh rider dashboard" disabled={loading} onPress={onRefresh} style={s.refreshButton}>
        {loading?<ActivityIndicator size="small" color={colors.green}/>:<Ionicons name="refresh-outline" size={18} color={colors.green}/>}
      </Pressable>
    </View>
    <View style={s.snapshotStats}>{stats.map(([label,value],index)=><View key={label} style={{flex:1,flexDirection:'row',alignItems:'center'}}>{index>0&&<View style={s.snapshotDivider}/>}<View style={s.snapshotStat}><Text style={s.snapshotValue}>{value}</Text><Text style={s.snapshotLabel}>{label}</Text></View></View>)}</View>
  </View>;
}

function OngoingOrderCard({delivery,token,colors,busy,completionCode,onCompletionCode,onPickup,onComplete,onRefresh,onCancel,onMessageCustomer,onMessageVendor}:{delivery:RiderDelivery;token:string;colors:AppColors;busy:boolean;completionCode:string;onCompletionCode:(value:string)=>void;onPickup:()=>void;onComplete:()=>void;onRefresh:()=>void;onCancel:(reason:CancellationReason,details:string)=>void;onMessageCustomer:()=>void;onMessageVendor:()=>void}){
  const insets=useSafeAreaInsets();
  const [cancelOpen,setCancelOpen]=useState(false);
  const c=colors;const pickedUp=delivery.status==='PICKED_UP';const errand=delivery.fulfillmentMode==='ADMIN_ERRAND'||delivery.order.vendor.fulfillmentMode==='ADMIN_ERRAND';const customer=delivery.order.customer;
  const callCustomer=()=>{if(customer?.phone)void Linking.openURL(`tel:${customer.phone}`).catch(()=>undefined);};
  const openMapPoint=(label:string,latitude:number|string|null|undefined,longitude:number|string|null|undefined)=>{const lat=Number(latitude),lng=Number(longitude);if(latitude==null||longitude==null||!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180){Alert.alert('Location unavailable',`The exact map location for ${label} is not available yet.`);return;}const coordinates=`${lat},${lng}`;const externalUrl=Platform.OS==='android'?`geo:${coordinates}?q=${coordinates}`:Platform.OS==='ios'?`comgooglemaps://?q=${coordinates}`:`https://www.google.com/maps/search/?api=1&query=${coordinates}`;void Linking.openURL(externalUrl).catch(()=>Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${coordinates}`).catch(()=>Alert.alert('Could not open Google Maps','Try opening Google Maps on your device and search for this address.')));};
  const messageCustomer=()=>{if(customer?.phone){const phone=whatsAppNumber(customer.phone);if(phone)void Linking.openURL(`https://wa.me/${phone}`).catch(()=>undefined);}};
  return <View accessibilityLabel={`Accepted order ${formatOrderNumber(delivery.order.displayNumber,delivery.order.id)} details`} style={{padding:14,borderRadius:14,backgroundColor:c.isDark?'#382D14':'#FFF1BF',borderWidth:1,borderColor:c.isDark?'#8C6B20':'#E5BC4E',gap:10,marginBottom:10}}>
    <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8}}><View><Text style={{color:c.ink,fontSize:14,fontWeight:'900'}}>Order {formatOrderNumber(delivery.order.displayNumber,delivery.order.id)}</Text><Text style={{color:c.muted,fontSize:10,marginTop:2}}>Delivery ID {delivery.id.slice(-8).toUpperCase()}</Text></View><Text style={{color:c.green,fontSize:10,fontWeight:'900',backgroundColor:c.cream,paddingHorizontal:8,paddingVertical:5}}>{delivery.status.replaceAll('_',' ')}</Text></View>
    {typeof delivery.order.deliveryFeeMinor==='number'&&<View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:10,paddingVertical:8,backgroundColor:c.cream}}><Text style={{color:c.muted,fontSize:11,fontWeight:'800'}}>Rider fee (credited on delivery){typeof delivery.order.deliveryDistanceMeters==='number'?` · ${(delivery.order.deliveryDistanceMeters/1000).toFixed(1)} km`:''}</Text><Text style={{color:c.green,fontSize:13,fontWeight:'900'}}>₦{(delivery.order.deliveryFeeMinor/100).toLocaleString('en-NG')}</Text></View>}
    <View style={{gap:3}}><Text style={{color:c.muted,fontSize:10,fontWeight:'900',letterSpacing:.7}}>PICK UP</Text><Text style={{color:c.ink,fontSize:14,fontWeight:'800'}}>{delivery.order.vendor.name}</Text>{delivery.order.vendor.publicId&&<Text selectable style={{color:c.muted,fontSize:11}}>Vendor ID · {delivery.order.vendor.publicId}</Text>}<Pressable accessibilityRole="button" accessibilityLabel={`Open ${delivery.order.vendor.name} pickup location in Google Maps`} onPress={()=>openMapPoint('the restaurant',delivery.order.vendor.latitude,delivery.order.vendor.longitude)} style={{flexDirection:'row',alignItems:'center',gap:8,paddingVertical:4}}><Text style={{flex:1,color:c.muted,fontSize:12,lineHeight:18}}>{delivery.order.vendor.address}</Text><Ionicons name="map-outline" size={17} color={c.green}/></Pressable></View>
    {delivery.order.deliveryNotes?.trim()&&<View accessibilityLabel="Customer delivery note" style={{padding:14,backgroundColor:c.isDark?'#332B18':'#FFF4D6',borderWidth:1,borderColor:c.isDark?'#76602B':'#E7C36D',borderLeftWidth:5,borderLeftColor:'#D28A18',borderRadius:10,gap:9}}><View style={{flexDirection:'row',alignItems:'center',gap:9}}><View style={{width:32,height:32,alignItems:'center',justifyContent:'center',borderRadius:16,backgroundColor:c.isDark?'#51421F':'#F5E3B5'}}><Ionicons name="navigate-circle" size={20} color={c.isDark?'#F0C86D':'#8A5B08'}/></View><Text style={{flex:1,color:c.isDark?'#F0C86D':'#78500D',fontSize:10,fontWeight:'900',letterSpacing:.8}}>CUSTOMER NOTE · READ BEFORE ARRIVAL</Text></View><Text selectable style={{color:c.isDark?'#FFF3D1':'#392B13',fontSize:14,lineHeight:21,fontWeight:'700'}}>{delivery.order.deliveryNotes}</Text></View>}
    <View style={{height:1,backgroundColor:c.line}}/>
    <View style={{gap:3}}><Text style={{color:c.muted,fontSize:10,fontWeight:'900',letterSpacing:.7}}>DROP OFF LOCATION</Text><Pressable accessibilityRole="button" accessibilityLabel="Open customer delivery location in Google Maps" onPress={()=>openMapPoint('the customer address',delivery.order.address?.latitude,delivery.order.address?.longitude)} style={{flexDirection:'row',alignItems:'center',gap:8,paddingVertical:4}}><Text style={{flex:1,color:c.ink,fontSize:13,lineHeight:19}}>{delivery.order.address?`${delivery.order.address.line1}, ${delivery.order.address.city}`:'Address unavailable'}</Text><Ionicons name="map-outline" size={17} color={c.green}/></Pressable><Text style={{color:c.muted,fontSize:11,lineHeight:16}}>Tap either address to open its exact map location.</Text></View>
    {errand&&<View style={{padding:12,borderWidth:1,borderColor:c.line,backgroundColor:c.cream,gap:5}}><Text style={{color:c.green,fontSize:9,fontWeight:'900',letterSpacing:.8}}>FOOD PURCHASE AMOUNT</Text><Text style={{color:c.ink,fontSize:22,fontWeight:'900'}}>₦{((delivery.purchaseTransfer?.amountMinor??delivery.order.subtotalMinor??0)/100).toLocaleString('en-NG',{minimumFractionDigits:2})}</Text><Text style={{color:c.muted,fontSize:11,lineHeight:16}}>Allocated for paying the vendor. This is separate from your delivery earnings.</Text></View>}
    {!pickedUp&&!errand&&<View style={{padding:12,borderWidth:1,borderColor:c.line,backgroundColor:c.cream,gap:5}}><Text style={{color:c.green,fontSize:9,fontWeight:'900',letterSpacing:.8}}>YOUR VENDOR PICKUP CODE</Text><Text style={{color:c.ink,fontSize:26,fontWeight:'900',letterSpacing:5}}>{delivery.pickupCode??'----'}</Text><Text style={{color:c.muted,fontSize:11,lineHeight:16}}>Show this code to the vendor. The vendor enters and verifies it in their app before you leave.</Text></View>}
    {customer?.publicId&&<Text selectable style={{color:c.muted,fontSize:11}}>Customer ID · {customer.publicId}</Text>}
    {pickedUp&&customer&&<View style={{padding:12,borderWidth:1,borderColor:c.line,backgroundColor:c.cream,gap:6}}><Text style={{color:c.green,fontSize:9,fontWeight:'900',letterSpacing:.8}}>CUSTOMER</Text><Text style={{color:c.ink,fontSize:14,fontWeight:'900'}}>{customer.name}</Text><Text style={{color:c.muted,fontSize:12}}>{customer.phone??'Phone number unavailable'}</Text>{customer.phone&&<View style={{flexDirection:'row',gap:8,marginTop:3}}><Pressable accessibilityRole="button" onPress={callCustomer} style={{flex:1,minHeight:40,alignItems:'center',justifyContent:'center',backgroundColor:c.green}}><Text style={{fontSize:11,fontWeight:'900',color:'white'}}>Call customer</Text></Pressable><Pressable accessibilityRole="button" onPress={messageCustomer} style={{flex:1,minHeight:40,alignItems:'center',justifyContent:'center',backgroundColor:c.mint}}><Text style={{fontSize:11,fontWeight:'900',color:c.green}}>WhatsApp</Text></Pressable></View>}</View>}
    {['ASSIGNED','PICKED_UP'].includes(delivery.status)&&<View style={{flexDirection:'row',gap:8}}><Pressable accessibilityRole="button" accessibilityLabel="Message vendor about this delivery" onPress={onMessageVendor} style={{flex:1,minHeight:44,alignItems:'center',justifyContent:'center',backgroundColor:c.mint}}><Text style={{fontSize:12,fontWeight:'900',color:c.green}}>Message vendor</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel="Message customer about this delivery" onPress={onMessageCustomer} style={{flex:1,minHeight:44,alignItems:'center',justifyContent:'center',backgroundColor:c.green}}><Text style={{fontSize:12,fontWeight:'900',color:c.paper}}>Message customer</Text></Pressable></View>}
    <View style={{gap:9}}><Text style={{color:c.isDark?'#F1C85A':'#75520B',fontSize:10,fontWeight:'900',letterSpacing:.8}}>ORDER ITEMS · CHECK BEFORE PICKUP</Text>{delivery.order.items.map(item=>{const itemImage=item.imageUrl?.trim();return <View key={item.id} style={{flexDirection:'row',alignItems:'center',gap:11,padding:10,backgroundColor:c.isDark?'#211D14':'#FFFAE9',borderWidth:1,borderColor:c.isDark?'#625026':'#E8CE83',borderRadius:10}}>{itemImage?<Image accessibilityLabel={`${item.nameSnapshot} product image`} source={{uri:itemImage}} resizeMode="cover" style={{width:76,height:76,borderRadius:8,backgroundColor:c.cream}}/>:<View accessibilityRole="image" accessibilityLabel={`${item.nameSnapshot} image unavailable`} style={{width:76,height:76,alignItems:'center',justifyContent:'center',borderRadius:8,backgroundColor:c.cream}}><Ionicons name="image-outline" size={24} color={c.muted}/></View>}<View style={{flex:1,gap:4}}><Text style={{color:c.ink,fontSize:14,fontWeight:'900'}}>{item.nameSnapshot}</Text><Text style={{color:c.muted,fontSize:12}}>Quantity · {item.quantity}</Text><Text style={{color:c.ink,fontSize:12,fontWeight:'800'}}>NGN {((item.unitPriceMinor*item.quantity)/100).toLocaleString('en-NG',{minimumFractionDigits:2})}</Text></View></View>;})}</View>
    {!pickedUp&&errand&&<PrimaryButton title={busy?'Recording…':'I paid the vendor and collected the food'} disabled={busy} onPress={onPickup}/>}
    {pickedUp?<><Text style={{color:c.muted,fontSize:12,lineHeight:18}}>At handoff, ask the customer for the separate delivery code shown in their Smile app.</Text><FormField label="Customer delivery code" value={completionCode} onChangeText={value=>onCompletionCode(value.replace(/\D/g,'').slice(0,4))} placeholder="4 digit customer code" keyboardType="number-pad" dark={c.isDark}/><PrimaryButton title={busy?'Verifying…':'Verify customer code & complete'} disabled={busy||!/^\d{4}$/.test(completionCode)} onPress={onComplete}/></>:<><Text style={{color:c.muted,fontSize:12,lineHeight:18}}>Wait here for the vendor to verify your pickup code. The app will update when the vendor confirms it.</Text><Pressable accessibilityRole="button" onPress={onRefresh} style={{alignSelf:'flex-start',paddingVertical:8}}><Text style={{color:c.green,fontSize:12,fontWeight:'900'}}>Check pickup status</Text></Pressable></>}
    {['ASSIGNED','PICKED_UP'].includes(delivery.status)&&<Pressable accessibilityRole="button" onPress={()=>setCancelOpen(true)} disabled={busy} style={{alignSelf:'flex-start',paddingVertical:8}}><Text style={{color:'#a44232',fontSize:12,fontWeight:'900'}}>Cancel this delivery</Text></Pressable>}
    <CancellationReasonModal visible={cancelOpen} role="RIDER" dark={c.isDark} busy={busy} bottomInset={insets.bottom} onClose={()=>setCancelOpen(false)} onSubmit={(reason,details)=>{setCancelOpen(false);onCancel(reason,details)}}/>
  </View>;
}
function whatsAppNumber(phone:string){let digits=phone.replace(/\D/g,'');if(digits.startsWith('0'))digits=`234${digits.slice(1)}`;return digits.length>=10?digits:'';}
function OrderSection({title,count,action,onAction,c,children}:{title:string;count?:number;action:string;onAction:()=>void;c:AppColors;children:ReactNode}){return <View style={{padding:14,borderRadius:0,backgroundColor:c.card,borderWidth:1,borderColor:c.line,gap:10}}><View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}><View style={{flexDirection:'row',alignItems:'center',gap:8}}><Text style={{color:c.ink,fontSize:17,fontWeight:'900'}}>{title}</Text>{count!==undefined&&<Text style={{color:c.green,fontSize:11,fontWeight:'900',backgroundColor:c.cream,paddingHorizontal:8,paddingVertical:4,borderRadius:0}}>{count}</Text>}</View><Pressable accessibilityRole="button" onPress={onAction}><Text style={{color:c.green,fontSize:12,fontWeight:'800'}}>{action}</Text></Pressable></View>{children}</View>}
function MotorbikeEmpty({message,c,deliveryIllustration=false}:{message:string;c:AppColors;deliveryIllustration?:boolean}){return <View style={{flex:1,minHeight:300,width:'100%',alignItems:'center',justifyContent:'center',gap:16}}><View accessibilityRole="image" accessibilityLabel="Delivery scooter illustration" style={{width:160,height:160,alignItems:'center',justifyContent:'center',borderRadius:80,backgroundColor:c.mint,borderWidth:1,borderColor:c.line}}>{deliveryIllustration?<DeliveryRiderIllustration primary={c.green} size={136}/>:<Ionicons name="bicycle-outline" size={92} color={c.green}/>}</View><Text style={{color:c.ink,fontSize:15,fontWeight:'800',textAlign:'center'}}>{message}</Text></View>}
function SearchingForOrders({c}:{c:AppColors}){
  const outerRotation=useRef(new Animated.Value(0)).current;
  const innerRotation=useRef(new Animated.Value(0)).current;
  useEffect(()=>{
    const outer=Animated.loop(Animated.timing(outerRotation,{toValue:1,duration:3200,easing:Easing.linear,useNativeDriver:true}));
    const inner=Animated.loop(Animated.timing(innerRotation,{toValue:1,duration:4400,easing:Easing.linear,useNativeDriver:true}));
    outer.start();inner.start();
    return()=>{outer.stop();inner.stop();};
  },[outerRotation,innerRotation]);
  const outerSpin=outerRotation.interpolate({inputRange:[0,1],outputRange:['0deg','360deg']});
  const innerSpin=innerRotation.interpolate({inputRange:[0,1],outputRange:['360deg','0deg']});
  return <View style={{width:'100%',minHeight:280,alignItems:'center',justifyContent:'center',padding:20}}>
    <View accessible accessibilityLabel="Looking for nearby delivery offers" style={{width:164,height:164,alignItems:'center',justifyContent:'center'}}>
      <Animated.View style={{position:'absolute',width:156,height:156,borderRadius:78,borderWidth:2,borderColor:c.line,borderTopColor:c.green,transform:[{rotate:outerSpin}]}}>
        <View style={{position:'absolute',top:-5,alignSelf:'center',width:8,height:8,borderRadius:4,backgroundColor:c.green}}/>
      </Animated.View>
      <Animated.View style={{position:'absolute',width:124,height:124,borderRadius:62,borderWidth:2,borderColor:c.line,borderBottomColor:c.green,transform:[{rotate:innerSpin}]}}>
        <View style={{position:'absolute',bottom:-5,alignSelf:'center',width:7,height:7,borderRadius:4,backgroundColor:c.green}}/>
      </Animated.View>
      <View style={{width:76,height:76,alignItems:'center',justifyContent:'center',borderRadius:38,backgroundColor:c.mint}}>
        <Ionicons name="bicycle-outline" size={40} color={c.green}/>
      </View>
    </View>
    <Text style={{color:c.ink,fontSize:16,fontWeight:'900',textAlign:'center',marginTop:20}}>Looking for nearby orders</Text>
    <Text style={{color:c.muted,fontSize:12,lineHeight:19,textAlign:'center',marginTop:5}}>We’ll let you know when a delivery is available.</Text>
  </View>;
}
function OrderSectionNote({text,c,error=false}:{text:string;c:AppColors;error?:boolean}){return <Text style={{color:error?'#a44232':c.muted,fontSize:12,lineHeight:18,padding:12,backgroundColor:c.cream,borderRadius:0}}>{text}</Text>}
function LocationPermissionNote({message,onOpenSettings,c}:{message:string;onOpenSettings:()=>void;c:AppColors}){return <View style={{gap:6}}><OrderSectionNote text={message||'Allow location access to receive nearby delivery offers.'} c={c} error/><Pressable accessibilityRole="button" onPress={onOpenSettings}><Text style={{color:c.green,fontSize:12,fontWeight:'800'}}>Open location settings</Text></Pressable></View>}
function Heading({ eyebrow, title, body, c }: { eyebrow: string; title: string; body: string; c: AppColors }) { return <View style={{ marginBottom: 8 }}><Text style={{ color: c.green, fontSize: 11, fontWeight: '900', letterSpacing: 1.2 }}>{eyebrow}</Text><Text style={{ color: c.ink, fontSize: 30, fontWeight: '900', marginTop: 6 }}>{title}</Text><Text style={{ color: c.muted, fontSize: 13, lineHeight: 21, marginTop: 5 }}>{body}</Text></View>; }
function Empty({ title, body, c }: { title: string; body: string; c: AppColors }) { const value=title.toLowerCase();const icon=value.includes('unavailable')?'alert-circle-outline':value.includes('offline')?'cloud-offline-outline':value.includes('approval')||value.includes('access required')?'time-outline':value.includes('delivery')?'bicycle-outline':'file-tray-outline';return <View style={{ padding:20,borderRadius:0,backgroundColor:c.card,borderWidth:0,borderBottomWidth:1,borderBottomColor:c.line,alignItems:'center',marginTop:10 }}><View style={{width:54,height:54,borderRadius:0,backgroundColor:c.cream,alignItems:'center',justifyContent:'center',marginBottom:11}}><Ionicons name={icon} size={27} color={c.green}/></View><Text style={{ color:c.ink,fontWeight:'900',fontSize:16,textAlign:'center' }}>{title}</Text><Text style={{ color:c.muted,fontSize:12,lineHeight:19,marginTop:5,textAlign:'center' }}>{body}</Text></View>; }
function Info({ label, value, c }: { label: string; value: string; c: AppColors }) { return <View style={{ paddingVertical: 9, borderBottomWidth: 1, borderColor: c.line }}><Text style={{ color: c.muted, fontSize: 11 }}>{label}</Text><Text style={{ color: c.ink, fontSize: 15, fontWeight: '700', marginTop: 3 }}>{value}</Text></View>; }
function QuickStat({ label, value, c }: { label: string; value: number; c: AppColors }) {
  const s=dashboardStyles(c);
  const icon=label==='ACTIVE'?'bicycle-outline':label==='OFFERS'?'flash-outline':'receipt-outline';
  return <View style={s.quickStat}>
    <View style={s.quickStatIcon}><Ionicons name={icon} size={16} color={c.green}/></View>
    <Text style={s.quickStatValue}>{value}</Text>
    <Text style={s.quickStatLabel}>{label}</Text>
  </View>;
}
const dashboardStyles=(c:AppColors)=>StyleSheet.create({
  snapshot:{padding:13,borderWidth:1,borderColor:c.line,borderRadius:12,backgroundColor:c.card,gap:10},
  snapshotHeading:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8},
  snapshotCopy:{flex:1,gap:3},
  snapshotEyebrow:{color:c.green,fontSize:8,fontWeight:'900',letterSpacing:1},
  snapshotTitle:{color:c.ink,fontSize:14,fontWeight:'900'},
  refreshButton:{width:32,height:32,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:c.line,borderRadius:10,backgroundColor:c.paper},
  snapshotStats:{flexDirection:'row',alignItems:'center',justifyContent:'space-around',paddingTop:9,borderTopWidth:1,borderTopColor:c.line},
  snapshotStat:{flex:1,alignItems:'center',gap:2},
  snapshotValue:{fontSize:18,fontWeight:'900',color:c.ink},
  snapshotLabel:{fontSize:10,fontWeight:'700',color:c.muted},
  snapshotDivider:{width:1,height:26,backgroundColor:c.line},
  homeHeader:{paddingHorizontal:22,paddingTop:20,paddingBottom:20,gap:12,backgroundColor:c.paper,borderBottomWidth:1,borderBottomColor:c.line},
  homeHeaderTop:{flexDirection:'row',alignItems:'center',gap:10},
  riderMark:{display:'none',width:0,height:0},
  greeting:{flex:1,minWidth:0,gap:2},
  greetingEyebrow:{display:'none',color:c.green,fontSize:8,fontWeight:'900',letterSpacing:1.15},
  greetingTitle:{color:c.ink,fontSize:20,fontWeight:'900',letterSpacing:-.3},
  iconButton:{position:'relative',width:42,height:42,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:c.line,borderRadius:14,backgroundColor:c.card},
  unreadDot:{position:'absolute',top:7,right:7,width:8,height:8,borderRadius:4,borderWidth:1.5,borderColor:c.card,backgroundColor:'#d66b45'},
  homeHeaderBottom:{minHeight:45,flexDirection:'row',alignItems:'center',gap:11,paddingHorizontal:9,borderWidth:0,borderRadius:0,backgroundColor:'transparent'},
  liveCopy:{flex:1,minWidth:0,gap:3},
  liveTitle:{display:'none',color:'white',fontSize:12,fontWeight:'900'},
  liveDescription:{color:c.muted,fontSize:14,fontWeight:'600'},
  liveState:{color:c.muted,fontSize:8,fontWeight:'900',letterSpacing:.8},
  liveStateOn:{color:c.green},
  quickStats:{flexDirection:'row',gap:8},
  quickStat:{flex:1,minWidth:0,minHeight:72,alignItems:'center',justifyContent:'center',gap:3,padding:8,borderRadius:10,backgroundColor:c.cream},
  quickStatIcon:{width:26,height:26,alignItems:'center',justifyContent:'center',borderRadius:9,backgroundColor:c.mint},
  quickStatValue:{color:c.ink,fontSize:19,fontWeight:'900'},
  quickStatLabel:{color:c.muted,fontSize:7,fontWeight:'900',letterSpacing:.45},
  orderSwitcher:{flexDirection:'row',alignItems:'center',gap:4,padding:4,borderWidth:0,borderRadius:10,backgroundColor:c.cream},
  orderTab:{flex:1,minHeight:40,alignItems:'center',justifyContent:'center',paddingHorizontal:8,borderRadius:8},
  orderTabActive:{backgroundColor:c.green,elevation:0,shadowOpacity:0},
  orderTabText:{fontSize:11,fontWeight:'800',color:c.muted},
  orderTabTextActive:{color:'white'},
});
const styles = (c: AppColors) => StyleSheet.create({ orderLoader: { margin: 20 }, orderSwitcher: { width: '100%', flexDirection: 'row', alignItems: 'center', gap: 4, padding: 4, borderRadius:0, backgroundColor: c.cream }, orderTab: { flex: 1, alignItems: 'center', paddingVertical: 11, paddingHorizontal: 5, borderRadius:0}, orderTabActive: { backgroundColor: c.green }, orderTabText: { fontSize: 12, fontWeight: '800', color: c.muted }, orderTabTextActive: { color: 'white' }, orderPanel: { flex: 1, minHeight: 300, padding: 13, borderRadius:0, borderWidth: 0, borderColor: 'transparent', backgroundColor: c.card, borderBottomWidth: 1, borderBottomColor: c.line, gap: 10 }, emptyOrderPanel: { padding: 0, borderWidth: 0, borderRadius:0, backgroundColor: "transparent" }, switchWrap: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, borderRadius:0, backgroundColor: c.cream }, activeOrder: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 11, borderRadius:0, backgroundColor: c.isDark ? '#19271f' : '#f7f9f5', borderBottomWidth: 1, borderBottomColor: c.line }, activeOrderIcon: { width: 40, height: 40, borderRadius:0, alignItems: 'center', justifyContent: 'center', backgroundColor: c.cream }, activeOrderCopy: { flex: 1 }, activeOrderTitle: { color: c.ink, fontSize: 13, fontWeight: '900' }, activeOrderMeta: { color: c.muted, fontSize: 11, marginTop: 3 }, homeHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 15, paddingVertical: 3 }, greeting: { flex: 1 }, greetingEyebrow: { color: c.green, fontSize: 10, fontWeight: '900', letterSpacing: 1.1 }, greetingTitle: { color: c.ink, fontSize: 25, fontWeight: '900', marginTop: 3 }, greetingCopy: { color: c.muted, fontSize: 11, marginTop: 2 }, homeActions: { flexDirection: 'row', alignItems: 'center', gap: 7 }, iconButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: c.card, borderWidth: 1, borderColor: c.line }, presenceToggle: { minWidth: 86, height: 40, borderRadius:0, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: c.cream, borderWidth: 1, borderColor: c.line }, presenceToggleOn: { backgroundColor: c.green, borderColor: c.green }, presenceToggleDisabled: { opacity: 0.55 }, presenceDot: { width: 8, height: 8, borderRadius:0, backgroundColor: c.muted }, presenceDotOn: { backgroundColor: c.lime }, presenceLabel: { color: c.ink, fontSize: 12, fontWeight: '800' }, presenceLabelOn: { color: 'white' }, flex: { flex: 1 }, content: { padding: 16, gap: 12, paddingBottom: 24 }, homeContent: { flexGrow: 1, paddingHorizontal: 15, paddingTop: 13, gap: 12, paddingBottom: 24 }, fixedHeading: { paddingHorizontal: 13, paddingTop: 12, paddingBottom: 4, backgroundColor: c.paper }, contentWide: { paddingHorizontal: 0, paddingTop: 0 }, hero: { minHeight: 150, padding: 19, borderRadius:0, backgroundColor: c.isDark ? '#1E5B3A' : c.green, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, heroCopy: { flex: 1 }, eyebrow: { color: c.lime, fontSize: 11, fontWeight: '900', letterSpacing: 1.2 }, heroTitle: { color: 'white', fontSize: 29, fontWeight: '900', marginTop: 8 }, heroLead: { color: '#E3EFE6', fontSize: 12, marginTop: 6 }, orbit: { width: 62, height: 62, borderRadius:0, backgroundColor: 'rgba(242,163,58,.17)', alignItems: 'center', justifyContent: 'center', marginLeft: 8 }, orbitIcon: { color: c.lime, fontSize: 38, fontWeight: '900' }, card: {padding: 15,gap: 9,borderWidth:0,borderColor:'transparent',borderRadius:0,backgroundColor:c.card,borderBottomWidth:1,borderBottomColor:c.line}, cardTitle: { color: c.ink, fontSize: 16, fontWeight: '900' }, copy: { color: c.muted, fontSize: 12, lineHeight: 19 }, row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }, pill: { paddingHorizontal: 9, paddingVertical: 6, borderRadius:0, backgroundColor: c.cream }, pillActive: { backgroundColor: c.isDark ? '#183E2B' : '#E3EFE6' }, pillText: { color: c.green, fontSize: 10, fontWeight: '900' }, button: { marginTop: 3 }, quickRow: { flexDirection: 'row', gap: 9 }, terms: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 }, check: { color: c.green, fontSize: 24 }, detailTitle: { color: c.ink, fontSize: 15, fontWeight: '800' }, loader: { margin: 28 }, error: { color: '#a44232', fontSize: 12 }, notice: { color: c.green, fontSize: 12, paddingHorizontal: 2 } });
