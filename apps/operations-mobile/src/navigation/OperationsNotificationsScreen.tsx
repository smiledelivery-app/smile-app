import { AppText as Text } from '@makanza/mobile-ui';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '../components/AppIcon';
import { formatOrderNumber, type NotificationInboxItem } from '@makanza/mobile-core';
import type { AppColors } from '../theme/colors';
import { vendorRadius, vendorSpace } from '../theme/vendor';

export type OperationsNotification = NotificationInboxItem;
type DateGroup = 'today' | 'older';

function groupNotifications(items:OperationsNotification[]){
  const today:OperationsNotification[]=[];
  const history:OperationsNotification[]=[];
  const now=new Date();
  const startOfToday=new Date(now.getFullYear(),now.getMonth(),now.getDate()).getTime();

  for(const item of items){
    const itemTime=new Date(item.createdAt).getTime();
    if(Number.isNaN(itemTime))history.push(item);
    else if(itemTime>=startOfToday)today.push(item);
    else history.push(item);
  }
  return{today,history};
}

function formatNotificationTime(value:string,group:DateGroup){
  const date=new Date(value);
  if(Number.isNaN(date.getTime()))return '';
  if(group==='older')return date.toLocaleDateString('en-NG',{day:'numeric',month:'short'});
  return date.toLocaleTimeString('en-NG',{hour:'numeric',minute:'2-digit'});
}

function notificationPresentation(type:string){
  const value=type.toUpperCase();
  if(value.includes('CHAT_MESSAGE'))return{icon:'mail-outline',label:'Message'};
  if(value.includes('RIDER_OFFER'))return{icon:'bicycle-outline',label:'Delivery offer'};
  if(value.includes('WALLET')||value.includes('WITHDRAW'))return{icon:'wallet-outline',label:'Wallet'};
  if(value.includes('PAYMENT')||value.includes('REFUND'))return{icon:'card-outline',label:'Payment'};
  if(value.includes('CANCEL')||value.includes('FAILED')||value.includes('EXCEPTION'))return{icon:'alert-circle-outline',label:'Attention'};
  if(value.includes('ORDER')||value.includes('PICKED_UP')||value.includes('RIDER_ASSIGNED'))return{icon:'receipt-outline',label:'Order'};
  return{icon:'notifications-outline',label:'Update'};
}

function NotificationCard({item,group,colors,onPress}:{item:OperationsNotification;group:DateGroup;colors:AppColors;onPress:()=>void}){
  const c=colors;
  const s=cardStyles(c);
  const unread=!item.readAt;
  const presentation=notificationPresentation(item.type);
  const orderRef=item.orderId?formatOrderNumber(item.displayNumber,item.orderId):null;
  return <Pressable
    accessibilityRole="button"
    accessibilityLabel={`${unread?'Unread: ':''}${item.title}. ${item.body}`}
    accessibilityHint={item.orderId?'Open related order':'Open notification'}
    onPress={onPress}
    style={({pressed})=>[s.card,unread&&s.unread,pressed&&s.pressed]}
  >
    <View style={[s.iconWrap,unread&&s.iconUnread]}>
      <Ionicons name={presentation.icon} size={19} color={unread?c.green:c.muted}/>
    </View>
    <View style={s.copy}>
      <View style={s.titleRow}>
        <Text numberOfLines={2} style={s.title}>{item.title}</Text>
        {unread&&<View style={s.newBadge}><Text style={s.newBadgeText}>NEW</Text></View>}
      </View>
      <Text style={s.body}>{item.body}</Text>
      <View style={s.metaRow}>
        <View style={s.metaLeft}>
          <Text style={s.kind}>{presentation.label}</Text>
          {orderRef&&<><View style={s.metaDot}/><Text numberOfLines={1} style={s.orderRef}>{orderRef}</Text></>}
        </View>
        <Text style={s.time}>{formatNotificationTime(item.createdAt,group)}</Text>
      </View>
    </View>
    <Ionicons name="chevron-forward" size={16} color={c.muted}/>
  </Pressable>;
}

