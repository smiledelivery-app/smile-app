import { AppText as Text } from '@makanza/mobile-ui';
import { Pressable, ScrollView, StyleSheet } from 'react-native';
import type { AppColors } from '../../theme/colors';
import { customerPalette, customerRadius, customerSpace } from '../../theme/customer';

const replies=["I'm outside",'Please call me','Where are you?','Leave at the door'];

export default function QuickReplies({colors,disabled,onSelect}:{colors:AppColors;disabled:boolean;onSelect:(reply:string)=>void}){
  const c=customerPalette(colors);
  const s=styles(c);
  return <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={s.list}>
    {replies.map(reply=><Pressable key={reply} accessibilityRole="button" accessibilityLabel={`Send quick reply: ${reply}`} accessibilityState={{disabled}} disabled={disabled} onPress={()=>onSelect(reply)} style={[s.reply,disabled&&s.disabled]}>
      <Text style={s.text}>{reply}</Text>
    </Pressable>)}
  </ScrollView>;
}

const styles=(c:ReturnType<typeof customerPalette>)=>StyleSheet.create({
  list:{gap:customerSpace.sm,paddingHorizontal:customerSpace.md,paddingVertical:customerSpace.sm},
  reply:{minHeight:44,justifyContent:'center',paddingHorizontal:customerSpace.md,borderRadius:customerRadius.pill,backgroundColor:c.primarySoft},
  text:{fontSize:11,fontWeight:'700',color:c.primary},
  disabled:{opacity:.45},
});
