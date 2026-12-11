import type { ChatMessage } from '@makanza/mobile-core';
import { api } from './api';

const messagesPath=(orderId:string,peer:'customer'|'vendor'='customer',directCustomerId?:string)=>directCustomerId?`/vendor/chat/${encodeURIComponent(directCustomerId)}/messages`:`/chat/orders/${encodeURIComponent(orderId)}/messages${peer==='vendor'?'?peer=vendor':''}`;

export async function fetchMessages(orderId:string,token:string,peer:'customer'|'vendor'='customer',directCustomerId?:string):Promise<ChatMessage[]>{
  return api.get<ChatMessage[]>(messagesPath(orderId,peer,directCustomerId),token);
}

export async function sendMessage(orderId:string,token:string,text:string,clientMessageId:string,peer:'customer'|'vendor'='customer',directCustomerId?:string):Promise<ChatMessage>{
  return api.post<ChatMessage>(messagesPath(orderId,peer,directCustomerId),{text,clientMessageId},token);
}

export function subscribeToMessages(
  orderId:string,
  token:string,
  onMessages:(messages:ChatMessage[])=>void,
  onError:(error:unknown)=>void,
  peer:'customer'|'vendor'='customer',
  directCustomerId?:string,
):()=>void{
  let active=true;
  let polling=false;
  const timer=setInterval(async()=>{
    if(!active||polling)return;
    polling=true;
    try{
      onMessages(await fetchMessages(orderId,token,peer,directCustomerId));
    }catch(error){
      onError(error);
    }finally{
      polling=false;
    }
  },4000);
  return()=>{
    active=false;
    clearInterval(timer);
  };
}
