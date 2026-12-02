import { StyleSheet } from 'react-native';

export const onboardingStyles=StyleSheet.create({
  loading:{flex:1,alignItems:'center',justifyContent:'center',backgroundColor:'#f6f5f2'},
  safe:{flex:1,backgroundColor:'#fbfbfa'},safeDark:{backgroundColor:'#0a120e'},
  top:{height:62,paddingHorizontal:21,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},topActions:{flexDirection:'row',alignItems:'center',gap:9},
  brand:{fontSize:19,fontWeight:'900',letterSpacing:-.5,color:'#1f2321'},brandMark:{fontFamily:'serif',color:'#00666f'},ops:{fontSize:11,fontWeight:'900',letterSpacing:1.1,color:'#f0a12b'},skip:{fontSize:13,fontWeight:'800',color:'#4f5451',padding:9},
  art:{height:270,marginHorizontal:20,marginTop:6,borderRadius:16,backgroundColor:'#e5f1f1',alignItems:'center',justifyContent:'center',overflow:'hidden'},artDark:{backgroundColor:'#1d393d'},
  orbitLarge:{position:'absolute',width:235,height:235,borderWidth:1,borderColor:'#b6dede',borderRadius:117},orbitSmall:{position:'absolute',width:175,height:175,borderWidth:1,borderColor:'#b6dede',borderRadius:88},orbitDark:{borderColor:'#2a6267'},
  iconBubble:{width:122,height:122,borderRadius:16,backgroundColor:'#00666f',alignItems:'center',justifyContent:'center',transform:[{rotate:'-7deg'}],shadowOpacity:0,elevation:0},icon:{fontSize:69,fontWeight:'700',color:'#e5f1f1'},
  tag:{position:'absolute',bottom:24,left:16,paddingHorizontal:12,paddingVertical:8,borderRadius:10,backgroundColor:'white'},tagText:{fontSize:10,letterSpacing:1,fontWeight:'900',color:'#00666f'},sparkle:{position:'absolute',top:24,right:24,width:38,height:38,borderRadius:10,backgroundColor:'#e5f1f1',alignItems:'center',justifyContent:'center',transform:[{rotate:'12deg'}]},sparkleText:{fontSize:24,color:'#00666f'},
  content:{flex:1,paddingHorizontal:24,paddingTop:24,paddingBottom:24,justifyContent:'flex-end'},eyebrow:{fontSize:11,letterSpacing:1.4,fontWeight:'900',color:'#00666f',marginBottom:8},title:{fontSize:36,lineHeight:42,fontWeight:'800',letterSpacing:-1.2,color:'#1f2321'},body:{fontSize:16,lineHeight:24,color:'#4f5451',marginTop:8,maxWidth:350},
  progress:{flexDirection:'row',gap:8,marginTop:16,marginBottom:16},dot:{width:7,height:7,borderRadius:4,backgroundColor:'#eaeae7'},dotActive:{width:24,backgroundColor:'#00666f'},actions:{minHeight:52,flexDirection:'row',alignItems:'center',gap:12},prev:{minHeight:48,justifyContent:'center',paddingHorizontal:8},prevText:{fontSize:15,fontWeight:'700',color:'#4f5451'},next:{flex:1,minHeight:52,alignItems:'center',justifyContent:'center',backgroundColor:'#00666f',borderRadius:10},nextText:{fontSize:15,fontWeight:'900',color:'white'},textDark:{color:'#eff0e7'},mutedDark:{color:'#b5bcb3'}
});
