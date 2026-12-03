import test from 'node:test';
import assert from 'node:assert/strict';
import { chatMessageInput, chatSenderFor, isChatDeliveryActive, riderChatCustomer } from '../src/chat-rules.ts';

test('chat messages require nonblank text within the message limit and a safe retry ID',()=>{
  assert.deepEqual(chatMessageInput.parse({text:'  On my way  ',clientMessageId:'customer-msg-001'}),{
    text:'On my way',
    clientMessageId:'customer-msg-001',
  });
  assert.equal(chatMessageInput.safeParse({text:'   ',clientMessageId:'customer-msg-001'}).success,false);
  assert.equal(chatMessageInput.safeParse({text:'x'.repeat(2001),clientMessageId:'customer-msg-001'}).success,false);
  assert.equal(chatMessageInput.safeParse({text:'Hello',clientMessageId:'bad id'}).success,false);
});

test('chat is available only while a delivery is assigned or picked up',()=>{
  assert.equal(isChatDeliveryActive('ASSIGNED'),true);
  assert.equal(isChatDeliveryActive('PICKED_UP'),true);
  assert.equal(isChatDeliveryActive('DELIVERED'),false);
  assert.equal(isChatDeliveryActive('EXCEPTION'),false);
  assert.equal(isChatDeliveryActive('OFFERING'),false);
});

test('only the order customer or assigned rider can participate in active delivery chat',()=>{
  const participants={deliveryStatus:'PICKED_UP',customerUserId:'customer-1',assignedRiderUserId:'rider-1'};
  assert.equal(chatSenderFor({...participants,userId:'customer-1'}),'CUSTOMER');
  assert.equal(chatSenderFor({...participants,userId:'rider-1'}),'RIDER');
  assert.equal(chatSenderFor({...participants,userId:'vendor-1'}),null);
  assert.equal(chatSenderFor({...participants,deliveryStatus:'DELIVERED',userId:'customer-1'}),null);
});

test('active role keeps customer and rider chat access separate for a multi-role account',()=>{
  const participants={deliveryStatus:'PICKED_UP',customerUserId:'shared-user',assignedRiderUserId:'shared-user',userId:'shared-user'};
  assert.equal(chatSenderFor({...participants,activeRole:'CUSTOMER'}),'CUSTOMER');
  assert.equal(chatSenderFor({...participants,activeRole:'RIDER'}),'RIDER');
  assert.equal(chatSenderFor({...participants,activeRole:'CUSTOMER',userId:'rider-only'}),null);
});

test('assigned riders can start chat with customer name while the phone stays private until pickup',()=>{
  const customer={name:'Customer Example',phone:'+2348000000000'};
  assert.deepEqual(riderChatCustomer('ASSIGNED',customer),{name:customer.name,phone:null});
  assert.deepEqual(riderChatCustomer('PICKED_UP',customer),customer);
  assert.equal(riderChatCustomer('DELIVERED',customer),null);
});
