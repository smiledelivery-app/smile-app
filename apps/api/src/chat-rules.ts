import { z } from 'zod';

export const chatMessageInput=z.object({
  text:z.string().trim().min(1).max(2000),
  clientMessageId:z.string().trim().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/),
});

export function isChatDeliveryActive(status:string){
  return status==='ASSIGNED'||status==='PICKED_UP';
}

export function chatSenderFor(input:{
  deliveryStatus:string;
  customerUserId:string;
  assignedRiderUserId:string|null;
  userId:string;
}):'CUSTOMER'|'RIDER'|null{
  if(!isChatDeliveryActive(input.deliveryStatus))return null;
  if(input.userId===input.customerUserId)return 'CUSTOMER';
  if(input.assignedRiderUserId&&input.userId===input.assignedRiderUserId)return 'RIDER';
  return null;
}
