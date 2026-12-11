import { AppTextInput as TextInput } from '@makanza/mobile-ui';
import { AppText as Text } from '@makanza/mobile-ui';
import type { ChatMessage } from '@makanza/mobile-core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '../../components/AppIcon';
import type { AppColors } from '../../theme/colors';
import { fetchMessages, sendMessage, subscribeToMessages } from '../../services/chatService';

type Props={
  token:string;
  orderId:string;
  customerName:string;
  customerPhone:string|null;
  peer?:'customer'|'vendor';
  viewerRole?:'rider'|'vendor';
  directCustomerId?:string;
  orderContext:string;
  chatClosed:boolean;
  colors:AppColors;
  onBack:()=>void;
};

const dateKey=(value:string)=>{const date=new Date(value);return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;};
const dateLabel=(value:string)=>{
  const date=new Date(value);
  const today=new Date();
  const yesterday=new Date();
  yesterday.setDate(yesterday.getDate()-1);
  if(dateKey(value)===dateKey(today.toISOString()))return 'Today';
  if(dateKey(value)===dateKey(yesterday.toISOString()))return 'Yesterday';
  return date.toLocaleDateString('en-NG',{day:'numeric',month:'short',year:'numeric'});
};
const messageKey=(message:ChatMessage)=>`${message.sender}:${message.clientMessageId||message.id}`;
const mergeMessages=(current:ChatMessage[],incoming:ChatMessage[])=>{
  const byId=new Map(current.map(message=>[messageKey(message),message]));
  for(const message of incoming)byId.set(messageKey(message),message);
  return [...byId.values()].sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt));
};

