import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  BASE_DELIVERY_FEE_MINOR,
  calculateDeliveryFeeMinor,
  calculateOrderAmounts,
  canCustomerCancelOrder,
  canVendorTransition,
  DEFAULT_PAYMENT_FEE_SETTINGS,
  DELIVERY_FEE_PER_KM_MINOR,
  resolvePaymentFeeSettings,
  SERVICE_FEE_MINOR,
} from '../src/order-rules.ts';
import { canAccessDemoFeatures, catalogSource, shouldUseMockCheckout, vendorIsOpenAfterReview } from '../src/catalog-rules.ts';
import { distanceKm, nearestEligibleRiders, rankRidersByRoadDistance, ridersWithOfferCapacity, selectGlobalDispatchRiders } from '../src/dispatch-rules.ts';
import { computeDrivingDistances, computeDrivingRoute, geocodeAddress, GoogleMapsError } from '../src/google-maps.ts';
import { createProofCode, proofSubject } from '../src/proof-codes.ts';
import { initializePaystackTransaction, verifyPaystackSignature } from '../src/paystack.ts';

test('vendor order transitions allow only the intended forward steps',()=>{
  assert.equal(canVendorTransition('CONFIRMED','ACCEPTED_BY_VENDOR'),true);
  assert.equal(canVendorTransition('CONFIRMED','REJECTED'),true);
  assert.equal(canVendorTransition('ACCEPTED_BY_VENDOR','PREPARING'),true);
  assert.equal(canVendorTransition('PREPARING','READY_FOR_PICKUP'),true);
  assert.equal(canVendorTransition('DELIVERED','PREPARING'),false);
  assert.equal(canVendorTransition('CONFIRMED','DELIVERED'),false);
});

test('customers can cancel only before preparation starts',()=>{
  assert.equal(canCustomerCancelOrder('PENDING_PAYMENT'),true);
  assert.equal(canCustomerCancelOrder('PAYMENT_FAILED'),true);
  assert.equal(canCustomerCancelOrder('CONFIRMED'),true);
  assert.equal(canCustomerCancelOrder('ACCEPTED_BY_VENDOR'),true);
  assert.equal(canCustomerCancelOrder('PREPARING'),false);
  assert.equal(canCustomerCancelOrder('READY_FOR_PICKUP'),false);
  assert.equal(canCustomerCancelOrder('RIDER_ASSIGNED'),false);
});

test('checkout uses integer minor units and calculates totals without floats',()=>{
  assert.deepEqual(calculateOrderAmounts([{priceMinor:450_000,quantity:2},{priceMinor:125_000,quantity:1}],80_000),{subtotalMinor:1_025_000,deliveryFeeMinor:80_000,serviceFeeMinor:50_000,totalMinor:1_155_000});
});

test('checkout rejects invalid lines and totals outside the database integer range',()=>{
  assert.throws(()=>calculateOrderAmounts([{priceMinor:100,quantity:0}],80),RangeError);
  assert.throws(()=>calculateOrderAmounts([{priceMinor:2_000_000_000,quantity:2}],80),RangeError);
});

test('checkout multiplies per-item addon quantities and menu item quantities in integer minor units',()=>{
  assert.deepEqual(calculateOrderAmounts([{priceMinor:50_000,quantity:2,addons:[{priceMinor:50_000,quantity:2}]}],80_000),{subtotalMinor:300_000,deliveryFeeMinor:80_000,serviceFeeMinor:50_000,totalMinor:430_000});
  assert.throws(()=>calculateOrderAmounts([{priceMinor:50_000,quantity:1,addons:[{priceMinor:0,quantity:1}]}],80),RangeError);
});

test('payment fee settings default to existing platform constants and drive delivery and service fee calculations',()=>{
  assert.deepEqual(resolvePaymentFeeSettings(null),DEFAULT_PAYMENT_FEE_SETTINGS);
  assert.deepEqual(resolvePaymentFeeSettings(undefined),{
    baseDeliveryFeeMinor:BASE_DELIVERY_FEE_MINOR,
    deliveryFeePerKmMinor:DELIVERY_FEE_PER_KM_MINOR,
    serviceFeeMinor:SERVICE_FEE_MINOR,
  });
  assert.equal(calculateDeliveryFeeMinor(3000),95_000);
  assert.equal(calculateDeliveryFeeMinor(3000,{baseDeliveryFeeMinor:75_000,deliveryFeePerKmMinor:20_000}),135_000);
  assert.equal(calculateDeliveryFeeMinor(500,{baseDeliveryFeeMinor:30_000,deliveryFeePerKmMinor:10_000}),35_000);
  assert.deepEqual(
    calculateOrderAmounts([{priceMinor:200_000,quantity:1}],75_000,85_000),
    {subtotalMinor:200_000,deliveryFeeMinor:75_000,serviceFeeMinor:85_000,totalMinor:360_000},
  );
});