export default function OperationsNotificationsScreen({
  items,
  unreadCount,
  loading,
  error,
  colors:c,
  onBack,
  onRefresh,
  onReadAll,
  onOpen,
}:{
  items:OperationsNotification[];
  unreadCount:number;
  loading:boolean;
  error:string;
  colors:AppColors;
  onBack:()=>void;
  onRefresh:()=>void;
  onReadAll:()=>void;
  onOpen:(item:OperationsNotification)=>void;
}){
  const s=screenStyles(c);
  const [activeView,setActiveView]=useState<'today'|'history'>('today');
  const {today,history}=useMemo(()=>groupNotifications(items),[items]);
  const visibleItems=activeView==='today'?today:history;

  return <View style={s.screen}>
    <View style={s.header}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={s.headerButton}>
        <Ionicons name="chevron-back" size={21} color={c.ink}/>
      </Pressable>
      <View style={s.headerCopy}>
        <Text style={s.eyebrow}>YOUR WORKSPACE</Text>
        <Text style={s.headerTitle}>Notifications</Text>
      </View>

      <Pressable accessibilityRole="button" accessibilityLabel="Refresh notifications" accessibilityState={{busy:loading}} onPress={onRefresh} style={s.headerButton}>
        {loading?<ActivityIndicator size="small" color={c.green}/>:<Ionicons name="refresh-outline" size={20} color={c.green}/>}
      </Pressable>
    </View>

    <ScrollView
      style={s.scroll}
      contentContainerStyle={s.content}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={loading&&items.length>0} onRefresh={onRefresh} tintColor={c.green}/>}
    >
      <View style={s.summary}>
        <View style={s.summaryIcon}><Ionicons name="notifications-outline" size={21} color={c.green}/></View>
        <View style={s.summaryCopy}>
          <Text style={s.summaryTitle}>{unreadCount?`${unreadCount} unread update${unreadCount===1?'':'s'}`:'You’re all caught up'}</Text>
          <Text style={s.summaryBody}>{unreadCount?'Tap an update to view the related order.':'New order and account updates will show here.'}</Text>
        </View>
        {unreadCount>0&&<Pressable accessibilityRole="button" accessibilityLabel="Mark all notifications as read" onPress={onReadAll} style={s.readAll}>
          <Text style={s.readAllText}>Read all</Text>
        </Pressable>}
      </View>

      <View style={s.viewTabs}>
        <Pressable accessibilityRole="tab" accessibilityState={{selected:activeView==='today'}} onPress={()=>setActiveView('today')} style={[s.viewTab,activeView==='today'&&s.viewTabActive]}><Text style={[s.viewTabText,activeView==='today'&&s.viewTabTextActive]}>Today · {today.length}</Text></Pressable>
        <Pressable accessibilityRole="tab" accessibilityState={{selected:activeView==='history'}} onPress={()=>setActiveView('history')} style={[s.viewTab,activeView==='history'&&s.viewTabActive]}><Text style={[s.viewTabText,activeView==='history'&&s.viewTabTextActive]}>History · {history.length}</Text></Pressable>
      </View>

      {!!error&&<View accessibilityRole="alert" style={s.errorBox}>
        <Ionicons name="cloud-offline-outline" size={18} color={c.accent}/>
        <Text style={s.errorText}>{error}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Retry loading notifications" onPress={onRefresh} style={s.retry}>
          <Text style={s.retryText}>Retry</Text>
        </Pressable>
      </View>}

      {loading&&!items.length
        ?<View style={s.state}>
          <ActivityIndicator size="large" color={c.green}/>
          <Text style={s.stateTitle}>Loading updates</Text>
        </View>
        :!visibleItems.length&&!error
          ?<View style={s.empty}>
            <View style={s.emptyIcon}><Ionicons name="notifications-outline" size={25} color={c.green}/></View>
            <Text style={s.stateTitle}>{activeView==='today'?'Nothing new today':'No history yet'}</Text>
            <Text style={s.stateBody}>{activeView==='today'?'Today’s order, delivery, and account updates will appear here.':'Older notifications will appear here.'}</Text>
          </View>
          :<View style={s.section}>
            <View style={s.cards}>
              {visibleItems.map(item=><NotificationCard key={item.id} item={item} group={activeView==='today'?'today':'older'} colors={c} onPress={()=>onOpen(item)}/>)}
            </View>
          </View>}
    </ScrollView>
  </View>;
}

