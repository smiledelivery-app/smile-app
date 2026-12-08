import { AppText as Text } from '@makanza/mobile-ui';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { darkColors, lightColors } from '../theme/colors';

export default function PrimaryButton({title,onPress,disabled=false,secondary=false,dark=false,style}:{title:string;onPress:()=>void;disabled?:boolean;secondary?:boolean;dark?:boolean;style?:StyleProp<ViewStyle>}){const c=dark?darkColors:lightColors;const s=styles(c);return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[s.button,secondary&&s.secondary,disabled&&s.disabled,style]}><Text style={[s.text,secondary&&s.secondaryText]}>{title}</Text></Pressable>}
const styles=(c:typeof lightColors|typeof darkColors)=>StyleSheet.create({button:{minHeight:44,paddingHorizontal:14,borderRadius:10,backgroundColor:c.green,alignItems:'center',justifyContent:'center'},secondary:{backgroundColor:c.card,borderWidth:1,borderColor:c.line},text:{fontSize:13,fontWeight:'800',color:c.isDark?'#0E1711':'white'},secondaryText:{color:c.green},disabled:{opacity:.5}});
