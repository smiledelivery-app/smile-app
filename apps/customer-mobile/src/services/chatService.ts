import type { ChatMessage } from '@makanza/mobile-core';
import { api } from './api';

export type { ChatMessage } from '@makanza/mobile-core';

const messagesPath=(orderId:string)=>`/chat/orders/${encodeURIComponent(orderId)}/messages`;

export async function fetchMessages(orderId:string,token:string):Promise<ChatMessage[]>{
  return api.get<ChatMessage[]>(messagesPath(orderId),token);
}

export async function sendMessage(orderId:string,token:string,text:string,clientMessageId:string):Promise<ChatMessage>{
  return api.post<ChatMessage>(messagesPath(orderId),{text,clientMessageId},token);
}

export function subscribeToMessages(
  orderId:string,
  token:string,
  onMessages:(messages:ChatMessage[])=>void,
  onError:(error:unknown)=>void,
):()=>void{
  let active=true;
  let polling=false;
  const timer=setInterval(async()=>{
    if(!active||polling)return;
    polling=true;
    try{
      onMessages(await fetchMessages(orderId,token));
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