const cardStyles=(c:AppColors)=>StyleSheet.create({
  card:{minHeight:70,flexDirection:'row',alignItems:'center',gap:vendorSpace.sm,paddingHorizontal:2,paddingVertical:8,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:c.line,borderRadius:0,backgroundColor:'transparent'},
  unread:{backgroundColor:'transparent'},
  iconWrap:{width:32,height:32,alignItems:'center',justifyContent:'center',borderRadius:vendorRadius.sm,backgroundColor:c.cream},
  iconUnread:{backgroundColor:c.mint},
  copy:{flex:1,minWidth:0,gap:vendorSpace.xs},
  titleRow:{flexDirection:'row',alignItems:'flex-start',gap:vendorSpace.sm},
  title:{flex:1,fontSize:12,fontWeight:'800',lineHeight:16,color:c.ink},
  newBadge:{paddingHorizontal:6,paddingVertical:3,borderRadius:vendorRadius.sm,backgroundColor:c.mint},
  newBadgeText:{fontSize:8,fontWeight:'800',letterSpacing:.5,color:c.green},
  body:{fontSize:10,lineHeight:14,color:c.muted},
  metaRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:vendorSpace.sm,marginTop:vendorSpace.xs},
  metaLeft:{flex:1,minWidth:0,flexDirection:'row',alignItems:'center',gap:vendorSpace.sm},
  kind:{fontSize:10,fontWeight:'700',color:c.green},
  metaDot:{width:3,height:3,borderRadius:2,backgroundColor:c.muted},
  orderRef:{flexShrink:1,fontSize:10,color:c.muted},
  time:{fontSize:10,color:c.muted},
  pressed:{opacity:.76},
});

const screenStyles=(c:AppColors)=>StyleSheet.create({
  screen:{flex:1,backgroundColor:c.paper},
  header:{minHeight:60,flexDirection:'row',alignItems:'center',gap:vendorSpace.sm,paddingHorizontal:vendorSpace.lg,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:c.line},
  headerButton:{width:44,height:44,alignItems:'center',justifyContent:'center',borderRadius:vendorRadius.pill},
  headerCopy:{flex:1,minWidth:0,gap:2},
  eyebrow:{fontSize:9,fontWeight:'700',letterSpacing:1,color:c.green},
  headerTitle:{fontSize:20,fontWeight:'800',color:c.ink},
  scroll:{flex:1},
  content:{paddingHorizontal:vendorSpace.lg,paddingTop:vendorSpace.md,paddingBottom:vendorSpace.xxl,gap:vendorSpace.md},
  summary:{minHeight:60,flexDirection:'row',alignItems:'center',gap:vendorSpace.sm,padding:vendorSpace.sm,borderRadius:vendorRadius.sm,backgroundColor:c.cream},
  summaryIcon:{width:34,height:34,alignItems:'center',justifyContent:'center',borderRadius:vendorRadius.sm,backgroundColor:c.mint},
  summaryCopy:{flex:1,minWidth:0,gap:vendorSpace.xs},
  summaryTitle:{fontSize:12,fontWeight:'800',color:c.ink},
  summaryBody:{fontSize:9,lineHeight:13,color:c.muted},
  readAll:{minHeight:34,alignItems:'center',justifyContent:'center',paddingHorizontal:vendorSpace.sm,borderRadius:vendorRadius.pill,backgroundColor:c.card},
  readAllText:{fontSize:10,fontWeight:'700',color:c.green},
  viewTabs:{flexDirection:'row',gap:vendorSpace.lg,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:c.line},
  viewTab:{minHeight:38,justifyContent:'center',paddingHorizontal:vendorSpace.xs,borderBottomWidth:2,borderBottomColor:'transparent'},
  viewTabActive:{borderBottomColor:c.green},
  viewTabText:{fontSize:12,fontWeight:'700',color:c.muted},
  viewTabTextActive:{color:c.green},
  errorBox:{flexDirection:'row',alignItems:'center',gap:vendorSpace.sm,padding:vendorSpace.md,borderRadius:vendorRadius.md,backgroundColor:c.cream},
  errorText:{flex:1,fontSize:11,lineHeight:16,color:c.ink},
  retry:{minHeight:44,justifyContent:'center',paddingHorizontal:vendorSpace.sm},
  retryText:{fontSize:12,fontWeight:'700',color:c.green},
  section:{gap:vendorSpace.xs},
  cards:{gap:0},
  state:{minHeight:180,alignItems:'center',justifyContent:'center',gap:vendorSpace.md},
  empty:{minHeight:210,alignItems:'center',justifyContent:'center',gap:vendorSpace.sm,paddingHorizontal:vendorSpace.xl},
  emptyIcon:{width:46,height:46,alignItems:'center',justifyContent:'center',marginBottom:vendorSpace.xs,borderRadius:vendorRadius.pill,backgroundColor:c.mint},
  stateTitle:{fontSize:15,fontWeight:'800',color:c.ink,textAlign:'center'},
  stateBody:{fontSize:12,lineHeight:18,color:c.muted,textAlign:'center',maxWidth:280},
});
