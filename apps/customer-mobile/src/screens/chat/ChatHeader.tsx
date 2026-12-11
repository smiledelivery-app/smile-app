import { AppText as Text } from '@makanza/mobile-ui';
import { useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '../../components/AppIcon';
import type { AppColors } from '../../theme/colors';
import { customerPalette, customerRadius, customerSpace } from '../../theme/customer';

type Props={
  riderName:string;
  riderAvatarUrl?:string|null;
  riderOnline:boolean;
  riderPhone:string|null;
  peerLabel?:string;
  orderContext:string;
  colors:AppColors;
  onBack:()=>void;
  onCall:()=>void;
};

export default function ChatHeader({riderName,riderAvatarUrl,riderOnline,riderPhone,peerLabel,orderContext,colors,onBack,onCall}:Props){
  const c=customerPalette(colors);
  const s=styles(c,colors);
  const [avatarFailed,setAvatarFailed]=useState(false);
  const initials=riderName.trim().split(/\s+/).slice(0,2).map(part=>part[0]??'').join('').toUpperCase()||'R';
  return <View style={s.header}>
    <Pressable accessibilityRole="button" accessibilityLabel="Back to order" onPress={onBack} style={s.back}>
      <Ionicons name="chevron-back" size={22} color={c.ink}/>
    </Pressable>
    <View style={s.avatar}>
      {riderAvatarUrl&&!avatarFailed
        ?<Image source={{uri:riderAvatarUrl}} style={s.avatarImage} onError={()=>setAvatarFailed(true)} accessibilityLabel={`${riderName} profile photo`}/>
        :<Text style={s.initials}>{initials}</Text>}
      {!peerLabel&&<View style={[s.statusDot,riderOnline?s.online:s.offline]}/>}
    </View>
    <View style={s.copy}>
      <Text numberOfLines={1} style={s.name}>{riderName}</Text>
      <Text style={s.status}>{peerLabel??(riderOnline?'Online':'Offline')}</Text>
      <Text numberOfLines={1} style={s.order}>{orderContext}</Text>
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel={`Call ${riderName}`} accessibilityState={{disabled:!riderPhone}} disabled={!riderPhone} onPress={onCall} style={[s.call,!riderPhone&&s.disabled]}>
      <Ionicons name="call-outline" size={20} color={c.primary}/>
    </Pressable>
  </View>;
}

const styles=(c:ReturnType<typeof customerPalette>,colors:AppColors)=>StyleSheet.create({
  header:{minHeight:76,flexDirection:'row',alignItems:'center',gap:customerSpace.sm,paddingHorizontal:customerSpace.md,paddingVertical:customerSpace.sm,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:c.border,backgroundColor:c.canvas},
  back:{width:44,height:44,alignItems:'center',justifyContent:'center',borderRadius:customerRadius.pill},
  avatar:{position:'relative',width:44,height:44,alignItems:'center',justifyContent:'center',borderRadius:customerRadius.pill,backgroundColor:c.primarySoft,overflow:'visible'},
  avatarImage:{width:44,height:44,borderRadius:customerRadius.pill},
  initials:{fontSize:15,fontWeight:'900',color:c.primary},
  statusDot:{position:'absolute',right:0,bottom:0,width:12,height:12,borderRadius:6,borderWidth:2,borderColor:c.canvas},
  online:{backgroundColor:colors.isDark?'#F2A33A':'#16835d'},
  offline:{backgroundColor:c.muted},
  copy:{flex:1,minWidth:0,gap:1},
  name:{fontSize:14,fontWeight:'900',color:c.ink},
  status:{fontSize:10,fontWeight:'700',color:c.muted},
  order:{fontSize:10,color:c.muted,marginTop:2},
  call:{width:44,height:44,alignItems:'center',justifyContent:'center',borderRadius:customerRadius.pill,backgroundColor:c.primarySoft},
  disabled:{opacity:.4},
});
