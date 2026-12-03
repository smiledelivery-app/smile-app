import test from 'node:test';
import assert from 'node:assert/strict';
import type { PrismaClient } from '@prisma/client';
import { buildPushPayloads, dispatchPushNotifications, expoPushPayload, notificationCopy } from '../src/notifications.ts';

test('order notification copy identifies the order and next action', () => {
  assert.deepEqual(notificationCopy('CONFIRMED', 'order-12345678', 'Green Kitchen'), {
    title: 'Order received',
    body: 'Green Kitchen has received order #12345678.',
  });
  assert.equal(notificationCopy('PAYMENT_FAILED', 'order-12345678', 'Green Kitchen').title, 'Payment failed');
});

test('Expo push payload carries the inbox notification and optional order link', () => {
  assert.deepEqual(expoPushPayload({
    id: 'notice-1',
    role:'CUSTOMER',
    title: 'Order ready',
    body: 'Your order is ready.',
    type: 'ORDER_READY_FOR_PICKUP',
    orderId: 'order-1',
  }, 'ExpoPushToken[device]'), {
    to: 'ExpoPushToken[device]',
    title: 'Order ready',
    body: 'Your order is ready.',
    sound: 'default',
    channelId: 'default',
    priority: 'default',
    data: { notificationId: 'notice-1', type: 'ORDER_READY_FOR_PICKUP', role:'CUSTOMER', orderId: 'order-1' },
  });
});

test('rider delivery offers use the prominent sound channel and high push priority',()=>{
  const payload=expoPushPayload({
    id:'offer-1',
    role:'RIDER',
    title:'New delivery available',
    body:'Review this delivery offer.',
    type:'RIDER_OFFER',
    orderId:'order-1',
  },'ExpoPushToken[rider]');
  assert.equal(payload.sound,'rider_offer.wav');
  assert.equal(payload.channelId,'rider-offers-v2');
  assert.equal(payload.priority,'high');
});

test('incoming vendor orders use the bundled rider sound on their own channel',()=>{
  const payload=expoPushPayload({
    id:'order-1',
    role:'VENDOR',
    title:'New customer order',
    body:'A customer placed an order.',
    type:'ORDER_CONFIRMED',
    orderId:'order-1',
  },'ExpoPushToken[vendor]');
  assert.equal(payload.sound,'rider_offer.wav');
  assert.equal(payload.channelId,'vendor-orders-v2');
  assert.equal(payload.priority,'high');
});

test('push dispatch sends rider sound-channel metadata to Expo',async()=>{
  const originalFetch=globalThis.fetch;
  let sentPayload:Array<{channelId:string;priority:string;sound:string}>=[];
  globalThis.fetch=async(_input,init)=>{
    sentPayload=JSON.parse(String(init?.body)) as typeof sentPayload;
    return new Response(JSON.stringify({data:[{status:'ok'}]}),{status:200});
  };
  try{
    const prisma={
      pushDevice:{findMany:async()=>[{id:'device-1',userId:'rider-1',role:'RIDER',token:'ExpoPushToken[rider]'}]},
    } as unknown as PrismaClient;
    const result=await dispatchPushNotifications(prisma,[{
      id:'offer-1',userId:'rider-1',role:'RIDER',title:'New delivery available',body:'Review this delivery offer.',
      type:'RIDER_OFFER',orderId:'order-1',
    }]);
    assert.deepEqual(result,{attempted:1,accepted:1,failed:0});
    assert.deepEqual(sentPayload,[{to:'ExpoPushToken[rider]',title:'New delivery available',body:'Review this delivery offer.',sound:'rider_offer.wav',channelId:'rider-offers-v2',priority:'high',data:{notificationId:'offer-1',type:'RIDER_OFFER',role:'RIDER',orderId:'order-1'}}]);
  }finally{
    globalThis.fetch=originalFetch;
  }
});

test('push batches preserve every notification for every device belonging to a user',()=>{
  const notifications=[
    {id:'notice-1',userId:'user-1',role:'CUSTOMER' as const,title:'Order accepted',body:'Order accepted.',type:'ORDER',orderId:'order-1'},
    {id:'notice-2',userId:'user-1',role:'CUSTOMER' as const,title:'Rider assigned',body:'Rider assigned.',type:'ORDER',orderId:'order-1'},
    {id:'notice-3',userId:'user-2',role:'CUSTOMER' as const,title:'Order ready',body:'Order ready.',type:'ORDER',orderId:'order-2'},
    {id:'notice-4',userId:'user-1',role:'RIDER' as const,title:'New delivery available',body:'Open rider app.',type:'RIDER_OFFER',orderId:'order-1'},
  ];
  const devices=[
    {id:'device-1',userId:'user-1',role:'CUSTOMER' as const,token:'ExpoPushToken[one]'},
    {id:'device-2',userId:'user-1',role:'RIDER' as const,token:'ExpoPushToken[two]'},
    {id:'device-3',userId:'user-2',role:'CUSTOMER' as const,token:'ExpoPushToken[three]'},
  ];

  const payloads=buildPushPayloads(notifications,devices);
  assert.deepEqual(payloads.map(({deviceId,data,channelId})=>[deviceId,data.notificationId,channelId]),[
    ['device-1','notice-1','default'],
    ['device-1','notice-2','default'],
    ['device-2','notice-4','rider-offers-v2'],
    ['device-3','notice-3','default'],
  ]);
});
