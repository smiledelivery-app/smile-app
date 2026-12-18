export class ApiError extends Error {
  constructor(message:string,public readonly status:number,public readonly code?:string,public readonly details?:unknown) {
    super(message); this.name='ApiError';
  }
}

type RequestOptions = Omit<RequestInit,'headers'> & { token?:string; headers?:Record<string,string> };

export function createApiClient(baseUrl:string) {
  let activeRole:string|null=null;
  const request = async <T>(path:string,options:RequestOptions={}):Promise<T> => {
    if(!baseUrl) throw new ApiError('API URL is not configured. Set EXPO_PUBLIC_API_URL and restart the app.',0,'API_URL_MISSING');
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),15000);
    try {
      const response=await fetch(`${baseUrl.replace(/\/$/,'')}${path}`,{
        ...options,
        signal:controller.signal,
        headers:{accept:'application/json','content-type':'application/json',...(options.token?{authorization:`Bearer ${options.token}`}:{ }),...(activeRole?{'x-active-role':activeRole}:{}),...options.headers}
      });
      if(response.status===204) return undefined as T;
      const body=await response.json().catch(()=>null) as {data?:T;error?:{message?:string;code?:string;providerResponse?:unknown}}|null;
      if(!response.ok) {
        if(body?.error?.providerResponse) console.error('[phone verification] Infobip response:',body.error.providerResponse);
        throw new ApiError(body?.error?.message??'The service could not complete this request.',response.status,body?.error?.code,body?.error?.providerResponse);
      }
      if(!body || !('data' in body)) throw new ApiError('The service returned an unexpected response.',response.status,'INVALID_RESPONSE');
      if(body.data && typeof body.data==='object' && 'providerResponse' in body.data) {
        const providerResponse=(body.data as {providerResponse?:unknown}).providerResponse;
        if(providerResponse) console.log('[phone verification] Infobip response:',providerResponse);
      }
      return body.data as T;
    } catch(error) {
      if(error instanceof ApiError) throw error;
      if(error instanceof Error && error.name==='AbortError') throw new ApiError('The request timed out. Check your connection and retry.',0,'TIMEOUT');
      throw new ApiError('Could not reach Smile. Check your connection and retry.',0,'NETWORK_ERROR');
    } finally { clearTimeout(timeout); }
  };
  return {
    setActiveRole:(role:string|null)=>{activeRole=role;},
    get:<T>(path:string,token?:string)=>request<T>(path,{method:'GET',token}),
    post:<T>(path:string,data:unknown,token?:string)=>request<T>(path,{method:'POST',body:JSON.stringify(data),token}),
    put:<T>(path:string,data:unknown,token?:string)=>request<T>(path,{method:'PUT',body:JSON.stringify(data),token}),
    patch:<T>(path:string,data:unknown,token?:string)=>request<T>(path,{method:'PATCH',body:JSON.stringify(data),token}),
    delete:<T=void>(path:string,token?:string,data?:unknown)=>request<T>(path,{method:'DELETE',body:data===undefined?undefined:JSON.stringify(data),token})
  };
}

export const SERVICE_FEE_MINOR = 50_000;
export const BASE_DELIVERY_FEE_MINOR = 50_000;
export const DELIVERY_FEE_PER_KM_MINOR = 15_000;
export const MIN_DELIVERY_FEE_MINOR = 50_000;
export const DELIVERY_FEE_ROUNDING_MINOR = 5_000;

export function estimateDeliveryFeeMinorFromKm(distanceKm: number | null | undefined): number {
  if (distanceKm === null || distanceKm === undefined || !Number.isFinite(distanceKm) || distanceKm < 0) {
    return MIN_DELIVERY_FEE_MINOR;
  }
  const rawMinor = BASE_DELIVERY_FEE_MINOR + distanceKm * DELIVERY_FEE_PER_KM_MINOR;
  const roundedMinor = Math.round(rawMinor / DELIVERY_FEE_ROUNDING_MINOR) * DELIVERY_FEE_ROUNDING_MINOR;
  return Math.max(MIN_DELIVERY_FEE_MINOR, roundedMinor);
}

