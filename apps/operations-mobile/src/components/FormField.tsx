import { AppTextInput as TextInput } from '@makanza/mobile-ui';
import { AppText as Text } from '@makanza/mobile-ui';
import { useState } from 'react';
import { Pressable, StyleSheet, View, type TextInputProps } from 'react-native';
import { Ionicons } from './AppIcon';
import { darkColors, lightColors } from '../theme/colors';

export default function FormField({label,dark=false,secureTextEntry,...props}:{label:string;dark?:boolean}&TextInputProps){const [visible,setVisible]=useState(false);const c=dark?darkColors:lightColors;const s=styles(c);return <View style={s.wrap}><Text style={s.label}>{label}</Text><View><TextInput {...props} secureTextEntry={secureTextEntry&&!visible} placeholderTextColor={c.muted} style={[s.input,secureTextEntry&&s.passwordInput,props.style]}/>{secureTextEntry&&<Pressable accessibilityRole="button" accessibilityLabel={`${visible?'Hide':'Show'} ${label.toLowerCase()}`} accessibilityState={{checked:visible}} onPress={()=>setVisible(value=>!value)} style={s.visibility}><Ionicons name={visible?'eye-off-outline':'eye-outline'} size={19} color={c.muted}/></Pressable>}</View></View>}
const styles=(c:typeof lightColors|typeof darkColors)=>StyleSheet.create({wrap:{marginTop:12},label:{fontSize:13,fontWeight:'700',color:c.ink,marginBottom:8},input:{height:51,borderRadius:10,borderWidth:1,borderColor:c.line,backgroundColor:c.card,paddingHorizontal:14,fontSize:16,color:c.ink},passwordInput:{paddingRight:48},visibility:{position:'absolute',right:7,top:0,bottom:0,width:38,alignItems:'center',justifyContent:'center'}});