export default function ChatScreen({token,orderId,customerName,customerPhone,peer='customer',viewerRole='rider',directCustomerId,orderContext,chatClosed,colors,onBack}:Props){
  const [messages,setMessages]=useState<ChatMessage[]>([]);
  const [draft,setDraft]=useState('');
  const [loading,setLoading]=useState(true);
  const [loadError,setLoadError]=useState('');
  const [connectionError,setConnectionError]=useState('');
  const scrollRef=useRef<ScrollView>(null);
  const refresh=useCallback(async()=>{
    setLoading(true);
    setLoadError('');
    try{
      const rows=await fetchMessages(orderId,token,peer,directCustomerId);
      setMessages(current=>mergeMessages(current,rows));
      setConnectionError('');
    }catch(error){
      setLoadError(error instanceof Error?error.message:'Could not load messages.');
      setConnectionError('Messages could not be reached. Failed messages can be retried.');
    }finally{setLoading(false);}
  },[orderId,token,peer,directCustomerId]);

  useEffect(()=>{
    let active=true;
    setMessages([]);
    setLoading(true);
    setLoadError('');
    setConnectionError('');
    const unsubscribe=subscribeToMessages(orderId,token,rows=>{
      if(active){setMessages(current=>mergeMessages(current,rows));setConnectionError('');setLoadError('');}
    },()=>{if(active)setConnectionError('Messages could not be refreshed. Failed messages can be retried.');},peer,directCustomerId);
    void fetchMessages(orderId,token,peer,directCustomerId).then(rows=>{
      if(active){setMessages(current=>mergeMessages(current,rows));setConnectionError('');setLoadError('');}
    }).catch(error=>{
      if(active){setLoadError(error instanceof Error?error.message:'Could not load messages.');setConnectionError('Messages could not be reached. Failed messages can be retried.');}
    }).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;unsubscribe();};
  },[orderId,token,peer,directCustomerId]);

  useEffect(()=>{
    const subscription=BackHandler.addEventListener('hardwareBackPress',()=>{onBack();return true;});
    return()=>subscription.remove();
  },[onBack]);

  const deliver=async(message:ChatMessage)=>{
    try{
      const sent=await sendMessage(orderId,token,message.text,message.clientMessageId,peer,directCustomerId);
      setMessages(current=>mergeMessages(current,[sent]));
      setConnectionError('');
    }catch(error){
      setMessages(current=>mergeMessages(current,[{...message,status:'failed'}]));
      setConnectionError(error instanceof Error?error.message:'Message failed. Check your connection and retry.');
    }
  };
  const submit=()=>{
    const text=draft.trim();
    if(!text||chatClosed||loading)return;
    const id=`${viewerRole}-${Date.now()}-${Math.random().toString(36).slice(2,8)}`;
    const message:ChatMessage={
      id:`local-${id}`,
      clientMessageId:id,
      orderId,
      sender:viewerRole,
      text,
      createdAt:new Date().toISOString(),
      status:'sending',
    };
    setDraft('');
    setMessages(current=>mergeMessages(current,[message]));
    setConnectionError('');
    void deliver(message);
  };
  const retry=(message:ChatMessage)=>{
    setMessages(current=>mergeMessages(current,[{...message,status:'sending'}]));
    setConnectionError('');
    void deliver({...message,status:'sending'});
  };
  const c=colors;
  const s=styles(c);

  return <KeyboardAvoidingView style={s.flex} behavior={Platform.OS==='ios'?'padding':'height'}>
    <View style={s.screen}>
      <View style={s.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to deliveries" onPress={onBack} style={s.iconButton}>
          <Ionicons name="chevron-back" size={22} color={c.ink}/>
        </Pressable>
        <View style={s.avatar}><Text style={s.initials}>{customerName.trim().split(/\s+/).slice(0,2).map(part=>part[0]??'').join('').toUpperCase()||'C'}</Text></View>
        <View style={s.headerCopy}>
          <Text numberOfLines={1} style={s.name}>{customerName}</Text>
          <Text numberOfLines={1} style={s.context}>{orderContext}</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={`Call ${customerName}`} accessibilityState={{disabled:!customerPhone}} disabled={!customerPhone} onPress={()=>customerPhone&&void Linking.openURL(`tel:${customerPhone}`).catch(()=>setConnectionError('Could not start the phone call.'))} style={[s.iconButton,!customerPhone&&s.disabled]}>
          <Ionicons name="call-outline" size={19} color={c.green}/>
        </Pressable>
      </View>
      {!!connectionError&&<View accessibilityRole="alert" style={s.connection}><Ionicons name="cloud-offline-outline" size={17} color={c.accent}/><Text style={s.connectionText}>Connection issue. Failed messages can be retried.</Text></View>}
      <ScrollView ref={scrollRef} style={s.messages} contentContainerStyle={s.messageContent} keyboardShouldPersistTaps="handled" onContentSizeChange={()=>scrollRef.current?.scrollToEnd({animated:true})}>
        {loading
          ?<ActivityIndicator accessibilityLabel="Loading messages" color={c.green} style={s.loader}/>
          :loadError
            ?<View style={s.state}><Text style={s.stateTitle}>Messages unavailable</Text><Text style={s.stateCopy}>{loadError}</Text><Pressable accessibilityRole="button" accessibilityLabel="Retry loading messages" onPress={()=>void refresh()} style={s.retry}><Text style={s.retryText}>Try again</Text></Pressable></View>
            :messages.length===0
              ?<View style={s.state}><View style={s.emptyIcon}><Ionicons name="chatbubble-ellipses-outline" size={24} color={c.green}/></View><Text style={s.stateTitle}>Start the conversation</Text><Text style={s.stateCopy}>Send {viewerRole==='vendor'?'the customer':peer==='vendor'?'the vendor':'your customer'} an update about the delivery.</Text></View>
              :messages.map((message,index)=>{
                const previous=messages[index-1];
                const next=messages[index+1];
                const newDate=!previous||dateKey(previous.createdAt)!==dateKey(message.createdAt);
                const groupEnds=!next||next.sender!==message.sender||dateKey(next.createdAt)!==dateKey(message.createdAt)||Date.parse(next.createdAt)-Date.parse(message.createdAt)>300_000;
                const mine=message.sender===viewerRole;
                return <View key={messageKey(message)}>
                  {newDate&&<View style={s.dateSeparator}><Text style={s.dateText}>{dateLabel(message.createdAt)}</Text></View>}
                <View style={[s.messageRow,mine?s.mineRow:s.customerRow]}>
                    <View style={[s.bubble,mine?s.mineBubble:s.customerBubble]}><Text style={[s.messageText,mine?s.mineText:s.customerText]}>{message.text}</Text></View>
                    <View style={[s.meta,mine?s.mineMeta:s.customerMeta]}>
                      {groupEnds&&<Text style={s.timestamp}>{new Date(message.createdAt).toLocaleTimeString('en-NG',{hour:'numeric',minute:'2-digit'})}</Text>}
                      {mine&&message.status==='sending'&&<Text style={s.messageStatus}>Sending…</Text>}
                      {mine&&message.status==='sent'&&<Text style={s.messageStatus}>Sent</Text>}
                      {mine&&message.status==='failed'&&(chatClosed
                        ?<Text style={s.failed}>Failed</Text>
                        :<Pressable accessibilityRole="button" accessibilityLabel="Message failed. Tap to retry" onPress={()=>retry(message)} style={s.retryMessage}><Text style={s.failed}>Failed · Tap to retry</Text></Pressable>)}
                    </View>
                  </View>
                </View>;
              })}
      </ScrollView>
      {chatClosed
        ?<View style={s.closed}><Text style={s.closedText}>Chat closed for this delivery.</Text></View>
        :<View style={s.inputBar}>
          <TextInput accessibilityLabel={`Message to ${peer}`} accessibilityHint="Enter a message, up to four lines" value={draft} onChangeText={setDraft} editable={!loading} placeholder="Type a message" placeholderTextColor={c.muted} multiline numberOfLines={4} maxLength={2000} textAlignVertical="center" style={s.input}/>
          <Pressable accessibilityRole="button" accessibilityLabel="Send message" accessibilityState={{disabled:!draft.trim()||loading}} disabled={!draft.trim()||loading} onPress={submit} style={[s.send,!!draft.trim()&&!loading?s.sendActive:s.sendDisabled]}>
            <Ionicons name="send" size={19} color={!!draft.trim()&&!loading?c.paper:c.muted}/>
          </Pressable>
        </View>}
    </View>
  </KeyboardAvoidingView>;
}

