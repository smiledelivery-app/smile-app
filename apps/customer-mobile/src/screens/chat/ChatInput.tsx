import { AppTextInput as TextInput } from '@makanza/mobile-ui';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '../../components/AppIcon';
import type { AppColors } from '../../theme/colors';
import { customerPalette, customerRadius, customerSpace } from '../../theme/customer';

type Props={
  value:string;
  disabled:boolean;
  colors:AppColors;
  onChange:(value:string)=>void;
  onSend:()=>void;
};

export default function ChatInput({value,disabled,colors,onChange,onSend}:Props){
  const c=customerPalette(colors);
  const s=styles(c);
  const canSend=!!value.trim()&&!disabled;
  return <View style={s.bar}>
    <TextInput
      accessibilityLabel="Message to rider"
      accessibilityHint="Enter a message, up to four lines"
      value={value}
      onChangeText={onChange}
      editable={!disabled}
      placeholder={disabled?'Chat closed':'Type a message'}
      placeholderTextColor={c.muted}
      multiline
      numberOfLines={4}
      maxLength={2000}
      textAlignVertical="center"
      style={s.input}
    />
    <Pressable accessibilityRole="button" accessibilityLabel="Send message" accessibilityState={{disabled:!canSend}} disabled={!canSend} onPress={onSend} style={[s.send,canSend?s.sendActive:s.sendDisabled]}>
      <Ionicons name="send" size={19} color={canSend?'#ffffff':c.muted}/>
    </Pressable>
  </View>;
}

const styles=(c:ReturnType<typeof customerPalette>)=>StyleSheet.create({
  bar:{flexDirection:'row',alignItems:'flex-end',gap:customerSpace.sm,paddingHorizontal:customerSpace.md,paddingVertical:customerSpace.sm,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:c.border,backgroundColor:c.canvas},
  input:{flex:1,minHeight:44,maxHeight:104,paddingHorizontal:customerSpace.md,paddingVertical:customerSpace.sm,borderRadius:customerRadius.lg,backgroundColor:c.surfaceAlt,color:c.ink,fontSize:14,lineHeight:20},
  send:{width:44,height:44,alignItems:'center',justifyContent:'center',borderRadius:customerRadius.pill},
  sendActive:{backgroundColor:c.primary},
  sendDisabled:{backgroundColor:c.surfaceAlt},
});
