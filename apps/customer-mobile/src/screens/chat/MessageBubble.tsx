import { AppText as Text } from '@makanza/mobile-ui';
import { Pressable, StyleSheet, View } from 'react-native';
import type { ChatMessage } from '../../services/chatService';
import type { AppColors } from '../../theme/colors';
import { customerPalette, customerRadius, customerSpace } from '../../theme/customer';

type Props={
  message:ChatMessage;
  showTimestamp:boolean;
  colors:AppColors;
  onRetry?:()=>void;
};

export default function MessageBubble({message,showTimestamp,colors,onRetry}:Props){
  const c=customerPalette(colors);
  const s=styles(c,colors);
  const mine=message.sender==='customer';
  const timestamp=new Date(message.createdAt).toLocaleTimeString('en-NG',{hour:'numeric',minute:'2-digit'});
  return <View style={[s.row,mine?s.mineRow:s.riderRow]}>
    <View style={[s.bubble,mine?s.mineBubble:s.riderBubble]}>
      <Text style={[s.message,mine?s.mineText:s.riderText]}>{message.text}</Text>
    </View>
    <View style={[s.meta,mine?s.mineMeta:s.riderMeta]}>
      {showTimestamp&&<Text style={s.time}>{timestamp}</Text>}
      {mine&&message.status==='sending'&&<Text style={s.status}>Sending…</Text>}
      {mine&&message.status==='sent'&&<Text style={s.status}>Sent</Text>}
      {mine&&message.status==='failed'&&(onRetry
        ?<Pressable accessibilityRole="button" accessibilityLabel="Message failed. Tap to retry" onPress={onRetry} style={s.retry}><Text style={s.failed}>Failed · Tap to retry</Text></Pressable>
        :<Text style={s.failed}>Failed</Text>)}
    </View>
  </View>;
}

const styles=(c:ReturnType<typeof customerPalette>,colors:AppColors)=>StyleSheet.create({
  row:{width:'100%',gap:2,marginBottom:customerSpace.xs},
  mineRow:{alignItems:'flex-end'},
  riderRow:{alignItems:'flex-start'},
  bubble:{maxWidth:'82%',paddingHorizontal:customerSpace.md,paddingVertical:customerSpace.sm,borderRadius:customerRadius.lg},
  mineBubble:{backgroundColor:c.primary,borderBottomRightRadius:customerRadius.sm},
  riderBubble:{backgroundColor:colors.cream,borderBottomLeftRadius:customerRadius.sm},
  message:{fontSize:14,lineHeight:20},
  mineText:{color:colors.isDark?colors.paper:'#ffffff'},
  riderText:{color:c.ink},
  meta:{minHeight:18,flexDirection:'row',alignItems:'center',gap:customerSpace.xs,paddingHorizontal:customerSpace.xs},
  mineMeta:{justifyContent:'flex-end'},
  riderMeta:{justifyContent:'flex-start'},
  time:{fontSize:10,color:c.muted},
  status:{fontSize:10,color:c.muted},
  retry:{minHeight:44,justifyContent:'center',paddingHorizontal:customerSpace.xs},
  failed:{fontSize:10,fontWeight:'700',color:c.danger},
});
