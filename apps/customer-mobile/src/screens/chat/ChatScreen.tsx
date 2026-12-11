import { AppText as Text } from '@makanza/mobile-ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '../../components/AppIcon';
import { fetchMessages, sendMessage, subscribeToMessages } from '../../services/chatService';
import type { ChatMessage } from '@makanza/mobile-core';
import type { AppColors } from '../../theme/colors';
import { customerPalette, customerSpace } from '../../theme/customer';
import ChatHeader from './ChatHeader';
import ChatInput from './ChatInput';
import MessageBubble from './MessageBubble';
import QuickReplies from './QuickReplies';

type Props={
  token:string;
  orderId:string;
  riderName:string;
  riderAvatarUrl?:string|null;
  riderPhone:string|null;
  riderOnline:boolean;
  vendorId?:string;
  orderContext:string;
  chatClosed:boolean;
  colors:AppColors;
  onBack:()=>void;
};

const dateKey=(value:string|Date)=>{
  const date=typeof value==='string'?new Date(value):value;
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
};
const dateLabel=(iso:string)=>{
  const date=new Date(iso);
  const today=new Date();
  const yesterday=new Date();
  yesterday.setDate(yesterday.getDate()-1);
  if(dateKey(date)===dateKey(today))return 'Today';
  if(dateKey(date)===dateKey(yesterday))return 'Yesterday';
  return date.toLocaleDateString('en-NG',{day:'numeric',month:'short',year:'numeric'});
};
const mergeMessages=(current:ChatMessage[],incoming:ChatMessage[])=>{
  const messageKey=(message:ChatMessage)=>`${message.sender}:${message.clientMessageId||message.id}`;
  const byId=new Map(current.map(message=>[messageKey(message),message]));
  for(const message of incoming)byId.set(messageKey(message),message);
  return [...byId.values()].sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt));
};

export default function ChatScreen({token,orderId,riderName,riderAvatarUrl,riderPhone,riderOnline,vendorId,orderContext,chatClosed,colors,onBack}:Props){
  const c=customerPalette(colors);
  const s=styles(c);
  const [messages,setMessages]=useState<ChatMessage[]>([]);
  const [draft,setDraft]=useState('');
  const [loading,setLoading]=useState(true);
  const [loadError,setLoadError]=useState('');
  const [connectionError,setConnectionError]=useState('');
  const scrollRef=useRef<ScrollView>(null);

  const load=useCallback(async()=>{
    setLoading(true);
    setLoadError('');
    setConnectionError('');
    try{
      const rows=await fetchMessages(orderId,token,vendorId);
      setMessages(current=>mergeMessages(current,rows));
      setConnectionError('');
    }catch(error){
      setLoadError(error instanceof Error?error.message:'Could not load messages.');
      setConnectionError('Message history could not be reached.');
    }finally{
      setLoading(false);
    }
  },[orderId,token,vendorId]);

  useEffect(()=>{
    let active=true;
    setMessages([]);
    setLoading(true);
    setLoadError('');
    setConnectionError('');
    const unsubscribe=subscribeToMessages(orderId,token,rows=>{
      if(active){setMessages(current=>mergeMessages(current,rows));setConnectionError('');setLoadError('');}
    },()=>{if(active)setConnectionError('Messages could not be refreshed. Failed messages can be retried.');},vendorId);
    void fetchMessages(orderId,token,vendorId).then(rows=>{
      if(active){setMessages(current=>mergeMessages(current,rows));setConnectionError('');setLoadError('');}
    }).catch(error=>{
      if(active){setLoadError(error instanceof Error?error.message:'Could not load messages.');setConnectionError('Message history could not be reached.');}
    }).finally(()=>{
      if(active)setLoading(false);
    });
    return()=>{active=false;unsubscribe();};
  },[orderId,token,vendorId]);

  const deliver=async(message:ChatMessage)=>{
    try{
      const sent=await sendMessage(orderId,token,message.text,message.clientMessageId,vendorId);
      setMessages(current=>mergeMessages(current,[sent]));
      setConnectionError('');
    }catch(error){
      const failed={...message,status:'failed' as const};
      setMessages(current=>mergeMessages(current,[failed]));
      setConnectionError(error instanceof Error?error.message:'Could not connect. Failed messages can be retried.');
    }
  };

  const submit=async(text:string)=>{
    const trimmed=text.trim();
    if(!trimmed||chatClosed)return;
    const message:ChatMessage={
      id:`local-${Date.now()}-${Math.random().toString(36).slice(2,8)}`,
      clientMessageId:`customer-${Date.now()}-${Math.random().toString(36).slice(2,8)}`,
      orderId,
      sender:'customer',
      text:trimmed,
      createdAt:new Date().toISOString(),
      status:'sending',
    };
    setMessages(current=>mergeMessages(current,[message]));
    setConnectionError('');
    await deliver(message);
  };

  const retry=(message:ChatMessage)=>{
    const sending={...message,status:'sending' as const};
    setMessages(current=>mergeMessages(current,[sending]));
    setConnectionError('');
    void deliver(sending);
  };

  const callRider=()=>{
    if(riderPhone)void Linking.openURL(`tel:${riderPhone}`).catch(()=>setConnectionError('Could not start the phone call.'));
  };

  return <KeyboardAvoidingView style={s.flex} behavior={Platform.OS==='ios'?'padding':'height'}>
    <View style={s.screen}>
      <ChatHeader riderName={riderName} riderAvatarUrl={riderAvatarUrl} riderOnline={riderOnline} riderPhone={riderPhone} peerLabel={vendorId?'Store':undefined} orderContext={orderContext} colors={colors} onBack={onBack} onCall={callRider}/>
      {!!connectionError&&<View accessibilityRole="alert" style={s.offlineBanner}><Ionicons name="cloud-offline-outline" size={17} color={c.danger}/><Text style={s.offlineText}>Connection issue. Failed messages can be retried.</Text></View>}
      <ScrollView
        ref={scrollRef}
        style={s.messages}
        contentContainerStyle={s.messageContent}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={()=>scrollRef.current?.scrollToEnd({animated:true})}
      >
        {loading
          ?<ActivityIndicator accessibilityLabel="Loading messages" color={c.primary} style={s.loader}/>
          :loadError
            ?<View style={s.state}><Text style={s.stateTitle}>Messages unavailable</Text><Text style={s.stateCopy}>{loadError}</Text><Pressable accessibilityRole="button" accessibilityLabel="Retry loading messages" onPress={()=>void load()} style={s.retryLoad}><Text style={s.retryText}>Try again</Text></Pressable></View>
            :messages.length===0
              ?<View style={s.state}><View style={s.emptyIcon}><Ionicons name="chatbubble-ellipses-outline" size={24} color={c.primary}/></View><Text style={s.stateTitle}>{vendorId?'Ask the store a question':'Say hi to your rider'}</Text><Text style={s.stateCopy}>{vendorId?'Ask about items before placing your order.':'Share a quick update about your delivery.'}</Text></View>
              :messages.map((message,index)=>{
                const previous=messages[index-1];
                const next=messages[index+1];
                const newDate=!previous||dateKey(previous.createdAt)!==dateKey(message.createdAt);
                const groupEnds=!next||next.sender!==message.sender||dateKey(next.createdAt)!==dateKey(message.createdAt)||Date.parse(next.createdAt)-Date.parse(message.createdAt)>5*60_000;
                return <View key={message.id}>
                  {newDate&&<View style={s.dateSeparator}><Text style={s.dateText}>{dateLabel(message.createdAt)}</Text></View>}
                  <MessageBubble message={message} showTimestamp={groupEnds} colors={colors} onRetry={chatClosed?undefined:()=>retry(message)}/>
                </View>;
              })}
      </ScrollView>
      {chatClosed
        ?<View style={s.closed}><Text style={s.closedText}>Chat closed for this order.</Text></View>
        :<View>
          <QuickReplies colors={colors} disabled={loading} onSelect={reply=>void submit(reply)}/>
          <ChatInput value={draft} disabled={loading} colors={colors} onChange={setDraft} onSend={()=>{const text=draft;setDraft('');void submit(text);}}/>
        </View>}
    </View>
  </KeyboardAvoidingView>;
}