test('only the Smile test account accesses demo features outside production, independent of global demo mode',()=>{
  assert.equal(canAccessDemoFeatures('smile@gmail.com',true,'staging'),true);
  assert.equal(canAccessDemoFeatures('smile@gmail.com',true,undefined),true);
  assert.equal(canAccessDemoFeatures('other@example.com',true,'staging'),false);
  assert.equal(canAccessDemoFeatures('smile@gmail.com',false,'staging'),false);
  assert.equal(canAccessDemoFeatures('smile@gmail.com',true,'production'),false);
  assert.equal(catalogSource(true),'development-demo');
  assert.equal(catalogSource(false),'database');
  assert.equal(shouldUseMockCheckout(true,true),true);
  assert.equal(shouldUseMockCheckout(true,false),false);
  assert.equal(shouldUseMockCheckout(false,true),false);
});

test('approved stores open by default and non-approved stores remain closed',()=>{
  assert.equal(vendorIsOpenAfterReview('APPROVED'),true);
  assert.equal(vendorIsOpenAfterReview('APPROVED',false),false);
  assert.equal(vendorIsOpenAfterReview('APPROVED',true),true);
  assert.equal(vendorIsOpenAfterReview('REJECTED',true),false);
  assert.equal(vendorIsOpenAfterReview('SUSPENDED',true),false);
});

test('rider dispatch uses pickup proximity, service area, prior offers, and nearest-first limits',()=>{
  const origin={latitude:6.4474,longitude:3.4723};
  const riders=[
    {id:'near',latitude:6.4500,longitude:3.4700,serviceArea:'Lagos'},
    {id:'far',latitude:6.5000,longitude:3.5000,serviceArea:'Lagos'},
    {id:'wrong-area',latitude:6.4475,longitude:3.4724,serviceArea:'Abuja'},
    {id:'already-offered',latitude:6.4475,longitude:3.4724,serviceArea:'Lagos'}
  ];
  const selected=nearestEligibleRiders(riders,origin,'lagos',new Set(['already-offered']),12,1);
  assert.deepEqual(selected.map(rider=>rider.id),['near']);
  assert.ok(distanceKm(6.4474,3.4723,6.4500,3.4700)<1);
  assert.equal(nearestEligibleRiders(riders,origin,'Lagos',new Set(),0.1).length,1);
});

test('riders can hold up to seven pending delivery offers at once',()=>{
  const riders=[{id:'none'},{id:'six'},{id:'seven'},{id:'eight'}];
  const pendingCounts=new Map([['six',6],['seven',7],['eight',8]]);
  assert.deepEqual(ridersWithOfferCapacity(riders,pendingCounts).map(rider=>rider.id),['none','six']);
});

test('road distance ranking uses route distances, excludes unreachable or over-radius riders, and caps offers',()=>{
  const candidates=[{id:'a'},{id:'b'},{id:'c'},{id:'no-route'}];
  const ranked=rankRidersByRoadDistance(candidates,new Map([['a',5.2],['b',2.4],['c',13]]),12,1);
  assert.deepEqual(ranked,[{id:'b',pickupDistanceKm:2.4}]);
});

test('global rider dispatch offers all eligible riders regardless of location and retries expired offers',()=>{
  const riders=[{id:'far-away'},{id:'different-region'},{id:'no-location'}];
  assert.deepEqual(selectGlobalDispatchRiders(riders,new Set(),new Set()),riders);
  assert.deepEqual(
    selectGlobalDispatchRiders(riders,new Set(['different-region']),new Set(['far-away'])),
    [{id:'no-location'}],
  );
  assert.deepEqual(
    selectGlobalDispatchRiders(riders,new Set(['different-region']),new Set(['far-away','no-location'])),
    [{id:'far-away'},{id:'no-location'}],
  );
});

