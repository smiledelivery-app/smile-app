import { AppText as Text } from '@makanza/mobile-ui';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

export default function PrimaryButton({title,onPress,disabled=false,secondary=false,style}:{title:string;onPress:()=>void;disabled?:boolean;secondary?:boolean;style?:StyleProp<ViewStyle>}){return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[s.button,secondary&&s.secondary,disabled&&s.disabled,style]}><Text style={[s.text,secondary&&s.secondaryText]}>{title}</Text></Pressable>}
const s=StyleSheet.create({button:{minHeight:48,paddingHorizontal:16,borderRadius:14,backgroundColor:'#00666f',alignItems:'center',justifyContent:'center'},secondary:{backgroundColor:'#ffffff',borderWidth:1,borderColor:'#c4e3e3'},text:{fontSize:15,fontWeight:'800',color:'white'},secondaryText:{color:'#00666f'},disabled:{opacity:.55}});