const styles=(c:AppColors)=>StyleSheet.create({
  flex:{flex:1},
  screen:{flex:1,backgroundColor:c.paper},
  header:{minHeight:68,flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:12,paddingVertical:8,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:c.line,backgroundColor:c.paper},
  iconButton:{width:44,height:44,alignItems:'center',justifyContent:'center',borderRadius:22},
  avatar:{width:40,height:40,alignItems:'center',justifyContent:'center',borderRadius:20,backgroundColor:c.mint},
  initials:{fontSize:14,fontWeight:'800',color:c.green},
  headerCopy:{flex:1,minWidth:0,gap:2},
  name:{fontSize:14,fontWeight:'800',color:c.ink},
  context:{fontSize:10,color:c.muted},
  disabled:{opacity:.4},
  connection:{minHeight:40,flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:14,backgroundColor:c.cream},
  connectionText:{flex:1,fontSize:11,color:c.muted},
  messages:{flex:1},
  messageContent:{flexGrow:1,justifyContent:'flex-end',paddingHorizontal:16,paddingTop:16,paddingBottom:8},
  loader:{marginTop:24},
  state:{flex:1,minHeight:220,alignItems:'center',justifyContent:'center',gap:8,padding:24},
  emptyIcon:{width:52,height:52,alignItems:'center',justifyContent:'center',borderRadius:26,backgroundColor:c.mint},
  stateTitle:{fontSize:15,fontWeight:'800',color:c.ink,textAlign:'center'},
  stateCopy:{fontSize:12,lineHeight:18,color:c.muted,textAlign:'center'},
  retry:{minHeight:44,justifyContent:'center',paddingHorizontal:16},
  retryText:{fontSize:12,fontWeight:'800',color:c.green},
  dateSeparator:{alignSelf:'center',marginVertical:16,paddingHorizontal:12,paddingVertical:5,borderRadius:999,backgroundColor:c.cream},
  dateText:{fontSize:10,fontWeight:'700',color:c.muted},
  messageRow:{width:'100%',gap:2,marginBottom:4},
  mineRow:{alignItems:'flex-end'},
  customerRow:{alignItems:'flex-start'},
  bubble:{maxWidth:'82%',paddingHorizontal:14,paddingVertical:9,borderRadius:16},
  mineBubble:{backgroundColor:c.green,borderBottomRightRadius:5},
  customerBubble:{backgroundColor:c.cream,borderBottomLeftRadius:5},
  messageText:{fontSize:14,lineHeight:20},
  mineText:{color:c.paper},
  customerText:{color:c.ink},
  meta:{minHeight:18,flexDirection:'row',alignItems:'center',gap:5,paddingHorizontal:4},
  mineMeta:{justifyContent:'flex-end'},
  customerMeta:{justifyContent:'flex-start'},
  timestamp:{fontSize:10,color:c.muted},
  messageStatus:{fontSize:10,color:c.muted},
  retryMessage:{minHeight:44,justifyContent:'center',paddingHorizontal:4},
  failed:{fontSize:10,fontWeight:'700',color:c.accent},
  inputBar:{flexDirection:'row',alignItems:'flex-end',gap:8,paddingHorizontal:12,paddingVertical:8,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:c.line,backgroundColor:c.paper},
  input:{flex:1,minHeight:44,maxHeight:104,paddingHorizontal:14,paddingVertical:8,borderRadius:16,backgroundColor:c.cream,color:c.ink,fontSize:14,lineHeight:20},
  send:{width:44,height:44,alignItems:'center',justifyContent:'center',borderRadius:22},
  sendActive:{backgroundColor:c.green},
  sendDisabled:{backgroundColor:c.cream},
  closed:{minHeight:52,alignItems:'center',justifyContent:'center',borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:c.line,backgroundColor:c.cream},
  closedText:{fontSize:12,fontWeight:'700',color:c.muted},
});