test('vendor pickup and customer delivery proof codes are stable per delivery+rider and purpose-separated',()=>{
  const subject=proofSubject('delivery-123','rider-456');
  const pickup=createProofCode('server-secret','vendor-pickup',subject);
  const customer=createProofCode('server-secret','customer-delivery',subject);
  assert.match(pickup,/^\d{6}$/);assert.match(customer,/^\d{6}$/);
  assert.equal(pickup,createProofCode('server-secret','vendor-pickup',subject));
  assert.notEqual(pickup,customer);
  assert.notEqual(pickup,createProofCode('server-secret','vendor-pickup',proofSubject('delivery-123','rider-789')));
  assert.notEqual(customer,createProofCode('server-secret','customer-delivery',proofSubject('delivery-123','rider-789')));
});

test('Google Routes matrix adapter requests only fields it consumes and maps rider origin indexes',async()=>{
  let requestUrl='';let requestHeaders:HeadersInit|undefined;let requestBody='';
  const fakeFetch:typeof fetch=async(input,init)=>{requestUrl=String(input);requestHeaders=init?.headers;requestBody=String(init?.body);return new Response(JSON.stringify([
    {originIndex:0,destinationIndex:0,status:{code:0},condition:'ROUTE_EXISTS',distanceMeters:2400,duration:'400s'},
    {originIndex:1,destinationIndex:0,status:{code:0},condition:'ROUTE_NOT_FOUND'}
  ]),{status:200,headers:{'content-type':'application/json'}});};
  const result=await computeDrivingDistances([{id:'rider-one',coordinate:{latitude:6.5,longitude:3.4}},{id:'rider-two',coordinate:{latitude:6.6,longitude:3.5}}],{latitude:6.4,longitude:3.3},'test-key',fakeFetch);
  assert.equal(requestUrl,'https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix');
  assert.equal(new Headers(requestHeaders).get('X-Goog-Api-Key'),'test-key');
  assert.match(new Headers(requestHeaders).get('X-Goog-FieldMask')??'',/distanceMeters/);
  assert.match(requestBody,/"travelMode":"DRIVE"/);
  assert.deepEqual(result.get('rider-one'),{distanceMeters:2400,durationSeconds:400});
  assert.equal(result.has('rider-two'),false);
});

test('Google Maps route and geocode adapters return route and pin data without exposing provider secrets',async()=>{
  const fakeFetch:typeof fetch=async(input)=>{
    const url=String(input);
    if(url.includes('geocode.googleapis.com'))return new Response(JSON.stringify({results:[{location:{latitude:6.52,longitude:3.37},placeId:'place'}]}),{status:200});
    return new Response(JSON.stringify({routes:[{distanceMeters:3400,duration:'600s',polyline:{encodedPolyline:'abc'}}]}),{status:200});
  };
  assert.deepEqual(await computeDrivingRoute({latitude:6.5,longitude:3.4},{latitude:6.52,longitude:3.37},'test-key',fakeFetch),{distanceMeters:3400,durationSeconds:600,encodedPolyline:'abc'});
  assert.deepEqual(await geocodeAddress('Lagos, Nigeria','test-key',fakeFetch),{latitude:6.52,longitude:3.37,placeId:'place'});
  await assert.rejects(()=>computeDrivingDistances([{id:'a',coordinate:{latitude:0,longitude:0}}],{latitude:0,longitude:0},'',fakeFetch),GoogleMapsError);
});

test('Paystack webhook signatures use SHA-512 HMAC and reject altered bodies',()=>{
  const secret='paystack-test-secret';const body=Buffer.from('{"event":"charge.success"}');
  const signature=createHmac('sha512',secret).update(body).digest('hex');
  assert.equal(verifyPaystackSignature(body,signature,secret),true);
  assert.equal(verifyPaystackSignature(Buffer.from('{"event":"charge.failed"}'),signature,secret),false);
});

test('Paystack initialization preserves kobo amount and opaque metadata',async()=>{
  let body='';const fakeFetch:typeof fetch=async(_input,init)=>{body=String(init?.body);return new Response(JSON.stringify({status:true,data:{authorization_url:'https://checkout.example',access_code:'access',reference:'reference'}}),{status:200,headers:{'content-type':'application/json'}});};
  const result=await initializePaystackTransaction({email:'customer@example.com',amountMinor:125_000,reference:'reference',metadata:{purpose:'wallet_topup',userId:'user'}},'secret',fakeFetch);
  assert.deepEqual(result,{authorizationUrl:'https://checkout.example',accessCode:'access',reference:'reference'});
  assert.match(body,/"amount":125000/);assert.match(body,/"wallet_topup"/);
});
