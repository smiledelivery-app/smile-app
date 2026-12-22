import dotenv from 'dotenv';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
const envFile = process.env.ENV_FILE ?? [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env')].find(existsSync);
if(envFile)dotenv.config({path:envFile});
import cors from 'cors';
import express, { type Request } from 'express';
import helmet from 'helmet';
import { PrismaClient, Role, VendorStatus, OrderStatus, DeliveryStatus, ChatSender, RiderOfferStatus, SupportTicketCategory, SupportTicketStatus, ErrandPurchaseStatus, PickupRequestStatus, Prisma } from '@prisma/client';
import { createCipheriv, createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { calculateDeliveryFeeMinor, calculateOrderAmounts, canCustomerCancelOrder, canVendorTransition, DEFAULT_PAYMENT_FEE_SETTINGS, resolvePaymentFeeSettings } from './order-rules.js';
import { canAccessDemoFeatures, catalogSource, shouldUseMockCheckout, vendorIsOpenAfterReview } from './catalog-rules.js';
import { distanceKm, isAlongSameRoute, MAX_ACTIVE_RIDER_DELIVERIES, MAX_PENDING_RIDER_OFFERS, nearestEligibleRiders, rankRidersByRoadDistance, ridersWithOfferCapacity, selectGlobalDispatchRiders, type RoutePoint } from './dispatch-rules.js';
import { drivingRoute, geocode, geocodingConfigured, GoogleMapsError, placesConfigured, resolveAddressPlace, routesConfigured, routeDistances, suggestPlaces } from './google-map-service.js';
import { createProofCode, proofSubject } from './proof-codes.js';
import { createAdminRestaurantImageUploadSignature, createCustomerPickupImageUploadSignature, createRiderNinUploadSignature, createRiderProfileImageUploadSignature, createVendorImageUploadSignature, MediaProviderError } from './media.js';
import { PaystackAccountResolutionError, PaystackError, assignTitanDva, createPaystackCustomer, createPaystackRefund, createPaystackTransferRecipient, initiatePaystackTransfer, initializePaystackTransaction, listPaystackBanks, listTitanAccountTransactions, requeryTitanAccount, resolvePaystackBankAccount, verifyPaystackSignature, verifyPaystackTransaction } from './paystack.js';
import { buildCustomerWalletActivity, isCancelledOrRefundOrderStatus, parsePaystackWebhookDva, parsePaystackWebhookRefund, shouldAllowOrderPayment } from './payment-rules.js';
import { checkPhoneVerification, PhoneVerificationError, PHONE_VERIFICATION_EXPIRY_MINUTES, sendPersistentDeliveryCode, sendPhoneVerification, type PhoneVerificationChannel, type PhoneVerificationProviderResponse } from './phone-verification.js';
import { hasAdminPermission, isAdminRole, type AdminPermission } from './admin-permissions.js';
import { canApplyForRole, canSelectRole, hasRoleAccess, isAppRole, type AppRole } from './role-access.js';
import { accountDeletionPrecheckError } from './account-deletion.js';
import { createNotifications, dispatchPushNotifications, logNotificationError, notificationCopy, type NotificationInput } from './notifications.js';
import { vendorOperatingHoursInput } from './vendor-hours.js';
import { riderApplicationInput } from './rider-application.js';
import { riderPiiEncryptionKey } from './rider-pii.js';
import { chatMessageInput, chatSenderFor, riderChatCustomer } from './chat-rules.js';

const configuredPiiKey=process.env.RIDER_PII_ENCRYPTION_KEY?.trim();
const accessSecret=process.env.JWT_ACCESS_SECRET?.trim();
if(configuredPiiKey&&configuredPiiKey.length<32&&accessSecret&&accessSecret.length>=32)console.warn(JSON.stringify({event:'rider_pii_encryption_key_invalid',fallback:'JWT_ACCESS_SECRET'}));
const app = express();
const prisma = new PrismaClient();
const port = Number(process.env.API_PORT ?? 4100);
const phoneVerificationBypass = process.env.PHONE_VERIFICATION_BYPASS === 'true' && process.env.NODE_ENV !== 'production';
const phoneVerificationDebugResponse = process.env.PHONE_VERIFICATION_DEBUG_RESPONSE === 'true';
const vendorNotificationStatuses: OrderStatus[] = [OrderStatus.CONFIRMED,OrderStatus.CANCELLED,OrderStatus.RIDER_ASSIGNED,OrderStatus.PICKED_UP];
type WalletRole=Extract<Role,'CUSTOMER'|'VENDOR'|'RIDER'>;
function isWalletRole(role:Role):role is WalletRole{return role===Role.CUSTOMER||role===Role.VENDOR||role===Role.RIDER;}
async function notifyOrderStatus(orderId:string,status:OrderStatus,extraRecipientUserId?:string) {
  const order=await prisma.order.findUnique({
    where:{id:orderId},
    select:{id:true,displayNumber:true,isDemo:true,customerId:true,vendor:{select:{id:true,name:true,ownerId:true}},delivery:{select:{assignedRider:{select:{userId:true}}}}},
  });
  if(!order||order.isDemo)return;
  const message=notificationCopy(status,order.id,order.vendor.name,order.displayNumber);
  const recipients=new Map<string,{userId:string;role:WalletRole}>();
  const addRecipient=(userId:string,role:WalletRole)=>recipients.set(`${userId}:${role}`,{userId,role});
  addRecipient(order.customerId,Role.CUSTOMER);
  if(vendorNotificationStatuses.includes(status))addRecipient(order.vendor.ownerId,Role.VENDOR);
  if(status===OrderStatus.RIDER_ASSIGNED&&order.delivery?.assignedRider)addRecipient(order.delivery.assignedRider.userId,Role.RIDER);
  if(extraRecipientUserId)addRecipient(extraRecipientUserId,Role.RIDER);
  const inputs:NotificationInput[]=[...recipients.values()].map(({userId,role})=>{
    const isVendor=role===Role.VENDOR;
    const isRider=role===Role.RIDER;
    const copy=status===OrderStatus.CONFIRMED&&isVendor
      ?{title:'New customer order',body:`${order.vendor.name} received order #${String(order.displayNumber).padStart(9,'0')}.`}
      :status===OrderStatus.CANCELLED&&isVendor
      ?{title:'Order cancelled',body:`Order #${String(order.displayNumber).padStart(9,'0')} was cancelled.`}
        :status===OrderStatus.RIDER_ASSIGNED&&(isVendor||isRider)
        ?{title:isRider?'New delivery assigned':'Rider coming to pick up',body:isRider?`You accepted order #${String(order.displayNumber).padStart(9,'0')} from ${order.vendor.name}. Show your pickup code to the vendor.`:`A rider accepted order #${String(order.displayNumber).padStart(9,'0')} and is coming to pick it up. Ask for their 4-digit pickup code.`}
          :status===OrderStatus.RIDER_ASSIGNED
          ?{title:'Rider assigned',body:`A rider accepted order #${String(order.displayNumber).padStart(9,'0')}. Open Orders to view your 4-digit delivery code.`}
          :message;
    return {
      userId,role,title:copy.title,body:copy.body,type:`ORDER_${status}`,orderId:order.id,
      eventKey:`order:${order.id}:${status}:${userId}:${role}`,
    };
  });
  await createNotifications(prisma,inputs);
}
function emitOrderStatusNotification(orderId:string,status:OrderStatus,extraRecipientUserId?:string) {
  void notifyOrderStatus(orderId,status,extraRecipientUserId).catch(error=>logNotificationError('order_notification_persistence_failed',error));
}
function encryptRiderNin(value:string){const iv=randomBytes(12);const cipher=createCipheriv('aes-256-gcm',riderPiiEncryptionKey(),iv);const encrypted=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`;}
app.disable('x-powered-by');
app.use(helmet());
function configuredOrigin(value:string|undefined) {
  if(!value)return undefined;
  try{
    const url=new URL(value.trim());
    return url.protocol==='https:'||url.protocol==='http:'?url.origin:undefined;
  }catch{return undefined;}
}
const allowedOrigins = new Set([
  configuredOrigin(process.env.WEB_ORIGIN)??(process.env.NODE_ENV==='production'?undefined:'http://localhost:3000'),
  configuredOrigin(process.env.ADMIN_ORIGIN)??(process.env.NODE_ENV==='production'?undefined:'http://localhost:3001'),
  configuredOrigin(process.env.CUSTOMER_MOBILE_ORIGIN),
  configuredOrigin(process.env.OPERATIONS_MOBILE_ORIGIN),
].filter((origin):origin is string=>Boolean(origin)));
function isAllowedOrigin(origin:string|undefined) {
  if(!origin)return true;
  if(allowedOrigins.has(origin))return true;
  try{
    const url=new URL(origin);
    return url.protocol==='https:'&&(url.hostname==='smiledelivery24.com'||url.hostname.endsWith('.smiledelivery24.com'));
  }catch{return false;}
}
const corsOptions: cors.CorsOptions = {
  origin: (origin, callback) => callback(null, isAllowedOrigin(origin)),
  credentials: true,
  optionsSuccessStatus: 204,
};
app.options('*', cors(corsOptions));
app.use(cors(corsOptions));
app.use(express.json({ limit: '1mb',verify:(req,_res,buffer)=>{(req as Request&{rawBody?:Buffer}).rawBody=buffer;} }));

type AuthRequest = Request & { auth?: { userId: string; roles: Role[]; activeRole: Role; demoAccess: boolean } };
type RawRequest = Request & { rawBody?:Buffer };
const emailSchema = z.string().trim().email().max(254).transform(v => v.toLowerCase());
const passSchema = z.string().min(10).max(128);
const loginIdentifierInput = z.string().trim().min(3).max(254);
const phoneNumber = (raw:string) => {
  let value=raw.trim().replace(/[\s().-]/g,'');
  if(value.startsWith('00'))value=`+${value.slice(2)}`;
  if(/^0\d{10}$/.test(value))value=`+234${value.slice(1)}`;
  else if(/^234\d{8,13}$/.test(value))value=`+${value}`;
  return /^\+[1-9]\d{7,14}$/.test(value)?value:null;
};
type LoginIdentifier = { email:string } | { phone:string };
const parseLoginIdentifier = (raw:string):LoginIdentifier|null => {
  const email=emailSchema.safeParse(raw);
  if(email.success)return {email:email.data};
  const phone=phoneNumber(raw);
  return phone?{phone}:null;
};
const findLoginUser = (identifier:LoginIdentifier) =>
  'email' in identifier
    ? prisma.user.findUnique({where:{email:identifier.email}})
    : prisma.user.findUnique({where:{phone:identifier.phone}});
const tokenHash = (token:string) => createHash('sha256').update(token).digest('hex');
const cancellationLimits={CUSTOMER:3,RIDER:5,VENDOR:5} as const;
const activeDeliveryStatuses:DeliveryStatus[]=[DeliveryStatus.ASSIGNED,DeliveryStatus.PICKED_UP];
const riderDispatchMode=process.env.RIDER_DISPATCH_MODE??'global';
if(riderDispatchMode!=='global'&&riderDispatchMode!=='proximity')throw new Error('RIDER_DISPATCH_MODE must be "global" or "proximity".');
type CancellationRole=keyof typeof cancellationLimits;
const cancellationReasons=['OUT_OF_STOCK','NOT_AVAILABLE','PRICE_CHANGED','VEHICLE_BREAKDOWN','NO_LONGER_INTERESTED','ORDERED_BY_MISTAKE','DELIVERY_TAKING_TOO_LONG','EMERGENCY','OTHER'] as const;
function nigeriaDayRange(now=new Date()){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Lagos',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);const part=(name:string)=>Number(parts.find(item=>item.type===name)?.value);const start=new Date(Date.UTC(part('year'),part('month')-1,part('day'))-60*60_000);return {gte:start,lt:new Date(start.getTime()+24*60*60_000)};}
async function cancellationCount(actorId:string){return prisma.orderStatusEvent.count({where:{actorId,status:OrderStatus.CANCELLED,createdAt:nigeriaDayRange()}});}
function cancellationNote(reason:typeof cancellationReasons[number],details?:string){const labels={OUT_OF_STOCK:'Out of stock',NOT_AVAILABLE:'No longer available',PRICE_CHANGED:'Price has changed',VEHICLE_BREAKDOWN:'Vehicle breakdown',NO_LONGER_INTERESTED:'No longer interested',ORDERED_BY_MISTAKE:'Ordered by mistake',DELIVERY_TAKING_TOO_LONG:'Delivery taking too long',EMERGENCY:'Emergency',OTHER:'Other'};return `Cancelled: ${labels[reason]}${details?` â€” ${details}`:''}`;}
function cancellationInput(body:unknown){return z.object({reason:z.enum(cancellationReasons),details:z.string().trim().max(300).optional()}).refine(value=>value.reason!=='OTHER'||Boolean(value.details),{message:'Add a short explanation for your cancellation reason.'}).safeParse(body);}
const deliveryProofSecret = () => process.env.DELIVERY_OTP_SECRET??(process.env.NODE_ENV==='production'?undefined:process.env.JWT_ACCESS_SECRET);
const mappingConfigured = (kind:'routes'|'geocoding') => kind==='routes' ? routesConfigured() : geocodingConfigured();
const paystackSecret = () => process.env.PAYSTACK_SECRET_KEY ?? '';
const coordinatePair = z.object({latitude:z.number().min(-90).max(90).optional(),longitude:z.number().min(-180).max(180).optional()}).refine(value=>(value.latitude===undefined)===(value.longitude===undefined),'Provide both latitude and longitude.');
const GOOGLE_COORDINATE_TTL_MS=30*24*60*60_000;
async function freshVendorCoordinates(vendor:{id:string;address:string;latitude:Prisma.Decimal|null;longitude:Prisma.Decimal|null;geocodedAt:Date|null}) {
  if(vendor.latitude!==null&&vendor.longitude!==null&&(!vendor.geocodedAt||Date.now()-vendor.geocodedAt.getTime()<GOOGLE_COORDINATE_TTL_MS))return {latitude:Number(vendor.latitude),longitude:Number(vendor.longitude)};
  if(vendor.geocodedAt)await prisma.vendor.update({where:{id:vendor.id},data:{latitude:null,longitude:null,geocodedAt:null}});
  if(!mappingConfigured('geocoding'))return null;
  try{const point=await geocode(`${vendor.address}, Nigeria`);await prisma.vendor.update({where:{id:vendor.id},data:{latitude:point.latitude,longitude:point.longitude,geocodedAt:new Date()}});return point;}
  catch(error){console.warn(JSON.stringify({event:'vendor_geocoding_failed',error:error instanceof Error?error.message:'unknown'}));return null;}
}
async function freshAddressCoordinates(address:{id:string;line1:string;city:string;latitude:Prisma.Decimal|null;longitude:Prisma.Decimal|null;geocodedAt:Date|null}) {
  if(address.latitude!==null&&address.longitude!==null&&(!address.geocodedAt||Date.now()-address.geocodedAt.getTime()<GOOGLE_COORDINATE_TTL_MS))return {latitude:Number(address.latitude),longitude:Number(address.longitude)};
  if(address.geocodedAt)await prisma.address.update({where:{id:address.id},data:{latitude:null,longitude:null,geocodedAt:null}});
  if(!mappingConfigured('geocoding'))return null;
  try{const point=await geocode(`${address.line1}, ${address.city}, Nigeria`);await prisma.address.update({where:{id:address.id},data:{latitude:point.latitude,longitude:point.longitude,geocodedAt:new Date()}});return point;}
  catch(error){console.warn(JSON.stringify({event:'address_geocoding_failed',error:error instanceof Error?error.message:'unknown'}));return null;}
}
async function pruneExpiredGoogleCoordinates() {
  const cutoff=new Date(Date.now()-GOOGLE_COORDINATE_TTL_MS);
  await Promise.all([
    prisma.address.updateMany({where:{geocodedAt:{lt:cutoff}},data:{latitude:null,longitude:null,geocodedAt:null}}),
    prisma.vendor.updateMany({where:{geocodedAt:{lt:cutoff}},data:{latitude:null,longitude:null,geocodedAt:null}}),
  ]);
}
const deliveryOtp = (deliveryId:string,assignedRiderId:string) => {
  const secret=deliveryProofSecret();
  if(!secret) throw new Error('DELIVERY_OTP_SECRET is not configured.');
  return createProofCode(secret,'customer-delivery',proofSubject(deliveryId,assignedRiderId));
};
const vendorPickupOtp = (deliveryId:string,assignedRiderId:string) => {
  const secret=deliveryProofSecret();
  if(!secret) throw new Error('DELIVERY_OTP_SECRET is not configured.');
  return createProofCode(secret,'vendor-pickup',proofSubject(deliveryId,assignedRiderId));
};
function routeCoordinate(latitude:unknown,longitude:unknown):RoutePoint|null{
  if(latitude===null||latitude===undefined||longitude===null||longitude===undefined)return null;
  const point={latitude:Number(latitude),longitude:Number(longitude)};
  return Number.isFinite(point.latitude)&&Number.isFinite(point.longitude)?point:null;
}
function activeDeliveryRoutePaths(deliveries:readonly {status:DeliveryStatus;order:{vendor:{latitude:unknown;longitude:unknown};address:{latitude:unknown;longitude:unknown}|null}}[],location:{latitude:unknown;longitude:unknown}|null):RoutePoint[][]{
  const riderPoint=location?routeCoordinate(location.latitude,location.longitude):null;
  return deliveries.flatMap(delivery=>{
    const vendor=routeCoordinate(delivery.order.vendor.latitude,delivery.order.vendor.longitude);
    const customer=delivery.order.address?routeCoordinate(delivery.order.address.latitude,delivery.order.address.longitude):null;
    if(!vendor||!customer)return [];
    const points=[riderPoint??vendor,...(delivery.status===DeliveryStatus.ASSIGNED?[vendor]:[]),customer];
    return points.length>=2?[points]:[];
  });
}
async function dispatchDeliveryOffers(deliveryId:string) {
  const delivery=await prisma.delivery.findUnique({where:{id:deliveryId},include:{order:{include:{vendor:true,address:true}},offers:{select:{id:true,riderId:true,status:true,expiresAt:true}}}});
  if(!delivery||delivery.assignedRiderId) return 0;
  if(delivery.offers.some(offer=>offer.status===RiderOfferStatus.PENDING&&offer.expiresAt>new Date()))return 0;
  const vendor=delivery.order.vendor;
  const blockedFromReoffer=new Set(delivery.offers.filter(offer=>offer.status!==RiderOfferStatus.EXPIRED).map(offer=>offer.riderId));
  const expiredOfferRiders=new Set(delivery.offers.filter(offer=>offer.status===RiderOfferStatus.EXPIRED).map(offer=>offer.riderId));
  const freshSince=new Date(Date.now()-10*60_000);
  const riderWhere:Prisma.RiderProfileWhereInput={status:VendorStatus.APPROVED,available:true,user:{isDemo:false}};
  if(riderDispatchMode==='proximity')riderWhere.location={is:{updatedAt:{gte:freshSince}}};
  const candidateRiders=await prisma.riderProfile.findMany({where:riderWhere,include:{location:true,deliveries:{where:{status:{in:activeDeliveryStatuses}},include:{order:{include:{vendor:true,address:true}}}}}});
  const pendingOfferCounts=candidateRiders.length?await prisma.riderOffer.groupBy({by:['riderId'],where:{riderId:{in:candidateRiders.map(rider=>rider.id)},status:RiderOfferStatus.PENDING,expiresAt:{gt:new Date()}},_count:{_all:true}}):[];
  const pendingOfferCountByRider=new Map(pendingOfferCounts.map(item=>[item.riderId,item._count._all]));
  const eligibleRiders=ridersWithOfferCapacity(candidateRiders,pendingOfferCountByRider);
  const pickupPoint=routeCoordinate(vendor.latitude,vendor.longitude);
  const dropoffPoint=delivery.order.address?routeCoordinate(delivery.order.address.latitude,delivery.order.address.longitude):null;
  const riders=(await Promise.all(eligibleRiders.map(async rider=>({rider,count:await cancellationCount(rider.userId)}))))
    .filter(item=>item.count<cancellationLimits.RIDER)
    .map(item=>item.rider)
    .filter(rider=>rider.deliveries.length<MAX_ACTIVE_RIDER_DELIVERIES&&(!rider.deliveries.length||isAlongSameRoute(activeDeliveryRoutePaths(rider.deliveries,rider.location),pickupPoint,dropoffPoint)));
  let offerRecipients:{rider:(typeof riders)[number];meters:number|null}[]=[];
  if(riderDispatchMode==='global'){
    offerRecipients=selectGlobalDispatchRiders(riders,blockedFromReoffer,expiredOfferRiders).map(rider=>({rider,meters:null}));
  }else{
    const pickup=await freshVendorCoordinates(vendor);
    if(pickup){
      const area=vendor.address.trim().toLowerCase();
      const maxDistance=Number(process.env.RIDER_MAX_PICKUP_KM??12);
      const configuredLimit=Number.parseInt(process.env.GOOGLE_ROUTES_MAX_ORIGINS??'25',10);
      const shortlistLimit=Number.isFinite(configuredLimit)?Math.max(1,Math.min(49,configuredLimit)):25;
      const located=riders.flatMap(rider=>rider.location?[{id:rider.id,latitude:Number(rider.location.latitude),longitude:Number(rider.location.longitude),serviceArea:rider.serviceArea,rider}]:[]);
      const unoffered=new Set([...blockedFromReoffer,...expiredOfferRiders]);
      let shortlist=nearestEligibleRiders(located,pickup,area,unoffered,maxDistance,shortlistLimit);
      if(!shortlist.length&&expiredOfferRiders.size){
        shortlist=nearestEligibleRiders(located,pickup,area,blockedFromReoffer,maxDistance,shortlistLimit);
      }
      const apiKey=mappingConfigured('routes');
      if(shortlist.length&&apiKey){
        try{
          const roadDistances=await routeDistances(shortlist.map(candidate=>({id:candidate.id,coordinate:{latitude:candidate.latitude,longitude:candidate.longitude}})),pickup);
          offerRecipients=rankRidersByRoadDistance(shortlist, new Map([...roadDistances].map(([id,result])=>[id,result.distanceMeters/1000])),maxDistance,3).map(candidate=>({rider:candidate.rider,meters:Math.round(roadDistances.get(candidate.id)!.distanceMeters)}));
        }catch(error){
          console.warn(JSON.stringify({event:'google_routes_dispatch_failed',deliveryId,error:error instanceof GoogleMapsError?error.message:'unknown'}));
          if(process.env.NODE_ENV!=='production'||process.env.GOOGLE_MAPS_ALLOW_STRAIGHT_LINE_FALLBACK==='true')offerRecipients=shortlist.slice(0,3).map(candidate=>({rider:candidate.rider,meters:Math.round(candidate.pickupDistanceKm*1000)}));
        }
      }else if(shortlist.length&&process.env.NODE_ENV!=='production'){
        offerRecipients=shortlist.slice(0,3).map(candidate=>({rider:candidate.rider,meters:Math.round(candidate.pickupDistanceKm*1000)}));
      }
    }
  }
  if(!offerRecipients.length) { await prisma.delivery.updateMany({where:{id:deliveryId,assignedRiderId:null},data:{status:DeliveryStatus.UNASSIGNED}});return 0; }
  const expiresAt=new Date(Date.now()+120_000);
  const dispatchResult=await prisma.$transaction(async tx=>{
    const current=await tx.delivery.findUnique({where:{id:deliveryId},include:{offers:{where:{status:RiderOfferStatus.PENDING,expiresAt:{gt:new Date()}},select:{id:true}}}});
    if(!current||current.assignedRiderId||current.offers.length)return {offersSent:0,riderIds:[] as string[]};
    const activeOfferCounts=await tx.riderOffer.groupBy({by:['riderId'],where:{riderId:{in:offerRecipients.map(({rider})=>rider.id)},status:RiderOfferStatus.PENDING,expiresAt:{gt:new Date()}},_count:{_all:true}});
    const activeOfferCountByRider=new Map(activeOfferCounts.map(item=>[item.riderId,item._count._all]));
    const availableRiderIds=new Set(ridersWithOfferCapacity(offerRecipients.map(({rider})=>rider),activeOfferCountByRider).map(rider=>rider.id));
    let offersSent=0;
    const sentRiderIds:string[]=[];
    for(const {rider,meters} of offerRecipients){
      if(!availableRiderIds.has(rider.id))continue;
      const existing=delivery.offers.find(offer=>offer.riderId===rider.id);
      if(existing){
        if(existing.status===RiderOfferStatus.EXPIRED){
          const reopened=await tx.riderOffer.updateMany({where:{id:existing.id,status:RiderOfferStatus.EXPIRED},data:{status:RiderOfferStatus.PENDING,pickupDistanceMeters:meters,expiresAt}});
          offersSent+=reopened.count;
          if(reopened.count)sentRiderIds.push(rider.id);
        }
      }else{
        const created=await tx.riderOffer.createMany({data:[{deliveryId,riderId:rider.id,pickupDistanceMeters:meters,expiresAt}],skipDuplicates:true});
        offersSent+=created.count;
        if(created.count)sentRiderIds.push(rider.id);
      }
    }
    if(!offersSent)return {offersSent:0,riderIds:[] as string[]};
    await tx.delivery.updateMany({where:{id:deliveryId,assignedRiderId:null},data:{status:DeliveryStatus.OFFERING}});
    return {offersSent,riderIds:sentRiderIds};
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
  if(dispatchResult.offersSent){
    const shortId=String(delivery.order.displayNumber).padStart(9,'0');
    const sentRiderIds=new Set(dispatchResult.riderIds);
    const messages:NotificationInput[]=offerRecipients.filter(({rider})=>sentRiderIds.has(rider.id)).map(({rider})=>({
      userId:rider.userId,role:Role.RIDER,title:'New delivery available',
      body:`Pickup at ${vendor.name} Â· Order #${shortId}. Open the app to review this offer.`,
      type:'RIDER_OFFER',orderId:delivery.order.id,eventKey:`rider-offer:${deliveryId}:${rider.userId}:${expiresAt.getTime()}`,
    }));
    try{await createNotifications(prisma,messages);}catch(error){logNotificationError('rider_offer_notification_persistence_failed',error);}
  }
  return dispatchResult.offersSent;
}
async function dispatchWaitingDeliveries() {
  const now=new Date();
  await prisma.riderOffer.updateMany({where:{status:RiderOfferStatus.PENDING,expiresAt:{lte:now}},data:{status:RiderOfferStatus.EXPIRED}});
  const waiting=await prisma.delivery.findMany({
    where:{
      assignedRiderId:null,
      status:{in:[DeliveryStatus.UNASSIGNED,DeliveryStatus.OFFERING]},
      order:{status:OrderStatus.READY_FOR_PICKUP},
      offers:{none:{status:RiderOfferStatus.PENDING,expiresAt:{gt:now}}},
    },
    select:{id:true},
    take:100,
  });
  for(const delivery of waiting) await dispatchDeliveryOffers(delivery.id);
}
function deriveKey(password:string,salt:string,length:number) {
  return new Promise<Buffer>((resolve,reject)=>scrypt(password,salt,length,(error,key)=>error?reject(error):resolve(key)));
}

async function makePasswordHash(password:string) {
  const salt = randomBytes(16).toString('hex');
  const key = await deriveKey(password,salt,64);
  return `scrypt$${salt}$${key.toString('hex')}`;
}
async function verifyPassword(password:string,stored:string) {
  const [kind,salt,keyHex] = stored.split('$');
  if(kind !== 'scrypt' || !salt || !keyHex) return false;
  const expected = Buffer.from(keyHex,'hex');
  const actual = await deriveKey(password,salt,expected.length);
  return actual.length === expected.length && timingSafeEqual(actual,expected);
}

function nameParts(name:string) { const [firstName='Makanza',...rest]=name.trim().split(/\s+/); return {firstName,lastName:rest.join(' ')||'User'}; }
const dvaProvisioning=new Set<string>();
async function ensureWallet(userId:string,role:WalletRole=Role.CUSTOMER) {
  return prisma.wallet.upsert({where:{userId_role:{userId,role}},update:{},create:{userId,role,dvaStatus:'PENDING'}});
}
async function provisionDva(userId:string,role:WalletRole=Role.CUSTOMER) {
  const provisionKey=`${userId}:${role}`;
  if(dvaProvisioning.has(provisionKey))return;
  dvaProvisioning.add(provisionKey);
  try {
    const user=await prisma.user.findUnique({where:{id:userId},select:{id:true,name:true,email:true,phone:true,isDemo:true}});
    if(!user)return;
    if(user.isDemo)return;
    const wallet=await ensureWallet(user.id,role);
    if(wallet.dvaStatus==='ACTIVE'&&wallet.dvaAccountNumber)return;
    if(wallet.dvaAccountNumber){await prisma.wallet.update({where:{id:wallet.id},data:{dvaStatus:'ACTIVE',dvaError:null}});return;}
    if(!paystackSecret()||!user.email||!user.phone){const missing=!paystackSecret()?'PAYSTACK_SECRET_KEY':!user.email?'email_address':'phone_number';const message=!paystackSecret()?'Virtual accounts are temporarily unavailable. Please contact support.':!user.email?'Add a valid email address to your profile, then retry.':'Add a valid phone number to your profile, then retry.';await prisma.wallet.update({where:{id:wallet.id},data:{dvaStatus:'FAILED',dvaError:message}});console.warn(JSON.stringify({event:'dva_provision_skipped',userId,reason:`missing_${missing}`}));return;}
    const names=nameParts(user.name);
    const customerCode=wallet.paystackCustomerCode??await createPaystackCustomer({...names,email:user.email,phone:user.phone},paystackSecret());
    if(!wallet.paystackCustomerCode)await prisma.wallet.update({where:{id:wallet.id},data:{paystackCustomerCode:customerCode}});
    const dva=await assignTitanDva({customerCode},paystackSecret());
    await prisma.wallet.update({where:{id:wallet.id},data:{paystackCustomerCode:customerCode,dvaId:dva.id,dvaAccountNumber:dva.accountNumber,dvaAccountName:dva.accountName,dvaBankName:dva.bankName,dvaBankSlug:dva.bankSlug,dvaStatus:'ACTIVE',dvaError:null}});
  } catch(error) {
    const message=(error instanceof Error?error.message:'Unknown Paystack error').slice(0,240);
    await ensureWallet(userId,role).then(wallet=>prisma.wallet.update({where:{id:wallet.id},data:{dvaStatus:'FAILED',dvaError:message}})).catch(()=>undefined);
    console.error(JSON.stringify({event:'dva_provision_failed',userId,errorType:error instanceof Error?error.name:'unknown',message}));
  } finally {
    dvaProvisioning.delete(provisionKey);
  }
}
async function creditWalletInTx(
  tx: Prisma.TransactionClient,
  input: { userId: string; role:WalletRole; amountMinor: number; reference: string; type: string; orderId?: string; metadata?: Prisma.InputJsonValue },
) {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor < 1) throw new Error('INVALID_WALLET_AMOUNT');
  const existing = await tx.walletTransaction.findUnique({ where: { reference: input.reference }, select: { id: true } });
  if (existing) return { credited: false };
  const wallet = await tx.wallet.upsert({where:{userId_role:{userId:input.userId,role:input.role}},update:{},create:{userId:input.userId,role:input.role,dvaStatus:'PENDING'}});
  const updated = await tx.wallet.update({ where: { id: wallet.id }, data: { balanceMinor: { increment: input.amountMinor } } });
  await tx.walletTransaction.create({
    data: {
      walletId: wallet.id,
      userId: input.userId,
      type: input.type,
      direction: 'CREDIT',
      amountMinor: input.amountMinor,
      balanceAfter: updated.balanceMinor,
      reference: input.reference,
      orderId: input.orderId,
      metadata: input.metadata,
    },
  });
  return { credited: true, balanceMinor: updated.balanceMinor };
}
async function creditWallet(input:{userId:string;role:WalletRole;amountMinor:number;reference:string;type:string;orderId?:string;metadata?:Prisma.InputJsonValue}) {
  if(!Number.isSafeInteger(input.amountMinor)||input.amountMinor<1) throw new Error('INVALID_WALLET_AMOUNT');
  return prisma.$transaction(tx=>creditWalletInTx(tx,input),{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
}
const titanWalletSyncAt=new Map<string,number>();
const titanWalletRequeryAt=new Map<string,number>();
async function syncTitanWallet(userId:string,role:WalletRole) {
  const wallet=await ensureWallet(userId,role);
  if(!wallet.dvaAccountNumber||!paystackSecret())return 0;
  const syncKey=`${role}:${wallet.dvaAccountNumber}`,lastSync=titanWalletSyncAt.get(syncKey)??0;
  if(Date.now()-lastSync<15_000)return 0;
  titanWalletSyncAt.set(syncKey,Date.now());
  try{
  if(wallet.dvaBankSlug&&(Date.now()-(titanWalletRequeryAt.get(syncKey)??0)>=10*60_000)){
    try{
      await requeryTitanAccount(wallet.dvaAccountNumber,wallet.dvaBankSlug,paystackSecret());
      titanWalletRequeryAt.set(syncKey,Date.now());
    }catch(error){
      console.warn(JSON.stringify({event:'titan_wallet_requery_failed',role,errorType:error instanceof Error?error.name:'unknown',message:error instanceof Error?error.message:'Unknown Paystack error'}));
    }
  }
  const transactions=await listTitanAccountTransactions(wallet.dvaAccountNumber,paystackSecret(),fetch);
  let credited=0;
  for(const tx of transactions){
    if(tx.currency!=='NGN'||tx.status.toLowerCase()!=='success')continue;
    try{
      const result=await creditWallet({userId,role,amountMinor:tx.amount,reference:`paystack_${tx.reference}`,type:'TOPUP',metadata:{channel:tx.channel??'dedicated_nuban',source:'paystack_transaction_sync',paystackId:String(tx.id),paidAt:tx.paidAt}});
      if(result.credited){credited++;emitWalletCreditNotification(userId,tx.amount,`paystack_${tx.reference}`,'DVA_TOPUP');}
    }catch(error){
      if(error instanceof Prisma.PrismaClientKnownRequestError&&['P2002','P2034'].includes(error.code))continue;
      throw error;
    }
  }
  return credited;
  }catch(error){titanWalletSyncAt.delete(syncKey);console.error(JSON.stringify({event:'titan_wallet_sync_failed',role,errorType:error instanceof Error?error.name:'unknown',message:error instanceof Error?error.message:'Unknown Paystack error'}));return 0;}
}
async function reconcileTitanTransaction(wallet:{id:string;userId:string;role:WalletRole;dvaAccountNumber:string|null;paystackCustomerCode:string|null},reference:string,verifiedResult?:Awaited<ReturnType<typeof verifyPaystackTransaction>>){
  if(!wallet.dvaAccountNumber)throw Object.assign(new Error('Your Titan account is not ready yet.'),{status:409,code:'TITAN_ACCOUNT_NOT_READY'});
  const verified=verifiedResult??await verifyPaystackTransaction(reference,paystackSecret());
  if(verified.status.toLowerCase()!=='success')return{status:verified.status,credited:false,balanceMinor:null,amountMinor:null};
  const accountMatches=verified.receiverAccountNumber===wallet.dvaAccountNumber;
  const customerMatches=Boolean(wallet.paystackCustomerCode&&verified.customerCode===wallet.paystackCustomerCode);
  if(verified.currency!=='NGN'||verified.channel!=='dedicated_nuban'||(!accountMatches&&!customerMatches)){
    throw Object.assign(new Error('This successful Paystack transaction was not sent to your Smile Titan account.'),{status:404,code:'TITAN_TRANSACTION_NOT_FOR_WALLET'});
  }
  const creditReference=`paystack_${verified.reference}`;
  let credited=false;
  try{credited=(await creditWallet({userId:wallet.userId,role:wallet.role,amountMinor:verified.amountMinor,reference:creditReference,type:'TOPUP',metadata:{channel:'dedicated_nuban',source:'paystack_reference_reconciliation'}})).credited;}
  catch(error){if(!(error instanceof Prisma.PrismaClientKnownRequestError&&['P2002','P2034'].includes(error.code))||!await prisma.walletTransaction.findUnique({where:{reference:creditReference},select:{id:true}}))throw error;}
  if(credited)emitWalletCreditNotification(wallet.userId,verified.amountMinor,creditReference,'DVA_TOPUP');
  const updated=await prisma.wallet.findUniqueOrThrow({where:{id:wallet.id},select:{balanceMinor:true}});
  return{status:'success',credited,balanceMinor:updated.balanceMinor,amountMinor:verified.amountMinor};
}
async function estimateRouteDistanceMeters(
  vendor: { id: string; address: string; latitude: Prisma.Decimal | null; longitude: Prisma.Decimal | null; geocodedAt: Date | null },
  address: { id: string; line1: string; city: string; latitude: Prisma.Decimal | null; longitude: Prisma.Decimal | null; geocodedAt: Date | null },
): Promise<number | null> {
  const [vendorPoint, customerPoint] = await Promise.all([
    freshVendorCoordinates(vendor),
    freshAddressCoordinates(address),
  ]);
  if (!vendorPoint || !customerPoint) return null;
  if (mappingConfigured('routes')) {
    try {
      const route = await drivingRoute(vendorPoint, customerPoint);
      if (Number.isFinite(route.distanceMeters) && route.distanceMeters >= 0) {
        return Math.round(route.distanceMeters);
      }
    } catch (error) {
      console.warn(JSON.stringify({ event: 'order_quote_route_failed', error: error instanceof Error ? error.message : 'unknown' }));
    }
  }
  return Math.round(distanceKm(vendorPoint.latitude, vendorPoint.longitude, customerPoint.latitude, customerPoint.longitude) * 1000);
}
async function settleVendorTransfer(reference:string,event:'transfer.success'|'transfer.failed'|'transfer.reversed') {
  const transaction=await prisma.walletTransaction.findUnique({where:{reference},select:{id:true,walletId:true,userId:true,amountMinor:true,status:true,type:true}});
  if(!transaction||transaction.type!=='WITHDRAWAL'||(event!=='transfer.reversed'&&transaction.status!=='PENDING')||(event==='transfer.reversed'&&!['PENDING','SUCCEEDED'].includes(transaction.status)))return;
  await prisma.$transaction(async tx=>{
    const changed=await tx.walletTransaction.updateMany({where:{id:transaction.id,status:event==='transfer.reversed'?{in:['PENDING','SUCCEEDED']}:'PENDING'},data:{status:event==='transfer.success'?'SUCCEEDED':event==='transfer.reversed'?'REVERSED':'FAILED'}});
    if(!changed.count||event==='transfer.success')return;
    const wallet=await tx.wallet.update({where:{id:transaction.walletId},data:{balanceMinor:{increment:transaction.amountMinor}},select:{balanceMinor:true}});
    const reversalReference=`swr_${createHash('sha256').update(reference).digest('hex').slice(0,40)}`;
    await tx.walletTransaction.create({data:{walletId:transaction.walletId,userId:transaction.userId,type:'WITHDRAWAL_REVERSAL',direction:'CREDIT',status:'SUCCEEDED',amountMinor:transaction.amountMinor,balanceAfter:wallet.balanceMinor,reference:reversalReference,metadata:{withdrawalReference:reference,providerEvent:event}}});
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
}
async function confirmPaidOrderInTx(tx:Prisma.TransactionClient,orderId:string,actorId:string) {
  const order=await tx.order.findUniqueOrThrow({where:{id:orderId},select:{id:true,status:true,subtotalMinor:true,isDemo:true,vendor:{select:{fulfillmentMode:true}}}});
  const errand=order.vendor.fulfillmentMode==='ADMIN_ERRAND';
  const nextStatus=errand?OrderStatus.READY_FOR_PICKUP:OrderStatus.CONFIRMED;
  if(order.status===OrderStatus.PENDING_PAYMENT||order.status===OrderStatus.PAYMENT_FAILED){
    const changed=await tx.order.updateMany({where:{id:orderId,status:{in:[OrderStatus.PENDING_PAYMENT,OrderStatus.PAYMENT_FAILED]}},data:{status:nextStatus}});
    if(changed.count)await tx.orderStatusEvent.create({data:{orderId,status:nextStatus,actorId,note:errand?'Payment confirmed; restaurant errand ready for rider dispatch':'Payment confirmed'}});
  } else if(order.status!==nextStatus&&!(errand&&order.status===OrderStatus.RIDER_ASSIGNED)) {
    throw new Error('ORDER_PAYMENT_STATE_CONFLICT');
  }
  if(errand&&!order.isDemo){
    await tx.delivery.upsert({where:{orderId},create:{orderId,status:DeliveryStatus.UNASSIGNED},update:{}});
    await tx.errandPurchaseTransfer.upsert({where:{orderId},create:{orderId,amountMinor:order.subtotalMinor,status:ErrandPurchaseStatus.RESERVED},update:{}});
  }
  return {status:nextStatus,errand};
}
async function debitWalletForOrder(userId:string,orderId:string,amountMinor:number) {
  return prisma.$transaction(async tx=>{
    const existing=await tx.walletTransaction.findFirst({where:{userId,orderId,type:'ORDER_PAYMENT'},select:{id:true}});if(existing)return {paid:false,replayed:true};
    const wallet=await tx.wallet.upsert({where:{userId_role:{userId,role:Role.CUSTOMER}},update:{},create:{userId,role:Role.CUSTOMER,dvaStatus:'PENDING'}});
    const debited=await tx.wallet.updateMany({where:{id:wallet.id,balanceMinor:{gte:amountMinor},status:'ACTIVE'},data:{balanceMinor:{decrement:amountMinor}}});
    if(debited.count!==1) return {paid:false,replayed:false};
    const updated=await tx.wallet.findUniqueOrThrow({where:{id:wallet.id},select:{balanceMinor:true}});
    await tx.walletTransaction.create({data:{walletId:wallet.id,userId,type:'ORDER_PAYMENT',direction:'DEBIT',amountMinor,balanceAfter:updated.balanceMinor,reference:`wallet_order_${orderId}`,orderId}});
    const confirmation=await confirmPaidOrderInTx(tx,orderId,userId);
    await tx.payment.create({data:{orderId,amountMinor,status:'SUCCEEDED',provider:'wallet',providerReference:`wallet_order_${orderId}`}});
    return {paid:true,balanceMinor:updated.balanceMinor,status:confirmation.status,errand:confirmation.errand};
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
}

function emitWalletCreditNotification(
  userId: string,
  amountMinor: number,
  reference: string,
  kind: 'TOPUP' | 'DVA_TOPUP' | 'REFUND',
  orderId?: string,
) {
  const formatted = `â‚¦${(amountMinor / 100).toLocaleString('en-NG')}`;
  const copy =
    kind === 'DVA_TOPUP'
      ? { title: 'Wallet deposit received', body: `Your bank transfer of ${formatted} was credited to your Smile wallet.` }
      : kind === 'REFUND'
        ? { title: 'Refund credited to wallet', body: `${formatted} was returned to your Smile wallet.` }
        : { title: 'Wallet topped up', body: `${formatted} was added to your Smile wallet.` };
  void createNotifications(prisma, [
    {userId,role:Role.CUSTOMER,title:copy.title,body:copy.body,type:'WALLET_CREDITED',orderId,eventKey:`wallet-credit:${reference}`},
  ]).catch((error) => logNotificationError('wallet_credit_notification_failed', error));
}

type OrderRefundTxOutcome =
  | { kind: 'none' }
  | { kind: 'demo' }
  | { kind: 'wallet'; userId: string; amountMinor: number; reference: string }
  | { kind: 'paystack'; paymentId: string; providerReference: string; amountMinor: number };

async function refundPaidOrderInTx(
  tx: Prisma.TransactionClient,
  input: { orderId: string; customerId: string; actorId: string; reason: string },
): Promise<OrderRefundTxOutcome> {
  const demoUpdated = await tx.payment.updateMany({
    where: { orderId: input.orderId, isDemo: true, status: 'SUCCEEDED' },
    data: { status: 'REFUNDED' },
  });
  if (demoUpdated.count > 0) return { kind: 'demo' };

  const paid = await tx.payment.findFirst({
    where: { orderId: input.orderId, isDemo: false, status: 'SUCCEEDED' },
    orderBy: { createdAt: 'desc' },
    select: { id: true, provider: true, providerReference: true, amountMinor: true },
  });
  if (!paid) return { kind: 'none' };

  if (paid.provider === 'wallet') {
    const transitioned = await tx.payment.updateMany({
      where: { id: paid.id, status: 'SUCCEEDED' },
      data: { status: 'REFUNDED' },
    });
    if (transitioned.count !== 1) return { kind: 'none' };
    const reference = `order_refund_${paid.id}`;
    await creditWalletInTx(tx, {
      userId: input.customerId,
      role:Role.CUSTOMER,
      amountMinor: paid.amountMinor,
      reference,
      type: 'REFUND',
      orderId: input.orderId,
      metadata: { reason: input.reason, paymentId: paid.id },
    });
    await tx.order.update({ where: { id: input.orderId }, data: { status: OrderStatus.REFUNDED } });
    await tx.orderStatusEvent.create({
      data: { orderId: input.orderId, status: OrderStatus.REFUNDED, actorId: input.actorId, note: 'Refunded to Smile wallet' },
    });
    return { kind: 'wallet', userId: input.customerId, amountMinor: paid.amountMinor, reference };
  }

  if (paid.provider === 'paystack' && paid.providerReference) {
    const transitioned = await tx.payment.updateMany({
      where: { id: paid.id, status: 'SUCCEEDED' },
      data: { status: 'REFUND_PENDING' },
    });
    if (transitioned.count !== 1) return { kind: 'none' };
    await tx.order.update({ where: { id: input.orderId }, data: { status: OrderStatus.REFUND_PENDING } });
    await tx.orderStatusEvent.create({
      data: { orderId: input.orderId, status: OrderStatus.REFUND_PENDING, actorId: input.actorId, note: 'Initiating Paystack refund' },
    });
    return {
      kind: 'paystack',
      paymentId: paid.id,
      providerReference: paid.providerReference,
      amountMinor: paid.amountMinor,
    };
  }

  return { kind: 'none' };
}

async function initiatePaystackRefundForOrder(input: {
  orderId: string;
  paymentId: string;
  providerReference: string;
  amountMinor: number;
  actorId: string;
  reason: string;
}) {
  try {
    const refund = await createPaystackRefund(
      { transactionReference: input.providerReference, amountMinor: input.amountMinor, merchantNote: input.reason },
      paystackSecret(),
    );
    if (refund.status === 'processed') {
      const completed = await prisma.$transaction(async (tx) => {
        const paymentChanged = await tx.payment.updateMany({
          where: { id: input.paymentId, status: { in: ['SUCCEEDED', 'REFUND_PENDING'] } },
          data: { status: 'REFUNDED' },
        });
        if (paymentChanged.count !== 1) return false;
        const orderChanged = await tx.order.updateMany({
          where: { id: input.orderId, status: { in: [OrderStatus.CANCELLED, OrderStatus.REJECTED, OrderStatus.REFUND_PENDING] } },
          data: { status: OrderStatus.REFUNDED },
        });
        if (orderChanged.count === 1) {
          await tx.orderStatusEvent.create({
            data: { orderId: input.orderId, status: OrderStatus.REFUNDED, actorId: input.actorId, note: 'Paystack refund processed' },
          });
        }
        return orderChanged.count === 1;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      if (completed) emitOrderStatusNotification(input.orderId, OrderStatus.REFUNDED);
      return { status: 'processed' as const, refundId: refund.id };
    }
    return { status: refund.status, refundId: refund.id };
  } catch (error) {
    console.error(JSON.stringify({
      event: 'paystack_refund_init_failed',
      orderId: input.orderId,
      paymentId: input.paymentId,
      errorType: error instanceof Error ? error.name : 'unknown',
      message: (error instanceof Error ? error.message : 'Unknown error').slice(0, 180),
    }));
    return { status: 'pending_retry' as const, refundId: null };
  }
}

async function settlePaystackRefundFromWebhook(
  transactionReference: string,
  outcome: 'processed' | 'failed' | 'pending',
  note?: string,
) {
  const payment = await prisma.payment.findUnique({
    where: { providerReference: transactionReference },
    select: { id: true, orderId: true, provider: true, status: true },
  });
  if (!payment || payment.provider !== 'paystack') return;

  if (outcome === 'processed') {
    const refunded = await prisma.$transaction(async (tx) => {
      const changed = await tx.payment.updateMany({
        where: { id: payment.id, status: { in: ['SUCCEEDED', 'REFUND_PENDING'] } },
        data: { status: 'REFUNDED' },
      });
      if (!changed.count) return false;
      const orderChanged = await tx.order.updateMany({
        where: { id: payment.orderId, status: { in: [OrderStatus.CANCELLED, OrderStatus.REJECTED, OrderStatus.REFUND_PENDING] } },
        data: { status: OrderStatus.REFUNDED },
      });
      if (orderChanged.count) {
        await tx.orderStatusEvent.create({
          data: { orderId: payment.orderId, status: OrderStatus.REFUNDED, actorId: 'paystack-webhook', note: note ?? 'Paystack refund confirmed' },
        });
      }
      return orderChanged.count > 0;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (refunded) emitOrderStatusNotification(payment.orderId, OrderStatus.REFUNDED);
    return;
  }

  if (outcome === 'failed') {
    console.warn(JSON.stringify({ event: 'paystack_refund_failed', orderId: payment.orderId, paymentId: payment.id, note: note ?? 'refund.failed' }));
    await prisma.orderStatusEvent.create({
      data: {
        orderId: payment.orderId,
        status: OrderStatus.REFUND_PENDING,
        actorId: 'paystack-webhook',
        note: note ?? 'Paystack refund failed; finance review required.',
      },
    }).catch(() => undefined);
  }
}
async function requireUser(req:AuthRequest,res:express.Response,next:express.NextFunction) {
  const header = req.header('authorization');
  const token = header?.startsWith('Bearer ') ? header.slice(7) : '';
  if(!token) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
  try {
    const session = await prisma.session.findUnique({where:{tokenHash:tokenHash(token)},include:{user:true}});
    if(!session || session.revokedAt || session.expiresAt <= new Date()) return res.status(401).json({error:{code:'SESSION_EXPIRED',message:'Your session has expired. Sign in again.'}});
    if(session.user.suspendedAt && !session.user.roles.some(isAdminRole)) return res.status(403).json({error:{code:'ACCOUNT_SUSPENDED',message:session.user.suspensionReason||'This account is suspended. Contact support.'}});
    const requestedRole=req.header('x-active-role')?.trim();
    const activeRole=requestedRole?Object.values(Role).find(role=>role===requestedRole):session.user.roles.includes(Role.CUSTOMER)?Role.CUSTOMER:session.user.roles.find(isAdminRole)??session.user.roles[0];
    if(requestedRole&&!activeRole)return res.status(400).json({error:{code:'INVALID_ROLE_CONTEXT',message:'Choose a valid active role.'}});
    if(!activeRole||!canSelectRole(session.user.roles,activeRole))return res.status(403).json({error:{code:'ROLE_ACCESS_DENIED',message:'This account does not have access to the selected role.'}});
    req.auth = {
      userId:session.userId,
      roles:session.user.roles,
      activeRole,
      demoAccess:canAccessDemoFeatures(session.user.email,session.user.isDemo,process.env.NODE_ENV),
    };
    return next();
  } catch(error) { return next(error); }
}
function optionalUser(req:AuthRequest,res:express.Response,next:express.NextFunction) {
  if(!req.header('authorization'))return next();
  return requireUser(req,res,next);
}
function requireRole(role:Role) {
  return (req:AuthRequest,res:express.Response,next:express.NextFunction) => {
    if(!req.auth||!hasRoleAccess(req.auth.roles,req.auth.activeRole,role)) return res.status(403).json({error:{code:'FORBIDDEN',message:'Switch to the correct role to access this feature.'}});
    next();
  };
}
function requireRoleContext(role:Role,allowApplication=false) {
  return (req:AuthRequest,res:express.Response,next:express.NextFunction) => {
    if(!req.auth||req.auth.activeRole!==role||!req.auth.roles.includes(role)&&!(allowApplication&&canApplyForRole(req.auth.roles,role)))return res.status(403).json({error:{code:'FORBIDDEN',message:'Switch to the correct role to access this feature.'}});
    next();
  };
}
function requireActiveAppRole(req:AuthRequest,res:express.Response,next:express.NextFunction) {
  if(!req.auth)return res.status(403).json({error:{code:'ROLE_ACCESS_DENIED',message:'An active customer, vendor, or rider role is required.'}});
  const activeRole=req.auth.activeRole;
  if(!isAppRole(activeRole)||!req.auth.roles.includes(activeRole))return res.status(403).json({error:{code:'ROLE_ACCESS_DENIED',message:'An active customer, vendor, or rider role is required.'}});
  next();
}
function requireAdminPermission(permission:AdminPermission) {
  return (req:AuthRequest,res:express.Response,next:express.NextFunction) => {
    if(!req.auth||!hasAdminPermission(req.auth.roles,permission)) return res.status(403).json({error:{code:'FORBIDDEN',message:'You do not have access to this administrative action.'}});
    next();
  };
}
function routeParam(req:Request,name:string) {
  const value=req.params[name];
  return typeof value==='string'?value:value?.[0]??'';
}
function requireSuperAdmin(req:AuthRequest,res:express.Response,next:express.NextFunction) {
  if(!req.auth||!req.auth.roles.some(role=>role===Role.ADMIN||role===Role.SUPER_ADMIN)) return res.status(403).json({error:{code:'FORBIDDEN',message:'Only a super administrator can manage administrator accounts.'}});
  next();
}

// Process-local guard protects a single development API process. Deployments should
// replace this with a shared Redis-backed limiter before exposing authentication.
const loginAttempts = new Map<string,{count:number;expires:number}>();
app.use('/api/v1/auth', (req,res,next) => {
  const key = req.ip ?? 'unknown'; const now = Date.now(); const previous = loginAttempts.get(key);
  const entry = !previous || previous.expires < now ? {count:0,expires:now+15*60_000} : previous;
  entry.count += 1; loginAttempts.set(key,entry);
  if(entry.count > 30) return res.status(429).json({error:{code:'RATE_LIMITED',message:'Too many account requests. Try again later.'}});
  next();
});

app.get('/api/v1/health', (_req,res) => res.json({ok:true,service:'makanza-api',timestamp:new Date().toISOString()}));
app.get('/api/v1/ready',async (_req,res) => {
  try { await prisma.$queryRaw`SELECT 1`; return res.json({ok:true,database:'ready'}); }
  catch { return res.status(503).json({ok:false,database:'unavailable'}); }
});

const addressInput = z.object({label:z.string().trim().min(1).max(40),line1:z.string().trim().min(3).max(200),city:z.string().trim().min(2).max(80)}).and(coordinatePair);
app.get('/api/v1/addresses/suggestions',requireUser,requireRole(Role.CUSTOMER),async(req,res)=>{
  const query=z.string().trim().min(3).max(120).safeParse(req.query.q);
  if(!query.success)return res.status(400).json({error:{code:'INVALID_LOCATION_QUERY',message:'Enter at least 3 characters to search for a Nigerian location.'}});
  if(!placesConfigured())return res.status(503).json({error:{code:'PLACES_NOT_CONFIGURED',message:'Location search is not configured on this server.'}});
  try{return res.json({data:await suggestPlaces(query.data)});}
  catch(error){if(error instanceof GoogleMapsError)return res.status(error.status===undefined?502:503).json({error:{code:'PLACE_SEARCH_UNAVAILABLE',message:error.message}});return res.status(502).json({error:{code:'PLACE_SEARCH_UNAVAILABLE',message:'Could not search Nigerian locations.'}});}
});
app.post('/api/v1/addresses/resolve',requireUser,requireRole(Role.CUSTOMER),async(req,res)=>{
  const input=z.object({placeId:z.string().trim().min(1).max(512)}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_PLACE',message:'Choose a location from the Nigerian search results.'}});
  if(!placesConfigured())return res.status(503).json({error:{code:'PLACES_NOT_CONFIGURED',message:'Location search is not configured on this server.'}});
  try{return res.json({data:await resolveAddressPlace(input.data.placeId)});}
  catch(error){if(error instanceof GoogleMapsError)return res.status(error.status===undefined?502:503).json({error:{code:'PLACE_UNAVAILABLE',message:error.message}});return res.status(502).json({error:{code:'PLACE_UNAVAILABLE',message:'Could not load that Nigerian location.'}});}
});
app.get('/api/v1/addresses',requireUser,requireRole(Role.CUSTOMER),async (req:AuthRequest,res,next) => {
  try { const data = await prisma.address.findMany({where:{userId:req.auth!.userId},orderBy:{createdAt:'desc'}}); return res.json({data}); }
  catch(error) { return next(error); }
});
app.post('/api/v1/addresses',requireUser,requireRole(Role.CUSTOMER),async (req:AuthRequest,res,next) => {
  const input = addressInput.safeParse(req.body);
  if(!input.success) return res.status(400).json({error:{code:'INVALID_ADDRESS',message:'Enter a label, street address, and city.'}});
  try {
    let point = input.data.latitude!==undefined ? {latitude:input.data.latitude,longitude:input.data.longitude!} : null;
    let geocodedAt:Date|null=null;
    if(!point&&mappingConfigured('geocoding')){try{point=await geocode(`${input.data.line1}, ${input.data.city}, Nigeria`);geocodedAt=new Date();}catch(error){console.warn(JSON.stringify({event:'address_geocoding_failed',error:error instanceof Error?error.message:'unknown'}));}}
    const data = await prisma.address.create({data:{label:input.data.label,line1:input.data.line1,city:input.data.city,userId:req.auth!.userId,latitude:point?.latitude,longitude:point?.longitude,geocodedAt}}); return res.status(201).json({data});
  }
  catch(error) { return next(error); }
});
app.patch('/api/v1/addresses/:addressId',requireUser,requireRole(Role.CUSTOMER),async(req:AuthRequest,res,next)=>{
  const input=addressInput.safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_ADDRESS',message:'Enter a label, street address, and city.'}});
  try{
    let point=input.data.latitude!==undefined?{latitude:input.data.latitude,longitude:input.data.longitude!}:null;let geocodedAt:Date|null=null;
    if(!point&&mappingConfigured('geocoding')){try{point=await geocode(`${input.data.line1}, ${input.data.city}, Nigeria`);geocodedAt=new Date();}catch(error){console.warn(JSON.stringify({event:'address_geocoding_failed',error:error instanceof Error?error.message:'unknown'}));}}
    const addressId=routeParam(req,'addressId');
    const updated=await prisma.address.updateMany({where:{id:addressId,userId:req.auth!.userId},data:{...input.data,latitude:point?.latitude,longitude:point?.longitude,geocodedAt}});
    if(!updated.count)return res.status(404).json({error:{code:'ADDRESS_NOT_FOUND',message:'Saved place not found.'}});
    return res.json({data:await prisma.address.findUnique({where:{id:addressId}})});
  }catch(error){return next(error);}
});
app.delete('/api/v1/addresses/:addressId',requireUser,requireRole(Role.CUSTOMER),async(req:AuthRequest,res,next)=>{
  try{
    const address=await prisma.address.findFirst({where:{id:routeParam(req,'addressId'),userId:req.auth!.userId},select:{id:true}});if(!address)return res.status(404).json({error:{code:'ADDRESS_NOT_FOUND',message:'Saved place not found.'}});
    if(await prisma.order.count({where:{addressId:address.id}}))return res.status(409).json({error:{code:'ADDRESS_IN_USE',message:'This place is attached to an order and cannot be removed.'}});
    await prisma.address.delete({where:{id:address.id}});return res.status(204).end();
  }catch(error){return next(error);}
});

app.post('/api/v1/auth/register', async (req,res,next) => {
  const input = z.object({name:z.string().trim().min(2).max(100),email:emailSchema,password:passSchema,phone:z.string().trim().min(8).max(24),channel:z.enum(['sms','whatsapp'])}).safeParse(req.body);
  if(!input.success) return res.status(400).json({error:{code:'INVALID_INPUT',message:'Provide your name, email, phone number, password, and SMS or WhatsApp delivery choice.'}});
  const phone=phoneNumber(input.data.phone);
  if(!phone)return res.status(400).json({error:{code:'INVALID_PHONE',message:'Enter a valid phone number with a country code, such as +2348012345678.'}});
  try {
    await prisma.pendingPhoneSignup.deleteMany({where:{expiresAt:{lt:new Date()}}});
    const existingUser=await prisma.user.findFirst({where:{OR:[{email:input.data.email},{phone}]},select:{id:true}});
    if(existingUser)return res.status(409).json({error:{code:'ACCOUNT_EXISTS',message:'This email or phone number is already linked to a Smile account. Sign in with it to apply for another role.'}});
    if(phoneVerificationBypass){
      const passwordHash=await makePasswordHash(input.data.password);
      const result=await prisma.$transaction(async(tx)=>{
        const existing=await tx.user.findFirst({where:{OR:[{email:input.data.email},{phone}]},select:{id:true}});
        if(existing)throw new Error('ACCOUNT_EXISTS');
        const user=await tx.user.create({data:{name:input.data.name,email:input.data.email,phone,passwordHash,roles:[Role.CUSTOMER],isDemo:true}});
        const token=randomBytes(32).toString('base64url');const expiresAt=new Date(Date.now()+30*24*60*60_000);
        await tx.session.create({data:{userId:user.id,tokenHash:tokenHash(token),expiresAt}});
        await tx.pendingPhoneSignup.deleteMany({where:{OR:[{email:input.data.email},{phone}]}});
        return{token,expiresAt,user:{id:user.id,publicId:user.publicId,name:user.name,email:user.email,phone:user.phone,roles:user.roles}};
      });
      return res.status(201).json({data:result});
    }
    const existingPending=await prisma.pendingPhoneSignup.findFirst({where:{OR:[{email:input.data.email},{phone}]}});
    if(existingPending&&Date.now()-existingPending.lastSentAt.getTime()<60_000)return res.status(429).json({error:{code:'VERIFICATION_WAIT',message:'Wait one minute before requesting another verification code.'}});
    if(existingPending)await prisma.pendingPhoneSignup.delete({where:{id:existingPending.id}});
    const passwordHash=await makePasswordHash(input.data.password);
    const pending=await prisma.pendingPhoneSignup.create({data:{name:input.data.name,email:input.data.email,phone,passwordHash,channel:input.data.channel,expiresAt:new Date(Date.now()+PHONE_VERIFICATION_EXPIRY_MINUTES*60_000)}});
    let providerResponse: PhoneVerificationProviderResponse | undefined;
    try {
      const sent = await sendPhoneVerification(phone, input.data.channel as PhoneVerificationChannel, fetch, input.data.email);
      providerResponse = sent.providerResponse;
      await prisma.pendingPhoneSignup.update({where:{id:pending.id},data:{providerPinId:sent.pinId}});
    }
    catch(error){await prisma.pendingPhoneSignup.deleteMany({where:{id:pending.id}});throw error;}
    return res.status(202).json({data:{
      phone,
      channel:input.data.channel,
      expiresAt:pending.expiresAt,
      ...(phoneVerificationDebugResponse && providerResponse ? {providerResponse} : {}),
    }});
  } catch(error) {
    if(error instanceof Error&&error.message==='ACCOUNT_EXISTS')return res.status(409).json({error:{code:'ACCOUNT_EXISTS',message:'This email or phone number is already linked to a Smile account. Sign in with it to apply for another role.'}});
    if(error instanceof PhoneVerificationError)return res.status(error.status).json({error:{
      code:error.status===503?'PHONE_VERIFICATION_UNAVAILABLE':'PHONE_VERIFICATION_SEND_FAILED',
      message:error.message,
      ...(phoneVerificationDebugResponse && error.providerResponse ? {providerResponse:error.providerResponse} : {}),
    }});
    if(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return res.status(409).json({error:{code:'ACCOUNT_EXISTS',message:'This email or phone number is already linked to a Smile account. Sign in with it to apply for another role.'}});
    return next(error);
  }
});

app.post('/api/v1/auth/register/resend',async(req,res)=>{
  const input=z.object({phone:z.string().trim().min(8).max(24)}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_PHONE',message:'Enter the phone number used for signup.'}});
  const phone=phoneNumber(input.data.phone);if(!phone)return res.status(400).json({error:{code:'INVALID_PHONE',message:'Enter a valid phone number with a country code.'}});
  try{
    const pending=await prisma.pendingPhoneSignup.findUnique({where:{phone}});
    if(!pending||pending.expiresAt.getTime()<=Date.now())return res.status(410).json({error:{code:'SIGNUP_EXPIRED',message:'This signup has expired. Start again to request a new code.'}});
    if(Date.now()-pending.lastSentAt.getTime()<60_000)return res.status(429).json({error:{code:'VERIFICATION_WAIT',message:'Wait one minute before requesting another verification code.'}});
    const sent=await sendPhoneVerification(phone,pending.channel as PhoneVerificationChannel,fetch,pending.email);
    await prisma.pendingPhoneSignup.update({where:{id:pending.id},data:{lastSentAt:new Date(),providerPinId:sent.pinId}});
    return res.json({data:{
      phone,
      channel:pending.channel,
      expiresAt:pending.expiresAt,
      ...(phoneVerificationDebugResponse && sent.providerResponse ? {providerResponse:sent.providerResponse} : {}),
    }});
  }catch(error){
    if(error instanceof PhoneVerificationError)return res.status(error.status).json({error:{
      code:'PHONE_VERIFICATION_SEND_FAILED',
      message:error.message,
      ...(phoneVerificationDebugResponse && error.providerResponse ? {providerResponse:error.providerResponse} : {}),
    }});
    return res.status(500).json({error:{code:'PHONE_VERIFICATION_SEND_FAILED',message:'Could not send a verification code. Try again.'}});
  }
});

app.post('/api/v1/auth/register/verify',async(req,res,next)=>{
  const input=z.object({phone:z.string().trim().min(8).max(24),code:z.string().regex(/^\d{6}$/)}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_VERIFICATION',message:'Enter the phone number and verification code.'}});
  const phone=phoneNumber(input.data.phone);if(!phone)return res.status(400).json({error:{code:'INVALID_PHONE',message:'Enter a valid phone number with a country code.'}});
  try{
    const pending=await prisma.pendingPhoneSignup.findUnique({where:{phone}});
    if(!pending||pending.expiresAt.getTime()<=Date.now()){if(pending)await prisma.pendingPhoneSignup.deleteMany({where:{id:pending.id}});return res.status(410).json({error:{code:'SIGNUP_EXPIRED',message:'This signup has expired. Start again to request a new code.'}});}
    if(!await checkPhoneVerification(pending.providerPinId??'',phone,input.data.code))return res.status(400).json({error:{code:'VERIFICATION_CODE_INCORRECT',message:'That code is incorrect or expired. Check it and try again.'}});
    const result=await prisma.$transaction(async(tx)=>{
      const existing=await tx.user.findFirst({where:{OR:[{email:pending.email},{phone:pending.phone}]},select:{id:true}});
      if(existing)throw new Error('ACCOUNT_EXISTS');
      const user=await tx.user.create({data:{name:pending.name,email:pending.email,phone:pending.phone,phoneVerifiedAt:new Date(),passwordHash:pending.passwordHash,roles:[Role.CUSTOMER]}});
      const token=randomBytes(32).toString('base64url');const expiresAt=new Date(Date.now()+30*24*60*60_000);
      await tx.session.create({data:{userId:user.id,tokenHash:tokenHash(token),expiresAt}});
      await tx.pendingPhoneSignup.delete({where:{id:pending.id}});
      return{token,expiresAt,user:{id:user.id,publicId:user.publicId,name:user.name,email:user.email,phone:user.phone,roles:user.roles}};
    });
    return res.status(201).json({data:result});
  }catch(error){
    if(error instanceof Error&&error.message==='ACCOUNT_EXISTS')return res.status(409).json({error:{code:'ACCOUNT_EXISTS',message:'This email or phone number is already linked to a Smile account. Sign in with it to apply for another role.'}});
    if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002')return res.status(409).json({error:{code:'ACCOUNT_EXISTS',message:'This email or phone number is already linked to a Smile account. Sign in with it to apply for another role.'}});
    if(error instanceof PhoneVerificationError)return res.status(error.status).json({error:{code:'PHONE_VERIFICATION_UNAVAILABLE',message:error.message}});
    return next(error);
  }
});

app.post('/api/v1/auth/login', async (req,res,next) => {
  const input = z.object({identifier:loginIdentifierInput.optional(),email:emailSchema.optional(),role:z.enum(['CUSTOMER','VENDOR','RIDER','ADMIN']).optional(),password:passSchema})
    .refine(value=>Boolean(value.identifier||value.email))
    .safeParse(req.body);
  if(!input.success) return res.status(400).json({error:{code:'INVALID_INPUT',message:'Enter your email or phone number and password.'}});
  const identifier=parseLoginIdentifier(input.data.identifier??input.data.email!);
  if(!identifier)return res.status(400).json({error:{code:'INVALID_INPUT',message:'Enter a valid email address or phone number.'}});
  try {
    const user = await findLoginUser(identifier);
    if(!user || !await verifyPassword(input.data.password,user.passwordHash)) return res.status(401).json({error:{code:'INVALID_CREDENTIALS',message:'Email or phone number and password are incorrect.'}});
    const requestedRole=input.data.role==='ADMIN'?user.roles.find(isAdminRole)??null:input.data.role??Role.CUSTOMER;
    if(!requestedRole)return res.status(403).json({error:{code:'ROLE_ACCESS_DENIED',message:'This account does not have access to the selected role.'}});
    if(!canSelectRole(user.roles,requestedRole))return res.status(403).json({error:{code:'ROLE_ACCESS_DENIED',message:'This account does not have access to the selected role.'}});
    const demoAccess=canAccessDemoFeatures(user.email,user.isDemo,process.env.NODE_ENV);
    const seededDemoAccount=user.email?.toLowerCase()==='smile@gmail.com'||user.email?.endsWith('.demo@makanza.example');
    if(user.isDemo&&seededDemoAccount&&!demoAccess)return res.status(401).json({error:{code:'INVALID_CREDENTIALS',message:'Email or phone number and password are incorrect.'}});
    const token = randomBytes(32).toString('base64url'); const expiresAt = new Date(Date.now()+30*24*60*60_000);
    await prisma.session.create({data:{userId:user.id,tokenHash:tokenHash(token),expiresAt}});
    return res.json({data:{token,expiresAt,user:{id:user.id,publicId:user.publicId,name:user.name,email:user.email,phone:user.phone,roles:user.roles,isDemo:demoAccess}}});
  } catch(error) { return next(error); }
});

const loginOtpAcknowledgement = {
  message: 'If an account matches those details, a sign-in code has been sent by your selected method and to its email address.',
};

app.post('/api/v1/auth/login/otp/request',async(req,res,next)=>{
  const input=z.object({identifier:loginIdentifierInput,channel:z.enum(['sms','whatsapp']).default('whatsapp')}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_INPUT',message:'Enter your email address or phone number.'}});
  const identifier=parseLoginIdentifier(input.data.identifier);
  if(!identifier)return res.status(400).json({error:{code:'INVALID_INPUT',message:'Enter a valid email address or phone number.'}});
  try{
    await prisma.pendingPhoneLogin.deleteMany({where:{expiresAt:{lt:new Date()}}});
    const user=await findLoginUser(identifier);
    if(!user||!user.phone)return res.status(202).json({data:loginOtpAcknowledgement});
    const demoAccess=canAccessDemoFeatures(user.email,user.isDemo,process.env.NODE_ENV);
    const seededDemoAccount=user.email?.toLowerCase()==='smile@gmail.com'||user.email?.endsWith('.demo@makanza.example');
    if(user.isDemo&&seededDemoAccount&&!demoAccess)return res.status(202).json({data:loginOtpAcknowledgement});
    const phone=phoneNumber(user.phone);
    if(!phone)return res.status(202).json({data:loginOtpAcknowledgement});
    const now=new Date();
    const existing=await prisma.pendingPhoneLogin.findUnique({where:{userId:user.id}});
    if(existing&&existing.attempts<5&&existing.expiresAt>now&&now.getTime()-existing.lastSentAt.getTime()<60_000){
      return res.status(202).json({data:loginOtpAcknowledgement});
    }
    const sent=await sendPhoneVerification(phone,input.data.channel,fetch,user.email ?? undefined);
    await prisma.pendingPhoneLogin.upsert({
      where:{userId:user.id},
      update:{phone,providerPinId:sent.pinId,attempts:0,expiresAt:new Date(now.getTime()+PHONE_VERIFICATION_EXPIRY_MINUTES*60_000),lastSentAt:now},
      create:{userId:user.id,phone,providerPinId:sent.pinId,expiresAt:new Date(now.getTime()+PHONE_VERIFICATION_EXPIRY_MINUTES*60_000),lastSentAt:now},
    });
    return res.status(202).json({data:loginOtpAcknowledgement});
  }catch(error){
    if(error instanceof PhoneVerificationError)return res.status(error.status).json({error:{code:'OTP_SIGN_IN_UNAVAILABLE',message:error.message}});
    return next(error);
  }
});

app.post('/api/v1/auth/login/otp/verify',async(req,res,next)=>{
  const input=z.object({identifier:loginIdentifierInput,code:z.string().regex(/^\d{4}$/)}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_VERIFICATION',message:'Enter your account email or phone number and the verification code.'}});
  const identifier=parseLoginIdentifier(input.data.identifier);
  if(!identifier)return res.status(400).json({error:{code:'INVALID_INPUT',message:'Enter a valid email address or phone number.'}});
  try{
    const user=await findLoginUser(identifier);
    if(!user||!user.phone)return res.status(401).json({error:{code:'INVALID_LOGIN_CODE',message:'That code is incorrect or expired. Request a new code or use password sign-in.'}});
    const demoAccess=canAccessDemoFeatures(user.email,user.isDemo,process.env.NODE_ENV);
    const seededDemoAccount=user.email?.toLowerCase()==='smile@gmail.com'||user.email?.endsWith('.demo@makanza.example');
    if(user.isDemo&&seededDemoAccount&&!demoAccess)return res.status(401).json({error:{code:'INVALID_LOGIN_CODE',message:'That code is incorrect or expired. Request a new code or use password sign-in.'}});
    const phone=phoneNumber(user.phone);
    const challenge=await prisma.pendingPhoneLogin.findUnique({where:{userId:user.id}});
    const now=new Date();
    if(!phone||!challenge||challenge.phone!==phone||challenge.expiresAt<=now){
      if(challenge&&challenge.expiresAt<=now)await prisma.pendingPhoneLogin.deleteMany({where:{id:challenge.id}});
      return res.status(401).json({error:{code:'INVALID_LOGIN_CODE',message:'That code is incorrect or expired. Request a new code or use password sign-in.'}});
    }
    if(challenge.attempts>=5)return res.status(429).json({error:{code:'LOGIN_CODE_ATTEMPTS_EXCEEDED',message:'Too many incorrect codes. Request a new sign-in code.'}});
    const attempt=await prisma.pendingPhoneLogin.updateMany({
      where:{id:challenge.id,providerPinId:challenge.providerPinId,attempts:{lt:5},expiresAt:{gt:now}},
      data:{attempts:{increment:1}},
    });
    if(!attempt.count)return res.status(429).json({error:{code:'LOGIN_CODE_ATTEMPTS_EXCEEDED',message:'Too many incorrect codes. Request a new sign-in code.'}});
    if(!await checkPhoneVerification(challenge.providerPinId,phone,input.data.code)){
      return res.status(401).json({error:{code:'INVALID_LOGIN_CODE',message:'That code is incorrect or expired. Request a new code or use password sign-in.'}});
    }
    const result=await prisma.$transaction(async tx=>{
      const consumed=await tx.pendingPhoneLogin.deleteMany({where:{id:challenge.id,userId:user.id,phone,providerPinId:challenge.providerPinId,expiresAt:{gt:new Date()}}});
      if(!consumed.count)throw new Error('LOGIN_CHALLENGE_USED');
      const current=await tx.user.findUnique({where:{id:user.id}});
      if(!current||current.phone!==phone)throw new Error('LOGIN_CHALLENGE_STALE');
      const token=randomBytes(32).toString('base64url');
      const expiresAt=new Date(Date.now()+30*24*60*60_000);
      await tx.session.create({data:{userId:current.id,tokenHash:tokenHash(token),expiresAt}});
      if(!current.phoneVerifiedAt)await tx.user.update({where:{id:current.id},data:{phoneVerifiedAt:new Date()}});
      return{token,expiresAt,user:{id:current.id,name:current.name,email:current.email,phone:current.phone,roles:current.roles,isDemo:demoAccess}};
    });
    return res.json({data:result});
  }catch(error){
    if(error instanceof Error&&(error.message==='LOGIN_CHALLENGE_USED'||error.message==='LOGIN_CHALLENGE_STALE')){
      return res.status(401).json({error:{code:'INVALID_LOGIN_CODE',message:'That code is incorrect or expired. Request a new code or use password sign-in.'}});
    }
    if(error instanceof PhoneVerificationError)return res.status(error.status).json({error:{code:'OTP_SIGN_IN_UNAVAILABLE',message:error.message}});
    return next(error);
  }
});
app.get('/api/v1/auth/me',requireUser,(req:AuthRequest,res) => res.json({data:{userId:req.auth!.userId,roles:req.auth!.roles,isDemo:req.auth!.demoAccess}}));
app.get('/api/v1/auth/profile',requireUser,async(req:AuthRequest,res,next)=>{
  try{
    const user=await prisma.user.findUnique({where:{id:req.auth!.userId},select:{id:true,publicId:true,name:true,email:true,phone:true}});
    if(!user)return res.status(404).json({error:{code:'ACCOUNT_NOT_FOUND',message:'Account not found.'}});
    return res.json({data:user});
  }catch(error){return next(error);}
});
app.patch('/api/v1/auth/profile',requireUser,async(req:AuthRequest,res,next)=>{
  const input=z.object({name:z.string().trim().min(2).max(100),phone:z.string().trim().min(7).max(24).nullable()}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_PROFILE',message:'Enter a name and a valid phone number, or leave phone blank.'}});
  try{
    const current=await prisma.user.findUnique({where:{id:req.auth!.userId},select:{phone:true}});
    if(!current)return res.status(404).json({error:{code:'ACCOUNT_NOT_FOUND',message:'Account not found.'}});
    if(input.data.phone!==current.phone)return res.status(409).json({error:{code:'PHONE_VERIFICATION_REQUIRED',message:'Phone number changes must be verified before they can be saved.'}});
    const user=await prisma.user.update({where:{id:req.auth!.userId},data:{name:input.data.name,phone:input.data.phone},select:{id:true,publicId:true,name:true,email:true,phone:true}});
    return res.json({data:user});
  }catch(error){
    if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002')return res.status(409).json({error:{code:'PHONE_IN_USE',message:'That phone number is already linked to another account.'}});
    return next(error);
  }
});
app.delete('/api/v1/auth/account',requireUser,async(req:AuthRequest,res,next)=>{
  const input=z.object({password:z.string().min(1).max(128)}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'PASSWORD_REQUIRED',message:'Enter your current password to delete your account.'}});
  try{
    const user=await prisma.user.findUnique({where:{id:req.auth!.userId},select:{id:true,passwordHash:true,roles:true}});
    if(!user)return res.status(404).json({error:{code:'ACCOUNT_NOT_FOUND',message:'Account not found.'}});
    if(!await verifyPassword(input.data.password,user.passwordHash))return res.status(400).json({error:{code:'CURRENT_PASSWORD_INCORRECT',message:'Your password is incorrect.'}});
    const [activeVendorOrders,activeRiderDeliveries,pendingWithdrawals]=await Promise.all([
      prisma.order.count({where:{vendor:{is:{ownerId:user.id}},status:{in:[OrderStatus.CONFIRMED,OrderStatus.ACCEPTED_BY_VENDOR,OrderStatus.PREPARING,OrderStatus.READY_FOR_PICKUP,OrderStatus.RIDER_ASSIGNED,OrderStatus.PICKED_UP]}}}),
      prisma.delivery.count({where:{assignedRider:{is:{userId:user.id}},status:{in:[DeliveryStatus.ASSIGNED,DeliveryStatus.PICKED_UP]}}}),
      prisma.walletTransaction.count({where:{userId:user.id,type:'WITHDRAWAL',status:'PENDING'}}),
    ]);
    const blocked=accountDeletionPrecheckError({isAdmin:user.roles.some(isAdminRole),activeVendorOrders,activeRiderDeliveries,pendingWithdrawals});
    if(blocked)return res.status(blocked.status).json({error:{code:blocked.code,message:blocked.message}});
    const replacementPassword=await makePasswordHash(randomBytes(32).toString('hex'));
    const now=new Date();
    await prisma.$transaction(async tx=>{
      await tx.address.updateMany({where:{userId:user.id},data:{label:'Removed',line1:'Removed',city:'Removed',latitude:null,longitude:null,geocodedAt:null}});
      await tx.pushDevice.deleteMany({where:{userId:user.id}});
      const vendors=await tx.vendor.findMany({where:{ownerId:user.id},select:{id:true}});
      if(vendors.length){
        const vendorIds=vendors.map(vendor=>vendor.id);
        await tx.product.updateMany({where:{vendorId:{in:vendorIds}},data:{available:false}});
        await tx.vendor.updateMany({where:{id:{in:vendorIds}},data:{name:'Closed store',description:'',address:'Removed',contactPhone:null,logoUrl:null,coverImageUrl:null,cacNumber:null,cacDocumentUrl:null,latitude:null,longitude:null,geocodedAt:null,isOpen:false,status:VendorStatus.SUSPENDED}});
      }
      const rider=await tx.riderProfile.findUnique({where:{userId:user.id},select:{id:true}});
      if(rider){
        await tx.riderLocation.deleteMany({where:{riderId:rider.id}});
        await tx.riderOffer.updateMany({where:{riderId:rider.id,status:RiderOfferStatus.PENDING},data:{status:RiderOfferStatus.EXPIRED}});
        await tx.riderProfile.update({where:{id:rider.id},data:{status:VendorStatus.SUSPENDED,available:false,dateOfBirth:null,ninCiphertext:null,ninDocumentPublicId:null,ninDocumentVersion:null,profileImageUrl:null,plateNumber:null,residentialAddress:null,guarantorName:null,guarantorNinCiphertext:null,guarantorAddress:null,serviceArea:''}});
      }
      await tx.wallet.updateMany({where:{userId:user.id},data:{status:'CLOSED',payoutAccountLast4:null,payoutAccountName:null,payoutBankName:null,payoutBankCode:null,payoutRecipientCode:null,payoutStatus:'NOT_SET'}});
      await tx.user.update({where:{id:user.id},data:{name:'Deleted account',email:null,phone:null,phoneVerifiedAt:null,passwordHash:replacementPassword,roles:[]}});
      await tx.session.updateMany({where:{userId:user.id,revokedAt:null},data:{revokedAt:now}});
    });
    return res.status(204).end();
  }catch(error){return next(error);}
});
app.post('/api/v1/auth/logout',requireUser,async (req:AuthRequest,res,next) => {
  const token = req.header('authorization')!.slice(7);
  try { await prisma.session.updateMany({where:{tokenHash:tokenHash(token),revokedAt:null},data:{revokedAt:new Date()}}); return res.status(204).end(); }
  catch(error) { return next(error); }
});
app.post('/api/v1/auth/password',requireUser,async(req:AuthRequest,res,next)=>{
  const input=z.object({currentPassword:z.string().min(1).max(128),newPassword:passSchema}).safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_PASSWORD',message:'Choose a new password with at least 10 characters.'}});
  try{
    const user=await prisma.user.findUnique({where:{id:req.auth!.userId},select:{id:true,passwordHash:true}});if(!user||!await verifyPassword(input.data.currentPassword,user.passwordHash))return res.status(400).json({error:{code:'CURRENT_PASSWORD_INCORRECT',message:'Your current password is incorrect.'}});
    const authToken=req.header('authorization')!.slice(7);const currentHash=tokenHash(authToken);const passwordHash=await makePasswordHash(input.data.newPassword);const now=new Date();
    await prisma.$transaction([prisma.user.update({where:{id:user.id},data:{passwordHash}}),prisma.session.updateMany({where:{userId:user.id,revokedAt:null,tokenHash:{not:currentHash}},data:{revokedAt:now}})]);
    return res.json({data:{changed:true}});
  }catch(error){return next(error);}
});

app.post('/api/v1/vendor/media/sign',requireUser,requireRoleContext(Role.VENDOR,true),(req:AuthRequest,res)=>{
  try{return res.json({data:createVendorImageUploadSignature(req.auth!.userId)});}
  catch(error){if(error instanceof MediaProviderError)return res.status(error.status).json({error:{code:'MEDIA_UPLOAD_UNAVAILABLE',message:error.message}});return res.status(500).json({error:{code:'MEDIA_UPLOAD_UNAVAILABLE',message:'Could not prepare the image upload.'}});}
});
app.post('/api/v1/pickups/media/sign',requireUser,requireRole(Role.CUSTOMER),(req:AuthRequest,res)=>{try{return res.json({data:createCustomerPickupImageUploadSignature(req.auth!.userId)});}catch(error){if(error instanceof MediaProviderError)return res.status(error.status).json({error:{code:'MEDIA_UPLOAD_UNAVAILABLE',message:error.message}});return res.status(500).json({error:{code:'MEDIA_UPLOAD_UNAVAILABLE',message:'Could not prepare the pickup image upload.'}});}});
app.post('/api/v1/rider/media/sign-nin',requireUser,requireRoleContext(Role.RIDER,true),(req:AuthRequest,res)=>{
  try{return res.json({data:createRiderNinUploadSignature(req.auth!.userId)});}
  catch(error){if(error instanceof MediaProviderError)return res.status(error.status).json({error:{code:'PRIVATE_DOCUMENT_UPLOAD_UNAVAILABLE',message:error.message}});return res.status(500).json({error:{code:'PRIVATE_DOCUMENT_UPLOAD_UNAVAILABLE',message:'Could not prepare a secure identity document upload.'}});}
});
app.post('/api/v1/rider/media/sign-profile-image',requireUser,requireRoleContext(Role.RIDER,true),(req:AuthRequest,res)=>{
  try{return res.json({data:createRiderProfileImageUploadSignature(req.auth!.userId)});}
  catch(error){if(error instanceof MediaProviderError)return res.status(error.status).json({error:{code:'MEDIA_UPLOAD_UNAVAILABLE',message:error.message}});return res.status(500).json({error:{code:'MEDIA_UPLOAD_UNAVAILABLE',message:'Could not prepare the rider profile image upload.'}});}
});
app.get('/api/v1/rider/payout-banks',requireUser,requireRoleContext(Role.RIDER,true),async(_req,res,next)=>{try{return res.json({data:await listPaystackBanks(paystackSecret())});}catch(error){if(error instanceof PaystackError)return res.status(503).json({error:{code:'BANK_LIST_UNAVAILABLE',message:'Commercial bank list is unavailable. Try again later.'}});return next(error);}});
app.put('/api/v1/rider/wallet/payout-account',requireUser,requireRole(Role.RIDER),async(req:AuthRequest,res,next)=>{
  const input=z.object({accountNumber:z.string().trim().regex(/^\d{10}$/),bankCode:z.string().trim().min(2).max(12)}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_PAYOUT_ACCOUNT',message:'Enter a valid 10 digit NUBAN account number and choose a bank.'}});
  try{
    const profile=await prisma.riderProfile.findUnique({where:{userId:req.auth!.userId},select:{id:true}});
    if(!profile)return res.status(403).json({error:{code:'RIDER_PROFILE_REQUIRED',message:'Submit a rider application before setting up payouts.'}});
    const banks=await listPaystackBanks(paystackSecret());const bank=banks.find(row=>row.code===input.data.bankCode);
    if(!bank)return res.status(400).json({error:{code:'BANK_NOT_AVAILABLE',message:'Choose a supported Nigerian commercial bank.'}});
    const resolved=await resolvePaystackBankAccount(input.data.accountNumber,input.data.bankCode,paystackSecret());
    const recipient=await createPaystackTransferRecipient({name:resolved.accountName,accountNumber:resolved.accountNumber,bankCode:input.data.bankCode},paystackSecret());
    const wallet=await ensureWallet(req.auth!.userId,Role.RIDER);
    const updated=await prisma.wallet.update({where:{id:wallet.id},data:{payoutAccountLast4:resolved.accountNumber.slice(-4),payoutAccountName:resolved.accountName,payoutBankName:bank.name,payoutBankCode:input.data.bankCode,payoutRecipientCode:recipient.recipientCode,payoutStatus:'VERIFIED'}});
    return res.json({data:{accountLast4:updated.payoutAccountLast4,accountName:updated.payoutAccountName,bankName:updated.payoutBankName,bankCode:updated.payoutBankCode,status:updated.payoutStatus}});
  }catch(error){if(error instanceof PaystackError)return res.status(503).json({error:{code:'PAYSTACK_UNAVAILABLE',message:error.message}});return next(error);}
});

const vendorBusinessCategory=z.enum(['RESTAURANT','SUPERMARKET','GROCERY_STORE','BAKERY','PHARMACY']);
const onboardingInput = z.object({name:z.string().trim().min(2).max(120),businessCategory:vendorBusinessCategory,ownerName:z.string().trim().min(2).max(100).optional(),contactPhone:z.string().trim().min(7).max(24).optional(),description:z.string().trim().max(1000).default(''),address:z.string().trim().min(5).max(250),operatingHours:vendorOperatingHoursInput,logoUrl:z.string().url().max(2048).nullable().optional(),coverImageUrl:z.string().url().max(2048).nullable().optional(),cacNumber:z.string().trim().max(50).nullable().optional(),cacDocumentUrl:z.string().url().max(2048).nullable().optional(),termsAccepted:z.literal(true)}).and(coordinatePair);
app.post('/api/v1/vendors/onboarding',requireUser,requireRoleContext(Role.VENDOR,true),async (req:AuthRequest,res,next) => {
  const input=onboardingInput.safeParse(req.body);
  if(!input.success) return res.status(400).json({error:{code:'INVALID_APPLICATION',message:'Complete the business details and accept the platform terms.'}});
  try {
    const existing=await prisma.vendor.findFirst({where:{ownerId:req.auth!.userId,fulfillmentMode:'STANDARD'}});
    if(existing) return res.status(409).json({error:{code:'APPLICATION_EXISTS',message:'A vendor application already exists for this account.',status:existing.status}});
    const slugBase=input.data.name.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,45)||'kitchen';
    const slug=`${slugBase}-${randomBytes(4).toString('hex')}`;
    let point = input.data.latitude!==undefined ? {latitude:input.data.latitude,longitude:input.data.longitude!} : null;
    let geocodedAt:Date|null=null;
    if(!point&&mappingConfigured('geocoding')){try{point=await geocode(`${input.data.address}, Nigeria`);geocodedAt=new Date();}catch(error){console.warn(JSON.stringify({event:'vendor_geocoding_failed',error:error instanceof Error?error.message:'unknown'}));}}
    const vendor=await prisma.$transaction(async tx=>{
      const user=await tx.user.findUniqueOrThrow({where:{id:req.auth!.userId}});
      await tx.user.update({where:{id:user.id},data:{roles:user.roles.includes(Role.VENDOR)?user.roles:[...user.roles,Role.VENDOR]}});
      return tx.vendor.create({data:{ownerId:user.id,ownerName:input.data.ownerName??user.name,name:input.data.name,businessCategory:input.data.businessCategory,description:input.data.description,address:input.data.address,contactPhone:input.data.contactPhone,logoUrl:input.data.logoUrl,coverImageUrl:input.data.coverImageUrl,cacNumber:input.data.cacNumber,cacDocumentUrl:input.data.cacDocumentUrl,latitude:point?.latitude,longitude:point?.longitude,geocodedAt,slug,status:VendorStatus.PENDING_REVIEW,isOpen:false,isDemo:user.isDemo,termsAcceptedAt:new Date(),operatingHours:{create:input.data.operatingHours}}});
    });
    return res.status(201).json({data:{id:vendor.id,name:vendor.name,status:vendor.status}});
  } catch(error) {
    if(error instanceof Prisma.PrismaClientKnownRequestError && error.code==='P2002') return res.status(409).json({error:{code:'APPLICATION_EXISTS',message:'A vendor application already exists for this account.'}});
    return next(error);
  }
});

app.get('/api/v1/vendor/profile',requireUser,requireRole(Role.VENDOR),async (req:AuthRequest,res,next)=>{
  try { const data=await prisma.vendor.findFirst({where:{ownerId:req.auth!.userId,fulfillmentMode:'STANDARD'},include:{operatingHours:{orderBy:{dayOfWeek:'asc'}}}}); if(!data)return res.status(404).json({error:{code:'VENDOR_PROFILE_NOT_FOUND',message:'No vendor application is linked to this account.'}});return res.json({data}); }
  catch(error){return next(error);}
});
const vendorProfileInput=z.object({name:z.string().trim().min(2).max(120),businessCategory:vendorBusinessCategory,ownerName:z.string().trim().min(2).max(100),contactPhone:z.string().trim().min(7).max(24),description:z.string().trim().max(1000),address:z.string().trim().min(5).max(250),operatingHours:vendorOperatingHoursInput,logoUrl:z.string().url().max(2048).nullable(),coverImageUrl:z.string().url().max(2048).nullable(),cacNumber:z.string().trim().max(50).nullable(),cacDocumentUrl:z.string().url().max(2048).nullable()}).and(coordinatePair);
app.put('/api/v1/vendor/profile',requireUser,requireRole(Role.VENDOR),async(req:AuthRequest,res,next)=>{
  const input=vendorProfileInput.safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_VENDOR_PROFILE',message:'Check the owner, store, address, and document details.'}});
  try{
    const vendor=await prisma.vendor.findFirst({where:{ownerId:req.auth!.userId,fulfillmentMode:'STANDARD'},select:{id:true,status:true}});if(!vendor)return res.status(404).json({error:{code:'VENDOR_PROFILE_NOT_FOUND',message:'Submit your store application first.'}});
    let point=input.data.latitude!==undefined?{latitude:input.data.latitude,longitude:input.data.longitude!}:null;let geocodedAt:Date|null=null;
    if(!point&&mappingConfigured('geocoding')){try{point=await geocode(`${input.data.address}, Nigeria`);geocodedAt=new Date();}catch(error){console.warn(JSON.stringify({event:'vendor_geocoding_failed',error:error instanceof Error?error.message:'unknown'}));}}
    const updated=await prisma.$transaction(async tx=>{
      await tx.vendor.update({where:{id:vendor.id},data:{name:input.data.name,businessCategory:input.data.businessCategory,ownerName:input.data.ownerName,description:input.data.description,address:input.data.address,contactPhone:input.data.contactPhone,logoUrl:input.data.logoUrl,coverImageUrl:input.data.coverImageUrl,cacNumber:input.data.cacNumber,cacDocumentUrl:input.data.cacDocumentUrl,latitude:point?.latitude,longitude:point?.longitude,geocodedAt,status:vendor.status===VendorStatus.DRAFT?VendorStatus.PENDING_REVIEW:vendor.status,termsAcceptedAt:new Date()}});
      await Promise.all(input.data.operatingHours.map(hour=>tx.vendorOperatingHour.upsert({where:{vendorId_dayOfWeek:{vendorId:vendor.id,dayOfWeek:hour.dayOfWeek}},create:{vendorId:vendor.id,...hour},update:{isClosed:hour.isClosed,openingTime:hour.openingTime,closingTime:hour.closingTime}})));
      return tx.vendor.findUniqueOrThrow({where:{id:vendor.id},include:{operatingHours:{orderBy:{dayOfWeek:'asc'}}}});
    });
    return res.json({data:{...updated,ownerName:input.data.ownerName}});
  }catch(error){return next(error);}
});

app.get('/api/v1/vendor/products',requireUser,requireRole(Role.VENDOR),async (req:AuthRequest,res,next)=>{
  try { const vendor=await prisma.vendor.findFirst({where:{ownerId:req.auth!.userId,fulfillmentMode:'STANDARD',status:{in:[VendorStatus.DRAFT,VendorStatus.PENDING_REVIEW,VendorStatus.APPROVED]}}});if(!vendor)return res.status(403).json({error:{code:'VENDOR_NOT_APPROVED',message:'Submit store details first to prepare your menu.'}});const data=await prisma.product.findMany({where:{vendorId:vendor.id},orderBy:{createdAt:'desc'},take:100,include:{addons:{orderBy:{createdAt:'asc'}}}});return res.json({data}); }
  catch(error){return next(error);}
});
const productInput=z.object({name:z.string().trim().min(2).max(120),description:z.string().trim().max(1500).default(''),category:z.string().trim().min(2).max(60),priceMinor:z.number().int().positive().max(2_000_000_000),imageUrl:z.string().url().max(2048).nullable().optional(),stock:z.number().int().nonnegative().max(100000).nullable().optional()});
app.post('/api/v1/vendor/products',requireUser,requireRole(Role.VENDOR),async (req:AuthRequest,res,next)=>{
  const input=productInput.safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_PRODUCT',message:'Check the product name, category, price, and stock.'}});
  try {const vendor=await prisma.vendor.findFirst({where:{ownerId:req.auth!.userId,fulfillmentMode:'STANDARD',status:{in:[VendorStatus.DRAFT,VendorStatus.PENDING_REVIEW,VendorStatus.APPROVED]}}});if(!vendor)return res.status(403).json({error:{code:'VENDOR_NOT_APPROVED',message:'Submit store details first to prepare your menu.'}});const data=await prisma.product.create({data:{...input.data,vendorId:vendor.id,isDemo:vendor.isDemo}});return res.status(201).json({data});}
  catch(error){return next(error);}
});
app.patch('/api/v1/vendor/products/:productId',requireUser,requireRole(Role.VENDOR),async (req:AuthRequest,res,next)=>{
  const input=productInput.partial().extend({available:z.boolean().optional()}).safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_PRODUCT',message:'Product changes are invalid.'}});
  try {const productId=routeParam(req,'productId');const vendor=await prisma.vendor.findFirst({where:{ownerId:req.auth!.userId,fulfillmentMode:'STANDARD',status:{in:[VendorStatus.DRAFT,VendorStatus.PENDING_REVIEW,VendorStatus.APPROVED]}},select:{id:true}});if(!vendor)return res.status(403).json({error:{code:'VENDOR_NOT_APPROVED',message:'An approved vendor account is required.'}});const changed=await prisma.product.updateMany({where:{id:productId,vendorId:vendor.id},data:input.data});if(!changed.count)return res.status(404).json({error:{code:'PRODUCT_NOT_FOUND',message:'Product not found for this kitchen.'}});const data=await prisma.product.findUnique({where:{id:productId}});return res.json({data});}
  catch(error){return next(error);}
});
app.delete('/api/v1/vendor/products/:productId',requireUser,requireRole(Role.VENDOR),async (req:AuthRequest,res,next)=>{
  try {const productId=routeParam(req,'productId');const vendor=await prisma.vendor.findFirst({where:{ownerId:req.auth!.userId,fulfillmentMode:'STANDARD',status:{in:[VendorStatus.DRAFT,VendorStatus.PENDING_REVIEW,VendorStatus.APPROVED]}},select:{id:true}});if(!vendor)return res.status(403).json({error:{code:'VENDOR_NOT_APPROVED',message:'An approved vendor account is required.'}});const changed=await prisma.product.updateMany({where:{id:productId,vendorId:vendor.id},data:{available:false}});if(!changed.count)return res.status(404).json({error:{code:'PRODUCT_NOT_FOUND',message:'Product not found for this kitchen.'}});return res.status(204).end();}
  catch(error){return next(error);}
});
const addonInput=z.object({name:z.string().trim().min(2).max(80),priceMinor:z.number().int().positive().max(2_000_000_000)});
app.post('/api/v1/vendor/products/:productId/addons',requireUser,requireRole(Role.VENDOR),async(req:AuthRequest,res,next)=>{
  const input=addonInput.safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_ADDON',message:'Enter an add-on name and a positive price.'}});
  try{const vendor=await prisma.vendor.findFirst({where:{ownerId:req.auth!.userId,fulfillmentMode:'STANDARD',status:{in:[VendorStatus.DRAFT,VendorStatus.PENDING_REVIEW,VendorStatus.APPROVED]}},select:{id:true}});if(!vendor)return res.status(403).json({error:{code:'VENDOR_NOT_APPROVED',message:'An approved vendor account is required.'}});const product=await prisma.product.findFirst({where:{id:routeParam(req,'productId'),vendorId:vendor.id},select:{id:true}});if(!product)return res.status(404).json({error:{code:'PRODUCT_NOT_FOUND',message:'Product not found for this store.'}});const count=await prisma.productAddon.count({where:{productId:product.id,available:true}});if(count>=20)return res.status(409).json({error:{code:'ADDON_LIMIT',message:'A product can have up to 20 active extras.'}});const data=await prisma.productAddon.create({data:{...input.data,productId:product.id}});return res.status(201).json({data});}catch(error){return next(error);}
});
app.patch('/api/v1/vendor/products/:productId/addons/:addonId',requireUser,requireRole(Role.VENDOR),async(req:AuthRequest,res,next)=>{
  const input=addonInput.partial().extend({available:z.boolean().optional()}).safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_ADDON',message:'Check the add-on name, price, and availability.'}});
  try{const addonId=routeParam(req,'addonId');const vendor=await prisma.vendor.findFirst({where:{ownerId:req.auth!.userId,fulfillmentMode:'STANDARD',status:{in:[VendorStatus.DRAFT,VendorStatus.PENDING_REVIEW,VendorStatus.APPROVED]}},select:{id:true}});if(!vendor)return res.status(403).json({error:{code:'VENDOR_NOT_APPROVED',message:'An approved vendor account is required.'}});const changed=await prisma.productAddon.updateMany({where:{id:addonId,productId:routeParam(req,'productId'),product:{is:{vendorId:vendor.id}}},data:input.data});if(!changed.count)return res.status(404).json({error:{code:'ADDON_NOT_FOUND',message:'Extra not found for this product.'}});return res.json({data:await prisma.productAddon.findUnique({where:{id:addonId}})});}catch(error){return next(error);}
});
app.delete('/api/v1/vendor/products/:productId/addons/:addonId',requireUser,requireRole(Role.VENDOR),async(req:AuthRequest,res,next)=>{
  try{const vendor=await prisma.vendor.findFirst({where:{ownerId:req.auth!.userId,fulfillmentMode:'STANDARD',status:{in:[VendorStatus.DRAFT,VendorStatus.PENDING_REVIEW,VendorStatus.APPROVED]}},select:{id:true}});if(!vendor)return res.status(403).json({error:{code:'VENDOR_NOT_APPROVED',message:'An approved vendor account is required.'}});const changed=await prisma.productAddon.updateMany({where:{id:routeParam(req,'addonId'),productId:routeParam(req,'productId'),product:{is:{vendorId:vendor.id}}},data:{available:false}});if(!changed.count)return res.status(404).json({error:{code:'ADDON_NOT_FOUND',message:'Extra not found for this product.'}});return res.status(204).end();}catch(error){return next(error);}
});

app.post('/api/v1/rider/onboarding',requireUser,requireRoleContext(Role.RIDER,true),async (req:AuthRequest,res,next)=>{
  const input=riderApplicationInput.safeParse(req.body);
  if(!input.success){
    const invalidProfileImage=input.error.issues.some(issue=>issue.path[0]==='profileImagePublicId'||issue.path[0]==='profileImageUrl');
    if(invalidProfileImage)return res.status(400).json({error:{code:'INVALID_PROFILE_IMAGE',message:'Choose and upload a valid profile photo before submitting your rider application.'}});
    return res.status(400).json({error:{code:'INVALID_APPLICATION',message:'Complete the identity, vehicle, guarantor, bank, service area, and terms fields.'}});
  }
  try {
    if(!input.data.ninDocumentPublicId.startsWith(`smile/riders/${req.auth!.userId}/identity/`))return res.status(400).json({error:{code:'INVALID_NIN_DOCUMENT',message:'Upload your own NIN document before submitting.'}});
    const cloudName=process.env.CLOUDINARY_CLOUD_NAME?.trim();let imageUrl:URL|undefined;try{imageUrl=new URL(input.data.profileImageUrl);}catch{}
    if(!input.data.profileImagePublicId.startsWith(`smile/riders/${req.auth!.userId}/profile/`)||!cloudName||imageUrl?.hostname!=='res.cloudinary.com'||!imageUrl.pathname.startsWith(`/${cloudName}/image/upload/`)||!imageUrl.pathname.includes(input.data.profileImagePublicId))return res.status(400).json({error:{code:'INVALID_PROFILE_IMAGE',message:'Upload your own profile image before submitting.'}});
    const dob=new Date(`${input.data.dateOfBirth}T00:00:00.000Z`);if(dob>=new Date())return res.status(400).json({error:{code:'INVALID_DATE_OF_BIRTH',message:'Enter a valid date of birth.'}});
    const existing=await prisma.riderProfile.findUnique({where:{userId:req.auth!.userId}});
    if(existing)return res.status(409).json({error:{code:'APPLICATION_EXISTS',message:'A rider application already exists for this account.',status:existing.status}});
    let payoutSetup:{payoutAccountLast4:string;payoutAccountName:string;payoutBankName:string;payoutBankCode:string;payoutRecipientCode:string;payoutStatus:'VERIFIED'}|null=null;
    if(/^\d{10}$/.test(input.data.accountNumber)&&input.data.bankCode.length>=2){
      try{
        const banks=await listPaystackBanks(paystackSecret());const bank=banks.find(row=>row.code===input.data.bankCode);
        if(bank){
          const resolved=await resolvePaystackBankAccount(input.data.accountNumber,input.data.bankCode,paystackSecret());
          const recipient=await createPaystackTransferRecipient({name:resolved.accountName,accountNumber:resolved.accountNumber,bankCode:input.data.bankCode},paystackSecret());
          payoutSetup={payoutAccountLast4:resolved.accountNumber.slice(-4),payoutAccountName:resolved.accountName,payoutBankName:bank.name,payoutBankCode:input.data.bankCode,payoutRecipientCode:recipient.recipientCode,payoutStatus:'VERIFIED'};
        }else console.warn(JSON.stringify({event:'rider_payout_setup_deferred',userId:req.auth!.userId,reason:'bank_not_available'}));
      }catch(error){
        if(error instanceof PaystackError||error instanceof TypeError)console.warn(JSON.stringify({event:'rider_payout_setup_deferred',userId:req.auth!.userId,reason:error instanceof PaystackAccountResolutionError?'account_not_verified':'provider_unavailable'}));
        else throw error;
      }
    }
    const ninCiphertext=encryptRiderNin(input.data.nin);const guarantorNinCiphertext=encryptRiderNin(input.data.guarantorNin);
    const application=await prisma.$transaction(async tx=>{
      const user=await tx.user.findUniqueOrThrow({where:{id:req.auth!.userId}});
      if(!user.roles.includes(Role.RIDER))await tx.user.update({where:{id:user.id},data:{roles:[...user.roles,Role.RIDER]}});
      const profile=await tx.riderProfile.create({data:{userId:user.id,vehicleType:input.data.vehicleType,serviceArea:input.data.serviceArea,dateOfBirth:dob,ninCiphertext,ninDocumentPublicId:input.data.ninDocumentPublicId,ninDocumentVersion:input.data.ninDocumentVersion,profileImageUrl:input.data.profileImageUrl,plateNumber:input.data.plateNumber.trim()||null,residentialAddress:input.data.residentialAddress,guarantorName:input.data.guarantorName,guarantorNinCiphertext,guarantorAddress:input.data.guarantorAddress,status:VendorStatus.PENDING_REVIEW,available:false}});
      const wallet=await tx.wallet.upsert({where:{userId_role:{userId:user.id,role:Role.RIDER}},update:payoutSetup??{},create:{userId:user.id,role:Role.RIDER,...(payoutSetup??{})}});
      return {profile,payoutAccountStatus:wallet.payoutStatus};
    });
    return res.status(201).json({data:{id:application.profile.id,status:application.profile.status,available:application.profile.available,payoutAccountStatus:application.payoutAccountStatus}});
  }catch(error){if(error instanceof PaystackAccountResolutionError)return res.status(400).json({error:{code:'PAYOUT_ACCOUNT_MISMATCH',message:'The account number could not be matched to the selected bank. Check both details and try again.'}});if(error instanceof PaystackError)return res.status(503).json({error:{code:'BANK_VERIFICATION_UNAVAILABLE',message:'Bank verification is temporarily unavailable. Please try again later.'}});if(error instanceof Error&&error.message.includes('RIDER_PII_ENCRYPTION_KEY'))return res.status(503).json({error:{code:'PII_ENCRYPTION_UNAVAILABLE',message:'Rider identity storage is not configured.'}});if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002')return res.status(409).json({error:{code:'APPLICATION_EXISTS',message:'A rider application already exists.'}});return next(error);}
});
app.get('/api/v1/rider/profile',requireUser,requireRole(Role.RIDER),async(req:AuthRequest,res,next)=>{
  try{const profile=await prisma.riderProfile.findUnique({where:{userId:req.auth!.userId},select:{id:true,publicId:true,status:true,available:true,vehicleType:true,serviceArea:true,profileImageUrl:true,location:{select:{updatedAt:true}}}});if(!profile)return res.status(404).json({error:{code:'RIDER_PROFILE_NOT_FOUND',message:'No rider application is linked to this account.'}});return res.json({data:{...profile,suspended:profile.status===VendorStatus.SUSPENDED}});}catch(error){return next(error);}
});
app.put('/api/v1/rider/availability',requireUser,requireRole(Role.RIDER),async(req:AuthRequest,res,next)=>{
  const input=z.object({available:z.boolean()}).safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_AVAILABILITY',message:'Availability must be true or false.'}});
  try{
    const profile=await prisma.riderProfile.findUnique({where:{userId:req.auth!.userId}});
    if(!profile||profile.status!==VendorStatus.APPROVED)return res.status(403).json({error:{code:'RIDER_NOT_APPROVED',message:'Only an approved, active rider can change availability.'}});
    if(input.data.available){
      const activeDelivery=await prisma.delivery.findFirst({where:{assignedRiderId:profile.id,status:{in:[DeliveryStatus.ASSIGNED,DeliveryStatus.PICKED_UP]}},select:{id:true}});
      if(activeDelivery)return res.status(409).json({error:{code:'ACTIVE_DELIVERY_IN_PROGRESS',message:'Complete your active delivery before going online for new offers.'}});
      if(await cancellationCount(req.auth!.userId)>=cancellationLimits.RIDER)return res.status(429).json({error:{code:'DAILY_CANCELLATION_LIMIT',message:'You reached todayâ€™s cancellation limit and cannot receive more delivery offers today.'}});
      const location=await prisma.riderLocation.findUnique({where:{riderId:profile.id}});
      if(!location||location.updatedAt<new Date(Date.now()-10*60_000))return res.status(409).json({error:{code:'LOCATION_REQUIRED',message:'Send a recent location before going online.'}});
    }
    const data=await prisma.$transaction(async tx=>{
      const updated=await tx.riderProfile.update({where:{id:profile.id},data:{available:input.data.available}});
      if(!input.data.available)await tx.riderOffer.updateMany({where:{riderId:profile.id,status:RiderOfferStatus.PENDING},data:{status:RiderOfferStatus.EXPIRED}});
      return updated;
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
    await dispatchWaitingDeliveries();
    return res.json({data:{available:data.available}});
  }catch(error){return next(error);}
});
app.put('/api/v1/rider/location',requireUser,requireRole(Role.RIDER),async(req:AuthRequest,res,next)=>{
  const input=z.object({latitude:z.number().min(-90).max(90),longitude:z.number().min(-180).max(180)}).safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_LOCATION',message:'Location coordinates are invalid.'}});
  try{const profile=await prisma.riderProfile.findUnique({where:{userId:req.auth!.userId}});if(!profile||profile.status!==VendorStatus.APPROVED)return res.status(403).json({error:{code:'RIDER_NOT_APPROVED',message:'An approved, active rider profile is required.'}});await prisma.riderLocation.upsert({where:{riderId:profile.id},update:input.data,create:{riderId:profile.id,...input.data}});if(profile.available)await dispatchWaitingDeliveries();return res.json({data:{updatedAt:new Date().toISOString()}});}catch(error){return next(error);}
});
async function expireAndRedispatchOffers() {
  const now=new Date();
  const deliveryIds=await prisma.$transaction(async tx=>{
    const expired=await tx.riderOffer.findMany({where:{status:RiderOfferStatus.PENDING,expiresAt:{lte:now}},select:{deliveryId:true}});
    if(!expired.length)return [] as string[];
    await tx.riderOffer.updateMany({where:{status:RiderOfferStatus.PENDING,expiresAt:{lte:now}},data:{status:RiderOfferStatus.EXPIRED}});
    const unique=[...new Set(expired.map(offer=>offer.deliveryId))];
    const active=await tx.riderOffer.findMany({where:{deliveryId:{in:unique},status:RiderOfferStatus.PENDING,expiresAt:{gt:now}},select:{deliveryId:true}});
    const open=new Set(active.map(offer=>offer.deliveryId));
    return unique.filter(id=>!open.has(id));
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
  for(const deliveryId of deliveryIds)await dispatchDeliveryOffers(deliveryId);
}
app.get('/api/v1/rider/offers',requireUser,requireRole(Role.RIDER),async(req:AuthRequest,res,next)=>{
  try{
    await expireAndRedispatchOffers();
    const rider=await prisma.riderProfile.findUnique({where:{userId:req.auth!.userId},include:{location:true}});
    if(!rider||rider.status!==VendorStatus.APPROVED)return res.status(403).json({error:{code:'RIDER_NOT_APPROVED',message:'An approved, active rider profile is required.'}});
    if(await cancellationCount(req.auth!.userId)>=cancellationLimits.RIDER)return res.status(429).json({error:{code:'DAILY_CANCELLATION_LIMIT',message:'You reached todayâ€™s cancellation limit and cannot receive more delivery offers until tomorrow.'}});
    const offers=await prisma.riderOffer.findMany({where:{riderId:rider.id,status:RiderOfferStatus.PENDING,expiresAt:{gt:new Date()}},include:{delivery:{include:{order:{include:{vendor:true,address:{select:{city:true}},items:true}}}}},orderBy:{createdAt:'asc'},take:20});
    const data=offers.map(offer=>{const order=offer.delivery.order;const pickup=order.vendor.latitude!==null&&order.vendor.longitude!==null&&rider.location?distanceKm(Number(rider.location.latitude),Number(rider.location.longitude),Number(order.vendor.latitude),Number(order.vendor.longitude)):null;const pickupDistanceKm=offer.pickupDistanceMeters===null?pickup:Number(offer.pickupDistanceMeters/1000);const adminErrand=order.vendor.fulfillmentMode==='ADMIN_ERRAND';return{id:offer.id,deliveryId:offer.deliveryId,orderId:order.id,displayNumber:order.displayNumber,expiresAt:offer.expiresAt,pickupDistanceKm:pickupDistanceKm===null?null:Number(pickupDistanceKm.toFixed(1)),deliveryFeeMinor:order.deliveryFeeMinor,deliveryDistanceMeters:order.deliveryDistanceMeters,fulfillmentMode:order.vendor.fulfillmentMode,purchaseAmountMinor:adminErrand?order.subtotalMinor:null,vendor:{name:order.vendor.name,address:order.vendor.address},dropoffCity:order.address?.city??'Delivery area',items:order.items.map(item=>({name:item.nameSnapshot,quantity:item.quantity})),itemCount:order.items.reduce((count,item)=>count+item.quantity,0),totalMinor:order.totalMinor};});
    return res.json({data});
  }catch(error){return next(error);}
});
app.post('/api/v1/rider/offers/:offerId/accept',requireUser,requireRole(Role.RIDER),async(req:AuthRequest,res,next)=>{
  if(!deliveryProofSecret())return res.status(503).json({error:{code:'DELIVERY_PROOF_UNAVAILABLE',message:'Set DELIVERY_OTP_SECRET before assigning deliveries to riders.'}});
  try{
    if(await cancellationCount(req.auth!.userId)>=cancellationLimits.RIDER)return res.status(429).json({error:{code:'DAILY_CANCELLATION_LIMIT',message:'You reached todayâ€™s cancellation limit and cannot accept delivery offers today.'}});
    const rider=await prisma.riderProfile.findUnique({where:{userId:req.auth!.userId},include:{location:true}});if(!rider||rider.status!==VendorStatus.APPROVED||!rider.available)return res.status(403).json({error:{code:'RIDER_UNAVAILABLE',message:'An approved, available rider is required to accept an offer.'}});
    const offer=await prisma.riderOffer.findFirst({where:{id:routeParam(req,'offerId'),riderId:rider.id}});if(!offer)return res.status(404).json({error:{code:'OFFER_NOT_FOUND',message:'This offer is no longer available.'}});if(offer.status!==RiderOfferStatus.PENDING||offer.expiresAt<=new Date())return res.status(409).json({error:{code:'OFFER_EXPIRED',message:'This offer has expired.'}});
    const delivery=await prisma.$transaction(async tx=>{
      const activeDeliveries=await tx.delivery.findMany({where:{assignedRiderId:rider.id,status:{in:activeDeliveryStatuses}},include:{order:{include:{vendor:true,address:true}}}});
      if(activeDeliveries.length>=MAX_ACTIVE_RIDER_DELIVERIES)throw new Error('ACTIVE_DELIVERY_LIMIT');
      const requestedDelivery=await tx.delivery.findUnique({where:{id:offer.deliveryId},include:{order:{include:{vendor:true,address:true}}}});
      if(!requestedDelivery)throw new Error('OFFER_ALREADY_ASSIGNED');
      if(activeDeliveries.length){
        const requestedPickup=routeCoordinate(requestedDelivery.order.vendor.latitude,requestedDelivery.order.vendor.longitude);
        const requestedDropoff=requestedDelivery.order.address?routeCoordinate(requestedDelivery.order.address.latitude,requestedDelivery.order.address.longitude):null;
        if(!isAlongSameRoute(activeDeliveryRoutePaths(activeDeliveries,rider.location),requestedPickup,requestedDropoff))throw new Error('ROUTE_NOT_COMPATIBLE');
      }
      const assigned=await tx.delivery.updateMany({where:{id:offer.deliveryId,status:DeliveryStatus.OFFERING,assignedRiderId:null},data:{assignedRiderId:rider.id,status:DeliveryStatus.ASSIGNED,assignedAt:new Date()}});
      if(assigned.count!==1)throw new Error('OFFER_ALREADY_ASSIGNED');
      const accepted=await tx.riderOffer.updateMany({where:{id:offer.id,status:RiderOfferStatus.PENDING,expiresAt:{gt:new Date()}},data:{status:RiderOfferStatus.ACCEPTED}});
      if(accepted.count!==1)throw new Error('OFFER_EXPIRED');
      await tx.riderOffer.updateMany({where:{status:RiderOfferStatus.PENDING,OR:[{deliveryId:offer.deliveryId,id:{not:offer.id}},{riderId:rider.id}]},data:{status:RiderOfferStatus.EXPIRED}});
      const related=await tx.delivery.findUniqueOrThrow({where:{id:offer.deliveryId},include:{order:{include:{vendor:{select:{fulfillmentMode:true}},errandPurchase:true}}}});
      const changed=await tx.order.updateMany({where:{id:related.orderId,status:OrderStatus.READY_FOR_PICKUP},data:{status:OrderStatus.RIDER_ASSIGNED}});if(changed.count!==1)throw new Error('ORDER_STATE_CONFLICT');
      await tx.orderStatusEvent.create({data:{orderId:related.orderId,status:OrderStatus.RIDER_ASSIGNED,actorId:req.auth!.userId}});
      if(related.order.vendor.fulfillmentMode==='ADMIN_ERRAND'){
        if(!related.order.errandPurchase)throw new Error('ERRAND_PURCHASE_NOT_RESERVED');
        const issued=await tx.errandPurchaseTransfer.updateMany({where:{orderId:related.orderId,status:ErrandPurchaseStatus.RESERVED},data:{riderId:rider.id,status:ErrandPurchaseStatus.ISSUED,issuedAt:new Date()}});
        if(issued.count!==1)throw new Error('ERRAND_PURCHASE_NOT_RESERVED');
      }
      return tx.delivery.findUnique({where:{id:offer.deliveryId},include:{order:{select:{id:true,status:true}},assignedRider:{include:{user:{select:{name:true}}}}}});
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
    if(delivery){
      emitOrderStatusNotification(delivery.order.id,OrderStatus.RIDER_ASSIGNED);
      const fulfillment=await prisma.order.findUniqueOrThrow({where:{id:delivery.order.id},select:{vendor:{select:{fulfillmentMode:true}},errandPurchase:{select:{amountMinor:true,status:true}}}});
      return res.json({data:{...delivery,pickupCode:fulfillment.vendor.fulfillmentMode==='ADMIN_ERRAND'?null:vendorPickupOtp(delivery.id,rider.id),fulfillmentMode:fulfillment.vendor.fulfillmentMode,purchaseTransfer:fulfillment.errandPurchase}});
    }
    return res.json({data:delivery});
  }catch(error){if(error instanceof Error&&error.message==='ACTIVE_DELIVERY_LIMIT')return res.status(409).json({error:{code:error.message,message:'You can have up to five active deliveries at a time.'}});if(error instanceof Error&&error.message==='ROUTE_NOT_COMPATIBLE')return res.status(409).json({error:{code:error.message,message:'This order does not follow the same route as your active deliveries.'}});if(error instanceof Error&&['OFFER_ALREADY_ASSIGNED','OFFER_EXPIRED','ORDER_STATE_CONFLICT'].includes(error.message))return res.status(409).json({error:{code:error.message,message:'The offer is no longer available. Refresh your offers.'}});if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2034')return res.status(409).json({error:{code:'DELIVERY_ASSIGNMENT_CONFLICT',message:'Your active delivery route changed. Refresh your offers before accepting another order.'}});return next(error);}
});
app.post('/api/v1/rider/offers/:offerId/reject',requireUser,requireRole(Role.RIDER),async(req:AuthRequest,res,next)=>{
  try{
    const rider=await prisma.riderProfile.findUnique({where:{userId:req.auth!.userId}});if(!rider||rider.status!==VendorStatus.APPROVED)return res.status(403).json({error:{code:'RIDER_NOT_APPROVED',message:'An approved rider profile is required.'}});
    const offer=await prisma.riderOffer.findFirst({where:{id:routeParam(req,'offerId'),riderId:rider.id,status:RiderOfferStatus.PENDING}});if(!offer)return res.status(404).json({error:{code:'OFFER_NOT_FOUND',message:'This offer is no longer available.'}});
    await prisma.riderOffer.update({where:{id:offer.id},data:{status:RiderOfferStatus.REJECTED}});
    const active=await prisma.riderOffer.count({where:{deliveryId:offer.deliveryId,status:RiderOfferStatus.PENDING,expiresAt:{gt:new Date()}}});if(!active)await dispatchDeliveryOffers(offer.deliveryId);
    return res.status(204).end();
  }catch(error){return next(error);}
});
app.get('/api/v1/rider/deliveries',requireUser,requireRole(Role.RIDER),async(req:AuthRequest,res,next)=>{
  try{const rider=await prisma.riderProfile.findUnique({where:{userId:req.auth!.userId}});if(!rider||rider.status!==VendorStatus.APPROVED)return res.status(403).json({error:{code:'RIDER_NOT_APPROVED',message:'An approved rider profile is required.'}});const rows=await prisma.delivery.findMany({where:{assignedRiderId:rider.id},orderBy:{createdAt:'desc'},take:50,include:{order:{select:{id:true,displayNumber:true,status:true,subtotalMinor:true,deliveryFeeMinor:true,serviceFeeMinor:true,deliveryDistanceMeters:true,totalMinor:true,deliveryNotes:true,errandPurchase:true,vendor:{select:{id:true,publicId:true,name:true,address:true,latitude:true,longitude:true,fulfillmentMode:true}},customer:{select:{publicId:true,name:true,phone:true}},address:{select:{label:true,line1:true,city:true,latitude:true,longitude:true}},items:{select:{id:true,nameSnapshot:true,quantity:true,unitPriceMinor:true,addons:true,product:{select:{imageUrl:true}}}}}}}});const hasProofSecret=Boolean(deliveryProofSecret());const data=rows.map(({order,...delivery})=>({...delivery,pickupCode:hasProofSecret&&order.vendor.fulfillmentMode!=='ADMIN_ERRAND'&&delivery.status===DeliveryStatus.ASSIGNED&&delivery.assignedRiderId?vendorPickupOtp(delivery.id,delivery.assignedRiderId):null,fulfillmentMode:order.vendor.fulfillmentMode,purchaseTransfer:order.errandPurchase,order:{...order,items:order.items.map(item=>({...item,imageUrl:item.product?.imageUrl??null})),customer:riderChatCustomer(delivery.status,order.customer)}}));return res.json({data});}catch(error){return next(error);}
});
app.get('/api/v1/rider/cancelled-orders',requireUser,requireRole(Role.RIDER),async(req:AuthRequest,res,next)=>{
  try{const events=await prisma.orderStatusEvent.findMany({where:{actorId:req.auth!.userId,status:OrderStatus.CANCELLED,order:{is:{delivery:{isNot:null}}}},orderBy:{createdAt:'desc'},take:100,distinct:['orderId'],include:{order:{select:{id:true,displayNumber:true,createdAt:true,vendor:{select:{name:true}}}}}});return res.json({data:events.map(event=>({id:event.orderId,displayNumber:event.order.displayNumber,createdAt:event.createdAt,vendorName:event.order.vendor.name,note:event.note}))});}catch(error){return next(error);}
});
app.get('/api/v1/rider/deliveries/:deliveryId/route',requireUser,requireRole(Role.RIDER),async(req:AuthRequest,res,next)=>{
  try{
    const rider=await prisma.riderProfile.findUnique({where:{userId:req.auth!.userId},include:{location:true}});
    if(!rider||rider.status!==VendorStatus.APPROVED)return res.status(403).json({error:{code:'RIDER_NOT_APPROVED',message:'An approved rider profile is required.'}});
    const delivery=await prisma.delivery.findFirst({where:{id:routeParam(req,'deliveryId'),assignedRiderId:rider.id,status:{in:[DeliveryStatus.ASSIGNED,DeliveryStatus.PICKED_UP]}},include:{order:{include:{vendor:true,address:true}}}});
    if(!delivery)return res.status(404).json({error:{code:'DELIVERY_NOT_ASSIGNED',message:'This active delivery is not assigned to you.'}});
    if(!rider.location||rider.location.updatedAt<new Date(Date.now()-10*60_000))return res.status(409).json({error:{code:'LOCATION_REQUIRED',message:'Send a recent location to calculate your route.'}});
    const origin={latitude:Number(rider.location.latitude),longitude:Number(rider.location.longitude)};
    const isPickup=delivery.status===DeliveryStatus.ASSIGNED;
    const destination=isPickup
      ?await freshVendorCoordinates(delivery.order.vendor)
      :delivery.order.address?await freshAddressCoordinates(delivery.order.address):null;
    if(!destination)return res.status(409).json({error:{code:'DESTINATION_COORDINATES_UNAVAILABLE',message:'A map pin is not available for this stop yet.'}});
    if(!mappingConfigured('routes'))return res.status(503).json({error:{code:'MAPS_NOT_CONFIGURED',message:'Google Maps Routes API is not configured.'}});
    const route=await drivingRoute(origin,destination);
    return res.json({data:{deliveryId:delivery.id,leg:isPickup?'PICKUP':'DROPOFF',origin,destination,distanceMeters:route.distanceMeters,durationSeconds:route.durationSeconds,encodedPolyline:route.encodedPolyline,provider:'google'}});
  }catch(error){
    if(error instanceof GoogleMapsError)return res.status(502).json({error:{code:'ROUTE_UNAVAILABLE',message:'Google Maps could not calculate this route. Try again or open navigation.'}});
    return next(error);
  }
});
app.get('/api/v1/orders/:orderId/tracking/route',requireUser,requireRole(Role.CUSTOMER),async(req:AuthRequest,res,next)=>{
  try{
    const order=await prisma.order.findFirst({where:{id:routeParam(req,'orderId'),customerId:req.auth!.userId},select:{id:true,vendor:{select:{id:true,address:true,latitude:true,longitude:true,geocodedAt:true}},address:{select:{id:true,line1:true,city:true,latitude:true,longitude:true,geocodedAt:true}},delivery:{select:{id:true,status:true,assignedRiderId:true,assignedRider:{select:{location:{select:{latitude:true,longitude:true,updatedAt:true}}}}}}}});
    if(!order)return res.status(404).json({error:{code:'ORDER_NOT_FOUND',message:'This order was not found.'}});
    const delivery=order.delivery;
    if(!delivery||!delivery.assignedRiderId||!activeDeliveryStatuses.includes(delivery.status))return res.status(409).json({error:{code:'TRACKING_UNAVAILABLE',message:'A live route is available after a rider is assigned.'}});
    const location=delivery.assignedRider?.location;
    if(!location||location.updatedAt<new Date(Date.now()-10*60_000))return res.status(409).json({error:{code:'LOCATION_REQUIRED',message:'A recent rider location is required to calculate the route.'}});
    const origin={latitude:Number(location.latitude),longitude:Number(location.longitude)};
    const isPickup=delivery.status===DeliveryStatus.ASSIGNED;
    const destination=isPickup
      ?await freshVendorCoordinates(order.vendor)
      :order.address?await freshAddressCoordinates(order.address):null;
    if(!destination)return res.status(409).json({error:{code:'DESTINATION_COORDINATES_UNAVAILABLE',message:'A map pin is not available for this stop yet.'}});
    if(!mappingConfigured('routes'))return res.status(503).json({error:{code:'MAPS_NOT_CONFIGURED',message:'Google Maps Routes API is not configured.'}});
    const route=await drivingRoute(origin,destination);
    return res.json({data:{deliveryId:delivery.id,leg:isPickup?'PICKUP':'DROPOFF',origin,destination,distanceMeters:route.distanceMeters,durationSeconds:route.durationSeconds,encodedPolyline:route.encodedPolyline,provider:'google'}});
  }catch(error){
    if(error instanceof GoogleMapsError)return res.status(502).json({error:{code:'ROUTE_UNAVAILABLE',message:'Google Maps could not calculate this route. Try again.'}});
    return next(error);
  }
});
app.post('/api/v1/rider/deliveries/:deliveryId/pickup',requireUser,requireRole(Role.RIDER),async(req:AuthRequest,res,next)=>{
  try{
    const rider=await prisma.riderProfile.findUnique({where:{userId:req.auth!.userId}});
    if(!rider||rider.status!==VendorStatus.APPROVED)return res.status(403).json({error:{code:'RIDER_NOT_APPROVED',message:'An approved rider profile is required.'}});
    const delivery=await prisma.delivery.findFirst({where:{id:routeParam(req,'deliveryId'),assignedRiderId:rider.id},include:{order:{select:{id:true,status:true,vendor:{select:{fulfillmentMode:true}},errandPurchase:true}}}});
    if(!delivery||delivery.order.vendor.fulfillmentMode!=='ADMIN_ERRAND')return res.status(404).json({error:{code:'ERRAND_DELIVERY_NOT_FOUND',message:'This assigned restaurant errand was not found.'}});
    if(delivery.status===DeliveryStatus.PICKED_UP)return res.json({data:{deliveryId:delivery.id,status:DeliveryStatus.PICKED_UP,replayed:true}});
    if(delivery.status!==DeliveryStatus.ASSIGNED||delivery.order.errandPurchase?.status!==ErrandPurchaseStatus.ISSUED||delivery.order.errandPurchase.riderId!==rider.id)return res.status(409).json({error:{code:'INVALID_ERRAND_PICKUP_STATE',message:'This errand is not assigned with an active purchase amount.'}});
    await prisma.$transaction(async tx=>{
      const changed=await tx.delivery.updateMany({where:{id:delivery.id,assignedRiderId:rider.id,status:DeliveryStatus.ASSIGNED},data:{status:DeliveryStatus.PICKED_UP,pickedUpAt:new Date()}});
      if(!changed.count)throw new Error('DELIVERY_STATE_CONFLICT');
      const orderChanged=await tx.order.updateMany({where:{id:delivery.order.id,status:OrderStatus.RIDER_ASSIGNED},data:{status:OrderStatus.PICKED_UP}});
      if(!orderChanged.count)throw new Error('DELIVERY_STATE_CONFLICT');
      await tx.orderStatusEvent.create({data:{orderId:delivery.order.id,status:OrderStatus.PICKED_UP,actorId:req.auth!.userId,note:'Rider confirmed restaurant purchase and collection; no vendor pickup code used'}});
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
    emitOrderStatusNotification(delivery.order.id,OrderStatus.PICKED_UP);
    return res.json({data:{deliveryId:delivery.id,status:DeliveryStatus.PICKED_UP,verified:true}});
  }catch(error){if(error instanceof Error&&error.message==='DELIVERY_STATE_CONFLICT')return res.status(409).json({error:{code:'DELIVERY_STATE_CONFLICT',message:'The delivery status changed. Refresh and try again.'}});return next(error);}
});

app.post('/api/v1/rider/deliveries/:deliveryId/complete',requireUser,requireRole(Role.RIDER),async(req:AuthRequest,res,next)=>{
  const input=z.object({code:z.string().regex(/^\d{4}$/)}).safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_DELIVERY_CODE',message:'Enter the 4 digit code from the customer.'}});
  try{
    const rider=await prisma.riderProfile.findUnique({where:{userId:req.auth!.userId}});
    if(!rider)return res.status(403).json({error:{code:'RIDER_NOT_APPROVED',message:'Rider profile required.'}});
    const delivery=await prisma.delivery.findFirst({where:{id:routeParam(req,'deliveryId'),assignedRiderId:rider.id,status:DeliveryStatus.PICKED_UP}});
    if(!delivery)return res.status(409).json({error:{code:'INVALID_DELIVERY_STATE',message:'This delivery is not assigned to you or has not been picked up.'}});
    if(delivery.proofAttempts>=5)return res.status(429).json({error:{code:'DELIVERY_PROOF_LOCKED',message:'The delivery code was entered incorrectly too many times. Verification is locked for this order; contact support to unlock it.'}});
    const expected=Buffer.from(deliveryOtp(delivery.id,rider.id));
    const provided=Buffer.from(input.data.code);
    if(!timingSafeEqual(expected,provided)){
      const attempt=await prisma.delivery.updateMany({where:{id:delivery.id,proofAttempts:{lt:5}},data:{proofAttempts:{increment:1}}});
      if(!attempt.count)return res.status(429).json({error:{code:'DELIVERY_PROOF_LOCKED',message:'The delivery code was entered incorrectly too many times. Verification is locked for this order; contact support to unlock it.'}});
      return res.status(403).json({error:{code:'INVALID_DELIVERY_CODE',message:'That delivery code does not match.'}});
    }
    await prisma.$transaction(async tx=>{
      const changed=await tx.delivery.updateMany({where:{id:delivery.id,assignedRiderId:rider.id,status:DeliveryStatus.PICKED_UP},data:{status:DeliveryStatus.DELIVERED,deliveredAt:new Date()}});
      if(!changed.count)throw new Error('DELIVERY_STATE_CONFLICT');
      await tx.order.update({where:{id:delivery.orderId},data:{status:OrderStatus.DELIVERED}});
      await tx.orderStatusEvent.create({data:{orderId:delivery.orderId,status:OrderStatus.DELIVERED,actorId:req.auth!.userId}});
      const order=await tx.order.findUniqueOrThrow({where:{id:delivery.orderId},select:{id:true,subtotalMinor:true,deliveryFeeMinor:true,deliveryDistanceMeters:true,isDemo:true,vendor:{select:{ownerId:true,fulfillmentMode:true}}}});
      if(order.vendor.fulfillmentMode==='ADMIN_ERRAND'){
        const settled=await tx.errandPurchaseTransfer.updateMany({where:{orderId:order.id,riderId:rider.id,status:ErrandPurchaseStatus.ISSUED},data:{status:ErrandPurchaseStatus.SETTLED,settledAt:new Date()}});
        if(settled.count!==1)throw new Error('ERRAND_PURCHASE_STATE_CONFLICT');
      }
      if(!order.isDemo){
        if(order.vendor.fulfillmentMode!=='ADMIN_ERRAND'&&order.subtotalMinor>0)await creditWalletInTx(tx,{userId:order.vendor.ownerId,role:Role.VENDOR,amountMinor:order.subtotalMinor,reference:`vendor_sale_${order.id}`,type:'ORDER_EARNING',orderId:order.id,metadata:{basis:'delivered_item_subtotal'}});
        if(order.deliveryFeeMinor>0)await creditWalletInTx(tx,{userId:rider.userId,role:Role.RIDER,amountMinor:order.deliveryFeeMinor,reference:`rider_delivery_${order.id}`,type:'DELIVERY_EARNING',orderId:order.id,metadata:{basis:'delivered_delivery_fee',distanceMeters:order.deliveryDistanceMeters}});
      }
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
    if(rider.available)await dispatchWaitingDeliveries();
    emitOrderStatusNotification(delivery.orderId,OrderStatus.DELIVERED);
    return res.json({data:{id:delivery.id,status:DeliveryStatus.DELIVERED}});
  }catch(error){
    if(error instanceof Error&&error.message==='DELIVERY_STATE_CONFLICT')return res.status(409).json({error:{code:error.message,message:'The delivery status changed. Refresh and try again.'}});
    if(error instanceof Error&&error.message==='ERRAND_PURCHASE_STATE_CONFLICT')return res.status(409).json({error:{code:error.message,message:'The errand purchase transfer is not assigned to this rider or is already settled.'}});
    if(error instanceof Error&&error.message.includes('DELIVERY_OTP_SECRET'))return res.status(503).json({error:{code:'DELIVERY_PROOF_UNAVAILABLE',message:'Delivery proof is not configured.'}});
    return next(error);
  }
});

app.get('/api/v1/notifications',requireUser,requireActiveAppRole,async(req:AuthRequest,res,next)=>{
  try{
    const where={userId:req.auth!.userId,role:req.auth!.activeRole};
    const [items,unreadCount]=await Promise.all([
      prisma.notification.findMany({where,orderBy:{createdAt:'desc'},take:50,select:{id:true,title:true,body:true,type:true,orderId:true,chatPartnerId:true,readAt:true,createdAt:true}}),
      prisma.notification.count({where:{...where,readAt:null}}),
    ]);
    const orderIds=[...new Set(items.flatMap(item=>item.orderId?[item.orderId]:[]))];
    const orders=orderIds.length?await prisma.order.findMany({where:{id:{in:orderIds}},select:{id:true,displayNumber:true,items:{take:1,select:{product:{select:{imageUrl:true}}}}}}):[];
    const orderById=new Map(orders.map(order=>[order.id,order]));
    return res.json({data:{items:items.map(item=>{
      const order=item.orderId?orderById.get(item.orderId):undefined;
      return {...item,displayNumber:order?.displayNumber??null,orderImageUrl:order?.items[0]?.product.imageUrl??null};
    }),unreadCount}});
  }catch(error){return next(error);}
});
app.patch('/api/v1/notifications/:notificationId/read',requireUser,requireActiveAppRole,async(req:AuthRequest,res,next)=>{
  try{
    const where={id:routeParam(req,'notificationId'),userId:req.auth!.userId,role:req.auth!.activeRole};
    const updated=await prisma.notification.updateMany({where:{...where,readAt:null},data:{readAt:new Date()}});
    if(!updated.count){
      const existing=await prisma.notification.findFirst({where,select:{id:true}});
      if(!existing)return res.status(404).json({error:{code:'NOTIFICATION_NOT_FOUND',message:'Notification not found.'}});
    }
    return res.json({data:{read:true}});
  }catch(error){return next(error);}
});
app.patch('/api/v1/notifications/read-all',requireUser,requireActiveAppRole,async(req:AuthRequest,res,next)=>{
  try{
    const result=await prisma.notification.updateMany({where:{userId:req.auth!.userId,role:req.auth!.activeRole,readAt:null},data:{readAt:new Date()}});
    return res.json({data:{updated:result.count}});
  }catch(error){return next(error);}
});
app.post('/api/v1/notifications/devices',requireUser,requireActiveAppRole,async(req:AuthRequest,res,next)=>{
  const input=z.object({
    token:z.string().trim().min(20).max(220).regex(/^(Expo|Exponent)PushToken\[[^\]\s]+\]$/),
    platform:z.enum(['ios','android']),
  }).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_PUSH_DEVICE',message:'A valid Expo push token and mobile platform are required.'}});
  try{
    await prisma.pushDevice.upsert({
      where:{token:input.data.token},
      update:{userId:req.auth!.userId,role:req.auth!.activeRole,platform:input.data.platform},
      create:{userId:req.auth!.userId,role:req.auth!.activeRole,token:input.data.token,platform:input.data.platform},
    });
    return res.status(204).end();
  }catch(error){return next(error);}
});
app.delete('/api/v1/notifications/devices',requireUser,requireActiveAppRole,async(req:AuthRequest,res,next)=>{
  const input=z.object({token:z.string().trim().min(20).max(220)}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_PUSH_DEVICE',message:'The push token is invalid.'}});
  try{
    await prisma.pushDevice.deleteMany({where:{userId:req.auth!.userId,role:req.auth!.activeRole,token:input.data.token}});
    return res.status(204).end();
  }catch(error){return next(error);}
});
app.delete('/api/v1/notifications/:notificationId',requireUser,requireActiveAppRole,async(req:AuthRequest,res,next)=>{
  try{
    const deleted=await prisma.notification.deleteMany({where:{id:routeParam(req,'notificationId'),userId:req.auth!.userId,role:req.auth!.activeRole}});
    if(!deleted.count)return res.status(404).json({error:{code:'NOTIFICATION_NOT_FOUND',message:'Notification not found.'}});
    return res.status(204).end();
  }catch(error){return next(error);}
});

app.post('/api/v1/admin/notifications',requireUser,requireAdminPermission('notifications.send'),async(req:AuthRequest,res,next)=>{
  const input=z.object({
    title:z.string().trim().min(2).max(80),
    body:z.string().trim().min(2).max(240),
    audience:z.enum(['CUSTOMERS','VENDORS','RIDERS','ALL']),
  }).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_NOTIFICATION',message:'Enter a title, message, and valid recipient group.'}});
  const audienceRoles:Record<typeof input.data.audience,AppRole[]> = {
    CUSTOMERS:[Role.CUSTOMER],VENDORS:[Role.VENDOR],RIDERS:[Role.RIDER],
    ALL:[Role.CUSTOMER,Role.VENDOR,Role.RIDER],
  };
  try{
    const users=await prisma.user.findMany({
      where:{isDemo:false,roles:{hasSome:audienceRoles[input.data.audience]}},
      select:{id:true,roles:true},
    });
    const broadcastId=randomBytes(12).toString('hex');
    const notifications=await createNotifications(prisma,users.flatMap(user=>audienceRoles[input.data.audience]
      .filter(role=>user.roles.includes(role))
      .map(role=>({
        userId:user.id,role,title:input.data.title,body:input.data.body,type:'ADMIN_BROADCAST',
        eventKey:`admin-broadcast:${broadcastId}:${user.id}:${role}`,
      }))),{dispatchPush:false});
    await prisma.auditLog.create({data:{
      actorId:req.auth!.userId,action:'ADMIN_PUSH_NOTIFICATION_SENT',targetType:'NotificationBroadcast',targetId:broadcastId,
      metadata:{audience:input.data.audience,title:input.data.title,recipientCount:notifications.length},isDemo:false,
    }});
    let push:{attempted:number;accepted:number;failed:number;error?:string};
    try{push=await dispatchPushNotifications(prisma,notifications);}
    catch(error){
      logNotificationError('admin_push_broadcast_delivery_failed',error);
      push={attempted:0,accepted:0,failed:notifications.length,error:'Push delivery failed; in-app notifications were saved.'};
    }
    return res.status(201).json({data:{broadcastId,recipientCount:notifications.length,push}});
  }catch(error){return next(error);}
});

app.get('/api/v1/vendors',optionalUser,async (req:AuthRequest,res,next) => {
  const input = z.object({
    q:z.string().trim().max(100).optional(),
    category:z.string().trim().max(60).optional(),
    latitude:z.coerce.number().min(-90).max(90).optional(),
    longitude:z.coerce.number().min(-180).max(180).optional(),
  }).safeParse(req.query);
  if(!input.success) return res.status(400).json({error:{code:'INVALID_QUERY',message:'Search query is invalid.'}});
  try {
    const buildWhere=(isDemo:boolean):Prisma.VendorWhereInput=>{
      const availableProducts:Prisma.ProductWhereInput={available:true,isDemo};
      const where:Prisma.VendorWhereInput={status:VendorStatus.APPROVED,isOpen:true,isDemo,products:{some:availableProducts}};
      if(input.data.q)where.OR=[{name:{contains:input.data.q,mode:'insensitive'}},{address:{contains:input.data.q,mode:'insensitive'}},{products:{some:{available:true,isDemo,name:{contains:input.data.q,mode:'insensitive'}}}},{products:{some:{available:true,isDemo,description:{contains:input.data.q,mode:'insensitive'}}}},{products:{some:{available:true,isDemo,category:{contains:input.data.q,mode:'insensitive'}}}}];
      if(input.data.category)where.products={some:{...availableProducts,category:{contains:input.data.category,mode:'insensitive'}}};
      return where;
    };
    const select={id:true,name:true,description:true,address:true,logoUrl:true,coverImageUrl:true,isOpen:true,isDemo:true,fulfillmentMode:true,latitude:true,longitude:true,products:{where:{available:true},select:{category:true,imageUrl:true},take:1}} as const;
    const source = catalogSource(req.auth?.demoAccess===true);
    const [rows, paymentSettings] = await Promise.all([
      source==='database'?prisma.vendor.findMany({where:buildWhere(false),orderBy:{name:'asc'},take:50,select}):prisma.vendor.findMany({where:buildWhere(true),orderBy:{name:'asc'},take:50,select}),
      getPaymentFeeSettings(),
    ]);
    const hasOrigin=input.data.latitude!==undefined&&input.data.longitude!==undefined;
    const data = rows.map(v=>{
      const vLat=v.latitude===null?null:Number(v.latitude);
      const vLng=v.longitude===null?null:Number(v.longitude);
      const estimatedMeters=hasOrigin&&vLat!==null&&vLng!==null?Math.round(distanceKm(input.data.latitude!,input.data.longitude!,vLat,vLng)*1000):null;
      const feeMinor=estimatedMeters===null?paymentSettings.baseDeliveryFeeMinor:calculateDeliveryFeeMinor(estimatedMeters,paymentSettings);
      return {id:v.id,name:v.name,description:v.description,cuisine:v.products[0]?.category??'Local store',neighborhood:v.address,eta:'Estimate at checkout',fee:Math.round(feeMinor/100),rating:null,image:v.coverImageUrl??v.logoUrl??v.products[0]?.imageUrl??'',open:v.isOpen,demo:v.isDemo,fulfillmentMode:v.fulfillmentMode,latitude:vLat,longitude:vLng};
    });
    return res.json({data,meta:{source,total:data.length}});
  } catch(error) { return next(error); }
});

app.get('/api/v1/vendors/:vendorId/products',optionalUser,async (req:AuthRequest,res,next) => {
  try {
    const vendorId=routeParam(req,'vendorId');
    const vendor = await prisma.vendor.findFirst({where:{id:vendorId,status:VendorStatus.APPROVED,isOpen:true,isDemo:req.auth?.demoAccess===true},select:{id:true,isDemo:true}});
    if(!vendor) return res.status(404).json({error:{code:'VENDOR_NOT_FOUND',message:'This kitchen is unavailable.'}});
    const products = await prisma.product.findMany({where:{vendorId:vendor.id,available:true,isDemo:vendor.isDemo},orderBy:{name:'asc'},take:100,include:{addons:{where:{available:true},orderBy:{createdAt:'asc'}}}});
    return res.json({data:products});
  } catch(error) { return next(error); }
});

app.get('/api/v1/products/search',optionalUser,async(req:AuthRequest,res,next)=>{
  const input=z.object({q:z.string().trim().min(1).max(100)}).safeParse(req.query);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_QUERY',message:'Enter a product name to search.'}});
  const raw=input.data.q;
  const normalized=raw.toLowerCase().replace(/\s+/g,' ');
  const terms=new Set([normalized]);
  if(/\bspageth?i?t\b/.test(normalized)||/\bspagetti\b/.test(normalized))terms.add('spaghetti');
  try{
    const isDemo=req.auth?.demoAccess===true;
    const where:Prisma.ProductWhereInput={available:true,isDemo,vendor:{status:VendorStatus.APPROVED,isOpen:true,isDemo},OR:[...terms].flatMap(term=>[
      {name:{contains:term,mode:'insensitive' as const}},
      {description:{contains:term,mode:'insensitive' as const}},
      {category:{contains:term,mode:'insensitive' as const}},
    ])};
    const [products,paymentSettings]=await Promise.all([
      prisma.product.findMany({where,orderBy:{name:'asc'},take:60,include:{vendor:{select:{id:true,name:true,address:true,logoUrl:true,coverImageUrl:true,isDemo:true,fulfillmentMode:true,latitude:true,longitude:true,products:{where:{available:true},select:{category:true},take:1}}}}}),
      getPaymentFeeSettings(),
    ]);
    const data=products.map(({vendor,...product})=>({
      product:{id:product.id,name:product.name,description:product.description,category:product.category,priceMinor:product.priceMinor,imageUrl:product.imageUrl,stock:product.stock},
      vendor:{id:vendor.id,name:vendor.name,description:'',address:vendor.address,logoUrl:vendor.logoUrl,coverImageUrl:vendor.coverImageUrl,isOpen:true,isDemo:vendor.isDemo,fulfillmentMode:vendor.fulfillmentMode,latitude:vendor.latitude===null?null:Number(vendor.latitude),longitude:vendor.longitude===null?null:Number(vendor.longitude),cuisine:vendor.products[0]?.category??'Local store',neighborhood:vendor.address,eta:'Estimate at checkout',fee:Math.round(paymentSettings.baseDeliveryFeeMinor/100),rating:null,image:vendor.coverImageUrl??vendor.logoUrl??'',open:true,demo:vendor.isDemo},
    }));
    return res.json({data});
  }catch(error){return next(error);}
});

const orderItemsSchema = z.array(z.object({productId:z.string().min(1),quantity:z.number().int().min(1).max(20),addons:z.array(z.object({addonId:z.string().min(1),quantity:z.number().int().min(1).max(20)})).max(20).optional()})).min(1).max(30);
const quoteOrderSchema = z.object({vendorId:z.string().min(1),addressId:z.string().min(1),items:orderItemsSchema}).refine(v=>new Set(v.items.map(x=>x.productId)).size===v.items.length,{message:'Each product may appear only once.'}).refine(v=>v.items.every(item=>new Set((item.addons??[]).map(addon=>addon.addonId)).size===(item.addons??[]).length),{message:'Each product extra may appear only once per item.'});
const createOrderSchema = z.object({vendorId:z.string().min(1),addressId:z.string().min(1),vendorNotes:z.string().trim().max(500).optional(),riderNotes:z.string().trim().max(500).optional(),deliveryNotes:z.string().trim().max(500).optional(),idempotencyKey:z.string().uuid(),items:orderItemsSchema}).refine(v=>new Set(v.items.map(x=>x.productId)).size===v.items.length,{message:'Each product may appear only once.'}).refine(v=>v.items.every(item=>new Set((item.addons??[]).map(addon=>addon.addonId)).size===(item.addons??[]).length),{message:'Each product extra may appear only once per item.'});

async function getPaymentFeeSettings(db: PrismaClient | Prisma.TransactionClient = prisma) {
  const row = await db.paymentSettings.findUnique({
    where: { id: 'default' },
    select: {
      baseDeliveryFeeMinor: true,
      deliveryFeePerKmMinor: true,
      serviceFeeMinor: true,
      updatedAt: true,
      updatedBy: { select: { id: true, name: true, email: true } },
    },
  });
  const fees = resolvePaymentFeeSettings(row);
  return {
    ...fees,
    isDefault: !row,
    defaults: DEFAULT_PAYMENT_FEE_SETTINGS,
    updatedAt: row?.updatedAt ?? null,
    updatedBy: row?.updatedBy ?? null,
  };
}

async function prepareOrderQuote(userId:string,demoAccess:boolean,input:{vendorId:string;addressId:string;items:z.infer<typeof orderItemsSchema>}) {
  const [vendor,address,paymentSettings] = await Promise.all([
    prisma.vendor.findFirst({where:{id:input.vendorId,status:VendorStatus.APPROVED,isOpen:true}}),
    prisma.address.findFirst({where:{id:input.addressId,userId}}),
    getPaymentFeeSettings(),
  ]);
  if(!vendor) throw Object.assign(new Error('This kitchen cannot accept orders right now.'),{status:409,code:'VENDOR_UNAVAILABLE'});
  if(vendor.isDemo&&!demoAccess) throw Object.assign(new Error('This kitchen cannot accept orders right now.'),{status:404,code:'VENDOR_UNAVAILABLE'});
  if(await cancellationCount(vendor.ownerId)>=cancellationLimits.VENDOR) throw Object.assign(new Error('This vendor has reached todayâ€™s cancellation limit and cannot accept new orders today.'),{status:409,code:'VENDOR_DAILY_CANCELLATION_LIMIT'});
  if(!address) throw Object.assign(new Error('Choose one of your saved delivery addresses.'),{status:400,code:'INVALID_ADDRESS'});
  const ids = input.items.map(item=>item.productId);
  const products = await prisma.product.findMany({where:{id:{in:ids},vendorId:vendor.id,available:true,isDemo:vendor.isDemo}});
  if(products.length !== ids.length) throw Object.assign(new Error('A selected item is no longer available.'),{status:409,code:'ITEM_UNAVAILABLE'});
  for(const item of input.items) {
    const product = products.find(p=>p.id===item.productId)!;
    if(product.stock !== null && product.stock < item.quantity) throw Object.assign(new Error(`${product.name} does not have enough stock.`),{status:409,code:'OUT_OF_STOCK'});
  }
  const addonIds=input.items.flatMap(item=>(item.addons??[]).map(addon=>addon.addonId));
  const addons=addonIds.length?await prisma.productAddon.findMany({where:{id:{in:addonIds},available:true,productId:{in:ids}}}):[];
  for(const item of input.items)for(const choice of item.addons??[])if(!addons.some(addon=>addon.id===choice.addonId&&addon.productId===item.productId))throw Object.assign(new Error('A selected extra is no longer available for this item.'),{status:409,code:'ADDON_UNAVAILABLE'});
  const deliveryDistanceMeters=await estimateRouteDistanceMeters(vendor,address);
  const deliveryFeeMinor=deliveryDistanceMeters===null?paymentSettings.baseDeliveryFeeMinor:calculateDeliveryFeeMinor(deliveryDistanceMeters,paymentSettings);
  let amounts:{subtotalMinor:number;deliveryFeeMinor:number;serviceFeeMinor:number;totalMinor:number};
  try {
    amounts=calculateOrderAmounts(input.items.map(item=>({priceMinor:products.find(p=>p.id===item.productId)!.priceMinor,quantity:item.quantity,addons:(item.addons??[]).map(choice=>({priceMinor:addons.find(addon=>addon.id===choice.addonId)!.priceMinor,quantity:choice.quantity}))})),deliveryFeeMinor,paymentSettings.serviceFeeMinor);
  } catch {
    throw Object.assign(new Error('Order total is outside the supported range.'),{status:400,code:'ORDER_TOTAL_INVALID'});
  }
  return {vendor,address,products,addons,deliveryDistanceMeters,...amounts};
}

app.post('/api/v1/orders/quote',requireUser,requireRole(Role.CUSTOMER),async (req:AuthRequest,res,next)=>{
  const input=quoteOrderSchema.safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_ORDER',message:'Review the items and delivery details.'}});
  try{
    const quote=await prepareOrderQuote(req.auth!.userId,req.auth?.demoAccess===true,input.data);
    return res.json({data:{subtotalMinor:quote.subtotalMinor,deliveryFeeMinor:quote.deliveryFeeMinor,serviceFeeMinor:quote.serviceFeeMinor,totalMinor:quote.totalMinor,deliveryDistanceMeters:quote.deliveryDistanceMeters}});
  }catch(error){
    const failure=error as Error&{status?:number;code?:string};
    if(failure.status)return res.status(failure.status).json({error:{code:failure.code??'ORDER_QUOTE_FAILED',message:failure.message}});
    return next(error);
  }
});

app.post('/api/v1/orders',requireUser,requireRole(Role.CUSTOMER),async (req:AuthRequest,res,next) => {
  const input = createOrderSchema.safeParse(req.body);
  if(!input.success) return res.status(400).json({error:{code:'INVALID_ORDER',message:'Review the items and delivery details.'}});
  try {
    if(await cancellationCount(req.auth!.userId)>=cancellationLimits.CUSTOMER)return res.status(429).json({error:{code:'DAILY_CANCELLATION_LIMIT',message:'You reached todayâ€™s cancellation limit and cannot place another order today.'}});
    const prior = await prisma.order.findUnique({where:{idempotencyKey:input.data.idempotencyKey},include:{items:true}});
    if(prior) return prior.customerId === req.auth!.userId ? res.json({data:prior,replayed:true}) : res.status(409).json({error:{code:'IDEMPOTENCY_CONFLICT',message:'This request key is already in use.'}});
    const {vendor,address,products,addons,subtotalMinor,deliveryFeeMinor,serviceFeeMinor,deliveryDistanceMeters,totalMinor} = await prepareOrderQuote(req.auth!.userId,req.auth?.demoAccess===true,input.data);
    const mockPayment = shouldUseMockCheckout(vendor.isDemo,req.auth?.demoAccess===true);
    const order = await prisma.$transaction(async tx=>{
      for(const item of input.data.items) {
        const product = products.find(p=>p.id===item.productId)!;
        if(product.stock !== null) {
          const changed = await tx.product.updateMany({where:{id:product.id,stock:{gte:item.quantity}},data:{stock:{decrement:item.quantity}}});
          if(changed.count !== 1) throw new Error('STOCK_CONFLICT');
        }
      }
      const created = await tx.order.create({data:{customerId:req.auth!.userId,vendorId:vendor.id,addressId:address.id,vendorNotes:input.data.vendorNotes||null,deliveryNotes:input.data.riderNotes||input.data.deliveryNotes||null,subtotalMinor,deliveryFeeMinor,serviceFeeMinor,deliveryDistanceMeters,totalMinor,idempotencyKey:input.data.idempotencyKey,isDemo:mockPayment,status:mockPayment?OrderStatus.CONFIRMED:OrderStatus.PENDING_PAYMENT,items:{create:input.data.items.map(item=>{const p=products.find(row=>row.id===item.productId)!;return {productId:p.id,nameSnapshot:p.name,unitPriceMinor:p.priceMinor,quantity:item.quantity,addons:{create:(item.addons??[]).map(choice=>{const addon=addons.find(row=>row.id===choice.addonId)!;return{nameSnapshot:addon.name,unitPriceMinor:addon.priceMinor,quantity:choice.quantity};})}};})},events:{create:{status:mockPayment?OrderStatus.CONFIRMED:OrderStatus.PENDING_PAYMENT,actorId:req.auth!.userId,note:mockPayment?'Development mock checkout':'Awaiting payment'}}},include:{items:{include:{addons:true}}}});
      if(mockPayment)await tx.payment.create({data:{orderId:created.id,amountMinor:created.totalMinor,status:'SUCCEEDED',provider:'development-mock',providerReference:`demo_${created.id}`,isDemo:true}});
      return created;
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
    emitOrderStatusNotification(order.id,order.status);
    return res.status(201).json({data:order,paymentMode:mockPayment?'development-mock':'payment-required'});
  } catch(error) {
    const failure=error as Error&{status?:number;code?:string};
    if(failure.status)return res.status(failure.status).json({error:{code:failure.code??'ORDER_FAILED',message:failure.message}});
    if(error instanceof Error && error.message === 'STOCK_CONFLICT') return res.status(409).json({error:{code:'OUT_OF_STOCK',message:'Stock changed while placing this order. Refresh and try again.'}});
    if(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const existing = await prisma.order.findUnique({where:{idempotencyKey:input.data.idempotencyKey},include:{items:true}});
      if(existing?.customerId === req.auth!.userId) return res.json({data:existing,replayed:true});
      return res.status(409).json({error:{code:'ORDER_CONFLICT',message:'This order request conflicts with an existing order.'}});
    }
    return next(error);
  }
});

app.post('/api/v1/orders/:orderId/pay',requireUser,requireRole(Role.CUSTOMER),async(req:AuthRequest,res,next)=>{
  const input=z.object({method:z.enum(['wallet','paystack'])}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_PAYMENT_METHOD',message:'Choose wallet or Paystack payment.'}});
  try {
    const order=await prisma.order.findFirst({where:{id:routeParam(req,'orderId'),customerId:req.auth!.userId},select:{id:true,status:true,totalMinor:true,isDemo:true,customer:{select:{email:true}}}});
    if(!order)return res.status(404).json({error:{code:'ORDER_NOT_FOUND',message:'Order not found.'}});
    if(order.status===OrderStatus.CONFIRMED)return res.json({data:{orderId:order.id,status:order.status,replayed:true}});
    if(!shouldAllowOrderPayment(order.status))return res.status(409).json({error:{code:'ORDER_NOT_PAYABLE',message:'This order can no longer be paid.'}});
    if(input.data.method==='wallet'){
      const result=await debitWalletForOrder(req.auth!.userId,order.id,order.totalMinor);
      if(!result.paid){
        if(result.replayed)return res.json({data:{orderId:order.id,status:OrderStatus.CONFIRMED,replayed:true}});
        const wallet=await ensureWallet(req.auth!.userId,Role.CUSTOMER);
        return res.status(409).json({error:{code:'INSUFFICIENT_WALLET_BALANCE',message:'Your wallet balance is too low for this order.',details:{balanceMinor:wallet.balanceMinor,shortfallMinor:Math.max(0,order.totalMinor-wallet.balanceMinor)}}});
      }
      const updated=await prisma.order.findUniqueOrThrow({where:{id:order.id},select:{status:true,vendor:{select:{fulfillmentMode:true}}}});
      if(updated.vendor.fulfillmentMode==='ADMIN_ERRAND')await dispatchWaitingDeliveries();
      emitOrderStatusNotification(order.id,updated.status);
      return res.json({data:{orderId:order.id,status:updated.status,method:'wallet',balanceMinor:result.balanceMinor}});
    }
    if(!order.customer.email)return res.status(409).json({error:{code:'EMAIL_REQUIRED',message:'Add an email address before paying with Paystack.'}});
    const reference=`order_${order.id}_${randomBytes(10).toString('hex')}`;
    const authorization=await initializePaystackTransaction({email:order.customer.email,amountMinor:order.totalMinor,reference,metadata:{purpose:'order_payment',orderId:order.id,userId:req.auth!.userId}},paystackSecret());
    await prisma.payment.create({data:{orderId:order.id,amountMinor:order.totalMinor,status:'PENDING',provider:'paystack',providerReference:reference}});
    return res.json({data:{orderId:order.id,method:'paystack',...authorization}});
  } catch(error) {
    if(error instanceof PaystackError)return res.status(503).json({error:{code:'PAYSTACK_UNAVAILABLE',message:error.message}});
    if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002')return res.status(409).json({error:{code:'PAYMENT_ALREADY_INITIALIZED',message:'A payment has already been initialized. Refresh this order before trying again.'}});
    return next(error);
  }
});

app.post('/api/v1/orders/:orderId/pay/verify',requireUser,requireRole(Role.CUSTOMER),async(req:AuthRequest,res,next)=>{
  const input=z.object({reference:z.string().min(1).max(160)}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_PAYMENT_REFERENCE',message:'A valid Paystack payment reference is required.'}});
  try{
    const order=await prisma.order.findFirst({where:{id:routeParam(req,'orderId'),customerId:req.auth!.userId},select:{id:true,status:true,totalMinor:true}});
    if(!order)return res.status(404).json({error:{code:'ORDER_NOT_FOUND',message:'Order not found.'}});
    if(order.status===OrderStatus.CONFIRMED)return res.json({data:{orderId:order.id,status:order.status,confirmed:true}});
    if(!shouldAllowOrderPayment(order.status))return res.status(409).json({error:{code:'ORDER_NOT_PAYABLE',message:'This order can no longer be paid.'}});
    const payment=await prisma.payment.findUnique({where:{providerReference:input.data.reference},select:{id:true,orderId:true,amountMinor:true,provider:true}});
    if(!payment||payment.provider!=='paystack'||payment.orderId!==order.id||payment.amountMinor!==order.totalMinor)return res.status(404).json({error:{code:'PAYMENT_NOT_FOUND',message:'This Paystack payment does not belong to the order.'}});
    const verified=await verifyPaystackTransaction(input.data.reference,paystackSecret());
    if(verified.status!=='success')return res.status(202).json({data:{orderId:order.id,status:verified.status,confirmed:false}});
    if(verified.reference!==input.data.reference||verified.amountMinor!==order.totalMinor||verified.metadata.purpose!=='order_payment'||verified.metadata.orderId!==order.id||verified.metadata.userId!==req.auth!.userId)return res.status(409).json({error:{code:'PAYMENT_MISMATCH',message:'Paystack could not verify this payment for the order.'}});
    const confirmed=await prisma.$transaction(async tx=>{
      const orderOwner=await tx.order.findFirst({where:{id:order.id,customerId:req.auth!.userId},select:{id:true}});if(!orderOwner)throw new Error('ORDER_STATE_CHANGED');
      const result=await confirmPaidOrderInTx(tx,order.id,req.auth!.userId);
      await tx.payment.update({where:{id:payment.id},data:{status:'SUCCEEDED'}});
      return result;
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
    if(confirmed.errand)await dispatchWaitingDeliveries();
    emitOrderStatusNotification(order.id,confirmed.status);
    return res.json({data:{orderId:order.id,status:confirmed.status,confirmed:true}});
  }catch(error){
    if(error instanceof PaystackError)return res.status(503).json({error:{code:'PAYSTACK_UNAVAILABLE',message:error.message}});
    if(error instanceof Error&&error.message==='ORDER_STATE_CHANGED')return res.status(409).json({error:{code:'ORDER_NOT_PAYABLE',message:'This order can no longer be paid.'}});
    if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2034')return res.status(409).json({error:{code:'PAYMENT_CONFLICT',message:'The order changed while confirming payment. Try again.'}});
    return next(error);
  }
});

app.get('/api/v1/wallet',requireUser,requireRole(Role.CUSTOMER),async(req:AuthRequest,res,next)=>{
  try { void provisionDva(req.auth!.userId); await syncTitanWallet(req.auth!.userId,Role.CUSTOMER); const wallet=await ensureWallet(req.auth!.userId,Role.CUSTOMER); return res.json({data:{balanceMinor:wallet.balanceMinor,currency:wallet.currency,status:wallet.status,dva:{accountNumber:wallet.dvaAccountNumber,accountName:wallet.dvaAccountName,bankName:wallet.dvaBankName,bankSlug:wallet.dvaBankSlug,status:wallet.dvaStatus,error:wallet.dvaError}}}); }
  catch(error){return next(error);}
});
app.post('/api/v1/wallet/topup/initialize',requireUser,requireRole(Role.CUSTOMER),async(req:AuthRequest,res,next)=>{
  const input=z.object({amountMinor:z.number().int().min(10000).max(100_000_000),idempotencyKey:z.string().uuid().optional()}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_TOPUP',message:'Enter a wallet top-up amount of at least â‚¦100.'}});
  try {
    const user=await prisma.user.findUniqueOrThrow({where:{id:req.auth!.userId},select:{email:true}});
    if(!user.email)return res.status(409).json({error:{code:'EMAIL_REQUIRED',message:'Add an email address before topping up.'}});
    const reference=`wallet-${req.auth!.userId}-${input.data.idempotencyKey??randomBytes(10).toString('hex')}`;
    const authorization=await initializePaystackTransaction({email:user.email,amountMinor:input.data.amountMinor,reference,metadata:{purpose:'wallet_topup',userId:req.auth!.userId,amountMinor:input.data.amountMinor}},paystackSecret());
    return res.json({data:{method:'paystack',amountMinor:input.data.amountMinor,...authorization}});
  }catch(error){if(error instanceof PaystackError)return res.status(503).json({error:{code:'PAYSTACK_UNAVAILABLE',message:error.message}});return next(error);}
});
app.post('/api/v1/wallet/topup/verify',requireUser,requireRole(Role.CUSTOMER),async(req:AuthRequest,res,next)=>{
  const input=z.object({reference:z.string().trim().min(8).max(120)}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_TOPUP_REFERENCE',message:'A valid Paystack reference is required.'}});
  try{
    const verified=await verifyPaystackTransaction(input.data.reference,paystackSecret());
    if(verified.status!=='success')return res.status(202).json({data:{status:verified.status,credited:false}});
    const metadataAmount=typeof verified.metadata.amountMinor==='number'?verified.metadata.amountMinor:Number(verified.metadata.amountMinor);
    if(verified.metadata.purpose!=='wallet_topup'||verified.metadata.userId!==req.auth!.userId||!Number.isSafeInteger(metadataAmount)||metadataAmount!==verified.amountMinor)return res.status(404).json({error:{code:'TOPUP_NOT_FOUND',message:'This payment reference does not belong to your wallet.'}});
    const transactionReference=`paystack_${verified.reference}`;
    let credited=false;
    try{const resCredit=await creditWallet({userId:req.auth!.userId,role:Role.CUSTOMER,amountMinor:verified.amountMinor,reference:transactionReference,type:'TOPUP',metadata:{channel:verified.channel}});credited=resCredit.credited;}
    catch(error){if(!(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002')||!await prisma.walletTransaction.findUnique({where:{reference:transactionReference},select:{id:true}}))throw error;}
    if(credited)emitWalletCreditNotification(req.auth!.userId,verified.amountMinor,transactionReference,'TOPUP');
    const wallet=await ensureWallet(req.auth!.userId,Role.CUSTOMER);
    return res.json({data:{status:'success',credited:true,balanceMinor:wallet.balanceMinor}});
  }catch(error){if(error instanceof PaystackError)return res.status(503).json({error:{code:'PAYSTACK_UNAVAILABLE',message:error.message}});return next(error);}
});
app.post('/api/v1/wallet/dva/retry',requireUser,requireRole(Role.CUSTOMER),async(req:AuthRequest,res,next)=>{
  try { const wallet=await ensureWallet(req.auth!.userId,Role.CUSTOMER);if(wallet.dvaStatus==='ACTIVE')return res.json({data:{status:'ACTIVE'}});await prisma.wallet.update({where:{id:wallet.id},data:{dvaStatus:'PENDING',dvaError:null}});void provisionDva(req.auth!.userId);return res.status(202).json({data:{status:'PENDING'}}); }
  catch(error){return next(error);}
});
app.post('/api/v1/wallet/transactions/report',requireUser,requireRole(Role.CUSTOMER),async(req:AuthRequest,res,next)=>{
  const input=z.object({amountMinor:z.number().int().min(1).max(100_000_000).optional(),transferDate:z.string().trim().max(40).optional(),narration:z.string().trim().max(160).optional(),details:z.string().trim().max(1000).optional()}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_TRANSFER_REPORT',message:'Check the transfer details and try again.'}});
  try{
    const user=await prisma.user.findUniqueOrThrow({where:{id:req.auth!.userId},select:{id:true,isDemo:true}});
    if(user.isDemo)return res.status(403).json({error:{code:'DEMO_REPORT_UNAVAILABLE',message:'Transfer reports are not available for demo accounts.'}});
    const wallet=await ensureWallet(user.id,Role.CUSTOMER);
    const description=[
      'Customer reports a successful bank transfer that is missing from the Smile wallet.',
      input.data.amountMinor?`Reported amount: ${input.data.amountMinor} minor units.`:null,
      input.data.transferDate?`Reported transfer date: ${input.data.transferDate}.`:null,
      input.data.narration?`Narration: ${input.data.narration}`:null,
      input.data.details?`Additional details: ${input.data.details}`:null,
      wallet.dvaAccountNumber?`Smile Titan account ending ${wallet.dvaAccountNumber.slice(-4)}.`:'No Titan account is currently saved on this wallet.',
    ].filter(Boolean).join('\n');
    const result=await prisma.$transaction(async tx=>{
      const ticket=await tx.supportTicket.create({data:{subject:'Missing wallet transfer',description,category:SupportTicketCategory.PAYMENT_COMPLAINT,customerId:user.id,createdById:user.id,isDemo:false},select:{id:true,createdAt:true}});
      await tx.auditLog.create({data:{actorId:user.id,action:'WALLET_TRANSFER_REPORTED',targetType:'SupportTicket',targetId:ticket.id,metadata:{amountMinor:input.data.amountMinor??null,transferDate:input.data.transferDate??null},isDemo:false}});
      return ticket;
    });
    return res.status(201).json({data:{reportId:result.id,createdAt:result.createdAt}});
  }catch(error){
    return next(error);
  }
});

app.get('/api/v1/vendor/wallet',requireUser,requireRole(Role.VENDOR),async(req:AuthRequest,res,next)=>{
  try{
    void provisionDva(req.auth!.userId,Role.VENDOR);
    const vendor=await prisma.vendor.findFirst({where:{ownerId:req.auth!.userId,status:{in:[VendorStatus.DRAFT,VendorStatus.PENDING_REVIEW,VendorStatus.APPROVED]}},select:{id:true,status:true}});
    if(!vendor)return res.status(403).json({error:{code:'VENDOR_NOT_APPROVED',message:'An approved vendor account is required.'}});
    const wallet=await ensureWallet(req.auth!.userId,Role.VENDOR);
    await syncTitanWallet(req.auth!.userId,Role.VENDOR);
    const refreshedWallet=await ensureWallet(req.auth!.userId,Role.VENDOR);
    const transactions=await prisma.walletTransaction.findMany({where:{walletId:wallet.id},orderBy:{createdAt:'desc'},take:50,select:{id:true,type:true,direction:true,status:true,amountMinor:true,balanceAfter:true,reference:true,orderId:true,createdAt:true}});
    return res.json({data:{vendorStatus:vendor.status,balanceMinor:refreshedWallet.balanceMinor,currency:refreshedWallet.currency,status:refreshedWallet.status,dva:{accountNumber:refreshedWallet.dvaAccountNumber,accountName:refreshedWallet.dvaAccountName,bankName:refreshedWallet.dvaBankName,bankSlug:refreshedWallet.dvaBankSlug,status:refreshedWallet.dvaStatus,error:refreshedWallet.dvaError},payoutAccount:{accountLast4:refreshedWallet.payoutAccountLast4,accountName:refreshedWallet.payoutAccountName,bankName:refreshedWallet.payoutBankName,bankCode:refreshedWallet.payoutBankCode,status:refreshedWallet.payoutStatus},transactions}});
  }catch(error){return next(error);}
});

app.post('/api/v1/vendor/wallet/dva/retry',requireUser,requireRole(Role.VENDOR),async(req:AuthRequest,res,next)=>{
  try{
    const vendor=await prisma.vendor.findFirst({where:{ownerId:req.auth!.userId,status:{in:[VendorStatus.DRAFT,VendorStatus.PENDING_REVIEW,VendorStatus.APPROVED]}},select:{id:true}});
    if(!vendor)return res.status(403).json({error:{code:'VENDOR_NOT_APPROVED',message:'An approved vendor account is required.'}});
    const wallet=await ensureWallet(req.auth!.userId,Role.VENDOR);
    if(wallet.dvaStatus==='ACTIVE'&&wallet.dvaAccountNumber)return res.json({data:{status:'ACTIVE'}});
    await prisma.wallet.update({where:{id:wallet.id},data:{dvaStatus:'PENDING',dvaError:null}});
    void provisionDva(req.auth!.userId,Role.VENDOR);
    return res.status(202).json({data:{status:'PENDING'}});
  }catch(error){return next(error);}
});

app.get('/api/v1/vendor/wallet/banks',requireUser,requireRole(Role.VENDOR),async(req:AuthRequest,res,next)=>{
  try{
    const vendor=await prisma.vendor.findFirst({where:{ownerId:req.auth!.userId,status:{in:[VendorStatus.DRAFT,VendorStatus.PENDING_REVIEW,VendorStatus.APPROVED]}},select:{id:true}});
    if(!vendor)return res.status(403).json({error:{code:'VENDOR_NOT_APPROVED',message:'An approved vendor account is required.'}});
    return res.json({data:await listPaystackBanks(paystackSecret())});
  }catch(error){if(error instanceof PaystackError)return res.status(503).json({error:{code:'PAYSTACK_UNAVAILABLE',message:error.message}});return next(error);}
});

app.put('/api/v1/vendor/wallet/payout-account',requireUser,requireRole(Role.VENDOR),async(req:AuthRequest,res,next)=>{
  const input=z.object({accountNumber:z.string().trim().regex(/^\d{10}$/),bankCode:z.string().trim().min(2).max(12)}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_PAYOUT_ACCOUNT',message:'Enter a valid 10 digit NUBAN account number and choose a bank.'}});
  try{
    const vendor=await prisma.vendor.findFirst({where:{ownerId:req.auth!.userId,status:{in:[VendorStatus.DRAFT,VendorStatus.PENDING_REVIEW,VendorStatus.APPROVED]}},select:{id:true}});
    if(!vendor)return res.status(403).json({error:{code:'VENDOR_NOT_APPROVED',message:'An approved vendor account is required.'}});
    const banks=await listPaystackBanks(paystackSecret());const bank=banks.find(row=>row.code===input.data.bankCode);
    if(!bank)return res.status(400).json({error:{code:'BANK_NOT_AVAILABLE',message:'Choose a supported Nigerian bank.'}});
    const resolved=await resolvePaystackBankAccount(input.data.accountNumber,input.data.bankCode,paystackSecret());
    const recipient=await createPaystackTransferRecipient({name:resolved.accountName,accountNumber:resolved.accountNumber,bankCode:input.data.bankCode},paystackSecret());
    const wallet=await ensureWallet(req.auth!.userId,Role.VENDOR);
    const updated=await prisma.wallet.update({where:{id:wallet.id},data:{payoutAccountLast4:resolved.accountNumber.slice(-4),payoutAccountName:resolved.accountName,payoutBankName:bank.name,payoutBankCode:input.data.bankCode,payoutRecipientCode:recipient.recipientCode,payoutStatus:'VERIFIED'}});
    return res.json({data:{accountLast4:updated.payoutAccountLast4,accountName:updated.payoutAccountName,bankName:updated.payoutBankName,bankCode:updated.payoutBankCode,status:updated.payoutStatus}});
  }catch(error){if(error instanceof PaystackError)return res.status(503).json({error:{code:'PAYSTACK_UNAVAILABLE',message:error.message}});return next(error);}
});

async function withdrawFromWallet(input:{userId:string;role:Extract<Role,'VENDOR'|'RIDER'>;amountMinor:number;idempotencyKey:string;prefix:'swv'|'swd';reason:string;insufficientMessage:string}) {
  const wallet=await ensureWallet(input.userId,input.role);
  if(wallet.payoutStatus!=='VERIFIED'||!wallet.payoutRecipientCode)throw Object.assign(new Error('Add and verify a Nigerian bank account before withdrawing.'),{status:409,code:'PAYOUT_ACCOUNT_REQUIRED'});
  const reference=`${input.prefix}_${createHash('sha256').update(`${input.userId}:${input.idempotencyKey}`).digest('hex').slice(0,40)}`;
  let reservationCreated=false;
  try{
    const reservation=await prisma.$transaction(async tx=>{
      const existing=await tx.walletTransaction.findUnique({where:{reference}});
      if(existing)return existing;
      const debit=await tx.wallet.updateMany({where:{id:wallet.id,status:'ACTIVE',balanceMinor:{gte:input.amountMinor}},data:{balanceMinor:{decrement:input.amountMinor}}});
      if(!debit.count)throw Object.assign(new Error(input.insufficientMessage),{status:409,code:'INSUFFICIENT_WALLET_BALANCE'});
      const updated=await tx.wallet.findUniqueOrThrow({where:{id:wallet.id},select:{balanceMinor:true}});
      return tx.walletTransaction.create({data:{walletId:wallet.id,userId:input.userId,type:'WITHDRAWAL',direction:'DEBIT',status:'PENDING',amountMinor:input.amountMinor,balanceAfter:updated.balanceMinor,reference,metadata:{recipientCode:wallet.payoutRecipientCode}}});
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
    reservationCreated=true;
    if(reservation.status==='SUCCEEDED')return {httpStatus:200,data:{status:'SUCCEEDED',reference,balanceMinor:(await prisma.wallet.findUniqueOrThrow({where:{id:wallet.id},select:{balanceMinor:true}})).balanceMinor}};
    if(reservation.status!=='PENDING')throw Object.assign(new Error('This withdrawal request has already been finalized. Start a new withdrawal if needed.'),{status:409,code:'WITHDRAWAL_ALREADY_FINAL'});
    const metadata=reservation.metadata;
    const recipientCode=metadata&&typeof metadata==='object'&&!Array.isArray(metadata)&&'recipientCode'in metadata&&typeof metadata.recipientCode==='string'?metadata.recipientCode:null;
    if(!recipientCode)throw Object.assign(new Error('The saved bank recipient for this withdrawal is unavailable.'),{status:409,code:'WITHDRAWAL_RECIPIENT_MISSING'});
    const transfer=await initiatePaystackTransfer({amountMinor:reservation.amountMinor,recipientCode,reference,reason:input.reason},paystackSecret());
    const status=transfer.status.toLowerCase()==='success'?'SUCCEEDED':'PENDING';
    const updated=await prisma.walletTransaction.update({where:{id:reservation.id},data:{status,metadata:{recipientCode,transferCode:transfer.transferCode,providerStatus:transfer.status}}});
    const currentWallet=await prisma.wallet.findUniqueOrThrow({where:{id:wallet.id},select:{balanceMinor:true}});
    return {httpStatus:status==='PENDING'?202:200,data:{status,reference:updated.reference,balanceMinor:currentWallet.balanceMinor}};
  }catch(error){
    if(error instanceof PaystackError&&reservationCreated){await settleVendorTransfer(reference,'transfer.failed');throw Object.assign(new Error('Paystack could not start the payout. The reserved amount has been returned to your wallet.'),{status:503,code:'PAYOUT_REJECTED'});}
    if(reservationCreated&&(error as {status?:number})?.status){await settleVendorTransfer(reference,'transfer.failed');}
    if(reservationCreated&&!(error as {status?:number})?.status){console.error(JSON.stringify({event:'wallet_withdrawal_confirmation_pending',reference,errorType:error instanceof Error?error.name:'unknown'}));return {httpStatus:202,data:{status:'PENDING',reference,message:'The transfer status is being confirmed.'}};}
    throw error;
  }
}

app.get('/api/v1/rider/wallet',requireUser,requireRole(Role.RIDER),async(req:AuthRequest,res,next)=>{
  try{
    void provisionDva(req.auth!.userId,Role.RIDER);
    const rider=await prisma.riderProfile.findUnique({where:{userId:req.auth!.userId},select:{id:true,status:true}});
    if(!rider)return res.status(403).json({error:{code:'RIDER_PROFILE_REQUIRED',message:'Submit a rider application first.'}});
    const wallet=await ensureWallet(req.auth!.userId,Role.RIDER);
    await syncTitanWallet(req.auth!.userId,Role.RIDER);
    const refreshedWallet=await ensureWallet(req.auth!.userId,Role.RIDER);
    const transactions=await prisma.walletTransaction.findMany({where:{walletId:wallet.id},orderBy:{createdAt:'desc'},take:50,select:{id:true,type:true,direction:true,status:true,amountMinor:true,balanceAfter:true,reference:true,orderId:true,createdAt:true}});
    return res.json({data:{riderStatus:rider.status,balanceMinor:refreshedWallet.balanceMinor,currency:refreshedWallet.currency,status:refreshedWallet.status,dva:{accountNumber:refreshedWallet.dvaAccountNumber,accountName:refreshedWallet.dvaAccountName,bankName:refreshedWallet.dvaBankName,bankSlug:refreshedWallet.dvaBankSlug,status:refreshedWallet.dvaStatus,error:refreshedWallet.dvaError},payoutAccount:{accountLast4:refreshedWallet.payoutAccountLast4,accountName:refreshedWallet.payoutAccountName,bankName:refreshedWallet.payoutBankName,bankCode:refreshedWallet.payoutBankCode,status:refreshedWallet.payoutStatus},transactions}});
  }catch(error){return next(error);}
});

app.post('/api/v1/rider/wallet/dva/retry',requireUser,requireRole(Role.RIDER),async(req:AuthRequest,res,next)=>{
  try{
    const rider=await prisma.riderProfile.findUnique({where:{userId:req.auth!.userId},select:{id:true}});
    if(!rider)return res.status(403).json({error:{code:'RIDER_PROFILE_REQUIRED',message:'Submit a rider application first.'}});
    const wallet=await ensureWallet(req.auth!.userId,Role.RIDER);
    if(wallet.dvaStatus==='ACTIVE'&&wallet.dvaAccountNumber)return res.json({data:{status:'ACTIVE'}});
    await prisma.wallet.update({where:{id:wallet.id},data:{dvaStatus:'PENDING',dvaError:null}});
    void provisionDva(req.auth!.userId,Role.RIDER);
    return res.status(202).json({data:{status:'PENDING'}});
  }catch(error){return next(error);}
});

app.post('/api/v1/rider/wallet/withdraw',requireUser,requireRole(Role.RIDER),async(req:AuthRequest,res,next)=>{
  const input=z.object({amountMinor:z.number().int().min(10000).max(100_000_000),idempotencyKey:z.string().uuid()}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_WITHDRAWAL',message:'Enter a withdrawal amount from â‚¦100 and a valid request key.'}});
  try{
    const rider=await prisma.riderProfile.findUnique({where:{userId:req.auth!.userId,status:VendorStatus.APPROVED},select:{id:true}});
    if(!rider)return res.status(403).json({error:{code:'RIDER_NOT_APPROVED',message:'An approved rider account is required.'}});
    const result=await withdrawFromWallet({userId:req.auth!.userId,role:Role.RIDER,amountMinor:input.data.amountMinor,idempotencyKey:input.data.idempotencyKey,prefix:'swd',reason:'Smile rider wallet withdrawal',insufficientMessage:'Your rider wallet balance is too low for this withdrawal.'});
    return res.status(result.httpStatus).json({data:result.data});
  }catch(error){
    const failure=error as Error&{status?:number;code?:string};
    if(failure.status)return res.status(failure.status).json({error:{code:failure.code??'WITHDRAWAL_FAILED',message:failure.message}});
    return next(error);
  }
});

app.post('/api/v1/vendor/wallet/withdraw',requireUser,requireRole(Role.VENDOR),async(req:AuthRequest,res,next)=>{
  const input=z.object({amountMinor:z.number().int().min(10000).max(100_000_000),idempotencyKey:z.string().uuid()}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_WITHDRAWAL',message:'Enter a withdrawal amount from â‚¦100 and a valid request key.'}});
  try{
    const vendor=await prisma.vendor.findFirst({where:{ownerId:req.auth!.userId,status:VendorStatus.APPROVED},select:{id:true}});
    if(!vendor)return res.status(403).json({error:{code:'VENDOR_NOT_APPROVED',message:'An approved vendor account is required.'}});
    const result=await withdrawFromWallet({userId:req.auth!.userId,role:Role.VENDOR,amountMinor:input.data.amountMinor,idempotencyKey:input.data.idempotencyKey,prefix:'swv',reason:'Smile vendor wallet withdrawal',insufficientMessage:'Your vendor wallet balance is too low for this withdrawal.'});
    return res.status(result.httpStatus).json({data:result.data});
  }catch(error){
    const failure=error as Error&{status?:number;code?:string};
    if(failure.status)return res.status(failure.status).json({error:{code:failure.code??'WITHDRAWAL_FAILED',message:failure.message}});
    return next(error);
  }
});

app.post(['/webhooks/paystack','/api/v1/webhooks/paystack'],async(req:RawRequest,res,next)=>{
  const secret=paystackSecret();
  if(!verifyPaystackSignature(req.rawBody??Buffer.from(''),req.header('x-paystack-signature'),secret))return res.status(401).json({error:{code:'INVALID_SIGNATURE',message:'Invalid Paystack webhook signature.'}});
  const payload=req.body as {event?:unknown;data?:Record<string,unknown>};const event=typeof payload.event==='string'?payload.event:'';const data=payload.data&&typeof payload.data==='object'?payload.data:{};const reference=typeof data.reference==='string'?data.reference:null;
  const eventKey=`${event}:${typeof data.id==='string'||typeof data.id==='number'?data.id:reference??createHash('sha256').update(req.rawBody??'').digest('hex')}`;
  try {
    await prisma.paystackWebhookEvent.create({data:{eventKey,event,reference,payload:req.body as Prisma.InputJsonValue}});
  } catch(error) {
    if(!(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002'))return next(error);
    const prior=await prisma.paystackWebhookEvent.findUnique({where:{eventKey},select:{processedAt:true}});
    if(prior?.processedAt)return res.status(200).json({data:{received:true,duplicate:true}});
  }
  try {
    if(reference&&['transfer.success','transfer.failed','transfer.reversed'].includes(event))await settleVendorTransfer(reference,event as 'transfer.success'|'transfer.failed'|'transfer.reversed');
    if(event==='dedicatedaccount.assign.success'){
      const dva=parsePaystackWebhookDva(data);
      if(dva.customerCode&&dva.accountNumber){
        await prisma.wallet.updateMany({
          where:{paystackCustomerCode:dva.customerCode},
          data:{
            ...(dva.dvaId?{dvaId:dva.dvaId}:{}),
            dvaAccountNumber:dva.accountNumber,
            ...(dva.accountName?{dvaAccountName:dva.accountName}:{}),
            ...(dva.bankName?{dvaBankName:dva.bankName}:{}),
            ...(dva.bankSlug?{dvaBankSlug:dva.bankSlug}:{}),
            dvaStatus:'ACTIVE',
            dvaError:null,
          },
        });
      }
    }
    if(event==='dedicatedaccount.assign.failed'){
      const dva=parsePaystackWebhookDva(data);
      if(dva.customerCode){
        await prisma.wallet.updateMany({
          where:{paystackCustomerCode:dva.customerCode,dvaStatus:{not:'ACTIVE'}},
          data:{dvaStatus:'FAILED',dvaError:'Paystack could not assign a dedicated account. Check the Paystack business configuration and retry.'},
        });
      }
    }
    if(['refund.processed','refund.failed','refund.needs-attention','refund.pending'].includes(event)){
      const refund=parsePaystackWebhookRefund(data);
      if(refund.transactionReference){
        if(event==='refund.processed')await settlePaystackRefundFromWebhook(refund.transactionReference,'processed');
        else if(event==='refund.failed'||event==='refund.needs-attention')await settlePaystackRefundFromWebhook(refund.transactionReference,'failed',`Paystack event: ${event}`);
      }
    }
    if(event==='charge.success'&&reference) {
      const verified=await verifyPaystackTransaction(reference,secret);
      if(verified.status!=='success')throw new PaystackError('Paystack verification did not confirm a successful charge.');
      const purpose=typeof verified.metadata.purpose==='string'?verified.metadata.purpose:'';
      const userId=typeof verified.metadata.userId==='string'?verified.metadata.userId:null;
      const orderId=typeof verified.metadata.orderId==='string'?verified.metadata.orderId:null;
      if(purpose==='wallet_topup'&&userId) {
        const creditReference=`paystack_${verified.reference}`;
        const result=await creditWallet({userId,role:Role.CUSTOMER,amountMinor:verified.amountMinor,reference:creditReference,type:'TOPUP',metadata:{channel:verified.channel}});
        if(result.credited)emitWalletCreditNotification(userId,verified.amountMinor,creditReference,'TOPUP');
      }
      if((verified.channel==='dedicated_nuban'&&purpose!=='wallet_topup')||(purpose===''&&Boolean(verified.customerCode))) {
        let wallet=verified.receiverAccountNumber?await prisma.wallet.findUnique({where:{dvaAccountNumber:verified.receiverAccountNumber},select:{id:true,userId:true,role:true,dvaAccountNumber:true,paystackCustomerCode:true}}):null;
        if(!wallet&&verified.customerCode)wallet=await prisma.wallet.findUnique({where:{paystackCustomerCode:verified.customerCode},select:{id:true,userId:true,role:true,dvaAccountNumber:true,paystackCustomerCode:true}});
        if(wallet&&isWalletRole(wallet.role))await reconcileTitanTransaction({...wallet,role:wallet.role as WalletRole},verified.reference,verified);
      }
      if(purpose==='order_payment'&&userId&&orderId) {
        const outcome=await prisma.$transaction(async tx=>{
          const payment=await tx.payment.findUnique({where:{providerReference:verified.reference}});
          if(!payment||payment.orderId!==orderId||payment.amountMinor!==verified.amountMinor)throw new PaystackError('Payment reference does not match its order.');
          const order=await tx.order.findUnique({where:{id:orderId},select:{id:true,customerId:true,status:true,vendor:{select:{fulfillmentMode:true}}}});
          if(!order||order.customerId!==userId)throw new PaystackError('Order does not belong to payment user.');
          if(shouldAllowOrderPayment(order.status)){
            const confirmation=await confirmPaidOrderInTx(tx,orderId,userId);
            await tx.payment.update({where:{id:payment.id},data:{status:'SUCCEEDED'}});
            return {action:'confirmed',paymentId:payment.id,status:confirmation.status,errand:confirmation.errand} as const;
          }
          if(isCancelledOrRefundOrderStatus(order.status)){
            if(payment.status==='REFUNDED')return {action:'noop',paymentId:payment.id} as const;
            await tx.payment.update({where:{id:payment.id},data:{status:'REFUND_PENDING'}});
            if(order.status===OrderStatus.CANCELLED||order.status===OrderStatus.REJECTED){
              await tx.order.update({where:{id:orderId},data:{status:OrderStatus.REFUND_PENDING}});
              await tx.orderStatusEvent.create({data:{orderId,status:OrderStatus.REFUND_PENDING,actorId:userId,note:'Late Paystack payment received after cancellation; initiating refund'}});
            }
            return {action:'refund',paymentId:payment.id} as const;
          }
          await tx.payment.update({where:{id:payment.id},data:{status:'SUCCEEDED'}});
          return {action:'noop',paymentId:payment.id} as const;
        },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
        if(outcome.action==='confirmed'){
          if(outcome.errand)await dispatchWaitingDeliveries();
          emitOrderStatusNotification(orderId,outcome.status);
        }
        if(outcome.action==='refund'){
          emitOrderStatusNotification(orderId,OrderStatus.REFUND_PENDING);
          await initiatePaystackRefundForOrder({orderId,paymentId:outcome.paymentId,providerReference:verified.reference,amountMinor:verified.amountMinor,actorId:userId,reason:'Automatic refund for cancelled order'});
        }
      }
    }
    if(event==='charge.failed'&&reference){
      const failed=await prisma.payment.updateMany({where:{providerReference:reference,status:'PENDING'},data:{status:'FAILED'}});
      if(failed.count){
        const payment=await prisma.payment.findUnique({where:{providerReference:reference},select:{orderId:true}});
        if(payment){
          const otherActive=await prisma.payment.count({where:{orderId:payment.orderId,status:{in:['PENDING','SUCCEEDED']}}});
          if(!otherActive){
            await prisma.order.updateMany({where:{id:payment.orderId,status:OrderStatus.PENDING_PAYMENT},data:{status:OrderStatus.PAYMENT_FAILED}});
          }
          emitOrderStatusNotification(payment.orderId,OrderStatus.PAYMENT_FAILED);
        }
      }
    }
    await prisma.paystackWebhookEvent.update({where:{eventKey},data:{processedAt:new Date()}});
    return res.json({data:{received:true}});
  } catch(error) { console.error(JSON.stringify({event:'paystack_webhook_processing_failed',eventKey,errorType:error instanceof Error?error.name:'unknown'}));return res.status(500).json({error:{code:'WEBHOOK_PROCESSING_FAILED',message:'Webhook processing will be retried.'}}); }
});

async function cancelOrderForRole(orderId:string,userId:string,role:CancellationRole,reason:typeof cancellationReasons[number],details?:string){
  const owner=role==='VENDOR'?await prisma.vendor.findFirst({where:{ownerId:userId,status:VendorStatus.APPROVED},select:{id:true}}):null;
  if(role==='VENDOR'&&!owner)throw Object.assign(new Error('An approved vendor account is required.'),{status:403,code:'VENDOR_NOT_APPROVED'});
  const rider=role==='RIDER'?await prisma.riderProfile.findUnique({where:{userId}}):null;
  if(role==='RIDER'&&(!rider||rider.status!==VendorStatus.APPROVED))throw Object.assign(new Error('An approved rider account is required.'),{status:403,code:'RIDER_NOT_APPROVED'});
  const order=await prisma.order.findFirst({where:{...(role==='RIDER'?{delivery:{is:{id:orderId,assignedRiderId:rider!.id}}}:{id:orderId}),...(role==='CUSTOMER'?{customerId:userId}:{}),...(owner?{vendorId:owner.id}:{})},include:{items:{select:{productId:true,quantity:true}},vendor:{select:{fulfillmentMode:true}},errandPurchase:true,delivery:{select:{id:true,status:true,assignedRiderId:true,assignedRider:{select:{userId:true}}}}}});
  if(!order)throw Object.assign(new Error('This order was not found or is not assigned to you.'),{status:404,code:'ORDER_NOT_FOUND'});
  const cancellableStatuses:OrderStatus[]=[OrderStatus.PENDING_PAYMENT,OrderStatus.PAYMENT_FAILED,OrderStatus.CONFIRMED,OrderStatus.ACCEPTED_BY_VENDOR,OrderStatus.PREPARING,OrderStatus.READY_FOR_PICKUP,OrderStatus.RIDER_ASSIGNED,OrderStatus.PICKED_UP];
  if(role==='CUSTOMER'&&reason!=='OUT_OF_STOCK'?!canCustomerCancelOrder(order.status):!cancellableStatuses.includes(order.status))throw Object.assign(new Error('This order can no longer be cancelled.'),{status:409,code:'ORDER_NOT_CANCELLABLE'});
  if(role!=='RIDER'&&order.status===OrderStatus.PICKED_UP)throw Object.assign(new Error('The order can no longer be cancelled after rider pickup.'),{status:409,code:'ORDER_NOT_CANCELLABLE'});
  if(role==='RIDER'&&(!order.delivery||!activeDeliveryStatuses.includes(order.delivery.status)))throw Object.assign(new Error('Only an active delivery assigned to you can be cancelled.'),{status:409,code:'DELIVERY_NOT_CANCELLABLE'});
  const range=nigeriaDayRange();
  const refundOutcome=await prisma.$transaction(async tx=>{
    const count=await tx.orderStatusEvent.count({where:{actorId:userId,status:OrderStatus.CANCELLED,createdAt:range,note:{not:{startsWith:'Cancelled: Out of stock'}}}});
    if(reason!=='OUT_OF_STOCK'&&count>=cancellationLimits[role])throw Object.assign(new Error(`You reached todayâ€™s ${cancellationLimits[role]} cancellation limit.`),{status:429,code:'DAILY_CANCELLATION_LIMIT'});
    if(role==='RIDER'&&reason!=='OUT_OF_STOCK'){
      const lifetimeCount=await tx.orderStatusEvent.count({where:{actorId:userId,status:OrderStatus.CANCELLED,note:{not:{startsWith:'Cancelled: Out of stock'}}}});
      if(lifetimeCount>=5)throw Object.assign(new Error('Your rider account is suspended after five cancelled deliveries. You can submit an appeal for admin review.'),{status:403,code:'RIDER_CANCELLATION_BAN'});
    }
    const changed=await tx.order.updateMany({where:{id:order.id,status:order.status},data:{status:OrderStatus.CANCELLED}});
    if(!changed.count)throw Object.assign(new Error('The order changed. Refresh and try again.'),{status:409,code:'ORDER_STATE_CONFLICT'});
    if(reason!=='OUT_OF_STOCK'&&order.status!==OrderStatus.PICKED_UP)for(const item of order.items)await tx.product.updateMany({where:{id:item.productId,stock:{not:null}},data:{stock:{increment:item.quantity}}});
    if(order.delivery){
      await tx.delivery.updateMany({where:{id:order.delivery.id,status:{in:[DeliveryStatus.OFFERING,DeliveryStatus.UNASSIGNED,DeliveryStatus.ASSIGNED,DeliveryStatus.PICKED_UP]}},data:{status:DeliveryStatus.EXCEPTION,assignedRiderId:null}});
      await tx.riderOffer.updateMany({where:{deliveryId:order.delivery.id,status:RiderOfferStatus.PENDING},data:{status:RiderOfferStatus.EXPIRED}});
    }
    if(order.vendor.fulfillmentMode==='ADMIN_ERRAND'&&order.errandPurchase){
      const issued=order.errandPurchase.status===ErrandPurchaseStatus.ISSUED;
      await tx.errandPurchaseTransfer.updateMany({where:{orderId:order.id,status:{in:[ErrandPurchaseStatus.RESERVED,ErrandPurchaseStatus.ISSUED]}},data:issued?{status:ErrandPurchaseStatus.RECOVERY_REQUIRED,recoveryNote:cancellationNote(reason,details)}:{status:ErrandPurchaseStatus.REFUNDED,recoveredAt:new Date(),recoveryNote:cancellationNote(reason,details)}});
    }
    await tx.orderStatusEvent.create({data:{orderId:order.id,status:OrderStatus.CANCELLED,actorId:userId,note:cancellationNote(reason,details)}});
    if(role==='RIDER'){
      const lifetimeCount=await tx.orderStatusEvent.count({where:{actorId:userId,status:OrderStatus.CANCELLED,note:{not:{startsWith:'Cancelled: Out of stock'}}}});
      if(lifetimeCount>=5)await tx.riderProfile.updateMany({where:{userId,status:VendorStatus.APPROVED},data:{status:VendorStatus.SUSPENDED,available:false}});
    }
    return refundPaidOrderInTx(tx,{orderId:order.id,customerId:order.customerId,actorId:userId,reason:cancellationNote(reason,details)});
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
  if(order.delivery)await dispatchWaitingDeliveries();
  emitOrderStatusNotification(order.id,OrderStatus.CANCELLED,order.delivery?.assignedRider?.userId);
  let finalStatus:OrderStatus=OrderStatus.CANCELLED;
  if(refundOutcome.kind==='wallet'){
    finalStatus=OrderStatus.REFUNDED;
    emitOrderStatusNotification(order.id,OrderStatus.REFUNDED);
    emitWalletCreditNotification(refundOutcome.userId,refundOutcome.amountMinor,refundOutcome.reference,'REFUND',order.id);
  }else if(refundOutcome.kind==='paystack'){
    finalStatus=OrderStatus.REFUND_PENDING;
    emitOrderStatusNotification(order.id,OrderStatus.REFUND_PENDING);
    const refundResult=await initiatePaystackRefundForOrder({orderId:order.id,paymentId:refundOutcome.paymentId,providerReference:refundOutcome.providerReference,amountMinor:refundOutcome.amountMinor,actorId:userId,reason:cancellationNote(reason,details)});
    if(refundResult.status==='processed')finalStatus=OrderStatus.REFUNDED;
  }
  return {id:order.id,status:finalStatus,reason,details:details??null};
}
async function cancellationRoute(req:AuthRequest,res:import('express').Response,next:import('express').NextFunction,role:CancellationRole){
  const input=cancellationInput(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_CANCELLATION_REASON',message:input.error.issues[0]?.message??'Choose a cancellation reason.'}});
  const allowed:Record<CancellationRole,readonly string[]>={CUSTOMER:['OUT_OF_STOCK','NO_LONGER_INTERESTED','ORDERED_BY_MISTAKE','DELIVERY_TAKING_TOO_LONG','OTHER'],VENDOR:['OUT_OF_STOCK','NOT_AVAILABLE','PRICE_CHANGED','OTHER'],RIDER:['OUT_OF_STOCK','VEHICLE_BREAKDOWN','EMERGENCY','OTHER']};
  if(!allowed[role].includes(input.data.reason))return res.status(400).json({error:{code:'INVALID_CANCELLATION_REASON',message:'Choose a reason available for your account.'}});
  try{return res.json({data:await cancelOrderForRole(routeParam(req,'orderId')||routeParam(req,'deliveryId'),req.auth!.userId,role,input.data.reason,input.data.details)});}
  catch(error){const failure=error as Error&{status?:number;code?:string};if(failure.status)return res.status(failure.status).json({error:{code:failure.code??'CANCELLATION_FAILED',message:failure.message}});if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2034')return res.status(409).json({error:{code:'CANCELLATION_CONFLICT',message:'The order changed while cancelling. Refresh and try again.'}});return next(error);}
}
app.post('/api/v1/orders/:orderId/cancel',requireUser,requireRole(Role.CUSTOMER),(req:AuthRequest,res,next)=>cancellationRoute(req,res,next,'CUSTOMER'));
app.post('/api/v1/vendor/orders/:orderId/cancel',requireUser,requireRole(Role.VENDOR),(req:AuthRequest,res,next)=>cancellationRoute(req,res,next,'VENDOR'));
app.post('/api/v1/rider/deliveries/:deliveryId/cancel',requireUser,requireRole(Role.RIDER),(req:AuthRequest,res,next)=>cancellationRoute(req,res,next,'RIDER'));

app.post('/api/v1/rider/appeals',requireUser,requireRole(Role.RIDER),async(req:AuthRequest,res,next)=>{
  const input=z.object({message:z.string().trim().min(20).max(1000)}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_APPEAL',message:'Explain your appeal in at least 20 characters.'}});
  try{
    const rider=await prisma.riderProfile.findUnique({where:{userId:req.auth!.userId},select:{id:true,status:true}});
    if(!rider||rider.status!==VendorStatus.SUSPENDED)return res.status(409).json({error:{code:'APPEAL_UNAVAILABLE',message:'Only suspended riders can appeal.'}});
    const existing=await prisma.riderAppeal.findFirst({where:{riderId:rider.id,status:'PENDING'}});
    if(existing)return res.status(409).json({error:{code:'APPEAL_PENDING',message:'You already have an appeal awaiting review.'}});
    const data=await prisma.riderAppeal.create({data:{riderId:rider.id,message:input.data.message}});
    return res.status(201).json({data});
  }catch(error){return next(error);}
});

async function findActiveChatDelivery(orderId:string,userId:string){
  return prisma.delivery.findFirst({
    where:{
      orderId,
      status:{in:activeDeliveryStatuses},
      OR:[
        {order:{is:{customerId:userId}}},
        {order:{is:{vendor:{is:{ownerId:userId}}}}},
        {assignedRider:{is:{userId}}},
      ],
    },
    select:{id:true,orderId:true,status:true,order:{select:{customerId:true,vendor:{select:{ownerId:true}}}},assignedRider:{select:{userId:true}}},
  });
}
function vendorChatMessageResponse(message:{id:string;clientMessageId:string;sender:ChatSender;text:string;createdAt:Date},vendorId:string){
  return{id:message.id,clientMessageId:message.clientMessageId,orderId:vendorId,sender:message.sender===ChatSender.VENDOR?'vendor':'customer',text:message.text,createdAt:message.createdAt.toISOString(),status:'sent' as const};
}
app.get('/api/v1/chat/vendors/:vendorId/messages',requireUser,requireRole(Role.CUSTOMER),async(req:AuthRequest,res,next)=>{
  try{const vendor=await prisma.vendor.findFirst({where:{id:routeParam(req,'vendorId'),status:VendorStatus.APPROVED},select:{id:true}});if(!vendor)return res.status(404).json({error:{code:'VENDOR_NOT_FOUND',message:'This store is unavailable.'}});const rows=await prisma.vendorChatMessage.findMany({where:{vendorId:vendor.id,customerId:req.auth!.userId},orderBy:[{createdAt:'asc'},{id:'asc'}],take:100,select:{id:true,clientMessageId:true,sender:true,text:true,createdAt:true}});return res.json({data:rows.map(message=>vendorChatMessageResponse(message,vendor.id))});}catch(error){return next(error);}
});
app.post('/api/v1/chat/vendors/:vendorId/messages',requireUser,requireRole(Role.CUSTOMER),async(req:AuthRequest,res,next)=>{
  const input=chatMessageInput.safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_CHAT_MESSAGE',message:'Enter a message of up to 2,000 characters.'}});
  try{const vendor=await prisma.vendor.findFirst({where:{id:routeParam(req,'vendorId'),status:VendorStatus.APPROVED},select:{id:true,ownerId:true}});if(!vendor)return res.status(404).json({error:{code:'VENDOR_NOT_FOUND',message:'This store is unavailable.'}});const message=await prisma.vendorChatMessage.upsert({where:{vendorId_customerId_senderId_clientMessageId:{vendorId:vendor.id,customerId:req.auth!.userId,senderId:req.auth!.userId,clientMessageId:input.data.clientMessageId}},update:{},create:{vendorId:vendor.id,customerId:req.auth!.userId,senderId:req.auth!.userId,sender:ChatSender.CUSTOMER,clientMessageId:input.data.clientMessageId,text:input.data.text},select:{id:true,clientMessageId:true,sender:true,text:true,createdAt:true}});void createNotifications(prisma,[{userId:vendor.ownerId,role:Role.VENDOR,title:'New message from a customer',body:'Open your store messages to reply to a pre-order question.',type:'VENDOR_CHAT_MESSAGE',chatPartnerId:req.auth!.userId,eventKey:`vendor-chat:${vendor.id}:${req.auth!.userId}:${input.data.clientMessageId}`}]).catch(error=>logNotificationError('vendor_chat_notification_failed',error));return res.json({data:vendorChatMessageResponse(message,vendor.id)});}catch(error){return next(error);}
});
app.get('/api/v1/vendor/chat/threads',requireUser,requireRole(Role.VENDOR),async(req:AuthRequest,res,next)=>{
  try{const vendor=await prisma.vendor.findFirst({where:{ownerId:req.auth!.userId,fulfillmentMode:'STANDARD'},select:{id:true}});if(!vendor)return res.status(403).json({error:{code:'VENDOR_NOT_APPROVED',message:'A vendor profile is required.'}});const rows=await prisma.vendorChatMessage.findMany({where:{vendorId:vendor.id},orderBy:[{createdAt:'desc'},{id:'desc'}],take:500,include:{customer:{select:{id:true,name:true,publicId:true}}}});const latest=new Map<string,typeof rows[number]>();for(const row of rows)if(!latest.has(row.customerId))latest.set(row.customerId,row);return res.json({data:[...latest.values()].map(row=>({customerId:row.customerId,customerName:row.customer.name,customerPublicId:row.customer.publicId,lastMessage:vendorChatMessageResponse(row,vendor.id)}))});}catch(error){return next(error);}
});
app.get('/api/v1/vendor/chat/:customerId/messages',requireUser,requireRole(Role.VENDOR),async(req:AuthRequest,res,next)=>{
  try{const vendor=await prisma.vendor.findFirst({where:{ownerId:req.auth!.userId,fulfillmentMode:'STANDARD'},select:{id:true}});if(!vendor)return res.status(403).json({error:{code:'VENDOR_NOT_APPROVED',message:'A vendor profile is required.'}});const rows=await prisma.vendorChatMessage.findMany({where:{vendorId:vendor.id,customerId:routeParam(req,'customerId')},orderBy:[{createdAt:'asc'},{id:'asc'}],take:100,select:{id:true,clientMessageId:true,sender:true,text:true,createdAt:true}});return res.json({data:rows.map(message=>vendorChatMessageResponse(message,vendor.id))});}catch(error){return next(error);}
});
app.post('/api/v1/vendor/chat/:customerId/messages',requireUser,requireRole(Role.VENDOR),async(req:AuthRequest,res,next)=>{
  const input=chatMessageInput.safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_CHAT_MESSAGE',message:'Enter a message of up to 2,000 characters.'}});
  try{const vendor=await prisma.vendor.findFirst({where:{ownerId:req.auth!.userId,fulfillmentMode:'STANDARD'},select:{id:true}});if(!vendor)return res.status(403).json({error:{code:'VENDOR_NOT_APPROVED',message:'A vendor profile is required.'}});const customerId=routeParam(req,'customerId');const message=await prisma.vendorChatMessage.upsert({where:{vendorId_customerId_senderId_clientMessageId:{vendorId:vendor.id,customerId,senderId:req.auth!.userId,clientMessageId:input.data.clientMessageId}},update:{},create:{vendorId:vendor.id,customerId,senderId:req.auth!.userId,sender:ChatSender.VENDOR,clientMessageId:input.data.clientMessageId,text:input.data.text},select:{id:true,clientMessageId:true,sender:true,text:true,createdAt:true}});void createNotifications(prisma,[{userId:customerId,role:Role.CUSTOMER,title:'Reply from your store',body:'Open your store conversation to read the reply.',type:'VENDOR_CHAT_MESSAGE',chatPartnerId:vendor.id,eventKey:`vendor-chat:${vendor.id}:${customerId}:${input.data.clientMessageId}`}]).catch(error=>logNotificationError('vendor_chat_notification_failed',error));return res.json({data:vendorChatMessageResponse(message,vendor.id)});}catch(error){return next(error);}
});
function chatMessageResponse(message:{id:string;clientMessageId:string;sender:ChatSender;text:string;createdAt:Date},orderId:string){
  return{
    id:message.id,
    clientMessageId:message.clientMessageId,
    orderId,
    sender:message.sender===ChatSender.CUSTOMER?'customer':message.sender===ChatSender.VENDOR?'vendor':'rider',
    text:message.text,
    createdAt:message.createdAt.toISOString(),
    status:'sent' as const,
  };
}
app.get('/api/v1/chat/orders/:orderId/messages',requireUser,requireActiveAppRole,async(req:AuthRequest,res,next)=>{
  try{
    const orderId=routeParam(req,'orderId');
    const delivery=await findActiveChatDelivery(orderId,req.auth!.userId);
    const channel=req.auth!.activeRole===Role.VENDOR||req.query.peer==='vendor'?'VENDOR_RIDER':'CUSTOMER_RIDER';
    if(!delivery)return res.status(404).json({error:{code:'CHAT_UNAVAILABLE',message:'Chat is unavailable for this delivery.'}});
    if(!chatSenderFor({deliveryStatus:delivery.status,customerUserId:delivery.order.customerId,assignedRiderUserId:delivery.assignedRider?.userId??null,vendorUserId:delivery.order.vendor.ownerId,userId:req.auth!.userId,activeRole:req.auth!.activeRole==='CUSTOMER'||req.auth!.activeRole==='RIDER'||req.auth!.activeRole==='VENDOR'?req.auth!.activeRole:undefined,channel}))return res.status(404).json({error:{code:'CHAT_UNAVAILABLE',message:'Chat is unavailable for this delivery.'}});
    const rows=await prisma.deliveryChatMessage.findMany({
      where:{deliveryId:delivery.id,channel},
      orderBy:[{createdAt:'desc'},{id:'desc'}],
      take:100,
      select:{id:true,clientMessageId:true,sender:true,text:true,createdAt:true},
    });
    return res.json({data:rows.reverse().map(message=>chatMessageResponse(message,orderId))});
  }catch(error){return next(error);}
});
app.post('/api/v1/chat/orders/:orderId/messages',requireUser,requireActiveAppRole,async(req:AuthRequest,res,next)=>{
  const input=chatMessageInput.safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_CHAT_MESSAGE',message:'Enter a message of up to 2,000 characters.'}});
  try{
    const orderId=routeParam(req,'orderId');
    const delivery=await findActiveChatDelivery(orderId,req.auth!.userId);
    const channel=req.auth!.activeRole===Role.VENDOR||req.query.peer==='vendor'?'VENDOR_RIDER':'CUSTOMER_RIDER';
    if(!delivery)return res.status(404).json({error:{code:'CHAT_UNAVAILABLE',message:'Chat is unavailable for this delivery.'}});
    const senderKind=chatSenderFor({deliveryStatus:delivery.status,customerUserId:delivery.order.customerId,assignedRiderUserId:delivery.assignedRider?.userId??null,vendorUserId:delivery.order.vendor.ownerId,userId:req.auth!.userId,activeRole:req.auth!.activeRole==='CUSTOMER'||req.auth!.activeRole==='RIDER'||req.auth!.activeRole==='VENDOR'?req.auth!.activeRole:undefined,channel});
    if(!senderKind)return res.status(404).json({error:{code:'CHAT_UNAVAILABLE',message:'Chat is unavailable for this delivery.'}});
    const sender=senderKind==='CUSTOMER'?ChatSender.CUSTOMER:senderKind==='VENDOR'?ChatSender.VENDOR:ChatSender.RIDER;
    const message=await prisma.deliveryChatMessage.upsert({
      where:{deliveryId_senderId_clientMessageId:{deliveryId:delivery.id,senderId:req.auth!.userId,clientMessageId:input.data.clientMessageId}},
      update:{},
      create:{deliveryId:delivery.id,senderId:req.auth!.userId,sender,channel,clientMessageId:input.data.clientMessageId,text:input.data.text},
      select:{id:true,clientMessageId:true,sender:true,text:true,createdAt:true},
    });
    const recipientUserId=sender===ChatSender.CUSTOMER?delivery.assignedRider?.userId:sender===ChatSender.VENDOR?delivery.assignedRider?.userId:channel==='VENDOR_RIDER'?delivery.order.vendor.ownerId:delivery.order.customerId;
    if(recipientUserId){
      void createNotifications(prisma,[{
        userId:recipientUserId,
        role:sender===ChatSender.CUSTOMER||sender===ChatSender.VENDOR?Role.RIDER:channel==='VENDOR_RIDER'?Role.VENDOR:Role.CUSTOMER,
        title:sender===ChatSender.CUSTOMER?'New message from your customer':sender===ChatSender.VENDOR?'New message from the vendor':channel==='VENDOR_RIDER'?'New message from your rider':'New message from your rider',
        body:'Open your active delivery to view the message.',
        type:'CHAT_MESSAGE',
        orderId,
        eventKey:`chat:${delivery.id}:${req.auth!.userId}:${input.data.clientMessageId}`,
      }]).catch(error=>logNotificationError('chat_message_notification_failed',error));
    }
    return res.json({data:chatMessageResponse(message,orderId)});
  }catch(error){return next(error);}
});

app.get('/api/v1/orders',requireUser,requireRole(Role.CUSTOMER),async (req:AuthRequest,res,next) => {
  try {
    const rows=await prisma.order.findMany({where:{customerId:req.auth!.userId},orderBy:{createdAt:'desc'},take:50,include:{items:{include:{addons:true,product:{select:{imageUrl:true}}}},vendor:{select:{id:true,publicId:true,name:true}},events:{select:{id:true,status:true,note:true,createdAt:true},orderBy:{createdAt:'asc'}},delivery:{include:{assignedRider:{include:{user:{select:{name:true,phone:true}}}}}}}});
    const hasProofSecret=Boolean(deliveryProofSecret());
    const data=rows.map(({delivery,...order})=>{const riderVisible=Boolean(delivery?.assignedRiderId&&activeDeliveryStatuses.includes(delivery.status));return{...order,delivery:delivery?{status:delivery.status,assignedAt:delivery.assignedAt,riderId:delivery.assignedRiderId,riderPublicId:delivery.assignedRider?.publicId??null,riderName:riderVisible?delivery.assignedRider?.user.name??null:null,riderPhone:riderVisible?delivery.assignedRider?.user.phone??null:null,riderVehicleType:riderVisible?delivery.assignedRider?.vehicleType??null:null}:null,deliveryCode:hasProofSecret&&delivery?.assignedRiderId&&activeDeliveryStatuses.includes(delivery.status)?deliveryOtp(delivery.id,delivery.assignedRiderId):null};});
    return res.json({data});
  }
  catch(error) { return next(error); }
});
app.get('/api/v1/orders/:orderId/review',requireUser,requireRole(Role.CUSTOMER),async(req:AuthRequest,res,next)=>{
  try{const order=await prisma.order.findFirst({where:{id:routeParam(req,'orderId'),customerId:req.auth!.userId},select:{id:true}});if(!order)return res.status(404).json({error:{code:'ORDER_NOT_FOUND',message:'This order was not found.'}});const data=await prisma.orderReview.findUnique({where:{orderId:order.id}});return res.json({data});}catch(error){return next(error);}
});
app.post('/api/v1/orders/:orderId/review',requireUser,requireRole(Role.CUSTOMER),async(req:AuthRequest,res,next)=>{
  const input=z.object({vendorRating:z.number().int().min(1).max(5),vendorComment:z.string().trim().max(1000).optional(),riderRating:z.number().int().min(1).max(5).nullable().optional(),riderComment:z.string().trim().max(1000).optional()}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_REVIEW',message:'Choose a 1 to 5 star vendor rating and keep comments under 1000 characters.'}});
  try{const order=await prisma.order.findFirst({where:{id:routeParam(req,'orderId'),customerId:req.auth!.userId,status:OrderStatus.DELIVERED},select:{id:true,vendorId:true,delivery:{select:{status:true,assignedRiderId:true}}}});if(!order||order.delivery?.status!==DeliveryStatus.DELIVERED)return res.status(409).json({error:{code:'REVIEW_UNAVAILABLE',message:'Reviews are available after the order has been delivered.'}});if(Boolean(order.delivery.assignedRiderId)!==Boolean(input.data.riderRating))return res.status(400).json({error:{code:'INVALID_RIDER_REVIEW',message:order.delivery.assignedRiderId?'Please rate both the vendor and rider.':'This order has no rider to rate.'}});const data=await prisma.orderReview.create({data:{orderId:order.id,customerId:req.auth!.userId,vendorId:order.vendorId,riderId:order.delivery.assignedRiderId,vendorRating:input.data.vendorRating,vendorComment:input.data.vendorComment||null,riderRating:input.data.riderRating??null,riderComment:input.data.riderComment||null}});return res.status(201).json({data});}catch(error){if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002')return res.status(409).json({error:{code:'REVIEW_EXISTS',message:'This order has already been reviewed.'}});return next(error);}
});
app.get('/api/v1/orders/:orderId/tracking',requireUser,requireRole(Role.CUSTOMER),async(req:AuthRequest,res,next)=>{
  try{
    const order=await prisma.order.findFirst({where:{id:routeParam(req,'orderId'),customerId:req.auth!.userId},select:{id:true,vendor:{select:{id:true,name:true,address:true,latitude:true,longitude:true,geocodedAt:true}},address:{select:{id:true,line1:true,city:true,latitude:true,longitude:true,geocodedAt:true}},delivery:{select:{id:true,status:true,assignedRiderId:true,assignedRider:{select:{publicId:true,location:{select:{latitude:true,longitude:true,updatedAt:true}}}}}}}});
    if(!order)return res.status(404).json({error:{code:'ORDER_NOT_FOUND',message:'This order was not found.'}});
    const delivery=order.delivery;
    if(!delivery||!delivery.assignedRiderId||!activeDeliveryStatuses.includes(delivery.status))return res.status(409).json({error:{code:'TRACKING_UNAVAILABLE',message:'Live rider tracking is available after a rider is assigned.'}});
    const [vendorPoint,customerPoint]=await Promise.all([freshVendorCoordinates(order.vendor),order.address?freshAddressCoordinates(order.address):null]);
    const location=delivery.assignedRider?.location;
    const rider=location&&Date.now()-location.updatedAt.getTime()<5*60_000
      ?{latitude:Number(location.latitude),longitude:Number(location.longitude),updatedAt:location.updatedAt.toISOString()}
      :null;
    return res.json({data:{deliveryId:delivery.id,deliveryStatus:delivery.status,riderId:delivery.assignedRiderId,riderPublicId:delivery.assignedRider?.publicId??null,vendor:{name:order.vendor.name,latitude:vendorPoint?.latitude??null,longitude:vendorPoint?.longitude??null},customer:{latitude:customerPoint?.latitude??null,longitude:customerPoint?.longitude??null},rider}});
  }catch(error){return next(error);}
});
app.get('/api/v1/wallet/transactions',requireUser,requireRole(Role.CUSTOMER),async(req:AuthRequest,res,next)=>{
  try{
    const wallet=await ensureWallet(req.auth!.userId,Role.CUSTOMER);
    await syncTitanWallet(req.auth!.userId,Role.CUSTOMER);
    const [payments,walletTransactions]=await Promise.all([
      prisma.payment.findMany({where:{order:{customerId:req.auth!.userId}},orderBy:{createdAt:'desc'},take:100,select:{id:true,amountMinor:true,status:true,provider:true,providerReference:true,isDemo:true,createdAt:true,order:{select:{id:true,displayNumber:true,vendor:{select:{name:true}}}}}}),
      prisma.walletTransaction.findMany({where:{walletId:wallet.id},orderBy:{createdAt:'desc'},take:100,select:{id:true,type:true,direction:true,status:true,amountMinor:true,balanceAfter:true,reference:true,orderId:true,metadata:true,createdAt:true,order:{select:{id:true,displayNumber:true,vendor:{select:{name:true}}}}}}),
    ]);
    const data=buildCustomerWalletActivity(payments,walletTransactions,100);
    return res.json({data});
  }catch(error){return next(error);}
});

app.get('/api/v1/vendor/orders',requireUser,requireRole(Role.VENDOR),async (req:AuthRequest,res,next) => {
  try {
    const vendor = await prisma.vendor.findFirst({where:{ownerId:req.auth!.userId,fulfillmentMode:'STANDARD'},select:{id:true}});
    if(!vendor) return res.status(403).json({error:{code:'VENDOR_NOT_APPROVED',message:'An approved vendor account is required.'}});
    const rows = await prisma.order.findMany({where:{vendorId:vendor.id,status:{not:OrderStatus.PENDING_PAYMENT},payments:{some:{status:'SUCCEEDED'}}},orderBy:{createdAt:'asc'},take:100,include:{customer:{select:{publicId:true}},items:{include:{addons:true,product:{select:{imageUrl:true}}}},events:{orderBy:{createdAt:'asc'}},delivery:{include:{assignedRider:{select:{publicId:true,user:{select:{name:true}}}}}}}});
    const data=rows.map(({delivery,...order})=>{const{deliveryNotes:ignoredRiderNote,...vendorOrder}=order;void ignoredRiderNote;return{...vendorOrder,items:vendorOrder.items.map(item=>({...item,imageUrl:item.product?.imageUrl??null})),delivery:delivery?{status:delivery.status,assignedAt:delivery.assignedAt,riderName:delivery.assignedRider?.user.name??null,riderPublicId:delivery.assignedRider?.publicId??null,pickupVerified:delivery.pickupVerifiedAt!==null}:null};});
    return res.json({data});
  } catch(error) { return next(error); }
});
app.get('/api/v1/vendor/orders/:orderId/route',requireUser,requireRole(Role.VENDOR),async(req:AuthRequest,res,next)=>{
  try{
    const vendor=await prisma.vendor.findFirst({where:{ownerId:req.auth!.userId,fulfillmentMode:'STANDARD',status:VendorStatus.APPROVED},select:{id:true}});
    if(!vendor)return res.status(403).json({error:{code:'VENDOR_NOT_APPROVED',message:'An approved vendor account is required.'}});
    const order=await prisma.order.findFirst({where:{id:routeParam(req,'orderId'),vendorId:vendor.id},select:{vendor:{select:{id:true,address:true,latitude:true,longitude:true,geocodedAt:true}},address:{select:{id:true,line1:true,city:true,latitude:true,longitude:true,geocodedAt:true}},delivery:{select:{id:true,status:true,assignedRiderId:true,assignedRider:{select:{location:{select:{latitude:true,longitude:true,updatedAt:true}}}}}}}});
    if(!order)return res.status(404).json({error:{code:'ORDER_NOT_FOUND',message:'Order not found.'}});
    const delivery=order.delivery;
    if(!delivery||!delivery.assignedRiderId||!activeDeliveryStatuses.includes(delivery.status))return res.status(409).json({error:{code:'TRACKING_UNAVAILABLE',message:'A live route is available after a rider is assigned.'}});
    const location=delivery.assignedRider?.location;
    if(!location||location.updatedAt<new Date(Date.now()-10*60_000))return res.status(409).json({error:{code:'LOCATION_REQUIRED',message:'A recent rider location is required to calculate the route.'}});
    const origin={latitude:Number(location.latitude),longitude:Number(location.longitude)};
    const isPickup=delivery.status===DeliveryStatus.ASSIGNED;
    const destination=isPickup
      ?await freshVendorCoordinates(order.vendor)
      :order.address?await freshAddressCoordinates(order.address):null;
    if(!destination)return res.status(409).json({error:{code:'DESTINATION_COORDINATES_UNAVAILABLE',message:'A map pin is not available for this stop yet.'}});
    if(!mappingConfigured('routes'))return res.status(503).json({error:{code:'MAPS_NOT_CONFIGURED',message:'Google Maps Routes API is not configured.'}});
    const route=await drivingRoute(origin,destination);
    return res.json({data:{deliveryId:delivery.id,leg:isPickup?'PICKUP':'DROPOFF',origin,destination,distanceMeters:route.distanceMeters,durationSeconds:route.durationSeconds,encodedPolyline:route.encodedPolyline,provider:'google'}});
  }catch(error){
    if(error instanceof GoogleMapsError)return res.status(502).json({error:{code:'ROUTE_UNAVAILABLE',message:'Google Maps could not calculate this route. Try again.'}});
    return next(error);
  }
});

app.post('/api/v1/vendor/orders/:orderId/pickup',requireUser,requireRole(Role.VENDOR),async(req:AuthRequest,res,next)=>{
  const input=z.object({code:z.string().regex(/^\d{4}$/)}).safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_PICKUP_CODE',message:'Enter the 4 digit code shown in the rider app.'}});
  try{
    const vendor=await prisma.vendor.findFirst({where:{ownerId:req.auth!.userId,fulfillmentMode:'STANDARD',status:VendorStatus.APPROVED},select:{id:true,fulfillmentMode:true}});if(!vendor)return res.status(403).json({error:{code:'VENDOR_NOT_APPROVED',message:'An approved vendor account is required.'}});
    const order=await prisma.order.findFirst({where:{id:routeParam(req,'orderId'),vendorId:vendor.id},select:{id:true,delivery:{select:{id:true,status:true,assignedRiderId:true,pickupVerifiedAt:true,pickupProofAttempts:true}}}});if(!order)return res.status(404).json({error:{code:'ORDER_NOT_FOUND',message:'Order not found.'}});
    const delivery=order.delivery;if(!delivery||delivery.status!==DeliveryStatus.ASSIGNED||!delivery.assignedRiderId)return res.status(409).json({error:{code:'INVALID_DELIVERY_STATE',message:'This order does not have a rider awaiting pickup.'}});if(delivery.pickupVerifiedAt)return res.status(409).json({error:{code:'PICKUP_ALREADY_VERIFIED',message:'The rider pickup has already been verified.'}});if(delivery.pickupProofAttempts>=5)return res.status(429).json({error:{code:'PICKUP_CODE_LOCKED',message:'The rider pickup code was entered incorrectly too many times. Verification is locked for this order; contact support to unlock it.'}});
    const expected=Buffer.from(vendorPickupOtp(delivery.id,delivery.assignedRiderId));const provided=Buffer.from(input.data.code);if(!timingSafeEqual(expected,provided)){const attempt=await prisma.delivery.updateMany({where:{id:delivery.id,status:DeliveryStatus.ASSIGNED,pickupVerifiedAt:null,pickupProofAttempts:{lt:5}},data:{pickupProofAttempts:{increment:1}}});if(!attempt.count)return res.status(429).json({error:{code:'PICKUP_CODE_LOCKED',message:'The rider pickup code was entered incorrectly too many times. Verification is locked for this order; contact support to unlock it.'}});return res.status(403).json({error:{code:'INVALID_PICKUP_CODE',message:'That rider pickup code does not match. Ask the rider to show it again.'}});}
    await prisma.$transaction(async tx=>{const changed=await tx.delivery.updateMany({where:{id:delivery.id,status:DeliveryStatus.ASSIGNED,pickupVerifiedAt:null},data:{status:DeliveryStatus.PICKED_UP,pickedUpAt:new Date(),pickupVerifiedAt:new Date()}});if(!changed.count)throw new Error('DELIVERY_STATE_CONFLICT');await tx.order.update({where:{id:order.id},data:{status:OrderStatus.PICKED_UP}});await tx.orderStatusEvent.create({data:{orderId:order.id,status:OrderStatus.PICKED_UP,actorId:req.auth!.userId,note:'Vendor verified rider pickup code'}});});
    emitOrderStatusNotification(order.id,OrderStatus.PICKED_UP);
    return res.json({data:{deliveryId:delivery.id,status:DeliveryStatus.PICKED_UP,verified:true}});
  }catch(error){if(error instanceof Error&&error.message==='DELIVERY_STATE_CONFLICT')return res.status(409).json({error:{code:'DELIVERY_STATE_CONFLICT',message:'The delivery status changed. Refresh and try again.'}});if(error instanceof Error&&error.message.includes('DELIVERY_OTP_SECRET'))return res.status(503).json({error:{code:'DELIVERY_PROOF_UNAVAILABLE',message:'Pickup verification is not configured.'}});return next(error);}
});

app.post('/api/v1/vendor/orders/:orderId/status',requireUser,requireRole(Role.VENDOR),async (req:AuthRequest,res,next) => {
  const input = z.object({status:z.enum([OrderStatus.ACCEPTED_BY_VENDOR,OrderStatus.REJECTED,OrderStatus.PREPARING,OrderStatus.READY_FOR_PICKUP]),reason:z.enum(['NOT_AVAILABLE','OUT_OF_STOCK']).optional()}).safeParse(req.body);
  if(!input.success) return res.status(400).json({error:{code:'INVALID_STATUS',message:'That vendor order status is invalid.'}});
  if(input.data.status===OrderStatus.REJECTED&&!input.data.reason) return res.status(400).json({error:{code:'REJECTION_REASON_REQUIRED',message:'Choose why this order cannot be fulfilled.'}});
  if(input.data.status!==OrderStatus.REJECTED&&input.data.reason) return res.status(400).json({error:{code:'INVALID_REASON',message:'A decline reason is only valid when rejecting an order.'}});
  if(input.data.status===OrderStatus.READY_FOR_PICKUP&&!deliveryProofSecret()) return res.status(503).json({error:{code:'DELIVERY_PROOF_UNAVAILABLE',message:'Set DELIVERY_OTP_SECRET before sending deliveries to riders.'}});
  try {
    const vendor = await prisma.vendor.findFirst({where:{ownerId:req.auth!.userId,fulfillmentMode:'STANDARD',status:VendorStatus.APPROVED}});
    if(!vendor) return res.status(403).json({error:{code:'VENDOR_NOT_APPROVED',message:'An approved vendor account is required.'}});
    const order = await prisma.order.findFirst({where:{id:routeParam(req,'orderId'),vendorId:vendor.id,status:{not:OrderStatus.PENDING_PAYMENT},payments:{some:{status:'SUCCEEDED'}}}});
    if(!order) return res.status(404).json({error:{code:'ORDER_NOT_FOUND',message:'Order not found.'}});
    if(!canVendorTransition(order.status,input.data.status)) return res.status(409).json({error:{code:'INVALID_TRANSITION',message:'The order has changed or this transition is not allowed.'}});
    const result = await prisma.$transaction(async tx=>{
      const update = await tx.order.updateMany({where:{id:order.id,status:order.status},data:{status:input.data.status}});
      if(update.count !== 1) throw new Error('ORDER_STATE_CONFLICT');
      const rejectionNote=input.data.reason==='NOT_AVAILABLE'?'Declined: item not available':'Declined: out of stock';
      await tx.orderStatusEvent.create({data:{orderId:order.id,status:input.data.status,actorId:req.auth!.userId,note:input.data.status===OrderStatus.REJECTED?rejectionNote:null}});
      const refundOutcome:OrderRefundTxOutcome=input.data.status===OrderStatus.REJECTED
        ?await refundPaidOrderInTx(tx,{orderId:order.id,customerId:order.customerId,actorId:req.auth!.userId,reason:rejectionNote})
        :{kind:'none'};
      let deliveryId:string|undefined;
      if(input.data.status === OrderStatus.READY_FOR_PICKUP) {
        const delivery=await tx.delivery.create({data:{orderId:order.id,status:DeliveryStatus.UNASSIGNED}});
        deliveryId=delivery.id;
      }
      const updatedOrder=await tx.order.findUnique({where:{id:order.id},include:{items:{include:{addons:true,product:{select:{imageUrl:true}}}},events:{orderBy:{createdAt:'asc'}},delivery:{include:{assignedRider:{include:{user:{select:{name:true}}}}}}}});
      return {updatedOrder,deliveryId,refundOutcome};
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
    if(result.deliveryId)await dispatchDeliveryOffers(result.deliveryId);
    emitOrderStatusNotification(order.id,input.data.status);
    if(result.refundOutcome.kind==='wallet'){
      emitOrderStatusNotification(order.id,OrderStatus.REFUNDED);
      emitWalletCreditNotification(result.refundOutcome.userId,result.refundOutcome.amountMinor,result.refundOutcome.reference,'REFUND',order.id);
    }else if(result.refundOutcome.kind==='paystack'){
      emitOrderStatusNotification(order.id,OrderStatus.REFUND_PENDING);
      await initiatePaystackRefundForOrder({orderId:order.id,paymentId:result.refundOutcome.paymentId,providerReference:result.refundOutcome.providerReference,amountMinor:result.refundOutcome.amountMinor,actorId:req.auth!.userId,reason:'Vendor declined order'});
    }
    const refreshed=await prisma.order.findUnique({where:{id:order.id},include:{items:{include:{addons:true,product:{select:{imageUrl:true}}}},events:{orderBy:{createdAt:'asc'}},delivery:{include:{assignedRider:{include:{user:{select:{name:true}}}}}}}});
    const sourceOrder=refreshed??result.updatedOrder;
    const finalOrder=sourceOrder?(()=>{const {delivery,deliveryNotes:ignoredRiderNote,...rest}=sourceOrder;void ignoredRiderNote;return{...rest,items:rest.items.map(item=>({...item,imageUrl:item.product?.imageUrl??null})),delivery:delivery?{status:delivery.status,assignedAt:delivery.assignedAt,riderName:delivery.assignedRider?.user.name??null,pickupVerified:delivery.pickupVerifiedAt!==null}:null};})():null;
    return res.json({data:finalOrder});
  } catch(error) {
    if(error instanceof Error && error.message === 'ORDER_STATE_CONFLICT') return res.status(409).json({error:{code:'ORDER_STATE_CONFLICT',message:'The order changed. Refresh and try again.'}});
    return next(error);
  }
});

app.get('/api/v1/admin/overview',requireUser,requireAdminPermission('dashboard.read'),async(req,res,next)=>{
  const input=z.object({from:z.coerce.date().optional(),to:z.coerce.date().optional()}).safeParse(req.query);
  if(!input.success||input.data.from&&input.data.to&&input.data.from>=input.data.to)return res.status(400).json({error:{code:'INVALID_DATE_RANGE',message:'The dashboard date range is invalid.'}});
  const dateRange=input.data.from||input.data.to?{createdAt:{...(input.data.from?{gte:input.data.from}:{}),...(input.data.to?{lt:input.data.to}:{})}}:{};
  const locationFreshSince=new Date(Date.now()-5*60_000);
  try{
    const [groups,customers,vendors,riders,availableRiders,gmv,deliveryFees,serviceFees,payments,delivered,recentOrders,trend]=await Promise.all([
      prisma.order.groupBy({by:['status'],where:{isDemo:false,...dateRange},_count:{_all:true}}),
      prisma.user.count({where:{isDemo:false,roles:{has:Role.CUSTOMER}}}),
      prisma.vendor.count({where:{isDemo:false,status:VendorStatus.APPROVED}}),
      prisma.riderProfile.count({where:{user:{isDemo:false},status:VendorStatus.APPROVED}}),
      prisma.riderProfile.count({where:{user:{isDemo:false},status:VendorStatus.APPROVED,available:true,location:{is:{updatedAt:{gte:locationFreshSince}}}}}),
      prisma.order.aggregate({where:{isDemo:false,status:OrderStatus.DELIVERED,...dateRange},_sum:{subtotalMinor:true}}),
      prisma.order.aggregate({where:{isDemo:false,status:OrderStatus.DELIVERED,...dateRange},_sum:{deliveryFeeMinor:true}}),
      prisma.order.aggregate({where:{isDemo:false,status:OrderStatus.DELIVERED,...dateRange},_sum:{serviceFeeMinor:true}}),
      prisma.payment.aggregate({where:{isDemo:false,status:'SUCCEEDED',...(input.data.from||input.data.to?{createdAt:{...(input.data.from?{gte:input.data.from}:{}),...(input.data.to?{lt:input.data.to}:{})}}:{})},_sum:{amountMinor:true}}),
      prisma.delivery.findMany({where:{status:DeliveryStatus.DELIVERED,deliveredAt:input.data.from||input.data.to?{...(input.data.from?{gte:input.data.from}:{}),...(input.data.to?{lt:input.data.to}:{})}:{not:null},order:{isDemo:false,...dateRange}},select:{assignedAt:true,deliveredAt:true}}),
      prisma.order.findMany({where:{isDemo:false,...dateRange},orderBy:{createdAt:'desc'},take:8,select:{id:true,displayNumber:true,status:true,totalMinor:true,createdAt:true,customer:{select:{name:true}},vendor:{select:{name:true}}}}),
      prisma.$queryRaw<Array<{day:string;orders:number;gmvMinor:bigint}>>`
        SELECT TO_CHAR(DATE("createdAt" AT TIME ZONE 'Africa/Lagos'),'YYYY-MM-DD') AS day,
          COUNT(*)::int AS orders,
          COALESCE(SUM(CASE WHEN status = 'DELIVERED' THEN "subtotalMinor" ELSE 0 END),0)::bigint AS "gmvMinor"
        FROM "Order"
        WHERE "isDemo" = false
          AND (${input.data.from??null}::timestamptz IS NULL OR "createdAt" >= ${input.data.from??null})
          AND (${input.data.to??null}::timestamptz IS NULL OR "createdAt" < ${input.data.to??null})
        GROUP BY 1 ORDER BY 1
      `
    ]);
    const counts=Object.fromEntries(groups.map(group=>[group.status,group._count._all])) as Record<string,number>;
    const completed=counts[OrderStatus.DELIVERED]??0;
    const cancelled=(counts[OrderStatus.CANCELLED]??0)+(counts[OrderStatus.REJECTED]??0);
    const active=[OrderStatus.CONFIRMED,OrderStatus.ACCEPTED_BY_VENDOR,OrderStatus.PREPARING,OrderStatus.READY_FOR_PICKUP,OrderStatus.RIDER_ASSIGNED,OrderStatus.PICKED_UP,OrderStatus.DELIVERY_EXCEPTION].reduce((sum,status)=>sum+(counts[status]??0),0);
    const terminal=completed+cancelled;
    const durationRows=delivered.filter(row=>row.assignedAt&&row.deliveredAt);
    const averageDeliveryMinutes=durationRows.length?Math.round(durationRows.reduce((sum,row)=>sum+(row.deliveredAt!.getTime()-row.assignedAt!.getTime())/60_000,0)/durationRows.length):null;
    const deliveredDeliveryFeesMinor=deliveryFees._sum.deliveryFeeMinor??0;
    const deliveredServiceFeesMinor=serviceFees._sum.serviceFeeMinor??0;
    return res.json({data:{
      period:{from:input.data.from??null,to:input.data.to??null,timeZone:'Africa/Lagos'},
      orders:Object.values(counts).reduce((sum,count)=>sum+count,0),completedOrders:completed,activeOrders:active,pendingOrders:counts[OrderStatus.PENDING_PAYMENT]??0,cancelledOrders:cancelled,
      gmvMinor:gmv._sum.subtotalMinor??0,deliveryFeesMinor:deliveredDeliveryFeesMinor,collectedPaymentsMinor:payments._sum.amountMinor??0,
      platformRevenueMinor:deliveredServiceFeesMinor,riderEarningsMinor:deliveredDeliveryFeesMinor,customers,activeVendors:vendors,activeRiders:availableRiders,approvedRiders:riders,
      averageOrderValueMinor:completed?Math.round((gmv._sum.subtotalMinor??0)/completed):null,averageDeliveryMinutes,
      completionRate:terminal?completed/terminal:null,recentOrders,trend:trend.map(row=>({day:row.day,orders:row.orders,gmvMinor:Number(row.gmvMinor)})),
    }});
  }catch(error){return next(error);}
});
const pickupInput=z.object({itemDescription:z.string().trim().min(3).max(1000),imageUrl:z.string().url().max(2048),pickupContactName:z.string().trim().min(2).max(120),pickupContactPhone:z.string().trim().min(7).max(32),deliveryContactName:z.string().trim().min(2).max(120),deliveryContactPhone:z.string().trim().min(7).max(32),pickupAddress:z.string().trim().min(5).max(500),pickupLatitude:z.number().min(-90).max(90),pickupLongitude:z.number().min(-180).max(180),deliveryAddress:z.string().trim().min(5).max(500),deliveryLatitude:z.number().min(-90).max(90),deliveryLongitude:z.number().min(-180).max(180)});
async function pickupDistanceMeters(from:RoutePoint,to:RoutePoint){if(routesConfigured())try{return Math.round((await drivingRoute(from,to)).distanceMeters);}catch(error){console.warn(JSON.stringify({event:'pickup_route_failed',error:error instanceof Error?error.message:'unknown'}));}return Math.round(distanceKm(from.latitude,from.longitude,to.latitude,to.longitude)*1000);}
app.post('/api/v1/pickups/quote',requireUser,requireRole(Role.CUSTOMER),async(req,res,next)=>{const input=pickupInput.pick({pickupLatitude:true,pickupLongitude:true,deliveryLatitude:true,deliveryLongitude:true}).safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_PICKUP_LOCATIONS',message:'Choose valid pickup and delivery locations.'}});try{const distanceMeters=await pickupDistanceMeters({latitude:input.data.pickupLatitude,longitude:input.data.pickupLongitude},{latitude:input.data.deliveryLatitude,longitude:input.data.deliveryLongitude});const settings=await getPaymentFeeSettings();return res.json({data:{distanceMeters,deliveryFeeMinor:calculateDeliveryFeeMinor(distanceMeters,settings)}});}catch(error){return next(error);}});
app.post('/api/v1/pickups',requireUser,requireRole(Role.CUSTOMER),async(req:AuthRequest,res,next)=>{const input=pickupInput.safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_PICKUP_REQUEST',message:'Add the item, both contacts, and valid pickup and delivery details.'}});try{const pickup={latitude:input.data.pickupLatitude,longitude:input.data.pickupLongitude};const destination={latitude:input.data.deliveryLatitude,longitude:input.data.deliveryLongitude};const distanceMeters=await pickupDistanceMeters(pickup,destination);const settings=await getPaymentFeeSettings();const row=await prisma.pickupRequest.create({data:{...input.data,customerId:req.auth!.userId,isDemo:req.auth!.demoAccess===true,distanceMeters,deliveryFeeMinor:calculateDeliveryFeeMinor(distanceMeters,settings),}});return res.status(201).json({data:{id:row.id,displayNumber:row.displayNumber,status:row.status,distanceMeters,deliveryFeeMinor:row.deliveryFeeMinor,createdAt:row.createdAt}});}catch(error){return next(error);}});
app.post('/api/v1/pickups/:pickupId/pay',requireUser,requireRole(Role.CUSTOMER),async(req:AuthRequest,res,next)=>{const input=z.object({method:z.enum(['wallet','paystack'])}).safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_PAYMENT_METHOD',message:'Choose wallet or Paystack payment.'}});try{const pickup=await prisma.pickupRequest.findFirst({where:{id:String(req.params.pickupId),customerId:req.auth!.userId},include:{customer:{select:{email:true}}}});if(!pickup)return res.status(404).json({error:{code:'PICKUP_NOT_FOUND',message:'Pickup request not found.'}});if(pickup.paymentStatus==='PAID')return res.json({data:{pickupId:pickup.id,status:pickup.status,paid:true,replayed:true}});if(req.auth!.demoAccess===true&&process.env.NODE_ENV!=='production'){const demo=await prisma.pickupRequest.update({where:{id:pickup.id},data:{isDemo:true,paymentStatus:'PAID',paidAt:new Date(),status:PickupRequestStatus.REQUESTED}});return res.json({data:{pickupId:demo.id,status:demo.status,paid:true,method:'development-mock'}});}if(input.data.method==='wallet'){const result=await prisma.$transaction(async tx=>{const ref=`wallet_pickup_${pickup.id}`;const existing=await tx.walletTransaction.findUnique({where:{reference:ref}});if(existing)return {paid:existing.status==='SUCCEEDED',balanceMinor:0};const wallet=await tx.wallet.upsert({where:{userId_role:{userId:req.auth!.userId,role:Role.CUSTOMER}},update:{},create:{userId:req.auth!.userId,role:Role.CUSTOMER,dvaStatus:'PENDING'}});const debited=await tx.wallet.updateMany({where:{id:wallet.id,balanceMinor:{gte:pickup.deliveryFeeMinor},status:'ACTIVE'},data:{balanceMinor:{decrement:pickup.deliveryFeeMinor}}});if(!debited.count)return {paid:false,balanceMinor:wallet.balanceMinor};const after=await tx.wallet.findUniqueOrThrow({where:{id:wallet.id},select:{balanceMinor:true}});await tx.walletTransaction.create({data:{walletId:wallet.id,userId:req.auth!.userId,type:'PICKUP_PAYMENT',direction:'DEBIT',amountMinor:pickup.deliveryFeeMinor,balanceAfter:after.balanceMinor,reference:ref,metadata:{pickupId:pickup.id}}});await tx.pickupRequest.update({where:{id:pickup.id},data:{paymentStatus:'PAID',paidAt:new Date(),status:PickupRequestStatus.REQUESTED}});return {paid:true,balanceMinor:after.balanceMinor};},{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});if(!result.paid)return res.status(409).json({error:{code:'INSUFFICIENT_WALLET_BALANCE',message:'Your wallet balance is too low to cover the full pickup fee.',details:{balanceMinor:result.balanceMinor,shortfallMinor:Math.max(0,pickup.deliveryFeeMinor-result.balanceMinor)}}});return res.json({data:{pickupId:pickup.id,status:PickupRequestStatus.REQUESTED,paid:true,method:'wallet',balanceMinor:result.balanceMinor}});}if(!pickup.customer.email)return res.status(409).json({error:{code:'EMAIL_REQUIRED',message:'Add an email address before paying with Paystack.'}});const reference=`pickup_${pickup.id}_${randomBytes(10).toString('hex')}`;const authorization=await initializePaystackTransaction({email:pickup.customer.email,amountMinor:pickup.deliveryFeeMinor,reference,metadata:{purpose:'pickup_payment',pickupId:pickup.id,userId:req.auth!.userId}},paystackSecret());await prisma.pickupRequest.update({where:{id:pickup.id},data:{paymentReference:reference,paymentStatus:'PROCESSING'}});return res.json({data:{pickupId:pickup.id,method:'paystack',...authorization}});}catch(error){if(error instanceof PaystackError)return res.status(503).json({error:{code:'PAYSTACK_UNAVAILABLE',message:error.message}});return next(error);}});
app.post('/api/v1/pickups/:pickupId/pay/verify',requireUser,requireRole(Role.CUSTOMER),async(req:AuthRequest,res,next)=>{const input=z.object({reference:z.string().min(1).max(160)}).safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_PAYMENT_REFERENCE',message:'A valid Paystack payment reference is required.'}});try{const pickup=await prisma.pickupRequest.findFirst({where:{id:String(req.params.pickupId),customerId:req.auth!.userId},select:{id:true,status:true,paymentStatus:true,paymentReference:true,deliveryFeeMinor:true}});if(!pickup)return res.status(404).json({error:{code:'PICKUP_NOT_FOUND',message:'Pickup request not found.'}});if(pickup.paymentStatus==='PAID')return res.json({data:{pickupId:pickup.id,status:pickup.status,paid:true}});if(pickup.paymentReference!==input.data.reference)return res.status(404).json({error:{code:'PAYMENT_NOT_FOUND',message:'This payment does not belong to the pickup request.'}});const verified=await verifyPaystackTransaction(input.data.reference,paystackSecret());if(verified.status!=='success')return res.status(202).json({data:{pickupId:pickup.id,status:verified.status,paid:false}});if(verified.reference!==input.data.reference||verified.amountMinor!==pickup.deliveryFeeMinor||verified.metadata.purpose!=='pickup_payment'||verified.metadata.pickupId!==pickup.id||verified.metadata.userId!==req.auth!.userId)return res.status(409).json({error:{code:'PAYMENT_MISMATCH',message:'Paystack could not verify full payment for this pickup.'}});await prisma.pickupRequest.update({where:{id:pickup.id},data:{paymentStatus:'PAID',paidAt:new Date(),status:PickupRequestStatus.REQUESTED}});return res.json({data:{pickupId:pickup.id,status:PickupRequestStatus.REQUESTED,paid:true}});}catch(error){if(error instanceof PaystackError)return res.status(503).json({error:{code:'PAYSTACK_UNAVAILABLE',message:error.message}});return next(error);}});
app.post('/api/v1/rider/pickups/:pickupId/pickup',requireUser,requireRole(Role.RIDER),async(req:AuthRequest,res,next)=>{try{const rider=await prisma.riderProfile.findUnique({where:{userId:req.auth!.userId}});if(!rider)return res.status(403).json({error:{code:'RIDER_NOT_APPROVED',message:'An approved rider profile is required.'}});const row=await prisma.pickupRequest.findFirst({where:{id:String(req.params.pickupId),assignedRiderId:rider.id,paymentStatus:'PAID',status:PickupRequestStatus.RIDER_ASSIGNED}});if(!row)return res.status(409).json({error:{code:'INVALID_PICKUP_STATE',message:'This pickup is not assigned or ready for collection.'}});const sent=await sendPersistentDeliveryCode(row.deliveryContactPhone);const deliveryOtpHash=createHash('sha256').update(sent.code).digest('hex');const now=new Date();const changed=await prisma.pickupRequest.updateMany({where:{id:row.id,status:PickupRequestStatus.RIDER_ASSIGNED},data:{status:PickupRequestStatus.PICKED_UP,deliveryOtpHash,deliveryOtpSentAt:now,deliveryProofAttempts:0}});if(!changed.count)return res.status(409).json({error:{code:'INVALID_PICKUP_STATE',message:'The pickup state changed. Refresh and try again.'}});return res.json({data:{id:row.id,status:PickupRequestStatus.PICKED_UP,recipientPhone:row.deliveryContactPhone,codeSent:true}});}catch(error){if(error instanceof PhoneVerificationError)return res.status(error.status).json({error:{code:'DELIVERY_CODE_SEND_FAILED',message:error.message}});return next(error);}});
app.post('/api/v1/rider/pickups/:pickupId/verify',requireUser,requireRole(Role.RIDER),async(req:AuthRequest,res,next)=>{const input=z.object({code:z.string().regex(/^\d{4}$/)}).safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_PICKUP_PROOF',message:'Enter the recipient’s four-digit delivery code.'}});try{const rider=await prisma.riderProfile.findUnique({where:{userId:req.auth!.userId}});if(!rider)return res.status(403).json({error:{code:'RIDER_NOT_APPROVED',message:'An approved rider profile is required.'}});const row=await prisma.pickupRequest.findFirst({where:{id:String(req.params.pickupId),assignedRiderId:rider.id,paymentStatus:'PAID',status:PickupRequestStatus.PICKED_UP}});if(!row)return res.status(409).json({error:{code:'INVALID_PICKUP_STATE',message:'Confirm pickup before delivery.'}});if(!row.deliveryOtpHash)return res.status(409).json({error:{code:'DELIVERY_CODE_NOT_SENT',message:'The delivery code has not been sent.'}});if(row.deliveryProofAttempts>=5)return res.status(429).json({error:{code:'PICKUP_PROOF_LOCKED',message:'Too many incorrect codes. Contact support to continue.'}});const expected=Buffer.from(row.deliveryOtpHash,'hex');const provided=createHash('sha256').update(input.data.code).digest();if(expected.length!==provided.length||!timingSafeEqual(expected,provided)){await prisma.pickupRequest.update({where:{id:row.id},data:{deliveryProofAttempts:{increment:1}}});return res.status(403).json({error:{code:'INVALID_PICKUP_PROOF',message:'That delivery code does not match.'}});}const changed=await prisma.pickupRequest.updateMany({where:{id:row.id,status:PickupRequestStatus.PICKED_UP},data:{status:PickupRequestStatus.DELIVERED,deliveryVerifiedAt:new Date()}});if(!changed.count)return res.status(409).json({error:{code:'INVALID_PICKUP_STATE',message:'The pickup state changed. Refresh and try again.'}});return res.json({data:{id:row.id,status:PickupRequestStatus.DELIVERED}});}catch(error){return next(error);}});
app.get('/api/v1/admin/pickups',requireUser,requireAdminPermission('orders.read'),async(req,res,next)=>{const input=z.object({status:z.nativeEnum(PickupRequestStatus).optional(),q:z.string().trim().max(120).optional(),page:z.coerce.number().int().min(1).default(1),limit:z.coerce.number().int().min(1).max(100).default(25)}).safeParse(req.query);if(!input.success)return res.status(400).json({error:{code:'INVALID_QUERY',message:'Pickup request filters are invalid.'}});const where:Prisma.PickupRequestWhereInput={paymentStatus:'PAID',...(input.data.status?{status:input.data.status}:{}),...(input.data.q?{OR:[{id:{contains:input.data.q,mode:'insensitive'}},{pickupContactName:{contains:input.data.q,mode:'insensitive'}},{deliveryContactName:{contains:input.data.q,mode:'insensitive'}},{customer:{name:{contains:input.data.q,mode:'insensitive'}}}]}:{})};try{const [data,total]=await Promise.all([prisma.pickupRequest.findMany({where,include:{customer:{select:{id:true,publicId:true,name:true,phone:true}},assignedRider:{select:{id:true,publicId:true,user:{select:{name:true,phone:true}}}}},orderBy:{createdAt:'desc'},skip:(input.data.page-1)*input.data.limit,take:input.data.limit}),prisma.pickupRequest.count({where})]);return res.json({data:data.map(({deliveryOtpHash,...safe})=>safe),total,page:input.data.page,pageSize:input.data.limit});}catch(error){return next(error);}});
app.patch('/api/v1/admin/pickups/:pickupId',requireUser,requireAdminPermission('orders.manage'),async(req:AuthRequest,res,next)=>{const input=z.object({status:z.nativeEnum(PickupRequestStatus).optional(),riderId:z.string().trim().min(1).max(100).nullable().optional()}).refine(value=>value.status!==undefined||value.riderId!==undefined).safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_PICKUP_UPDATE',message:'Choose a pickup status or rider.'}});if(input.data.status===PickupRequestStatus.PICKED_UP||input.data.status===PickupRequestStatus.DELIVERED)return res.status(400).json({error:{code:'PICKUP_PROOF_REQUIRED',message:'Pickup and delivery completion require rider OTP verification.'}});try{const eligible=await prisma.pickupRequest.findFirst({where:{id:String(req.params.pickupId),paymentStatus:'PAID'},select:{id:true}});if(!eligible)return res.status(404).json({error:{code:'PICKUP_NOT_FOUND',message:'A fully paid pickup request was not found.'}});const riderId=input.data.riderId;if(riderId){const rider=await prisma.riderProfile.findFirst({where:{id:riderId,status:VendorStatus.APPROVED}});if(!rider)return res.status(404).json({error:{code:'RIDER_NOT_FOUND',message:'Choose an approved rider.'}});}const row=await prisma.pickupRequest.update({where:{id:String(req.params.pickupId)},data:{...(input.data.status?{status:input.data.status}:{}),...(riderId!==undefined?{assignedRiderId:riderId,...(riderId?{status:PickupRequestStatus.RIDER_ASSIGNED}:{})}:{})}});const {deliveryOtpHash,...safeRow}=row;return res.json({data:safeRow});}catch(error){return next(error);}});
app.get('/api/v1/rider/pickups',requireUser,requireRole(Role.RIDER),async(req:AuthRequest,res,next)=>{try{const rider=await prisma.riderProfile.findUnique({where:{userId:req.auth!.userId}});if(!rider)return res.status(403).json({error:{code:'RIDER_NOT_APPROVED',message:'An approved rider profile is required.'}});const rows=await prisma.pickupRequest.findMany({where:{assignedRiderId:rider.id,status:{in:[PickupRequestStatus.RIDER_ASSIGNED,PickupRequestStatus.PICKED_UP]}},orderBy:{createdAt:'desc'},take:50,include:{customer:{select:{name:true,phone:true}}}});return res.json({data:rows.map(({deliveryOtpHash,...safe})=>safe)});}catch(error){return next(error);}});

app.get('/api/v1/admin/orders',requireUser,requireAdminPermission('orders.read'),async(req,res,next)=>{
  const input=z.object({q:z.string().trim().max(120).optional(),status:z.nativeEnum(OrderStatus).optional(),from:z.coerce.date().optional(),to:z.coerce.date().optional(),vendorId:z.string().trim().min(1).max(100).optional(),customerId:z.string().trim().min(1).max(100).optional(),riderId:z.string().trim().min(1).max(100).optional(),paymentStatus:z.string().trim().min(1).max(40).optional(),page:z.coerce.number().int().min(1).default(1),limit:z.coerce.number().int().min(1).max(100).default(25)}).safeParse(req.query);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_QUERY',message:'Order search or pagination is invalid.'}});
  if(input.data.from&&input.data.to&&input.data.from>=input.data.to)return res.status(400).json({error:{code:'INVALID_DATE_RANGE',message:'The order date range is invalid.'}});
  const where:Prisma.OrderWhereInput={isDemo:false,...(input.data.status?{status:input.data.status}:{}),...(input.data.from||input.data.to?{createdAt:{...(input.data.from?{gte:input.data.from}:{}),...(input.data.to?{lt:input.data.to}:{})}}:{}),...(input.data.vendorId?{vendorId:input.data.vendorId}:{}),...(input.data.customerId?{customerId:input.data.customerId}:{}),...(input.data.riderId?{delivery:{is:{assignedRiderId:input.data.riderId}}}:{}),...(input.data.paymentStatus?{payments:{some:{status:input.data.paymentStatus}}}:{}),...(input.data.q?{OR:[{id:{contains:input.data.q,mode:'insensitive'}},{customer:{publicId:{contains:input.data.q,mode:'insensitive'}}},{customer:{name:{contains:input.data.q,mode:'insensitive'}}},{vendor:{publicId:{contains:input.data.q,mode:'insensitive'}}},{vendor:{name:{contains:input.data.q,mode:'insensitive'}}},{delivery:{is:{assignedRider:{is:{publicId:{contains:input.data.q,mode:'insensitive'}}}}}},...(/^[0-9]+$/.test(input.data.q)?[{displayNumber:Number(input.data.q)}]:[])]}:{})};
  try{
    const [data,total]=await Promise.all([
      prisma.order.findMany({where,orderBy:{createdAt:'desc'},skip:(input.data.page-1)*input.data.limit,take:input.data.limit,include:{customer:{select:{id:true,publicId:true,name:true,email:true,phone:true}},vendor:{select:{id:true,publicId:true,name:true,address:true}},delivery:{include:{assignedRider:{select:{id:true,publicId:true,user:{select:{id:true,name:true,phone:true}}}}}},items:{include:{addons:true}},payments:{orderBy:{createdAt:'desc'}},events:{orderBy:{createdAt:'asc'}}}}),
      prisma.order.count({where})
    ]);
    return res.json({data,total,page:input.data.page,pageSize:input.data.limit});
  }catch(error){return next(error);}
});
app.delete('/api/v1/admin/orders/:orderId',requireUser,requireAdminPermission('orders.manage'),async(req:AuthRequest,res,next)=>{
  const input=z.object({reason:z.string().trim().min(5).max(500)}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_DELETE_REASON',message:'Enter a reason with at least five characters.'}});
  const orderId=routeParam(req,'orderId');
  try{
    await prisma.$transaction(async tx=>{
      const order=await tx.order.findFirst({where:{id:orderId,isDemo:false},include:{customer:{select:{publicId:true}},vendor:{select:{publicId:true}},payments:{select:{provider:true,providerReference:true,status:true,amountMinor:true}}}});
      if(!order)throw Object.assign(new Error('Order not found.'),{status:404});
      await tx.auditLog.create({data:{actorId:req.auth!.userId,action:'ADMIN_ORDER_DELETED',targetType:'Order',targetId:order.id,metadata:{displayNumber:order.displayNumber,status:order.status,totalMinor:order.totalMinor,customerPublicId:order.customer.publicId,vendorPublicId:order.vendor.publicId,payments:order.payments,reason:input.data.reason},isDemo:false}});
      await tx.order.delete({where:{id:order.id}});
    });
    return res.status(204).end();
  }catch(error){const failure=error as Error&{status?:number};if(failure.status)return res.status(failure.status).json({error:{code:'ORDER_DELETE_FAILED',message:failure.message}});return next(error);}
});
app.get('/api/v1/admin/order-reviews',requireUser,requireAdminPermission('orders.read'),async(req,res,next)=>{
  const input=z.object({q:z.string().trim().max(120).optional(),page:z.coerce.number().int().min(1).default(1),limit:z.coerce.number().int().min(1).max(100).default(25)}).safeParse(req.query);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_QUERY',message:'Review search or pagination is invalid.'}});
  const q=input.data.q;
  const where:Prisma.OrderReviewWhereInput={order:{is:{isDemo:false}},...(q?{OR:[
    {orderId:{contains:q,mode:'insensitive'}},
    {customer:{publicId:{contains:q,mode:'insensitive'}}},
    {customer:{name:{contains:q,mode:'insensitive'}}},
    {vendor:{publicId:{contains:q,mode:'insensitive'}}},
    {vendor:{name:{contains:q,mode:'insensitive'}}},
    {rider:{is:{publicId:{contains:q,mode:'insensitive'}}}},
    {rider:{is:{user:{is:{name:{contains:q,mode:'insensitive'}}}}}},
    ...(/^[0-9]+$/.test(q)?[{order:{is:{displayNumber:Number(q)}}}]:[]),
  ]}:{} )};
  try{
    const [data,total]=await Promise.all([
      prisma.orderReview.findMany({where,orderBy:{createdAt:'desc'},skip:(input.data.page-1)*input.data.limit,take:input.data.limit,include:{order:{select:{id:true,displayNumber:true,createdAt:true}},customer:{select:{id:true,publicId:true,name:true}},vendor:{select:{id:true,publicId:true,name:true}},rider:{select:{id:true,publicId:true,user:{select:{name:true}}}}}}),
      prisma.orderReview.count({where}),
    ]);
    return res.json({data,total,page:input.data.page,pageSize:input.data.limit});
  }catch(error){return next(error);}
});
app.patch('/api/v1/admin/orders/:orderId/rider',requireUser,requireAdminPermission('orders.manage'),async(req:AuthRequest,res,next)=>{
  const input=z.object({riderId:z.string().trim().min(1).max(100).nullable(),reason:z.string().trim().min(5).max(500)}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_RIDER_ASSIGNMENT',message:'Choose a rider or unassign, and include a reason of at least five characters.'}});
  const orderId=routeParam(req,'orderId');
  try{
    const result=await prisma.$transaction(async tx=>{
      const order=await tx.order.findFirst({where:{id:orderId,isDemo:false},include:{delivery:true,vendor:true,address:true}});
      if(!order)throw Object.assign(new Error('Order not found.'),{status:404});
      if(order.status!==OrderStatus.READY_FOR_PICKUP&&order.status!==OrderStatus.RIDER_ASSIGNED)throw Object.assign(new Error('Rider assignment is only available before pickup.'),{status:409});
      if(input.data.riderId){const rider=await tx.riderProfile.findFirst({where:{id:input.data.riderId,status:VendorStatus.APPROVED,user:{isDemo:false,suspendedAt:null}},include:{location:true,deliveries:{where:{status:{in:activeDeliveryStatuses},...(order.delivery?{id:{not:order.delivery.id}}:{})},include:{order:{include:{vendor:true,address:true}}}}}});if(!rider)throw Object.assign(new Error('Choose an approved active rider.'),{status:404});if(rider.deliveries.length>=MAX_ACTIVE_RIDER_DELIVERIES)throw Object.assign(new Error('This rider already has five active deliveries.'),{status:409});if(rider.deliveries.length){const requestedPickup=routeCoordinate(order.vendor.latitude,order.vendor.longitude);const requestedDropoff=order.address?routeCoordinate(order.address.latitude,order.address.longitude):null;if(!isAlongSameRoute(activeDeliveryRoutePaths(rider.deliveries,rider.location),requestedPickup,requestedDropoff))throw Object.assign(new Error('This order does not follow the riderâ€™s active route.'),{status:409});}
        const delivery=order.delivery?await tx.delivery.update({where:{id:order.delivery.id},data:{assignedRiderId:rider.id,status:DeliveryStatus.ASSIGNED,assignedAt:new Date()}}):await tx.delivery.create({data:{orderId:order.id,assignedRiderId:rider.id,status:DeliveryStatus.ASSIGNED,assignedAt:new Date()}});
        await tx.riderOffer.updateMany({where:{deliveryId:delivery.id,status:RiderOfferStatus.PENDING},data:{status:RiderOfferStatus.EXPIRED}});
        await tx.order.update({where:{id:order.id},data:{status:OrderStatus.RIDER_ASSIGNED}});
        await tx.orderStatusEvent.create({data:{orderId:order.id,status:OrderStatus.RIDER_ASSIGNED,actorId:req.auth!.userId,note:`Admin assigned rider: ${input.data.reason}`}});
        await tx.auditLog.create({data:{actorId:req.auth!.userId,action:'ADMIN_ORDER_RIDER_ASSIGNED',targetType:'Order',targetId:order.id,metadata:{riderId:rider.id,reason:input.data.reason},isDemo:false}});
        return {status:OrderStatus.RIDER_ASSIGNED,riderId:rider.id,unassignedRiderUserId:null,displayNumber:order.displayNumber};
      }
      if(!order.delivery?.assignedRiderId)throw Object.assign(new Error('This order has no assigned rider.'),{status:409});
      const previousRider=await tx.riderProfile.findUnique({where:{id:order.delivery.assignedRiderId},select:{userId:true}});
      await tx.delivery.update({where:{id:order.delivery.id},data:{assignedRiderId:null,status:DeliveryStatus.UNASSIGNED,assignedAt:null}});
      await tx.riderOffer.updateMany({where:{deliveryId:order.delivery.id,status:RiderOfferStatus.PENDING},data:{status:RiderOfferStatus.EXPIRED}});
      await tx.order.update({where:{id:order.id},data:{status:OrderStatus.READY_FOR_PICKUP}});
      await tx.orderStatusEvent.create({data:{orderId:order.id,status:OrderStatus.READY_FOR_PICKUP,actorId:req.auth!.userId,note:`Admin unassigned rider: ${input.data.reason}`}});
      await tx.auditLog.create({data:{actorId:req.auth!.userId,action:'ADMIN_ORDER_RIDER_UNASSIGNED',targetType:'Order',targetId:order.id,metadata:{riderId:order.delivery.assignedRiderId,reason:input.data.reason},isDemo:false}});
      return {status:OrderStatus.READY_FOR_PICKUP,riderId:null,unassignedRiderUserId:previousRider?.userId??null,displayNumber:order.displayNumber};
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
    if(!result.riderId){
      await dispatchWaitingDeliveries();
      if(result.unassignedRiderUserId){try{await createNotifications(prisma,[{userId:result.unassignedRiderUserId,role:Role.RIDER,title:'Order unassigned',body:`Order #${String(result.displayNumber).padStart(9,'0')} has been unassigned from you by operations. ${input.data.reason}`,type:'ORDER_UNASSIGNED',orderId,eventKey:`order-unassigned:${orderId}:${Date.now()}`}]);}catch(error){logNotificationError('rider_order_unassigned_notification_failed',error);}}
    }
    emitOrderStatusNotification(orderId,result.status,result.riderId??undefined);
    return res.json({data:result});
  }catch(error){const failure=error as Error&{status?:number};if(failure.status)return res.status(failure.status).json({error:{code:'RIDER_ASSIGNMENT_FAILED',message:failure.message}});if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2034')return res.status(409).json({error:{code:'RIDER_ASSIGNMENT_CONFLICT',message:'The order changed. Refresh and try again.'}});return next(error);}
});
app.get('/api/v1/admin/customers',requireUser,requireAdminPermission('customers.read'),async(req,res,next)=>{
  const input=z.object({q:z.string().trim().max(120).optional(),page:z.coerce.number().int().min(1).default(1),limit:z.coerce.number().int().min(1).max(100).default(25)}).safeParse(req.query);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_QUERY',message:'Customer search or pagination is invalid.'}});
  const where:Prisma.UserWhereInput={isDemo:false,roles:{has:Role.CUSTOMER},...(input.data.q?{OR:[{publicId:{contains:input.data.q,mode:'insensitive'}},{name:{contains:input.data.q,mode:'insensitive'}},{email:{contains:input.data.q,mode:'insensitive'}},{phone:{contains:input.data.q}}]}:{})};
  try{
    const [data,total]=await Promise.all([
      prisma.user.findMany({where,orderBy:{createdAt:'desc'},skip:(input.data.page-1)*input.data.limit,take:input.data.limit,select:{id:true,publicId:true,name:true,email:true,phone:true,createdAt:true,wallets:{where:{role:Role.CUSTOMER},take:1,select:{balanceMinor:true,status:true}},_count:{select:{orders:true,addresses:true}}}}),
      prisma.user.count({where})
    ]);
    return res.json({data:data.map(({wallets,...user})=>({...user,wallet:wallets[0]??null})),total,page:input.data.page,pageSize:input.data.limit});
  }catch(error){return next(error);}
});
const adminRestaurantFields={name:z.string().trim().min(2).max(120),businessCategory:vendorBusinessCategory.default('RESTAURANT'),slug:z.string().trim().min(2).max(140).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).optional(),description:z.string().trim().max(1000).optional(),address:z.string().trim().min(5).max(300),contactPhone:z.string().trim().max(40).optional().nullable(),openingTime:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),closingTime:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),logoUrl:z.string().url().max(2048).optional().nullable(),coverImageUrl:z.string().url().max(2048).optional().nullable(),latitude:z.number().min(-90).max(90).optional().nullable(),longitude:z.number().min(-180).max(180).optional().nullable(),isOpen:z.boolean().optional()};
const adminRestaurantSchema=z.object(adminRestaurantFields);
const adminRestaurantUpdateSchema=z.object(adminRestaurantFields).partial();
app.get('/api/v1/admin/restaurants/location-suggestions',requireUser,requireAdminPermission('restaurants.manage'),async(req,res)=>{
  const query=z.string().trim().min(3).max(120).safeParse(req.query.q);
  if(!query.success)return res.status(400).json({error:{code:'INVALID_LOCATION_QUERY',message:'Enter at least 3 characters to search for a Nigerian location.'}});
  if(!placesConfigured())return res.status(503).json({error:{code:'PLACES_NOT_CONFIGURED',message:'Location search is not configured on this server.'}});
  try{return res.json({data:await suggestPlaces(query.data)});}
  catch(error){if(error instanceof GoogleMapsError)return res.status(error.status===undefined?502:503).json({error:{code:'PLACE_SEARCH_UNAVAILABLE',message:error.message}});return res.status(502).json({error:{code:'PLACE_SEARCH_UNAVAILABLE',message:'Could not search Nigerian locations.'}});}
});
app.post('/api/v1/admin/restaurants/resolve-location',requireUser,requireAdminPermission('restaurants.manage'),async(req,res)=>{
  const input=z.object({placeId:z.string().trim().min(1).max(512)}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_PLACE',message:'Choose a location from the Nigerian search results.'}});
  if(!placesConfigured())return res.status(503).json({error:{code:'PLACES_NOT_CONFIGURED',message:'Location search is not configured on this server.'}});
  try{return res.json({data:await resolveAddressPlace(input.data.placeId)});}
  catch(error){if(error instanceof GoogleMapsError)return res.status(error.status===undefined?502:503).json({error:{code:'PLACE_UNAVAILABLE',message:error.message}});return res.status(502).json({error:{code:'PLACE_UNAVAILABLE',message:'Could not load that Nigerian location.'}});}
});
app.post('/api/v1/admin/restaurants/media/sign',requireUser,requireAdminPermission('restaurants.manage'),(req:AuthRequest,res)=>{
  try{return res.json({data:createAdminRestaurantImageUploadSignature(req.auth!.userId)});}
  catch(error){if(error instanceof MediaProviderError)return res.status(error.status).json({error:{code:'MEDIA_UPLOAD_UNAVAILABLE',message:error.message}});return res.status(500).json({error:{code:'MEDIA_UPLOAD_UNAVAILABLE',message:'Could not prepare the image upload.'}});}
});
app.get('/api/v1/admin/restaurants',requireUser,requireAdminPermission('restaurants.read'),async(_req,res,next)=>{
  try{const data=await prisma.vendor.findMany({where:{fulfillmentMode:'ADMIN_ERRAND',isDemo:false,status:{not:VendorStatus.SUSPENDED}},orderBy:{createdAt:'desc'},include:{_count:{select:{products:true,orders:true}},products:{orderBy:{createdAt:'desc'},take:100,include:{addons:{orderBy:{createdAt:'asc'}}}}}});return res.json({data});}catch(error){return next(error);}
});
app.post('/api/v1/admin/restaurants',requireUser,requireAdminPermission('restaurants.manage'),async(req:AuthRequest,res,next)=>{
  const input=adminRestaurantSchema.safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_RESTAURANT',message:`Restaurant details are invalid: ${input.error.issues.map(issue=>`${issue.path.join('.')||'details'} ${issue.message}`).join('; ')}`}});
  const slugBase=(input.data.slug??input.data.name).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,120)||'restaurant';
  let slug=slugBase;
  try{for(let suffix=2;await prisma.vendor.findUnique({where:{slug},select:{id:true}});suffix++)slug=`${slugBase.slice(0,Math.max(1,120-String(suffix).length-1))}-${suffix}`;const row=await prisma.vendor.create({data:{ownerId:req.auth!.userId,ownerName:'Smile managed',name:input.data.name,businessCategory:input.data.businessCategory,slug,description:input.data.description??'',address:input.data.address,contactPhone:input.data.contactPhone??null,openingTime:input.data.openingTime??'09:00',closingTime:input.data.closingTime??'21:00',logoUrl:input.data.logoUrl??null,coverImageUrl:input.data.coverImageUrl??null,latitude:input.data.latitude??null,longitude:input.data.longitude??null,status:VendorStatus.APPROVED,fulfillmentMode:'ADMIN_ERRAND',isOpen:input.data.isOpen??false}});await prisma.auditLog.create({data:{actorId:req.auth!.userId,action:'ADMIN_RESTAURANT_CREATED',targetType:'Vendor',targetId:row.id,metadata:{name:row.name,slug:row.slug,businessCategory:row.businessCategory}}});return res.status(201).json({data:row});}catch(error){if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002')return res.status(409).json({error:{code:'RESTAURANT_SLUG_EXISTS',message:'That vendor URL is already in use. Please try again.'}});return next(error);}
});
app.patch('/api/v1/admin/restaurants/:restaurantId',requireUser,requireAdminPermission('restaurants.manage'),async(req:AuthRequest,res,next)=>{
  const input=adminRestaurantUpdateSchema.safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_RESTAURANT',message:'Check the restaurant fields and location.'}});
  try{const id=routeParam(req,'restaurantId');const existing=await prisma.vendor.findFirst({where:{id,fulfillmentMode:'ADMIN_ERRAND',isDemo:false},select:{id:true,latitude:true,longitude:true}});if(!existing)return res.status(404).json({error:{code:'RESTAURANT_NOT_FOUND',message:'Restaurant not found.'}});if(input.data.isOpen===true){const latitude=input.data.latitude??(existing.latitude===null?null:Number(existing.latitude));const longitude=input.data.longitude??(existing.longitude===null?null:Number(existing.longitude));const available=await prisma.product.count({where:{vendorId:id,available:true}});if(latitude===null||longitude===null||available===0)return res.status(409).json({error:{code:'RESTAURANT_NOT_READY_TO_PUBLISH',message:'Add a pickup map pin and at least one available product before publishing.'}});}const {isOpen,...fields}=input.data;const row=await prisma.vendor.update({where:{id},data:{...fields,...(isOpen===undefined?{}:{isOpen}),...(input.data.slug?{slug:input.data.slug}:{}),...(input.data.latitude===undefined?{}:{geocodedAt:new Date()})}});await prisma.auditLog.create({data:{actorId:req.auth!.userId,action:'ADMIN_RESTAURANT_UPDATED',targetType:'Vendor',targetId:id,metadata:input.data}});return res.json({data:row});}catch(error){if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002')return res.status(409).json({error:{code:'RESTAURANT_SLUG_EXISTS',message:'That restaurant URL is already in use.'}});return next(error);}
});
app.delete('/api/v1/admin/restaurants/:restaurantId',requireUser,requireAdminPermission('restaurants.manage'),async(req:AuthRequest,res,next)=>{
  try{const id=routeParam(req,'restaurantId');const existing=await prisma.vendor.findFirst({where:{id,fulfillmentMode:'ADMIN_ERRAND',isDemo:false},select:{id:true}});if(!existing)return res.status(404).json({error:{code:'RESTAURANT_NOT_FOUND',message:'Restaurant not found.'}});await prisma.$transaction([prisma.vendor.update({where:{id},data:{isOpen:false,status:VendorStatus.SUSPENDED}}),prisma.product.updateMany({where:{vendorId:id},data:{available:false}}),prisma.auditLog.create({data:{actorId:req.auth!.userId,action:'ADMIN_RESTAURANT_ARCHIVED',targetType:'Vendor',targetId:id}})]);return res.status(204).end();}catch(error){return next(error);}
});
app.post('/api/v1/admin/restaurants/:restaurantId/products',requireUser,requireAdminPermission('restaurants.manage'),async(req:AuthRequest,res,next)=>{
  const input=z.object({name:z.string().trim().min(2).max(120),description:z.string().trim().max(1000).optional(),category:z.string().trim().min(2).max(80),priceMinor:z.number().int().min(1).max(100_000_000),imageUrl:z.string().url().max(1000).optional().nullable(),available:z.boolean().optional(),stock:z.number().int().min(0).nullable().optional()}).safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_PRODUCT',message:'Check the product name, category, price, image, and stock.'}});
  try{const vendor=await prisma.vendor.findFirst({where:{id:routeParam(req,'restaurantId'),fulfillmentMode:'ADMIN_ERRAND',isDemo:false},select:{id:true}});if(!vendor)return res.status(404).json({error:{code:'RESTAURANT_NOT_FOUND',message:'Restaurant not found.'}});const product=await prisma.product.create({data:{vendorId:vendor.id,name:input.data.name,description:input.data.description??'',category:input.data.category,priceMinor:input.data.priceMinor,imageUrl:input.data.imageUrl??null,available:input.data.available??true,stock:input.data.stock??null}});await prisma.auditLog.create({data:{actorId:req.auth!.userId,action:'ADMIN_RESTAURANT_PRODUCT_CREATED',targetType:'Product',targetId:product.id,metadata:{vendorId:vendor.id,name:product.name}}});return res.status(201).json({data:product});}catch(error){return next(error);}
});
const adminRestaurantExtraSchema=z.object({name:z.string().trim().min(2).max(100),priceMinor:z.number().int().min(1).max(100_000_000)});
app.post('/api/v1/admin/restaurants/:restaurantId/products/:productId/extras',requireUser,requireAdminPermission('restaurants.manage'),async(req:AuthRequest,res,next)=>{
  const input=adminRestaurantExtraSchema.safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_EXTRA',message:'Enter an extra name and a positive price.'}});
  try{const product=await prisma.product.findFirst({where:{id:routeParam(req,'productId'),vendorId:routeParam(req,'restaurantId'),vendor:{is:{fulfillmentMode:'ADMIN_ERRAND',isDemo:false}}},select:{id:true}});if(!product)return res.status(404).json({error:{code:'PRODUCT_NOT_FOUND',message:'Product not found.'}});const count=await prisma.productAddon.count({where:{productId:product.id,available:true}});if(count>=20)return res.status(409).json({error:{code:'ADDON_LIMIT',message:'A product can have up to 20 active extras.'}});return res.status(201).json({data:await prisma.productAddon.create({data:{...input.data,productId:product.id}})});}catch(error){return next(error);}
});
app.patch('/api/v1/admin/restaurants/:restaurantId/products/:productId/extras/:extraId',requireUser,requireAdminPermission('restaurants.manage'),async(req:AuthRequest,res,next)=>{
  const input=adminRestaurantExtraSchema.partial().extend({available:z.boolean().optional()}).safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_EXTRA',message:'Check the extra name, price, and availability.'}});
  try{const changed=await prisma.productAddon.updateMany({where:{id:routeParam(req,'extraId'),productId:routeParam(req,'productId'),product:{is:{vendorId:routeParam(req,'restaurantId'),vendor:{is:{fulfillmentMode:'ADMIN_ERRAND',isDemo:false}}}}},data:input.data});if(!changed.count)return res.status(404).json({error:{code:'EXTRA_NOT_FOUND',message:'Extra not found.'}});return res.json({data:await prisma.productAddon.findUnique({where:{id:routeParam(req,'extraId')}})});}catch(error){return next(error);}
});
app.delete('/api/v1/admin/restaurants/:restaurantId/products/:productId/extras/:extraId',requireUser,requireAdminPermission('restaurants.manage'),async(req,res,next)=>{
  try{const changed=await prisma.productAddon.updateMany({where:{id:routeParam(req,'extraId'),productId:routeParam(req,'productId'),product:{is:{vendorId:routeParam(req,'restaurantId'),vendor:{is:{fulfillmentMode:'ADMIN_ERRAND',isDemo:false}}}}},data:{available:false}});if(!changed.count)return res.status(404).json({error:{code:'EXTRA_NOT_FOUND',message:'Extra not found.'}});return res.status(204).end();}catch(error){return next(error);}
});
app.patch('/api/v1/admin/restaurants/:restaurantId/products/:productId',requireUser,requireAdminPermission('restaurants.manage'),async(req:AuthRequest,res,next)=>{
  const input=z.object({name:z.string().trim().min(2).max(120).optional(),description:z.string().trim().max(1000).optional(),category:z.string().trim().min(2).max(80).optional(),priceMinor:z.number().int().min(1).max(100_000_000).optional(),imageUrl:z.string().url().max(1000).nullable().optional(),available:z.boolean().optional(),stock:z.number().int().min(0).nullable().optional()}).strict().safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_PRODUCT',message:'Check the product fields.'}});
  try{const product=await prisma.product.findFirst({where:{id:routeParam(req,'productId'),vendor:{is:{id:routeParam(req,'restaurantId'),fulfillmentMode:'ADMIN_ERRAND'}}},select:{id:true}});if(!product)return res.status(404).json({error:{code:'PRODUCT_NOT_FOUND',message:'Product not found.'}});return res.json({data:await prisma.product.update({where:{id:product.id},data:input.data})});}catch(error){return next(error);}
});
app.delete('/api/v1/admin/restaurants/:restaurantId/products/:productId',requireUser,requireAdminPermission('restaurants.manage'),async(req,res,next)=>{
  try{const id=routeParam(req,'productId');const row=await prisma.product.findFirst({where:{id,vendor:{is:{id:routeParam(req,'restaurantId'),fulfillmentMode:'ADMIN_ERRAND'}}},select:{id:true}});if(!row)return res.status(404).json({error:{code:'PRODUCT_NOT_FOUND',message:'Product not found.'}});await prisma.product.update({where:{id},data:{available:false}});return res.status(204).end();}catch(error){return next(error);}
});

app.get('/api/v1/admin/vendors',requireUser,requireAdminPermission('vendors.read'),async(req,res,next)=>{
  const input=z.object({q:z.string().trim().max(120).optional(),status:z.nativeEnum(VendorStatus).optional(),page:z.coerce.number().int().min(1).default(1),limit:z.coerce.number().int().min(1).max(100).default(25)}).safeParse(req.query);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_QUERY',message:'Vendor search or pagination is invalid.'}});
  const where:Prisma.VendorWhereInput={isDemo:false,...(input.data.status?{status:input.data.status}:{}),...(input.data.q?{OR:[{publicId:{contains:input.data.q,mode:'insensitive'}},{name:{contains:input.data.q,mode:'insensitive'}},{address:{contains:input.data.q,mode:'insensitive'}},{owner:{name:{contains:input.data.q,mode:'insensitive'}}}]}:{})};
  try{
    const [data,total]=await Promise.all([
      prisma.vendor.findMany({where,orderBy:{createdAt:'desc'},skip:(input.data.page-1)*input.data.limit,take:input.data.limit,select:{id:true,publicId:true,name:true,address:true,status:true,isOpen:true,createdAt:true,contactPhone:true,owner:{select:{id:true,name:true,email:true,phone:true}},_count:{select:{products:true,orders:true}}}}),
      prisma.vendor.count({where})
    ]);
    return res.json({data,total,page:input.data.page,pageSize:input.data.limit});
  }catch(error){return next(error);}
});
app.get('/api/v1/admin/riders',requireUser,requireAdminPermission('riders.read'),async(req,res,next)=>{
  const input=z.object({q:z.string().trim().max(120).optional(),status:z.nativeEnum(VendorStatus).optional(),page:z.coerce.number().int().min(1).default(1),limit:z.coerce.number().int().min(1).max(100).default(25)}).safeParse(req.query);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_QUERY',message:'Rider search or pagination is invalid.'}});
  const where:Prisma.RiderProfileWhereInput={user:{isDemo:false},...(input.data.status?{status:input.data.status}:{}),...(input.data.q?{OR:[{publicId:{contains:input.data.q,mode:'insensitive'}},{user:{is:{OR:[{publicId:{contains:input.data.q,mode:'insensitive'}},{name:{contains:input.data.q,mode:'insensitive'}},{email:{contains:input.data.q,mode:'insensitive'}},{phone:{contains:input.data.q}}]}}}]}:{})};
  try{
    const [riders,total]=await Promise.all([
      prisma.riderProfile.findMany({where,orderBy:{user:{createdAt:'desc'}},skip:(input.data.page-1)*input.data.limit,take:input.data.limit,select:{id:true,publicId:true,status:true,available:true,vehicleType:true,serviceArea:true,location:{select:{latitude:true,longitude:true,updatedAt:true}},user:{select:{id:true,publicId:true,name:true,email:true,phone:true,createdAt:true}},_count:{select:{deliveries:true}}}}),
      prisma.riderProfile.count({where})
    ]);
    const freshSince=new Date(Date.now()-5*60_000);
    const data=riders.map(({location,...rider})=>({...rider,createdAt:rider.user.createdAt,location:location&&location.updatedAt>=freshSince?location:null}));
    return res.json({data,total,page:input.data.page,pageSize:input.data.limit,locationFreshnessMinutes:5});
  }catch(error){return next(error);}
});
app.get('/api/v1/admin/transactions',requireUser,requireAdminPermission('finance.read'),async(req,res,next)=>{
  const input=z.object({q:z.string().trim().max(120).optional(),status:z.string().trim().max(40).optional(),page:z.coerce.number().int().min(1).default(1),limit:z.coerce.number().int().min(1).max(100).default(25)}).safeParse(req.query);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_QUERY',message:'Transaction search or pagination is invalid.'}});
  const where:Prisma.PaymentWhereInput={isDemo:false,...(input.data.status?{status:input.data.status}:{}),...(input.data.q?{OR:[{id:{contains:input.data.q,mode:'insensitive'}},{providerReference:{contains:input.data.q,mode:'insensitive'}},{orderId:{contains:input.data.q,mode:'insensitive'}}]}:{})};
  try{
    const [data,total]=await Promise.all([
      prisma.payment.findMany({where,orderBy:{createdAt:'desc'},skip:(input.data.page-1)*input.data.limit,take:input.data.limit,select:{id:true,orderId:true,amountMinor:true,status:true,provider:true,providerReference:true,createdAt:true,updatedAt:true,order:{select:{id:true,displayNumber:true,status:true,customer:{select:{name:true}},vendor:{select:{name:true}}}}}}),
      prisma.payment.count({where})
    ]);
    return res.json({data,total,page:input.data.page,pageSize:input.data.limit});
  }catch(error){return next(error);}
});
app.get('/api/v1/admin/errand-purchases',requireUser,requireAdminPermission('finance.read'),async(_req,res,next)=>{
  try{const data=await prisma.errandPurchaseTransfer.findMany({where:{order:{is:{isDemo:false}}},orderBy:{updatedAt:'desc'},take:100,include:{order:{select:{id:true,displayNumber:true,status:true,subtotalMinor:true,customer:{select:{name:true,publicId:true}},vendor:{select:{name:true,address:true}}}},rider:{select:{id:true,publicId:true,user:{select:{name:true}}}}}});return res.json({data});}catch(error){return next(error);}
});
app.post('/api/v1/admin/errand-purchases/:orderId/recover',requireUser,requireAdminPermission('finance.manage'),async(req:AuthRequest,res,next)=>{
  const input=z.object({reason:z.string().trim().min(5).max(500)}).safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'RECOVERY_REASON_REQUIRED',message:'Enter a reason for recording the purchase funds as recovered.'}});
  try{const orderId=routeParam(req,'orderId');const result=await prisma.$transaction(async tx=>{const changed=await tx.errandPurchaseTransfer.updateMany({where:{orderId,status:ErrandPurchaseStatus.RECOVERY_REQUIRED},data:{status:ErrandPurchaseStatus.REFUNDED,recoveredAt:new Date(),recoveryNote:input.data.reason}});if(!changed.count)throw new Error('ERRAND_RECOVERY_STATE_CONFLICT');const transfer=await tx.errandPurchaseTransfer.findUniqueOrThrow({where:{orderId}});await tx.auditLog.create({data:{actorId:req.auth!.userId,action:'ERRAND_PURCHASE_RECOVERED',targetType:'Order',targetId:orderId,metadata:{amountMinor:transfer.amountMinor,reason:input.data.reason}}});return transfer;});return res.json({data:result});}catch(error){if(error instanceof Error&&error.message==='ERRAND_RECOVERY_STATE_CONFLICT')return res.status(409).json({error:{code:error.message,message:'This purchase does not have funds awaiting recovery.'}});return next(error);}
});
app.post('/api/v1/admin/orders/:orderId/refund',requireUser,requireAdminPermission('finance.manage'),async(req:AuthRequest,res,next)=>{
  const orderId=routeParam(req,'orderId');
  const input=z.object({reason:z.string().trim().min(5).max(500)}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_REFUND_REASON',message:'A reason of at least five characters is required to refund an order.'}});
  try{
    const order=await prisma.order.findFirst({where:{id:orderId,isDemo:false},select:{id:true,customerId:true,status:true}});
    if(!order)return res.status(404).json({error:{code:'ORDER_NOT_FOUND',message:'Non-demo order not found.'}});
    const txOutcome=await prisma.$transaction(async tx=>{
      const existingPending=await tx.payment.findFirst({where:{orderId:order.id,isDemo:false,provider:'paystack',status:'REFUND_PENDING'},orderBy:{createdAt:'desc'},select:{id:true,providerReference:true,amountMinor:true}});
      if(existingPending&&existingPending.providerReference){
        await tx.auditLog.create({data:{actorId:req.auth!.userId,action:'ADMIN_ORDER_REFUND_RETRIED',targetType:'Order',targetId:order.id,metadata:{paymentId:existingPending.id,reason:input.data.reason},isDemo:false}});
        return {kind:'paystack',paymentId:existingPending.id,providerReference:existingPending.providerReference,amountMinor:existingPending.amountMinor} as const;
      }
      const outcome=await refundPaidOrderInTx(tx,{orderId:order.id,customerId:order.customerId,actorId:req.auth!.userId,reason:input.data.reason});
      if(outcome.kind==='wallet'||outcome.kind==='paystack'){
        await tx.auditLog.create({data:{actorId:req.auth!.userId,action:'ADMIN_ORDER_REFUND_INITIATED',targetType:'Order',targetId:order.id,metadata:{kind:outcome.kind,amountMinor:outcome.amountMinor,reason:input.data.reason},isDemo:false}});
      }
      return outcome;
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
    if(txOutcome.kind==='none'||txOutcome.kind==='demo')return res.status(409).json({error:{code:'ORDER_NOT_REFUNDABLE',message:'This order does not have a refundable payment.'}});
    if(txOutcome.kind==='wallet'){
      emitOrderStatusNotification(order.id,OrderStatus.REFUNDED);
      emitWalletCreditNotification(txOutcome.userId,txOutcome.amountMinor,txOutcome.reference,'REFUND',order.id);
      return res.json({data:{orderId:order.id,status:OrderStatus.REFUNDED,method:'wallet'}});
    }
    const result=await initiatePaystackRefundForOrder({orderId:order.id,paymentId:txOutcome.paymentId,providerReference:txOutcome.providerReference,amountMinor:txOutcome.amountMinor,actorId:req.auth!.userId,reason:input.data.reason});
    return res.status(result.status==='processed'?200:202).json({data:{orderId:order.id,status:result.status==='processed'?OrderStatus.REFUNDED:OrderStatus.REFUND_PENDING,method:'paystack',refundStatus:result.status}});
  }catch(error){return next(error);}
});
app.get('/api/v1/admin/payment-settings',requireUser,requireAdminPermission('finance.read'),async(_req,res,next)=>{
  try{
    return res.json({data:await getPaymentFeeSettings()});
  }catch(error){return next(error);}
});
app.put('/api/v1/admin/payment-settings',requireUser,requireAdminPermission('finance.manage'),async(req:AuthRequest,res,next)=>{
  const input=z.object({
    baseDeliveryFeeMinor:z.number().int().min(0).max(5_000_000),
    deliveryFeePerKmMinor:z.number().int().min(0).max(1_000_000),
    serviceFeeMinor:z.number().int().min(0).max(5_000_000),
    reason:z.string().trim().max(500).optional(),
  }).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_PAYMENT_SETTINGS',message:'Enter valid non-negative fee amounts in minor units.'}});
  const reason=input.data.reason?.trim()||'Updated platform payment fee settings';
  try{
    const updated=await prisma.$transaction(async tx=>{
      const current=await getPaymentFeeSettings(tx);
      const nextValues={
        baseDeliveryFeeMinor:input.data.baseDeliveryFeeMinor,
        deliveryFeePerKmMinor:input.data.deliveryFeePerKmMinor,
        serviceFeeMinor:input.data.serviceFeeMinor,
      };
      await tx.paymentSettings.upsert({
        where:{id:'default'},
        create:{id:'default',...nextValues,updatedById:req.auth!.userId},
        update:{...nextValues,updatedById:req.auth!.userId},
      });
      await tx.auditLog.create({
        data:{
          actorId:req.auth!.userId,
          action:'ADMIN_PAYMENT_SETTINGS_UPDATED',
          targetType:'PaymentSettings',
          targetId:'default',
          metadata:{
            previous:{
              baseDeliveryFeeMinor:current.baseDeliveryFeeMinor,
              deliveryFeePerKmMinor:current.deliveryFeePerKmMinor,
              serviceFeeMinor:current.serviceFeeMinor,
            },
            next:nextValues,
            reason,
          },
          isDemo:false,
        },
      });
      return getPaymentFeeSettings(tx);
    });
    return res.json({data:updated});
  }catch(error){return next(error);}
});
app.get('/api/v1/admin/applications',requireUser,async(req:AuthRequest,res,next)=>{
  const canReadVendors=hasAdminPermission(req.auth!.roles,'vendors.read');
  const canReadRiders=hasAdminPermission(req.auth!.roles,'riders.read');
  if(!canReadVendors&&!canReadRiders)return res.status(403).json({error:{code:'FORBIDDEN',message:'You do not have access to administrative applications.'}});
  try{
    const [vendors,riders]=await Promise.all([
      canReadVendors?prisma.vendor.findMany({where:{status:{in:[VendorStatus.DRAFT,VendorStatus.PENDING_REVIEW]},isDemo:false},orderBy:{createdAt:'asc'},take:50,select:{id:true,name:true,address:true,status:true,createdAt:true,owner:{select:{name:true,email:true}}}}):Promise.resolve([]),
      canReadRiders?prisma.riderProfile.findMany({where:{status:{in:[VendorStatus.DRAFT,VendorStatus.PENDING_REVIEW]},user:{isDemo:false}},orderBy:{user:{createdAt:'asc'}},take:50,select:{id:true,status:true,vehicleType:true,serviceArea:true,user:{select:{name:true,email:true,createdAt:true}}}}):Promise.resolve([])
    ]);
    return res.json({data:{vendors,riders}});
  }catch(error){return next(error);}
});
app.get('/api/v1/admin/riders/:riderId/nin-document',requireUser,requireAdminPermission('riders.review'),async(req:AuthRequest,res,next)=>{
  const riderId=routeParam(req,'riderId');
  try{
    const rider=await prisma.riderProfile.findUnique({where:{id:riderId},select:{ninDocumentPublicId:true,ninDocumentVersion:true,user:{select:{isDemo:true}}}});
    if(!rider?.ninDocumentPublicId||!rider.ninDocumentVersion)return res.status(404).json({error:{code:'NIN_DOCUMENT_NOT_FOUND',message:'This rider application has no NIN document.'}});
    await prisma.auditLog.create({data:{actorId:req.auth!.userId,action:'RIDER_NIN_DOCUMENT_VIEWED',targetType:'RiderProfile',targetId:riderId,metadata:{},isDemo:rider.user.isDemo}});
    const cloudName=process.env.CLOUDINARY_CLOUD_NAME?.trim();const apiSecret=process.env.CLOUDINARY_API_SECRET?.trim();if(!cloudName||!apiSecret)return res.status(503).json({error:{code:'DOCUMENT_STORAGE_UNAVAILABLE',message:'Private document storage is not configured.'}});
    const publicPath=`v${rider.ninDocumentVersion}/${rider.ninDocumentPublicId}`;const signature=createHash('sha1').update(`${publicPath}${apiSecret}`).digest('base64').replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_').slice(0,8);const encodedPath=publicPath.split('/').map(encodeURIComponent).join('/');
    const document=await fetch(`https://res.cloudinary.com/${encodeURIComponent(cloudName)}/raw/authenticated/s--${signature}--/${encodedPath}`);if(!document.ok)return res.status(502).json({error:{code:'NIN_DOCUMENT_UNAVAILABLE',message:'The private NIN document could not be retrieved.'}});
    const bytes=Buffer.from(await document.arrayBuffer());res.setHeader('Cache-Control','private, no-store');res.setHeader('Content-Type',document.headers.get('content-type')??'application/octet-stream');res.setHeader('Content-Disposition','inline; filename="rider-nin-document"');return res.status(200).send(bytes);
  }catch(error){return next(error);}
});
app.patch('/api/v1/admin/vendors/:vendorId/status',requireUser,requireAdminPermission('vendors.review'),async(req:AuthRequest,res,next)=>{
  const vendorId=routeParam(req,'vendorId');
  const input=z.object({status:z.enum([VendorStatus.APPROVED,VendorStatus.REJECTED,VendorStatus.SUSPENDED]),isOpen:z.boolean().optional(),reason:z.string().trim().min(5).max(500)}).safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_STATUS',message:'Vendor review status and a reason of at least five characters are required.'}});
  try{
    const data=await prisma.$transaction(async tx=>{
      const previous=await tx.vendor.findUniqueOrThrow({where:{id:vendorId},select:{status:true,isOpen:true,isDemo:true}});
      const vendor=await tx.vendor.update({where:{id:vendorId},data:{status:input.data.status,isOpen:vendorIsOpenAfterReview(input.data.status,input.data.isOpen)},select:{id:true,name:true,status:true,isOpen:true}});
      await tx.auditLog.create({data:{actorId:req.auth!.userId,action:previous.status===vendor.status?'VENDOR_VISIBILITY_CHANGED':'VENDOR_STATUS_CHANGED',targetType:'Vendor',targetId:vendor.id,metadata:{previous:{status:previous.status,isOpen:previous.isOpen},next:{status:vendor.status,isOpen:vendor.isOpen},reason:input.data.reason},isDemo:previous.isDemo}});
      return vendor;
    });
    return res.json({data});
  }catch(error){if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2025')return res.status(404).json({error:{code:'VENDOR_NOT_FOUND',message:'Vendor application not found.'}});return next(error);}
});
app.patch('/api/v1/admin/riders/:riderId/status',requireUser,requireAdminPermission('riders.review'),async(req:AuthRequest,res,next)=>{
  const riderId=routeParam(req,'riderId');
  const input=z.object({status:z.enum([VendorStatus.APPROVED,VendorStatus.REJECTED,VendorStatus.SUSPENDED]),reason:z.string().trim().min(5).max(500)}).safeParse(req.body);if(!input.success)return res.status(400).json({error:{code:'INVALID_STATUS',message:'Rider review status and a reason of at least five characters are required.'}});
  try{
    const data=await prisma.$transaction(async tx=>{
      const previous=await tx.riderProfile.findUniqueOrThrow({where:{id:riderId},select:{status:true,available:true,user:{select:{isDemo:true}}}});
      const available=input.data.status===VendorStatus.APPROVED&&(previous.status===VendorStatus.APPROVED?previous.available:true);
      const rider=await tx.riderProfile.update({where:{id:riderId},data:{status:input.data.status,available},select:{id:true,status:true,vehicleType:true,serviceArea:true}});
      await tx.auditLog.create({data:{actorId:req.auth!.userId,action:'RIDER_STATUS_CHANGED',targetType:'RiderProfile',targetId:rider.id,metadata:{previous:{status:previous.status,available:previous.available},next:{status:rider.status,available},reason:input.data.reason},isDemo:previous.user.isDemo}});
      return rider;
    });
    if(data.status===VendorStatus.APPROVED)await dispatchWaitingDeliveries();
    return res.json({data});
  }catch(error){if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2025')return res.status(404).json({error:{code:'RIDER_NOT_FOUND',message:'Rider application not found.'}});return next(error);}
});
app.get('/api/v1/admin/rider-appeals',requireUser,requireAdminPermission('riders.review'),async(req,res,next)=>{
  try{
    const data=await prisma.riderAppeal.findMany({where:{status:'PENDING'},orderBy:{createdAt:'asc'},take:100,include:{rider:{select:{id:true,status:true,user:{select:{id:true,name:true,email:true,phone:true}}}}}});
    return res.json({data});
  }catch(error){return next(error);}
});
app.patch('/api/v1/admin/rider-appeals/:appealId',requireUser,requireAdminPermission('riders.review'),async(req:AuthRequest,res,next)=>{
  const input=z.object({decision:z.enum(['REINSTATE','REJECT']),reason:z.string().trim().min(5).max(500)}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_APPEAL_REVIEW',message:'Choose a decision and enter a reason of at least five characters.'}});
  try{
    const data=await prisma.$transaction(async tx=>{
      const appeal=await tx.riderAppeal.findUniqueOrThrow({where:{id:routeParam(req,'appealId')},include:{rider:{select:{id:true,status:true,user:{select:{isDemo:true}}}}}});
      if(appeal.status!=='PENDING')throw Object.assign(new Error('This appeal has already been reviewed.'),{status:409});
      await tx.riderAppeal.update({where:{id:appeal.id},data:{status:input.data.decision==='REINSTATE'?'APPROVED':'REJECTED',adminNote:input.data.reason,reviewedById:req.auth!.userId,reviewedAt:new Date()}});
      if(input.data.decision==='REINSTATE')await tx.riderProfile.update({where:{id:appeal.rider.id},data:{status:VendorStatus.APPROVED,available:true}});
      await tx.auditLog.create({data:{actorId:req.auth!.userId,action:`RIDER_APPEAL_${input.data.decision}`,targetType:'RiderAppeal',targetId:appeal.id,metadata:{riderId:appeal.rider.id,reason:input.data.reason},isDemo:appeal.rider.user.isDemo}});
      return {id:appeal.id,status:input.data.decision==='REINSTATE'?'APPROVED':'REJECTED'};
    });
    if(input.data.decision==='REINSTATE')await dispatchWaitingDeliveries();
    return res.json({data});
  }catch(error){const failure=error as Error&{status?:number};if(failure.status)return res.status(failure.status).json({error:{code:'APPEAL_REVIEW_CONFLICT',message:failure.message}});if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2025')return res.status(404).json({error:{code:'APPEAL_NOT_FOUND',message:'Appeal not found.'}});return next(error);}
});
app.get('/api/v1/admin/accounts',requireUser,requireAdminPermission('accounts.manage'),async(req,res,next)=>{
  const input=z.object({q:z.string().trim().max(120).optional(),page:z.coerce.number().int().min(1).default(1),limit:z.coerce.number().int().min(1).max(100).default(25)}).safeParse(req.query);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_QUERY',message:'Account search or pagination is invalid.'}});
  const where:Prisma.UserWhereInput={isDemo:false,...(input.data.q?{OR:[{publicId:{contains:input.data.q,mode:'insensitive'}},{name:{contains:input.data.q,mode:'insensitive'}},{email:{contains:input.data.q,mode:'insensitive'}},{phone:{contains:input.data.q}}]}:{})};
  try{const [data,total]=await Promise.all([prisma.user.findMany({where,orderBy:{createdAt:'desc'},skip:(input.data.page-1)*input.data.limit,take:input.data.limit,select:{id:true,publicId:true,name:true,email:true,phone:true,roles:true,createdAt:true,suspendedAt:true,suspensionReason:true}}),prisma.user.count({where})]);return res.json({data,total,page:input.data.page,pageSize:input.data.limit});}catch(error){return next(error);}
});
app.patch('/api/v1/admin/accounts/:userId/status',requireUser,requireAdminPermission('accounts.manage'),async(req:AuthRequest,res,next)=>{
  const input=z.object({suspended:z.boolean(),reason:z.string().trim().min(5).max(500)}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_ACCOUNT_STATUS',message:'Choose an account state and enter a reason of at least five characters.'}});
  try{const data=await prisma.$transaction(async tx=>{const previous=await tx.user.findUniqueOrThrow({where:{id:routeParam(req,'userId')},select:{roles:true,isDemo:true,suspendedAt:true}});if(previous.roles.some(isAdminRole))throw Object.assign(new Error('Administrator accounts cannot be changed here.'),{status:403});const user=await tx.user.update({where:{id:routeParam(req,'userId')},data:{suspendedAt:input.data.suspended?new Date():null,suspensionReason:input.data.suspended?input.data.reason:null},select:{id:true,suspendedAt:true,suspensionReason:true}});if(input.data.suspended)await tx.session.updateMany({where:{userId:user.id,revokedAt:null},data:{revokedAt:new Date()}});if(user.suspendedAt){await tx.riderProfile.updateMany({where:{userId:user.id},data:{available:false}});await tx.vendor.updateMany({where:{ownerId:user.id},data:{isOpen:false}});}await tx.auditLog.create({data:{actorId:req.auth!.userId,action:input.data.suspended?'USER_ACCOUNT_SUSPENDED':'USER_ACCOUNT_REINSTATED',targetType:'User',targetId:user.id,metadata:{reason:input.data.reason,previousSuspended:Boolean(previous.suspendedAt)},isDemo:previous.isDemo}});return user;});return res.json({data});}catch(error){const failure=error as Error&{status?:number};if(failure.status)return res.status(failure.status).json({error:{code:'ACCOUNT_ACTION_DENIED',message:failure.message}});if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2025')return res.status(404).json({error:{code:'ACCOUNT_NOT_FOUND',message:'Account not found.'}});return next(error);}
});
app.get('/api/v1/admin/disputes',requireUser,requireAdminPermission('disputes.read'),async(req,res,next)=>{
  const input=z.object({q:z.string().trim().max(120).optional(),status:z.nativeEnum(SupportTicketStatus).optional(),category:z.nativeEnum(SupportTicketCategory).optional(),page:z.coerce.number().int().min(1).default(1),limit:z.coerce.number().int().min(1).max(100).default(25)}).safeParse(req.query);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_QUERY',message:'Dispute filters or pagination are invalid.'}});
  const where:Prisma.SupportTicketWhereInput={
    isDemo:false,
    ...(input.data.status?{status:input.data.status}:{}),
    ...(input.data.category?{category:input.data.category}:{}),
    ...(input.data.q?{OR:[
      {id:{contains:input.data.q,mode:'insensitive'}},
      {subject:{contains:input.data.q,mode:'insensitive'}},
      {description:{contains:input.data.q,mode:'insensitive'}},
      {orderId:{contains:input.data.q,mode:'insensitive'}},
      {customer:{is:{name:{contains:input.data.q,mode:'insensitive'}}}},
    ]}:{})
  };
  try{
    const [data,total]=await Promise.all([
      prisma.supportTicket.findMany({
        where,orderBy:{updatedAt:'desc'},skip:(input.data.page-1)*input.data.limit,take:input.data.limit,
        select:{
          id:true,subject:true,description:true,category:true,status:true,resolution:true,orderId:true,customerId:true,createdAt:true,updatedAt:true,resolvedAt:true,
          customer:{select:{id:true,name:true,email:true,phone:true}},
          order:{select:{id:true,status:true,totalMinor:true,createdAt:true}},
          createdBy:{select:{id:true,name:true,email:true}},
          assignedAdmin:{select:{id:true,name:true,email:true}},
        }
      }),
      prisma.supportTicket.count({where})
    ]);
    return res.json({data,total,page:input.data.page,pageSize:input.data.limit});
  }catch(error){return next(error);}
});
app.post('/api/v1/admin/disputes',requireUser,requireAdminPermission('disputes.manage'),async(req:AuthRequest,res,next)=>{
  const input=z.object({
    subject:z.string().trim().min(4).max(160),description:z.string().trim().min(10).max(5000),
    category:z.nativeEnum(SupportTicketCategory),customerId:z.string().trim().min(1).max(100).optional(),
    orderId:z.string().trim().min(1).max(100).optional(),reason:z.string().trim().min(5).max(500),
  }).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_DISPUTE',message:'Enter a valid dispute and link a customer or order.'}});
  const {customerId,orderId}=input.data;
  try{
    const linkedOrder=orderId?await prisma.order.findFirst({where:{id:orderId,isDemo:false},select:{id:true,customerId:true}}):null;
    if(orderId&&!linkedOrder)return res.status(404).json({error:{code:'ORDER_NOT_FOUND',message:'A non-demo order with that ID was not found.'}});
    if(customerId&&linkedOrder&&linkedOrder.customerId!==customerId)return res.status(400).json({error:{code:'CUSTOMER_ORDER_MISMATCH',message:'The selected customer does not own this order.'}});
    const resolvedCustomerId=customerId??linkedOrder?.customerId;
    if(resolvedCustomerId){
      const customer=await prisma.user.findFirst({where:{id:resolvedCustomerId,isDemo:false,roles:{has:Role.CUSTOMER}},select:{id:true}});
      if(!customer)return res.status(404).json({error:{code:'CUSTOMER_NOT_FOUND',message:'A non-demo customer with that ID was not found.'}});
    }
    const data=await prisma.$transaction(async tx=>{
      const ticket=await tx.supportTicket.create({
        data:{
          subject:input.data.subject,description:input.data.description,category:input.data.category,
          ...(resolvedCustomerId?{customerId:resolvedCustomerId}:{}),...(orderId?{orderId}:{}),
          createdById:req.auth!.userId,assignedAdminId:req.auth!.userId,isDemo:false,
        },
        select:{
          id:true,subject:true,description:true,category:true,status:true,resolution:true,orderId:true,customerId:true,createdAt:true,updatedAt:true,resolvedAt:true,
          customer:{select:{id:true,name:true,email:true,phone:true}},order:{select:{id:true,status:true,totalMinor:true,createdAt:true}},
          createdBy:{select:{id:true,name:true,email:true}},assignedAdmin:{select:{id:true,name:true,email:true}},
        },
      });
      await tx.auditLog.create({data:{actorId:req.auth!.userId,action:'SUPPORT_TICKET_CREATED',targetType:'SupportTicket',targetId:ticket.id,metadata:{category:ticket.category,orderId:ticket.orderId,customerId:ticket.customerId,reason:input.data.reason},isDemo:false}});
      return ticket;
    });
    return res.status(201).json({data});
  }catch(error){return next(error);}
});
app.patch('/api/v1/admin/disputes/:ticketId',requireUser,requireAdminPermission('disputes.manage'),async(req:AuthRequest,res,next)=>{
  const ticketId=routeParam(req,'ticketId');
  const input=z.object({
    status:z.nativeEnum(SupportTicketStatus).optional(),resolution:z.string().trim().max(5000).nullable().optional(),
    assignedAdminId:z.string().trim().min(1).max(100).nullable().optional(),reason:z.string().trim().min(5).max(500),
  }).refine(value=>value.status!==undefined||value.resolution!==undefined||value.assignedAdminId!==undefined,'At least one ticket field must change.')
    .refine(value=>!['RESOLVED','CLOSED'].includes(value.status??'')||Boolean(value.resolution?.trim()),'A resolution is required to resolve or close a dispute.')
    .safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_DISPUTE_UPDATE',message:'Choose a valid update; resolved or closed disputes require resolution details.'}});
  try{
    if(input.data.assignedAdminId){
      const adminRoles=[Role.ADMIN,Role.SUPER_ADMIN,Role.OPERATIONS_MANAGER,Role.FINANCE_ADMIN,Role.CUSTOMER_SUPPORT,Role.VENDOR_MANAGER,Role.RIDER_MANAGER,Role.MARKETING_MANAGER,Role.ANALYST,Role.READ_ONLY_ADMIN];
      const admin=await prisma.user.findFirst({where:{id:input.data.assignedAdminId,roles:{hasSome:adminRoles}},select:{id:true}});
      if(!admin)return res.status(404).json({error:{code:'ADMIN_NOT_FOUND',message:'The assigned account is not an administrator.'}});
    }
    const result=await prisma.$transaction(async tx=>{
      const previous=await tx.supportTicket.findFirst({where:{id:ticketId,isDemo:false},select:{id:true,status:true,resolution:true,assignedAdminId:true,resolvedAt:true}});
      if(!previous)return null;
      const status=input.data.status??previous.status;
      const resolution=input.data.resolution===undefined?previous.resolution:input.data.resolution;
      if((status===SupportTicketStatus.RESOLVED||status===SupportTicketStatus.CLOSED)&&!resolution?.trim())throw new Error('DISPUTE_RESOLUTION_REQUIRED');
      const assignedAdminId=input.data.assignedAdminId===undefined?previous.assignedAdminId:input.data.assignedAdminId;
      const ticket=await tx.supportTicket.update({
        where:{id:ticketId},
        data:{status,resolution,assignedAdminId,resolvedAt:status===SupportTicketStatus.RESOLVED||status===SupportTicketStatus.CLOSED?previous.resolvedAt??new Date():null},
        select:{
          id:true,subject:true,description:true,category:true,status:true,resolution:true,orderId:true,customerId:true,createdAt:true,updatedAt:true,resolvedAt:true,
          customer:{select:{id:true,name:true,email:true,phone:true}},order:{select:{id:true,status:true,totalMinor:true,createdAt:true}},
          createdBy:{select:{id:true,name:true,email:true}},assignedAdmin:{select:{id:true,name:true,email:true}},
        },
      });
      await tx.auditLog.create({data:{
        actorId:req.auth!.userId,action:'SUPPORT_TICKET_UPDATED',targetType:'SupportTicket',targetId:ticket.id,
        metadata:{previous:{status:previous.status,resolution:previous.resolution,assignedAdminId:previous.assignedAdminId},next:{status:ticket.status,resolution:ticket.resolution,assignedAdminId:ticket.assignedAdmin?.id??null},reason:input.data.reason},
        isDemo:false,
      }});
      return ticket;
    });
    if(!result)return res.status(404).json({error:{code:'DISPUTE_NOT_FOUND',message:'Dispute not found.'}});
    return res.json({data:result});
  }catch(error){
    if(error instanceof Error&&error.message==='DISPUTE_RESOLUTION_REQUIRED')return res.status(400).json({error:{code:'DISPUTE_RESOLUTION_REQUIRED',message:'Add resolution details before resolving or closing a dispute.'}});
    return next(error);
  }
});
app.post('/api/v1/admin/disputes/:ticketId/reconcile-wallet-transfer',requireUser,requireAdminPermission('finance.manage'),async(req:AuthRequest,res,next)=>{
  const input=z.object({reference:z.string().trim().min(8).max(120)}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_PAYSTACK_REFERENCE',message:'Enter a valid Paystack transaction reference.'}});
  try{
    const ticket=await prisma.supportTicket.findFirst({where:{id:routeParam(req,'ticketId'),isDemo:false,category:SupportTicketCategory.PAYMENT_COMPLAINT,customerId:{not:null}},select:{id:true,customerId:true,subject:true}});
    if(!ticket?.customerId)return res.status(404).json({error:{code:'PAYMENT_REPORT_NOT_FOUND',message:'This payment report is not available for reconciliation.'}});
    const wallet=await prisma.wallet.findUnique({where:{userId_role:{userId:ticket.customerId,role:Role.CUSTOMER}},select:{id:true,userId:true,role:true,dvaAccountNumber:true,paystackCustomerCode:true}});
    if(!wallet)return res.status(404).json({error:{code:'CUSTOMER_WALLET_NOT_FOUND',message:'The reported customer wallet could not be found.'}});
    const result=await reconcileTitanTransaction({...wallet,role:Role.CUSTOMER},input.data.reference);
    if(result.status!=='success')return res.status(202).json({data:{...result,reportId:ticket.id}});
    await prisma.$transaction(async tx=>{
      await tx.supportTicket.update({where:{id:ticket.id},data:{status:SupportTicketStatus.RESOLVED,resolution:`Paystack confirmed and reconciled transfer ${input.data.reference}. Wallet credited: ${result.credited?'yes':'already reconciled'}.`,assignedAdminId:req.auth!.userId,resolvedAt:new Date()}});
      await tx.auditLog.create({data:{actorId:req.auth!.userId,action:'WALLET_TRANSFER_RECONCILED',targetType:'SupportTicket',targetId:ticket.id,metadata:{reference:input.data.reference,customerId:ticket.customerId,amountMinor:result.amountMinor,credited:result.credited},isDemo:false}});
    });
    return res.json({data:{...result,reportId:ticket.id}});
  }catch(error){
    if(error instanceof PaystackError)return res.status(503).json({error:{code:'PAYSTACK_UNAVAILABLE',message:error.message}});
    const failure=error as Error&{status?:number;code?:string};
    if(failure.status)return res.status(failure.status).json({error:{code:failure.code??'RECONCILIATION_FAILED',message:failure.message}});
    return next(error);
  }
});
app.get('/api/v1/admin/audit-logs',requireUser,requireAdminPermission('audit.read'),async(req,res,next)=>{
  const input=z.object({cursor:z.string().optional(),limit:z.coerce.number().int().min(1).max(100).default(50)}).safeParse(req.query);if(!input.success)return res.status(400).json({error:{code:'INVALID_QUERY',message:'Audit-log pagination is invalid.'}});
  try{const data=await prisma.auditLog.findMany({where:{isDemo:false},orderBy:{createdAt:'desc'},take:input.data.limit,...(input.data.cursor?{skip:1,cursor:{id:input.data.cursor}}:{}),select:{id:true,actorId:true,action:true,targetType:true,targetId:true,metadata:true,createdAt:true}});return res.json({data,nextCursor:data.length===input.data.limit?data.at(-1)?.id:null});}catch(error){return next(error);}
});
app.get('/api/v1/admin/sessions',requireUser,requireAdminPermission('sessions.manage'),async(_req,res,next)=>{
  const adminRoles=[Role.ADMIN,Role.SUPER_ADMIN,Role.OPERATIONS_MANAGER,Role.FINANCE_ADMIN,Role.CUSTOMER_SUPPORT,Role.VENDOR_MANAGER,Role.RIDER_MANAGER,Role.MARKETING_MANAGER,Role.ANALYST,Role.READ_ONLY_ADMIN];
  try{
    const data=await prisma.session.findMany({where:{user:{roles:{hasSome:adminRoles}}},orderBy:{createdAt:'desc'},take:100,select:{id:true,createdAt:true,expiresAt:true,revokedAt:true,user:{select:{id:true,name:true,email:true,roles:true,isDemo:true}}}});
    return res.json({data});
  }catch(error){return next(error);}
});
app.delete('/api/v1/admin/sessions/:sessionId',requireUser,requireAdminPermission('sessions.manage'),async(req:AuthRequest,res,next)=>{
  const sessionId=routeParam(req,'sessionId');
  const input=z.object({reason:z.string().trim().min(5).max(500)}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'REASON_REQUIRED',message:'A reason of at least five characters is required to revoke a session.'}});
  try{
    const data=await prisma.$transaction(async tx=>{
      const session=await tx.session.findUnique({where:{id:sessionId},select:{id:true,userId:true,revokedAt:true,user:{select:{isDemo:true}}}});
      if(!session)return null;
      if(!session.revokedAt)await tx.session.update({where:{id:session.id},data:{revokedAt:new Date()}});
      await tx.auditLog.create({data:{actorId:req.auth!.userId,action:'ADMIN_SESSION_REVOKED',targetType:'Session',targetId:session.id,metadata:{userId:session.userId,reason:input.data.reason},isDemo:session.user.isDemo}});
      return {id:session.id,revoked:true};
    });
    if(!data)return res.status(404).json({error:{code:'SESSION_NOT_FOUND',message:'Session not found.'}});
    return res.json({data});
  }catch(error){return next(error);}
});
app.get('/api/v1/admin/admins',requireUser,requireAdminPermission('admins.manage'),async(_req,res,next)=>{
  try{
    const data=await prisma.user.findMany({where:{roles:{hasSome:[Role.ADMIN,Role.SUPER_ADMIN,Role.OPERATIONS_MANAGER,Role.FINANCE_ADMIN,Role.CUSTOMER_SUPPORT,Role.VENDOR_MANAGER,Role.RIDER_MANAGER,Role.MARKETING_MANAGER,Role.ANALYST,Role.READ_ONLY_ADMIN]}},orderBy:{createdAt:'desc'},select:{id:true,name:true,email:true,roles:true,createdAt:true}});
    return res.json({data});
  }catch(error){return next(error);}
});
app.post('/api/v1/admin/admins',requireUser,requireSuperAdmin,async(req:AuthRequest,res,next)=>{
  const input=z.object({name:z.string().trim().min(2).max(100),email:emailSchema,password:passSchema,role:z.nativeEnum(Role).refine(isAdminRole,'Choose an administrative role.'),reason:z.string().trim().min(5).max(500)}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_ADMIN',message:'Administrator name, email, password, and role are required.'}});
  try{
    if(await prisma.user.findUnique({where:{email:input.data.email},select:{id:true}}))return res.status(409).json({error:{code:'EMAIL_IN_USE',message:'An account already uses this email.'}});
    const passwordHash=await makePasswordHash(input.data.password);
    const data=await prisma.$transaction(async tx=>{
      const admin=await tx.user.create({data:{name:input.data.name,email:input.data.email,passwordHash,roles:[input.data.role]},select:{id:true,name:true,email:true,roles:true,createdAt:true}});
      await tx.auditLog.create({data:{actorId:req.auth!.userId,action:'ADMIN_ACCOUNT_CREATED',targetType:'User',targetId:admin.id,metadata:{roles:admin.roles,reason:input.data.reason},isDemo:false}});
      return admin;
    });
    return res.status(201).json({data});
  }catch(error){if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002')return res.status(409).json({error:{code:'EMAIL_IN_USE',message:'An account already uses this email.'}});return next(error);}
});
app.patch('/api/v1/admin/admins/:adminId/roles',requireUser,requireSuperAdmin,async(req:AuthRequest,res,next)=>{
  const adminId=routeParam(req,'adminId');
  const input=z.object({roles:z.array(z.nativeEnum(Role)).min(1).max(3).refine(roles=>roles.every(isAdminRole),'Administrator roles only.'),reason:z.string().trim().min(5).max(500)}).safeParse(req.body);
  if(!input.success)return res.status(400).json({error:{code:'INVALID_ROLES',message:'Choose one to three administrative roles.'}});
  try{
    const result=await prisma.$transaction(async tx=>{
      const current=await tx.user.findUnique({where:{id:adminId},select:{id:true,roles:true,isDemo:true}});
      if(!current||!current.roles.some(isAdminRole))return null;
      if(current.id===req.auth!.userId&&!input.data.roles.some(role=>role===Role.ADMIN||role===Role.SUPER_ADMIN))throw new Error('CANNOT_REMOVE_OWN_SUPER_ADMIN');
      if(current.roles.includes(Role.SUPER_ADMIN)&&!input.data.roles.includes(Role.SUPER_ADMIN)){
        const remaining=await tx.user.count({where:{id:{not:current.id},roles:{has:Role.SUPER_ADMIN}}});
        if(!remaining)throw new Error('LAST_SUPER_ADMIN');
      }
      const admin=await tx.user.update({where:{id:current.id},data:{roles:input.data.roles},select:{id:true,name:true,email:true,roles:true,createdAt:true}});
      await tx.auditLog.create({data:{actorId:req.auth!.userId,action:'ADMIN_ROLES_CHANGED',targetType:'User',targetId:admin.id,metadata:{previous:current.roles,next:admin.roles,reason:input.data.reason},isDemo:current.isDemo}});
      return admin;
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
    if(!result)return res.status(404).json({error:{code:'ADMIN_NOT_FOUND',message:'Administrator not found.'}});
    return res.json({data:result});
  }catch(error){if(error instanceof Error&&error.message==='CANNOT_REMOVE_OWN_SUPER_ADMIN')return res.status(409).json({error:{code:'CANNOT_REMOVE_OWN_SUPER_ADMIN',message:'You cannot remove your own super-administrator access.'}});if(error instanceof Error&&error.message==='LAST_SUPER_ADMIN')return res.status(409).json({error:{code:'LAST_SUPER_ADMIN',message:'At least one super administrator must remain.'}});return next(error);}
});

app.use((_req,res) => res.status(404).json({error:{code:'NOT_FOUND',message:'This endpoint does not exist.'}}));
app.use((error:unknown,req:Request,res:express.Response,_next:express.NextFunction) => {
  const requestId = randomBytes(8).toString('hex');
  const prismaCode=error instanceof Prisma.PrismaClientKnownRequestError?error.code:undefined;
  console.error(JSON.stringify({requestId,method:req.method,path:req.path,errorType:error instanceof Error?error.name:'UnknownError',...(prismaCode?{prismaCode}:{})}));
  if(prismaCode==='P2021'||prismaCode==='P2022')return res.status(503).json({error:{code:'DATABASE_SCHEMA_OUTDATED',message:'The database is missing required Smile migrations. Apply pending Prisma migrations, then restart the API.',requestId}});
  return res.status(500).json({error:{code:'INTERNAL_ERROR',message:'Something went wrong. Try again.',requestId}});
});

void pruneExpiredGoogleCoordinates().catch(error=>console.error(JSON.stringify({event:'google_coordinate_prune_failed',error:error instanceof Error?error.name:'unknown'})));
setInterval(()=>{
  void pruneExpiredGoogleCoordinates().catch(error=>console.error(JSON.stringify({event:'google_coordinate_prune_failed',error:error instanceof Error?error.name:'unknown'})));
},5*60_000).unref();
app.listen(port,'0.0.0.0',()=>console.log(`Smile API listening on port ${port} on all network interfaces`));

