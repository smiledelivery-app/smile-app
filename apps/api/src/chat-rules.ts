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
  activeRole?:'CUSTOMER'|'RIDER'|'VENDOR';
  vendorUserId?:string|null;
  channel?:'CUSTOMER_RIDER'|'VENDOR_RIDER';
}):'CUSTOMER'|'RIDER'|'VENDOR'|null{
  if(!isChatDeliveryActive(input.deliveryStatus))return null;
  if(input.channel==='VENDOR_RIDER'){
    if(input.activeRole==='VENDOR'&&input.userId===input.vendorUserId)return 'VENDOR';
    if(input.activeRole==='RIDER'&&input.userId===input.assignedRiderUserId)return 'RIDER';
    if(!input.activeRole&&input.userId===input.vendorUserId)return 'VENDOR';
    if(!input.activeRole&&input.userId===input.assignedRiderUserId)return 'RIDER';
    return null;
  }
  if(input.activeRole==='CUSTOMER')return input.userId===input.customerUserId?'CUSTOMER':null;
  if(input.activeRole==='RIDER')return input.userId===input.assignedRiderUserId?'RIDER':null;
  if(input.userId===input.customerUserId)return 'CUSTOMER';
  if(input.assignedRiderUserId&&input.userId===input.assignedRiderUserId)return 'RIDER';
  return null;
}

export function riderChatCustomer(status:string,customer:{name:string;phone:string|null;publicId?:string|null}){
  if(status==='PICKED_UP')return customer;
  if(status==='ASSIGNED')return {...customer,phone:null};
  return null;
}
