import { AppText as Text } from '@makanza/mobile-ui';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useState } from 'react';
import { Ionicons } from '../components/AppIcon';
import type { AppColors } from '../theme/colors';
import { customerPalette, customerSpace } from '../theme/customer';

type Props={
  colors:AppColors;autoRefresh:boolean;newsletter:boolean;onBack:()=>void;
  onAutoRefresh:(value:boolean)=>void;onNewsletter:(value:boolean)=>void;
};

export default function PreferencesScreen({colors:c,autoRefresh,newsletter,onBack,onAutoRefresh,onNewsletter}:Props){
  const s=styles(c);
  const p=customerPalette(c);
  const [notificationsOpen,setNotificationsOpen]=useState(false);
  return <View style={s.screen}><PageHeader title="App settings" colors={c} onBack={onBack}/><ScrollView style={{flex:1}} contentContainerStyle={s.page}>
    <Pressable accessibilityRole="button" onPress={()=>Platform.OS==='web'?window.alert('English is currently the available app language.'):Alert.alert('Language','English is currently the available app language.')} style={({pressed})=>[s.setting,s.divider,pressed&&s.pressed]}>
      <Ionicons name="language-outline" size={24} color={p.ink}/>
      <Text style={s.rowTitle}>Language</Text>
      <Ionicons name="chevron-forward" size={22} color={p.ink}/>
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityState={{expanded:notificationsOpen}} onPress={()=>setNotificationsOpen(open=>!open)} style={({pressed})=>[s.setting,s.divider,pressed&&s.pressed]}>
      <Ionicons name="notifications-outline" size={24} color={p.ink}/>
      <Text style={s.rowTitle}>Notifications</Text>
      <Ionicons name={notificationsOpen?'chevron-up':'chevron-forward'} size={22} color={p.ink}/>
    </Pressable>
    {notificationsOpen&&<View style={s.notificationOptions}>
      <ToggleRow title="Order updates" value={autoRefresh} onChange={onAutoRefresh} c={c}/>
      <ToggleRow title="Newsletter" value={newsletter} onChange={onNewsletter} c={c} last/>
    </View>}
  </ScrollView></View>;
}

function PageHeader({title,colors,onBack}:{title:string;colors:AppColors;onBack:()=>void}){
  const p=customerPalette(colors);
  const s=styles(colors);
  return <View style={s.header}>
    <Pressable accessibilityRole="button" accessibilityLabel={`Back from ${title}`} onPress={onBack} style={({pressed})=>[s.backButton,pressed&&s.pressed]}>
      <Ionicons name="arrow-back" size={24} color={p.ink}/>
    </Pressable>
    <Text style={s.headerTitle}>{title}</Text>
  </View>;
}

function ToggleRow({title,value,onChange,c,last=false}:{title:string;value:boolean;onChange:(value:boolean)=>void;c:AppColors;last?:boolean}){
  const s=styles(c);
  const p=customerPalette(c);
  return <View style={[s.toggleRow,!last&&s.divider]}><Text style={s.toggleTitle}>{title}</Text><Switch value={value} onValueChange={onChange} trackColor={{false:p.border,true:p.primary}} thumbColor="white"/></View>;
}

const styles=(colors:AppColors)=>{
  const c=customerPalette(colors);
  return StyleSheet.create({
    screen:{flex:1,backgroundColor:c.canvas},
    header:{height:58,flexDirection:'row',alignItems:'center',gap:18,paddingHorizontal:customerSpace.lg},
    backButton:{width:32,height:42,alignItems:'center',justifyContent:'center'},
    headerTitle:{fontSize:16,fontWeight:'700',color:c.ink},
    page:{paddingBottom:customerSpace.xxl},
    setting:{minHeight:76,flexDirection:'row',alignItems:'center',gap:18,paddingHorizontal:customerSpace.lg},
    divider:{borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:c.border},
    rowTitle:{flex:1,fontSize:15,fontWeight:'500',color:c.ink},
    notificationOptions:{paddingLeft:customerSpace.xxl,paddingRight:customerSpace.lg},
    toggleRow:{minHeight:60,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12},
    toggleTitle:{fontSize:14,color:c.ink},
    pressed:{opacity:.75},
  });
};