const styles=(c:ReturnType<typeof customerPalette>)=>StyleSheet.create({
  flex:{flex:1},
  screen:{flex:1,backgroundColor:c.canvas},
  offlineBanner:{minHeight:42,flexDirection:'row',alignItems:'center',gap:customerSpace.sm,paddingHorizontal:customerSpace.md,backgroundColor:c.accentSoft},
  offlineText:{flex:1,fontSize:11,color:c.danger},
  messages:{flex:1},
  messageContent:{flexGrow:1,justifyContent:'flex-end',paddingHorizontal:customerSpace.md,paddingTop:customerSpace.md,paddingBottom:customerSpace.sm},
  loader:{marginTop:customerSpace.xl},
  state:{flex:1,minHeight:220,alignItems:'center',justifyContent:'center',gap:customerSpace.sm,padding:customerSpace.xl},
  emptyIcon:{width:52,height:52,alignItems:'center',justifyContent:'center',borderRadius:26,backgroundColor:c.primarySoft},
  stateTitle:{fontSize:15,fontWeight:'900',color:c.ink,textAlign:'center'},
  stateCopy:{fontSize:12,lineHeight:18,color:c.muted,textAlign:'center'},
  retryLoad:{minHeight:44,justifyContent:'center',paddingHorizontal:customerSpace.md},
  retryText:{fontSize:12,fontWeight:'800',color:c.primary},
  dateSeparator:{alignSelf:'center',marginVertical:customerSpace.md,paddingHorizontal:customerSpace.md,paddingVertical:customerSpace.xs,borderRadius:999,backgroundColor:c.surfaceAlt},
  dateText:{fontSize:10,fontWeight:'700',color:c.muted},
  closed:{minHeight:52,alignItems:'center',justifyContent:'center',borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:c.border,backgroundColor:c.surfaceAlt},
  closedText:{fontSize:12,fontWeight:'700',color:c.muted},
});
