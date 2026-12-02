import { useEffect, useRef } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet, Text, View } from 'react-native';

export default function FontSplashScreen({message,actionLabel,onAction}:{message?:string;actionLabel?:string;onAction?:()=>void}={}) {
  const pulse=useRef(new Animated.Value(.94)).current;
  const opacity=useRef(new Animated.Value(.5)).current;
  useEffect(()=>{
    const animation=Animated.loop(Animated.parallel([
      Animated.sequence([Animated.timing(pulse,{toValue:1,duration:850,easing:Easing.out(Easing.quad),useNativeDriver:true}),Animated.timing(pulse,{toValue:.94,duration:850,easing:Easing.in(Easing.quad),useNativeDriver:true})]),
      Animated.sequence([Animated.timing(opacity,{toValue:1,duration:850,useNativeDriver:true}),Animated.timing(opacity,{toValue:.5,duration:850,useNativeDriver:true})]),
    ]));animation.start();return()=>animation.stop();
  },[opacity,pulse]);
  return <View style={s.screen} accessibilityLabel="Loading Smile Operations">
    <View style={s.topLine}/>
    <Animated.View style={[s.brandBlock,{transform:[{scale:pulse}]}]}>
      <Image accessibilityLabel="Smile logo" source={require('../../assets/logo-transparent.png')} resizeMode="contain" style={s.logo}/>
      <Text style={s.brand}>smile</Text><Text style={s.operations}>OPERATIONS</Text>
    </Animated.View>
    <Animated.View style={[s.copy,{opacity}]}><Text style={s.kicker}>YOUR WORKSPACE</Text><Text style={s.message}>{message??'Restoring your account and getting things ready.'}</Text>{onAction?<Pressable accessibilityRole="button" onPress={onAction} style={s.retry}><Text style={s.retryText}>{actionLabel??'Try again'}</Text></Pressable>:<View style={s.track}><View style={s.fill}/></View>}</Animated.View>
    <Text style={s.footer}>CUSTOMERS · VENDORS · RIDERS</Text>
  </View>;
}

const s=StyleSheet.create({screen:{flex:1,backgroundColor:'#00666f',alignItems:'center',justifyContent:'center',padding:24},topLine:{position:'absolute',top:0,left:24,right:24,height:4,backgroundColor:'#80cbd1'},brandBlock:{alignItems:'center',justifyContent:'center'},logo:{width:78,height:78,marginBottom:8},brand:{color:'white',fontSize:36,fontWeight:'900',letterSpacing:-1},operations:{color:'#80cbd1',fontSize:10,fontWeight:'900',letterSpacing:2,marginTop:4},copy:{position:'absolute',left:24,right:24,bottom:92,alignItems:'center'},kicker:{color:'#e5f1f1',fontSize:10,letterSpacing:1.5,fontWeight:'800'},message:{color:'white',fontSize:15,lineHeight:22,marginTop:8,textAlign:'center'},track:{width:116,height:4,borderRadius:4,overflow:'hidden',backgroundColor:'#004e55',marginTop:16},fill:{width:54,height:4,borderRadius:4,backgroundColor:'#ffffff'},retry:{minWidth:116,alignItems:'center',paddingHorizontal:16,paddingVertical:10,marginTop:16,borderRadius:12,backgroundColor:'#ffffff'},retryText:{color:'#00666f',fontSize:12,fontWeight:'900'},footer:{position:'absolute',bottom:24,color:'#e5f1f1',fontSize:9,letterSpacing:1.1,fontWeight:'800'}});
