import { AppText as Text } from '@makanza/mobile-ui';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '../components/AppIcon';
import type { Session } from '@makanza/mobile-core';
import type { AppColors } from '../theme/colors';
import { customerPalette, customerRadius, customerSpace } from '../theme/customer';

type Props={
  session:Session;colors:AppColors;guest:boolean;onSignOut:()=>void;onSignIn:()=>void;onAccount:()=>void;onOrders:()=>void;
  onAppSettings:()=>void;onAddresses:()=>void;onFavorites:()=>void;onWallet:()=>void;onHelp:()=>void;onAbout:()=>void;
};

export default function ProfileScreen({session,colors:c,guest,onSignOut,onSignIn,onAccount,onOrders,onAppSettings,onAddresses,onFavorites,onWallet,onHelp,onAbout}:Props){
  const p=customerPalette(c);
  const s=styles(p);
  const initial=session.user.name.trim().split(/\s+/).slice(0,2).map(part=>part.charAt(0)).join('').toUpperCase()||'S';
  return <View style={s.screen}>
    <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
      <View style={s.hero}>
        <Pressable accessibilityRole="button" onPress={onHelp} style={({pressed})=>[s.helpButton,pressed&&s.pressed]}>
          <Text style={s.helpText}>Help</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Open account settings" onPress={onAccount} style={({pressed})=>[s.profileSummary,pressed&&s.pressed]}>
          <View style={s.avatar}><Text style={s.avatarText}>{initial}</Text></View>
          <View style={s.profileCopy}>
            <Text numberOfLines={1} style={s.name}>{session.user.name}</Text>
            <Text style={s.profileCaption}>Manage your Smile account</Text>
          </View>
          <View style={s.newBadge}><Text style={s.newBadgeText}>ACCOUNT</Text></View>
          <Ionicons name="chevron-forward" size={22} color={p.ink}/>
        </Pressable>
        <View style={s.promoCard}>
          <View style={s.promoIcon}><Ionicons name="people-outline" size={28} color="#0b7561"/></View>
          <Text numberOfLines={2} style={s.promoText}>Discover local favourites, delivered with a smile.</Text>
        </View>
      </View>

      <View style={s.sheet}>
        <Text style={s.sheetTitle}>Profile</Text>
        <View style={s.orderRow}>
          <Ionicons name="bag-handle-outline" size={25} color={p.ink}/>
          <Text style={s.orderTitle}>Order history</Text>
          <Pressable accessibilityRole="button" onPress={onOrders} style={({pressed})=>[s.orderButton,pressed&&s.pressed]}>
            <Text style={s.orderButtonText}>View in Orders</Text>
          </Pressable>
        </View>
        {!guest&&<View style={s.accountIdRow}><Text style={s.accountIdLabel}>CUSTOMER ID</Text><Text selectable style={s.accountIdValue}>{session.user.publicId??'Loading readable ID…'}</Text></View>}
        <View style={s.menuList}>
          <Action icon="person-outline" title="Account" onPress={onAccount} p={p}/>
          <Action icon="wallet-outline" title="Payments" onPress={onWallet} p={p}/>
          <Action icon="location-outline" title="Addresses" onPress={onAddresses} p={p}/>
          <Action icon="heart-outline" title="Favourites" onPress={onFavorites} p={p}/>
          <Action icon="settings-outline" title="App settings" onPress={onAppSettings} p={p}/>
          <Action icon="help-circle-outline" title="FAQ" onPress={onHelp} p={p}/>
          <Action icon="information-circle-outline" title="About Smile" onPress={onAbout} p={p} last/>
        </View>
        {!guest&&<Pressable accessibilityRole="button" onPress={onSignOut} style={({pressed})=>[s.signOut,pressed&&s.pressed]}>
          <Ionicons name="log-out-outline" size={23} color={p.ink}/><Text style={s.signOutText}>Log out</Text>
        </Pressable>}
        {guest&&<Pressable accessibilityRole="button" onPress={onSignIn} style={({pressed})=>[s.signOut,pressed&&s.pressed]}>
          <Ionicons name="log-in-outline" size={23} color={p.ink}/><Text style={s.signOutText}>Sign in</Text>
        </Pressable>}
        <Text style={s.version}>SMILE CUSTOMER · VERSION 0.1.0</Text>
      </View>
    </ScrollView>
  </View>;
}

