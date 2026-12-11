import type { ChatMessage } from '@makanza/mobile-core';
import { api } from './api';

export type { ChatMessage } from '@makanza/mobile-core';

const messagesPath=(orderId:string,vendorId?:string)=>vendorId?`/chat/vendors/${encodeURIComponent(vendorId)}/messages`:`/chat/orders/${encodeURIComponent(orderId)}/messages`;

export async function fetchMessages(orderId:string,token:string,vendorId?:string):Promise<ChatMessage[]>{
  return api.get<ChatMessage[]>(messagesPath(orderId,vendorId),token);
}

export async function sendMessage(orderId:string,token:string,text:string,clientMessageId:string,vendorId?:string):Promise<ChatMessage>{
  return api.post<ChatMessage>(messagesPath(orderId,vendorId),{text,clientMessageId},token);
}

export function subscribeToMessages(
  orderId:string,
  token:string,
  onMessages:(messages:ChatMessage[])=>void,
  onError:(error:unknown)=>void,
  vendorId?:string,
):()=>void{
  let active=true;
  let polling=false;
  const timer=setInterval(async()=>{
    if(!active||polling)return;
    polling=true;
    try{
      onMessages(await fetchMessages(orderId,token,vendorId));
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