export type Session = { token:string; expiresAt:string; user:{id:string;publicId?:string;name:string;email:string|null;phone?:string|null;roles:string[];isDemo?:boolean} };
export function formatOrderNumber(displayNumber:number|null|undefined,id=''):string {
  return displayNumber && displayNumber>0 ? `#${String(displayNumber).padStart(9,'0')}` : id ? `#${id.slice(-8).toUpperCase()}` : '#000000000';
}
export type NotificationInboxItem = {id:string;title:string;body:string;type:string;orderId:string|null;chatPartnerId?:string|null;displayNumber?:number|null;orderImageUrl?:string|null;readAt:string|null;createdAt:string};
export type NotificationInbox = {items:NotificationInboxItem[];unreadCount:number};
export type Vendor = {id:string;name:string;description?:string;cuisine:string;neighborhood:string;eta:string;fee:number;rating:number|null;image:string;open:boolean;demo:boolean;latitude?:number|null;longitude?:number|null};
export type ProductAddon = {id:string;productId:string;name:string;priceMinor:number;available:boolean};
export type Product = {id:string;name:string;description:string;category:string;priceMinor:number;imageUrl:string|null;stock:number|null;addons?:ProductAddon[]};
export type OrderQuote = {subtotalMinor:number;deliveryFeeMinor:number;serviceFeeMinor:number;totalMinor:number;deliveryDistanceMeters:number|null};
export type OrderItemAddon = {id:string;nameSnapshot:string;unitPriceMinor:number;quantity:number};
export type OrderItem = {id:string;productId?:string|null;nameSnapshot:string;quantity:number;unitPriceMinor:number;imageUrl?:string|null;addons?:OrderItemAddon[];product?:{imageUrl:string|null}|null};
export type DeliveryRoute = {deliveryId:string;leg:'PICKUP'|'DROPOFF';origin:{latitude:number;longitude:number};destination:{latitude:number;longitude:number};distanceMeters:number;durationSeconds:number|null;encodedPolyline:string;provider:'google'};
export type OrderTracking = {deliveryId:string;deliveryStatus:string;riderId?:string|null;riderPublicId?:string|null;vendor:{name:string;publicId?:string|null;latitude:number|null;longitude:number|null};customer:{latitude:number|null;longitude:number|null};rider:{latitude:number;longitude:number;updatedAt:string}|null;riderContact?:{name:string;phone:string|null;vehicleType:string|null}|null};
export type ChatMessage = {id:string;clientMessageId:string;orderId:string;sender:'customer'|'rider'|'vendor';text:string;createdAt:string;status:'sending'|'sent'|'failed'};
export type CustomerOrder = {id:string;displayNumber?:number|null;status:string;vendorNotes?:string|null;deliveryNotes?:string|null;subtotalMinor?:number;deliveryFeeMinor?:number;serviceFeeMinor?:number;deliveryDistanceMeters?:number|null;totalMinor:number;createdAt:string;deliveryCode?:string|null;tracking?:OrderTracking|null;delivery?:{status:string;assignedAt:string|null;riderId?:string|null;riderPublicId?:string|null;riderName:string|null;riderPhone?:string|null;riderVehicleType?:string|null}|null;items:OrderItem[];vendor?:{id?:string;publicId?:string|null;name:string};events:{id:string;status:string;createdAt:string;note?:string|null}[]};
export type VendorOrder = {id:string;displayNumber?:number|null;status:string;vendorNotes?:string|null;subtotalMinor?:number;deliveryFeeMinor?:number;serviceFeeMinor?:number;deliveryDistanceMeters?:number|null;totalMinor:number;createdAt:string;customer?:{publicId:string|null};items:OrderItem[];events:{id:string;status:string;createdAt:string}[];delivery?:{status:string;assignedAt:string|null;riderName:string|null;riderPublicId?:string|null;pickupVerified:boolean}|null};
export type RiderProfile = {id:string;publicId?:string;status:string;available:boolean;vehicleType:string|null;serviceArea:string;profileImageUrl?:string|null;location:{updatedAt:string}|null};
export type RiderOffer = {id:string;deliveryId:string;orderId:string;displayNumber?:number|null;expiresAt:string;pickupDistanceKm:number|null;deliveryFeeMinor:number;deliveryDistanceMeters?:number|null;fulfillmentMode?:'STANDARD'|'ADMIN_ERRAND';purchaseAmountMinor?:number|null;vendor:{name:string;address:string};dropoffCity:string;items?:Array<{name:string;quantity:number}>;itemCount:number;totalMinor:number};
export type RiderDelivery = {id:string;status:string;pickupCode:string|null;fulfillmentMode?:'STANDARD'|'ADMIN_ERRAND';purchaseTransfer?:{amountMinor:number;status:string}|null;createdAt?:string;assignedAt?:string|null;pickedUpAt?:string|null;deliveredAt?:string|null;order:{id:string;displayNumber?:number|null;status:string;deliveryNotes?:string|null;subtotalMinor?:number;deliveryFeeMinor?:number;serviceFeeMinor?:number;deliveryDistanceMeters?:number|null;totalMinor?:number;vendor:{id:string;publicId?:string|null;name:string;address:string;latitude:number|string|null;longitude:number|string|null;fulfillmentMode?:'STANDARD'|'ADMIN_ERRAND'};address:{line1:string;city:string;latitude:number|string|null;longitude:number|string|null}|null;customer?:{publicId?:string|null;name:string;phone:string|null}|null;items:OrderItem[]}};