function Action({icon,title,onPress,p,last=false}:{icon:string;title:string;onPress:()=>void;p:ReturnType<typeof customerPalette>;last?:boolean}){
  const s=styles(p);
  return <Pressable accessibilityRole="button" accessibilityHint={`Opens ${title.toLowerCase()}`} onPress={onPress} style={({pressed})=>[s.action,!last&&s.actionDivider,pressed&&s.pressed]}>
    <View style={s.actionIcon}><Ionicons name={icon} size={21} color={p.ink}/></View>
    <Text style={s.actionTitle}>{title}</Text>
    <Ionicons name="chevron-forward" size={24} color={p.ink}/>
  </Pressable>;
}

const styles=(p:ReturnType<typeof customerPalette>)=>StyleSheet.create({
  screen:{flex:1,backgroundColor:p.canvas},
  scroll:{paddingBottom:customerSpace.xxl},
  hero:{height:205,position:'relative',backgroundColor:p.primary},
  helpButton:{alignSelf:'flex-end',minWidth:60,height:38,alignItems:'center',justifyContent:'center',paddingHorizontal:20,marginTop:14,marginRight:customerSpace.lg,borderRadius:customerRadius.pill,backgroundColor:'#ffc245',elevation:2},
  helpText:{fontSize:13,fontWeight:'900',color:'#101010'},
  profileSummary:{position:'absolute',left:customerSpace.lg,right:customerSpace.lg,top:80,flexDirection:'row',alignItems:'center',gap:12},
  avatar:{width:60,height:60,alignItems:'center',justifyContent:'center',borderWidth:2,borderColor:'white',borderRadius:customerRadius.pill,backgroundColor:'#a1ddd1'},
  avatarText:{fontSize:24,fontWeight:'800',color:'#101010'},
  profileCopy:{flex:1,minWidth:0},
  name:{fontSize:20,lineHeight:26,fontWeight:'900',color:'white'},
  profileCaption:{fontSize:13,color:'#e6f4f3',marginTop:1},
  newBadge:{paddingHorizontal:9,paddingVertical:5,borderRadius:5,backgroundColor:'#e0f0ed'},
  newBadgeText:{fontSize:10,fontWeight:'900',color:'#0b7561'},
  promoCard:{position:'absolute',left:customerSpace.lg,right:customerSpace.lg,bottom:-38,minHeight:92,flexDirection:'row',alignItems:'center',gap:14,paddingHorizontal:18,borderRadius:18,backgroundColor:p.surface,elevation:8,shadowColor:'#000',shadowOpacity:.14,shadowRadius:10,shadowOffset:{width:0,height:5},zIndex:3},
  promoIcon:{width:58,height:58,alignItems:'center',justifyContent:'center',borderRadius:customerRadius.pill,backgroundColor:'#a1ddd1'},
  promoText:{flex:1,fontSize:13,lineHeight:18,fontWeight:'800',color:p.ink},
  sheet:{zIndex:1,marginTop:-24,paddingTop:68,paddingHorizontal:customerSpace.lg,borderTopLeftRadius:24,borderTopRightRadius:24,backgroundColor:p.canvas},
  sheetTitle:{fontSize:21,lineHeight:27,fontWeight:'900',color:p.ink,marginBottom:16},
  orderRow:{minHeight:76,flexDirection:'row',alignItems:'center',gap:12,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:p.border},
  orderTitle:{flex:1,fontSize:15,color:p.ink},
  orderButton:{minHeight:40,justifyContent:'center',paddingHorizontal:16,borderRadius:customerRadius.pill,backgroundColor:p.surfaceAlt},
  orderButtonText:{fontSize:12,fontWeight:'800',color:p.ink},
  accountIdRow:{paddingVertical:13,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:p.border},
  accountIdLabel:{fontSize:9,fontWeight:'900',letterSpacing:.8,color:p.muted},
  accountIdValue:{fontSize:11,fontWeight:'700',color:p.ink,marginTop:5},
  menuList:{marginTop:4},
  action:{minHeight:59,flexDirection:'row',alignItems:'center',gap:15},
  actionIcon:{width:30,alignItems:'center',justifyContent:'center'},
  actionTitle:{flex:1,fontSize:15,color:p.ink},
  actionDivider:{borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:p.border},
  signOut:{minHeight:62,flexDirection:'row',alignItems:'center',gap:15,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:p.border},
  signOutText:{fontSize:15,color:p.ink},
  version:{fontSize:9,color:p.muted,textAlign:'center',marginTop:18},
  pressed:{opacity:.72},
});
