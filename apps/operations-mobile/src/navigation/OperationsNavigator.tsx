import { AppText as Text } from '@makanza/mobile-ui';
import type { CancellationReason } from '@makanza/mobile-ui';
import { isRunningInExpoGo } from 'expo';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, Image, Linking, Platform, Pressable, StatusBar, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '../components/AppIcon';
import * as SecureStore from 'expo-secure-store';
import * as Location from 'expo-location';
import { ApiError, type NotificationInbox, type NotificationInboxItem, type RiderDelivery, type RiderOffer, type RiderProfile, type Session, type VendorOrder } from '@makanza/mobile-core';
import { api } from '../services/api';
import { darkColors, lightColors, type AppColors } from '../theme/colors';
import OnboardingScreen from '../onboarding/OnboardingScreen';
import RoleChoiceScreen from '../onboarding/RoleChoiceScreen';
import SignInScreen from '../auth/SignInScreen';
import FontSplashScreen from '../components/FontSplashScreen';
import VendorWorkspace from './VendorWorkspace';
import RiderWorkspace from './RiderWorkspace';

type WorkRole='VENDOR'|'RIDER';
function resolveWorkspace(preferred:WorkRole|null,roles:string[]):WorkRole|null{
  if(preferred)return preferred;
  const vendor=roles.includes('VENDOR');
  const rider=roles.includes('RIDER');
  if(vendor===rider)return null;
  return vendor?'VENDOR':'RIDER';
}

// expo-secure-store is native-only. Use browser storage for the web preview so
// restoring preferences/session state never crashes the app before it renders.
const readStorage=(key:string):Promise<string|null>=>Platform.OS==='web'
  ? Promise.resolve(typeof window==='undefined'?null:window.localStorage.getItem(key))
  : SecureStore.getItemAsync(key);
const writeStorage=(key:string,value:string):Promise<void>=>Platform.OS==='web'
  ? Promise.resolve(typeof window==='undefined'?undefined:window.localStorage.setItem(key,value))
  : SecureStore.setItemAsync(key,value);
const removeStorage=(key:string):Promise<void>=>Platform.OS==='web'
  ? Promise.resolve(typeof window==='undefined'?undefined:window.localStorage.removeItem(key))
  : SecureStore.deleteItemAsync(key);

export default function App(){
  const [session,setSession]=useState<Session|null>(null);
  const [colorMode,setColorMode]=useState<'light'|'dark'>('light');
  const [riderAutoRefresh,setRiderAutoRefresh]=useState(true);const [riderNewsletter,setRiderNewsletter]=useState(false);
  const [onboardingReady,setOnboardingReady]=useState(false);
  const [authReady,setAuthReady]=useState(false);
  const [restoreError,setRestoreError]=useState('');
  const [restoreAttempt,setRestoreAttempt]=useState(0);
  const [preferencesReady,setPreferencesReady]=useState(false);
  const [hasOnboarded,setHasOnboarded]=useState(false);
  const [selectedRole,setSelectedRole]=useState<WorkRole|null>(null);
  const [role,setRole]=useState<WorkRole|null>(null);
  const [vendorNotificationsOpen,setVendorNotificationsOpen]=useState(false);
  const [notificationOpenSignal,setNotificationOpenSignal]=useState(0);
  const [notificationInbox,setNotificationInbox]=useState<NotificationInbox>({items:[],unreadCount:0});
  const [notificationsLoading,setNotificationsLoading]=useState(false);
  const [notificationsError,setNotificationsError]=useState('');
  const [pushToken,setPushToken]=useState('');
  const [vendorStoreName,setVendorStoreName]=useState('Your store');const [vendorOnIndex,setVendorOnIndex]=useState(true);
  const [vendorOrders,setVendorOrders]=useState<VendorOrder[]>([]);
  const [riderProfile,setRiderProfile]=useState<RiderProfile|null>(null);
  const [offers,setOffers]=useState<RiderOffer[]>([]);
  const [deliveries,setDeliveries]=useState<RiderDelivery[]>([]);
  const [pickupRequests,setPickupRequests]=useState<Array<{id:string;displayNumber:number;status:string;itemDescription:string;pickupAddress:string;deliveryAddress:string;pickupContactName:string;pickupContactPhone:string;deliveryContactName:string;deliveryContactPhone:string;deliveryFeeMinor:number;distanceMeters:number;deliveryOtpSentAt:string|null}>>([]);
  const [email,setEmail]=useState('');const [password,setPassword]=useState('');
  const [vehicleType,setVehicleType]=useState('');const [serviceArea,setServiceArea]=useState('');const [termsAccepted,setTermsAccepted]=useState(false);
  const [riderApplication,setRiderApplication]=useState({dateOfBirth:'',nin:'',ninDocumentPublicId:'',ninDocumentVersion:'',ninDocumentName:'',profileImagePublicId:'',profileImageUrl:'',plateNumber:'',residentialAddress:'',guarantorName:'',guarantorNin:'',guarantorAddress:'',accountNumber:'',bankCode:''});
  const [riderApplicationError,setRiderApplicationError]=useState('');
  const [riderApplicationNotice,setRiderApplicationNotice]=useState('');
  const [completionCodes,setCompletionCodes]=useState<Record<string,string>>({});
  const [activeDeliverySignal,setActiveDeliverySignal]=useState(0);
  const [loading,setLoading]=useState(false);const [busy,setBusy]=useState('');const [error,setError]=useState('');const [notice,setNotice]=useState('');const [locationMessage,setLocationMessage]=useState('');
  const [locationSharing,setLocationSharing]=useState(false);
  const [locationPermissionNeeded,setLocationPermissionNeeded]=useState(false);
  const [appIsActive,setAppIsActive]=useState(AppState.currentState==='active');
  const locationSubscription=useRef<Location.LocationSubscription|null>(null);
  const c=colorMode==='dark'?darkColors:lightColors;
  const s=createStyles(c);
  const isDark=colorMode==='dark';
  const toggleTheme=()=>{const next=isDark?'light':'dark';setColorMode(next);void writeStorage('makanza-operations-theme-v1',next).catch(()=>undefined);};
  const token=session?.token;
  const activeRole=role??selectedRole;
  useEffect(()=>{api.setActiveRole(activeRole);},[activeRole]);

  const isPushPermitted=Platform.OS!=='web'&&!isRunningInExpoGo()&&process.env.EXPO_PUBLIC_ENABLE_PUSH==='true';
  useEffect(()=>{
    if(!isPushPermitted)return;
    let active=true;
    void import('expo-notifications').then(Notifications=>{
      if(active)Notifications.setNotificationHandler({handleNotification:async()=>({shouldPlaySound:true,shouldSetBadge:true,shouldShowBanner:true,shouldShowList:true})});
    }).catch(reason=>{if(active)setNotice(reason instanceof Error?`Push notifications are unavailable: ${reason.message}`:'Push notifications are unavailable.');});
    return()=>{active=false;};
  },[isPushPermitted]);

  useEffect(()=>{const subscription=BackHandler.addEventListener('hardwareBackPress',()=>{if(session)return false;if(selectedRole){setSelectedRole(null);setRole(null);setError('');void removeStorage('makanza-operations-work-role-v1').catch(()=>undefined);return true;}return false;});return()=>subscription.remove();  },[session,selectedRole]);

  useEffect(()=>{let active=true;void Promise.all([readStorage('makanza-operations-theme-v1').catch(()=>null),readStorage('makanza-operations-auto-refresh-v1').catch(()=>null),readStorage('makanza-operations-newsletter-v1').catch(()=>null)]).then(([theme,refresh,newsletter])=>{if(!active)return;if(theme==='dark'||theme==='light')setColorMode(theme);if(refresh==='false')setRiderAutoRefresh(false);if(newsletter==='true')setRiderNewsletter(true);}).finally(()=>{if(active)setPreferencesReady(true);});return()=>{active=false;};},[]);
  useEffect(()=>{let active=true;void readStorage('makanza-operations-onboarding-v2').then(value=>{if(active)setHasOnboarded(value==='complete');}).catch(()=>{if(active)setHasOnboarded(false);}).finally(()=>{if(active)setOnboardingReady(true);});return()=>{active=false;};},[]);

  const stopLocationUpdates=useCallback(()=>{locationSubscription.current?.remove();locationSubscription.current=null;setLocationSharing(false);},[]);
  const loadVendorOrders=useCallback(async(currentToken:string,quiet=false)=>{if(!quiet){setLoading(true);setError('');}try{setVendorOrders(await api.get<VendorOrder[]>('/vendor/orders',currentToken));setError('');}catch(e){if(!quiet)setError(e instanceof Error?e.message:'Could not load kitchen orders.');}finally{if(!quiet)setLoading(false);}},[]);
  const loadNotifications=useCallback(async(currentToken:string,quiet=false)=>{if(!quiet)setNotificationsLoading(true);setNotificationsError('');try{setNotificationInbox(await api.get<NotificationInbox>('/notifications',currentToken));}catch(e){setNotificationsError(e instanceof Error?e.message:'Could not load notifications.');}finally{if(!quiet)setNotificationsLoading(false);}},[]);
  const readNotification=useCallback(async(item:NotificationInboxItem)=>{const currentToken=token;if(!currentToken||item.readAt)return;try{await api.patch(`/notifications/${encodeURIComponent(item.id)}/read`,{},currentToken);setNotificationInbox(current=>({...current,unreadCount:Math.max(0,current.unreadCount-1),items:current.items.map(row=>row.id===item.id?{...row,readAt:new Date().toISOString()}:row)}));}catch(reason){setNotificationsError(reason instanceof Error?reason.message:'Could not mark notification read.');}},[token]);
  const readAllNotifications=useCallback(async()=>{if(!token)return;try{await api.patch('/notifications/read-all',{},token);const readAt=new Date().toISOString();setNotificationInbox(current=>({...current,unreadCount:0,items:current.items.map(item=>({...item,readAt}))}));}catch(reason){setNotificationsError(reason instanceof Error?reason.message:'Could not mark notifications read.');}},[token]);

  useEffect(()=>{
    if(!token||!role||!session?.user.roles.includes(role)||!isPushPermitted)return;
    let active=true;
    void (async()=>{
      try{
        const Notifications=await import('expo-notifications');
        if(Platform.OS==='android')await Promise.all([
          Notifications.setNotificationChannelAsync('default',{name:'Smile updates',importance:Notifications.AndroidImportance.MAX,sound:'default',enableVibrate:true}),
          Notifications.setNotificationChannelAsync('rider-offers-v2',{name:'Rider delivery offers',importance:Notifications.AndroidImportance.MAX,sound:'rider_offer.wav',enableVibrate:true,vibrationPattern:[0,500,300,500]}),
          Notifications.setNotificationChannelAsync('vendor-orders-v2',{name:'New vendor orders',importance:Notifications.AndroidImportance.MAX,sound:'rider_offer.wav',enableVibrate:true,vibrationPattern:[0,500,300,500]}),
        ]);
        let permission=await Notifications.getPermissionsAsync();
        if(!permission.granted)permission=await Notifications.requestPermissionsAsync();
        if(!permission.granted)return;
        const projectId=process.env.EXPO_PUBLIC_EAS_PROJECT_ID?.trim()||'9b018d6b-6690-4a42-8c6a-c553fcb49119';
        const deviceToken=(await Notifications.getExpoPushTokenAsync({projectId})).data;
        await api.post('/notifications/devices',{token:deviceToken,platform:Platform.OS==='ios'?'ios':'android'},token);
        if(active)setPushToken(deviceToken);
      }catch(reason){if(active)setNotice(reason instanceof Error?`Push notifications are unavailable: ${reason.message}`:'Push notifications are unavailable.');}
    })();
    return()=>{active=false;};
  },[token,role,session?.user.roles,isPushPermitted]);
  useEffect(()=>{
    if(!token||!role||!session?.user.roles.includes(role))return;
    const appState=AppState.addEventListener('change',state=>{if(state==='active')void loadNotifications(token,true);});
    const pollTimer=setInterval(()=>void loadNotifications(token,true),20000);
    if(!isPushPermitted)return()=>{appState.remove();clearInterval(pollTimer);};
    let active=true;
    let received:{remove:()=>void}|undefined;
    let response:{remove:()=>void}|undefined;
    void import('expo-notifications').then(Notifications=>{
      if(!active)return;
      received=Notifications.addNotificationReceivedListener(()=>void loadNotifications(token,true));
      response=Notifications.addNotificationResponseReceivedListener(()=>{
        void loadNotifications(token);
        if(role==='VENDOR')setVendorNotificationsOpen(true);
        if(role==='RIDER')setNotificationOpenSignal(value=>value+1);
      });
    }).catch(reason=>{if(active)setNotificationsError(reason instanceof Error?`Push notifications are unavailable: ${reason.message}`:'Push notifications are unavailable.');});
    return()=>{active=false;received?.remove();response?.remove();appState.remove();clearInterval(pollTimer);};
  },[token,role,session?.user.roles,loadNotifications,isPushPermitted]);
  useEffect(()=>{if(token&&role&&session?.user.roles.includes(role))void loadNotifications(token);else setNotificationInbox({items:[],unreadCount:0});},[token,role,session?.user.roles,loadNotifications]);
  const loadRiderData=useCallback(async(currentToken:string,quiet=false)=>{
    if(!quiet)setLoading(true);setError('');
    try{
      const profile=await api.get<RiderProfile>('/rider/profile',currentToken);
      setRiderProfile(profile);
      if(profile.status!=='APPROVED'){setOffers([]);setDeliveries([]);setPickupRequests([]);return;}
      const [deliveryResult,offerResult,pickupResult]=await Promise.allSettled([
        api.get<RiderDelivery[]>('/rider/deliveries',currentToken),
        profile.available?api.get<RiderOffer[]>('/rider/offers',currentToken):Promise.resolve([] as RiderOffer[]),
        api.get<typeof pickupRequests>('/rider/pickups',currentToken)
      ]);
      if(deliveryResult.status==='fulfilled')setDeliveries(deliveryResult.value);else throw deliveryResult.reason;
      if(offerResult.status==='fulfilled')setOffers(offerResult.value);else throw offerResult.reason;
      if(pickupResult.status==='fulfilled')setPickupRequests(pickupResult.value);else throw pickupResult.reason;
    }catch(e){if(!quiet)setError(e instanceof Error?e.message:'Could not load rider information.');}
    finally{if(!quiet)setLoading(false);}
  },[]);
  const markPickupRequest=async(id:string)=>{if(!token)return;setBusy(id);setError('');try{const result=await api.post<{recipientPhone:string}>(`/rider/pickups/${encodeURIComponent(id)}/pickup`,{},token);setNotice(`Pickup recorded. The system sent the delivery code by SMS to ${result.recipientPhone}.`);await loadRiderData(token,true);}catch(reason){setError(reason instanceof Error?reason.message:'Could not confirm pickup and send the delivery code.');}finally{setBusy('');}};
  const verifyPickupRequest=async(id:string,code:string)=>{if(!token)return;if(!/^\d{4}$/.test(code)){setError('Enter the recipient’s four-digit delivery code.');return;}setBusy(id);setError('');try{await api.post(`/rider/pickups/${encodeURIComponent(id)}/verify`,{code},token);setNotice('Recipient code verified. Pickup completed.');await loadRiderData(token,true);}catch(reason){setError(reason instanceof Error?reason.message:'Could not verify the delivery code.');}finally{setBusy('');}};

  useEffect(()=>{
    setAuthReady(false);
    setRestoreError('');
    let active=true;
    void (async()=>{
      let savedSession:Session|null=null;
      let preferredRole:WorkRole|null=null;
      try{
        const [saved,storedRole]=await Promise.all([readStorage('makanza-ops-session'),readStorage('makanza-operations-work-role-v1')]);
        if(storedRole==='VENDOR'||storedRole==='RIDER')preferredRole=storedRole;
        if(active&&preferredRole)setSelectedRole(preferredRole);
        if(!saved)return;
        try{const parsed=JSON.parse(saved) as Session;if(!parsed?.token||!parsed.user?.roles)throw new Error('Saved account data is incomplete.');savedSession=parsed;if(!preferredRole)preferredRole=resolveWorkspace(null,parsed.user.roles);if(active&&preferredRole)setSelectedRole(preferredRole);}
        catch{await removeStorage('makanza-ops-session');if(active)setError('Saved account data was not valid. Sign in again.');return;}
        if(!savedSession)return;
        try{
          api.setActiveRole(preferredRole);
          const identity=await api.get<{userId:string;roles:string[];isDemo:boolean}>('/auth/me',savedSession.token);
          if(!active)return;
          const roles=identity.roles;
          const selected=resolveWorkspace(preferredRole,roles);
          api.setActiveRole(selected);
          const restored={...savedSession,user:{...savedSession.user,roles,isDemo:identity.isDemo}};
          setSession(restored);setSelectedRole(selected);setRole(selected);
          if(selected)await writeStorage('makanza-operations-work-role-v1',selected).catch(()=>undefined);
          if(selected==='VENDOR'&&roles.includes('VENDOR'))await loadVendorOrders(savedSession.token,true);
          if(selected==='RIDER'&&roles.includes('RIDER'))await loadRiderData(savedSession.token,true);
        }catch(error){
          if(error instanceof ApiError&&error.status===401){await removeStorage('makanza-ops-session');if(active){setSession(null);setRole(null);setSelectedRole(preferredRole);}}
          else if(active&&savedSession){setRestoreError('');}
        }
      }catch(error){if(active)setRestoreError(error instanceof Error?`Could not restore saved app data. ${error.message}`:'Could not restore saved app data.');}
      finally{if(active)setAuthReady(true);}
    })();
    return()=>{active=false;};
  },[loadRiderData,loadVendorOrders,restoreAttempt]);

  useEffect(()=>{
    const subscription=AppState.addEventListener('change',next=>{
      const active=next==='active';
      setAppIsActive(active);
      if(!active)stopLocationUpdates();
    });
    return()=>subscription.remove();
  },[stopLocationUpdates]);

  useEffect(()=>{
    if(role!=='RIDER'||!token||!riderAutoRefresh)return;
    const timer=setInterval(()=>{if(AppState.currentState==='active')void loadRiderData(token,true);},20000);
    return()=>clearInterval(timer);
  },[role,token,riderProfile?.status,riderProfile?.available,riderAutoRefresh,loadRiderData]);
  useEffect(()=>{if(role!=='VENDOR'||!token||!session?.user.roles.includes('VENDOR'))return;const timer=setInterval(()=>{if(AppState.currentState==='active')void loadVendorOrders(token,true);},15000);return()=>clearInterval(timer);},[role,token,loadVendorOrders,session?.user.roles]);

  const signIn=async()=>{
    setBusy('login');setError('');
    try{
      if(!selectedRole)throw new Error('Choose vendor or rider before signing in.');
      api.setActiveRole(selectedRole);
      const result=await api.post<Session>('/auth/login',{identifier:email.trim(),password,role:selectedRole});
      await writeStorage('makanza-ops-session',JSON.stringify(result));setSession(result);setPassword('');
      setRole(selectedRole);
      if(selectedRole==='VENDOR'&&result.user.roles.includes('VENDOR'))void loadVendorOrders(result.token);
      if(selectedRole==='RIDER'&&result.user.roles.includes('RIDER'))void loadRiderData(result.token);
      if(!result.user.roles.includes(selectedRole))setNotice(`You are signed in. Complete the ${selectedRole==='VENDOR'?'vendor':'rider'} application to request access.`);
    }catch(e){setError(e instanceof Error?e.message:'Could not sign in.');}
    finally{setBusy('');}
  };

  const requestLoginOtp=async(channel:'sms'|'whatsapp'):Promise<boolean>=>{
    setBusy('login-otp');setError('');
    try{await api.post('/auth/login/otp/request',{identifier:email.trim(),channel});setNotice(channel==='sms'?'Check your SMS or email for the code.':'Check your WhatsApp or email for the code.');return true;}
    catch(e){setError(e instanceof Error?e.message:'Could not request a sign-in code.');return false;}
    finally{setBusy('');}
  };

  const verifyLoginOtp=async(code:string)=>{
    setBusy('login-otp');setError('');
    try{
      if(!selectedRole)throw new Error('Choose vendor or rider before signing in.');
      const result=await api.post<Session>('/auth/login/otp/verify',{identifier:email.trim(),code});
      api.setActiveRole(selectedRole);await writeStorage('makanza-ops-session',JSON.stringify(result));setSession(result);setRole(selectedRole);setPassword('');
      if(!result.user.roles.includes(selectedRole))setNotice(`You are signed in. Complete the ${selectedRole==='VENDOR'?'vendor':'rider'} application to request access.`);
    }catch(e){setError(e instanceof Error?e.message:'Could not verify your sign-in code.');}
    finally{setBusy('');}
  };

  const beginSignup=async(name:string,emailValue:string,phone:string,passwordValue:string,channel:'sms'|'whatsapp')=>{
    if(!selectedRole)return null;setBusy('signup');setError('');
    try{
      const result=await api.post<Session|{phone:string;channel:string;expiresAt:string}>('/auth/register',{name,email:emailValue,phone,password:passwordValue,channel});
      if('token'in result){await writeStorage('makanza-ops-session',JSON.stringify(result));setSession(result);setRole(selectedRole);setPassword('');setNotice(`Account created. Complete your ${selectedRole==='VENDOR'?'vendor':'rider'} application to request access.`);return null;}
      setNotice(`Verification code sent by ${channel==='sms'?'SMS':'WhatsApp'}.`);return result.phone;
    }catch(e){setError(e instanceof Error?e.message:'Could not start signup.');return null;}
    finally{setBusy('');}
  };

  const verifySignup=async(phone:string,code:string)=>{
    if(!selectedRole)return;setBusy('verify');setError('');
    try{const result=await api.post<Session>('/auth/register/verify',{phone,code});await writeStorage('makanza-ops-session',JSON.stringify(result));setSession(result);setRole(selectedRole);setPassword('');setNotice(`Phone verified. Complete your ${selectedRole==='VENDOR'?'vendor':'rider'} application to request access.`);}
    catch(e){setError(e instanceof Error?e.message:'Could not verify your phone.');}
    finally{setBusy('');}
  };

  const resendSignup=async(phone:string):Promise<boolean>=>{
    setBusy('verify');setError('');
    try{await api.post('/auth/register/resend',{phone});setNotice('A new verification code was sent.');return true;}
    catch(e){setError(e instanceof Error?e.message:'Could not resend the verification code.');return false;}
    finally{setBusy('');}
  };

  const updateOrder=async(orderId:string,status:string,reason?:string)=>{
    if(!token)return;setBusy(orderId);setError('');
    try{const updated=await api.post<VendorOrder>(`/vendor/orders/${encodeURIComponent(orderId)}/status`,{status,...(reason?{reason}: {})},token);setVendorOrders(rows=>rows.map(order=>order.id===orderId?updated:order));}
    catch(e){setError(e instanceof Error?e.message:'Could not update this order.');}
    finally{setBusy('');}
  };
  const verifyVendorPickup=async(orderId:string,code:string)=>{if(!token)return;if(!/^\d{4}$/.test(code)){setError('Enter the 4 digit code shown in the rider app.');return;}setBusy(orderId);setError('');try{await api.post(`/vendor/orders/${encodeURIComponent(orderId)}/pickup`,{code},token);setNotice('Rider pickup verified. The rider can now continue to the customer.');await loadVendorOrders(token);}catch(e){setError(e instanceof Error?e.message:'Could not verify the rider pickup code. Ask the rider to show the code again.');}finally{setBusy('');}};
  const cancelRoleOrder=async(kind:'vendor'|'rider',orderOrDeliveryId:string,reason:CancellationReason,details:string)=>{if(!token)return;setBusy(orderOrDeliveryId);setError('');try{const path=kind==='vendor'?`/vendor/orders/${encodeURIComponent(orderOrDeliveryId)}/cancel`:`/rider/deliveries/${encodeURIComponent(orderOrDeliveryId)}/cancel`;await api.post(path,{reason,details:details||undefined},token);setNotice(kind==='vendor'?'Order cancelled and the reason was recorded.':'Delivery cancelled and the order was updated.');if(kind==='vendor')await loadVendorOrders(token);else await loadRiderData(token);}catch(e){setError(e instanceof Error?e.message:'Could not cancel this order.');}finally{setBusy('');}};

  const applyForRider=async()=>{
    if(!token)return;
    setBusy('application');setError('');setRiderApplicationError('');setRiderApplicationNotice('');
    try{
      const profile=await api.post<{id:string;status:string;available:boolean;payoutAccountStatus:string}>('/rider/onboarding',{vehicleType,serviceArea,...riderApplication,ninDocumentVersion:Number(riderApplication.ninDocumentVersion),termsAccepted:true},token);
      const updated={...session!,user:{...session!.user,roles:Array.from(new Set([...session!.user.roles,'RIDER']))}};
      await writeStorage('makanza-ops-session',JSON.stringify(updated));setSession(updated);
      setRiderProfile({...profile,vehicleType,serviceArea,profileImageUrl:riderApplication.profileImageUrl||null,location:null});setOffers([]);setDeliveries([]);
      setRiderApplicationNotice(profile.payoutAccountStatus==='VERIFIED'?'Your application was submitted for review and your payout account is verified.':'Your application was submitted for review. Payout setup is pending; add and verify a bank account in Wallet before withdrawing.');
    }catch(e){setRiderApplicationError(e instanceof Error?e.message:'Could not submit the rider application.');}
    finally{setBusy('');}
  };

  const startForegroundLocation=useCallback(async()=>{
    if(!token)throw new Error('Sign in again before sharing location.');
    const permission=await Location.requestForegroundPermissionsAsync();
    if(permission.status!=='granted'){setLocationPermissionNeeded(true);throw new Error('Location permission is required for rider offers. Enable it in device settings.');}
    setLocationPermissionNeeded(false);
    const current=await Location.getCurrentPositionAsync({accuracy:Location.Accuracy.Balanced});
    const point={latitude:current.coords.latitude,longitude:current.coords.longitude};
    await api.put<{updatedAt:string}>('/rider/location',point,token);
    locationSubscription.current?.remove();
    locationSubscription.current=await Location.watchPositionAsync({accuracy:Location.Accuracy.Balanced,timeInterval:60000,distanceInterval:100},position=>{
      void api.put('/rider/location',{latitude:position.coords.latitude,longitude:position.coords.longitude},token).then(()=>setLocationMessage(`Updated ${new Date().toLocaleTimeString()}`)).catch(e=>setLocationMessage(e instanceof Error?e.message:'Could not send the latest location.'));
    });
    setLocationSharing(true);
    setLocationMessage(`Updated ${new Date().toLocaleTimeString()}`);
  },[token]);

  useEffect(()=>{
    if(!appIsActive||role!=='RIDER'||!token||!riderProfile||riderProfile.status!=='APPROVED'||!riderProfile.available||locationSharing)return;
    let active=true;
    void startForegroundLocation().catch(error=>{
      if(active)setLocationMessage(error instanceof Error?error.message:'Could not share your location for rider offers.');
    });
    return()=>{active=false;};
  },[appIsActive,locationSharing,role,token,riderProfile?.available,riderProfile?.status,startForegroundLocation]);

  const setAvailability=async(available:boolean)=>{
    if(!token)return;
    setBusy('availability');setError('');
    setRiderProfile(profile=>profile?{...profile,available}:profile);
    try{
      if(available)await startForegroundLocation();
      const result=await api.put<{available:boolean}>('/rider/availability',{available},token);
      if(!available)stopLocationUpdates();
      setRiderProfile(profile=>profile?{...profile,available:result.available}:profile);
      setNotice(available?'You are online and can receive delivery offers.':'You are offline.');
      if(available)void loadRiderData(token);
    }catch(e){setRiderProfile(profile=>profile?{...profile,available:!available}:profile);if(available)stopLocationUpdates();setError(e instanceof Error?e.message:'Could not change availability.');}
    finally{setBusy('');}
  };

  const acceptOffer=async(offer:RiderOffer)=>{
    if(!token)return;setBusy(offer.id);setError('');
    try{
      await api.post(`/rider/offers/${encodeURIComponent(offer.id)}/accept`,{},token);
      setNotice(offer.fulfillmentMode==='ADMIN_ERRAND'?'Errand accepted. The food purchase amount is allocated separately from your delivery earnings. Pay the vendor, then confirm collection in the app.':'Delivery accepted. Show your pickup code to the vendor when collecting this order.');
      setActiveDeliverySignal(value=>value+1);
      try{await startForegroundLocation();}catch(e){setLocationMessage(e instanceof Error?e.message:'Location sharing is unavailable.');}
      await loadRiderData(token);
    }catch(e){setError(e instanceof Error?e.message:'Could not accept the offer. Refresh for the latest assignment.');await loadRiderData(token);}
    finally{setBusy('');}
  };
  const confirmErrandPickup=async(delivery:RiderDelivery)=>{
    if(!token)return;setBusy(delivery.id);setError('');
    try{await api.post(`/rider/deliveries/${encodeURIComponent(delivery.id)}/pickup`,{},token);setNotice('Restaurant purchase and collection recorded. Ask the customer for the delivery code at handoff.');await loadRiderData(token);}
    catch(e){setError(e instanceof Error?e.message:'Could not record restaurant collection.');}
    finally{setBusy('');}
  };
  const rejectOffer=async(offer:RiderOffer)=>{
    if(!token)return;setBusy(offer.id);setError('');
    try{await api.post(`/rider/offers/${encodeURIComponent(offer.id)}/reject`,{},token);setOffers(rows=>rows.filter(row=>row.id!==offer.id));}
    catch(e){setError(e instanceof Error?e.message:'Could not reject this offer. Refresh and retry.');await loadRiderData(token);}
    finally{setBusy('');}
  };
  const complete=async(delivery:RiderDelivery)=>{
    if(!token)return;const code=completionCodes[delivery.id]??'';
    if(!/^\d{4}$/.test(code)){setError('Enter the customer’s 4 digit delivery code.');return;}
    setBusy(delivery.id);setError('');
    try{
      await api.post(`/rider/deliveries/${encodeURIComponent(delivery.id)}/complete`,{code},token);
      setCompletionCodes(current=>({...current,[delivery.id]:''}));setNotice('Delivery complete. The customer’s code was verified by the server.');
      try{await startForegroundLocation();}catch(e){setLocationMessage(e instanceof Error?e.message:'Could not resume foreground location sharing.');}
      await loadRiderData(token);
    }catch(e){setError(e instanceof Error?e.message:'Delivery could not be completed. Check the code and delivery state.');}
    finally{setBusy('');}
  };

  const signOut=async()=>{
    const current=token;if(current&&role==='RIDER'&&riderProfile?.available)await api.put('/rider/availability',{available:false},current).catch(()=>setNotice('Could not confirm offline status because the network is unavailable.'));
    if(current&&pushToken)try{await api.delete('/notifications/devices',current,{token:pushToken});}catch(reason){setNotice(reason instanceof Error?`Push device could not be unregistered: ${reason.message}`:'Push device could not be unregistered.');}
    setPushToken('');
    stopLocationUpdates();setSession(null);setRole(null);setSelectedRole(null);setVendorOrders([]);setRiderProfile(null);setOffers([]);setDeliveries([]);await Promise.all([removeStorage('makanza-ops-session'),removeStorage('makanza-operations-work-role-v1')]);
    if(current)void api.post('/auth/logout',{},current).catch(()=>undefined);
  };
  const completeAccountDeletion=async()=>{
    setPushToken('');
    stopLocationUpdates();
    setSession(null);
    setRole(null);
    setSelectedRole(null);
    setVendorOrders([]);
    setVendorStoreName('Your store');
    setVendorOnIndex(true);
    setVendorNotificationsOpen(false);
    setRiderProfile(null);
    setOffers([]);
    setDeliveries([]);
    setNotificationInbox({items:[],unreadCount:0});
    setError('');
    await Promise.all([removeStorage('makanza-ops-session'),removeStorage('makanza-operations-work-role-v1')]);
    setNotice('Your Smile account has been deleted.');
  };
  const switchRole=(next:WorkRole)=>{if(session)return;api.setActiveRole(next);setSelectedRole(next);setRole(next);setError('');void writeStorage('makanza-operations-work-role-v1',next).catch(()=>undefined);};
  const selectSessionWorkspace=(next:WorkRole)=>{api.setActiveRole(next);setSelectedRole(next);setRole(next);setError('');setNotificationInbox({items:[],unreadCount:0});void writeStorage('makanza-operations-work-role-v1',next).catch(()=>undefined);if(!token||!session?.user.roles.includes(next))return;if(next==='VENDOR')void loadVendorOrders(token);if(next==='RIDER')void loadRiderData(token);};

  const finishOnboarding=async(nextRole?:WorkRole)=>{setHasOnboarded(true);setOnboardingReady(true);await writeStorage('makanza-operations-onboarding-v2','complete').catch(()=>undefined);if(nextRole)switchRole(nextRole);};
  const changeRole=()=>{setSelectedRole(null);setRole(null);setError('');void removeStorage('makanza-operations-work-role-v1').catch(()=>undefined);};
  if(!onboardingReady||!authReady||!preferencesReady)return <FontSplashScreen/>;
  if(restoreError)return <FontSplashScreen message={restoreError} actionLabel="Retry" onAction={()=>setRestoreAttempt(value=>value+1)}/>;
  if(!hasOnboarded)return <OnboardingScreen dark={isDark} onTheme={toggleTheme} onComplete={()=>void finishOnboarding()} onSelectRole={next=>void finishOnboarding(next)}/>;
  if(!session&&!selectedRole)return <RoleChoiceScreen dark={isDark} onTheme={toggleTheme} onSelectRole={switchRole}/>;
  if(session&&role===null)return <RoleChoiceScreen dark={isDark} signedIn onTheme={toggleTheme} onSelectRole={selectSessionWorkspace}/>;
  if(!session&&selectedRole)return <SignInScreen role={selectedRole} dark={isDark} email={email} password={password} busy={busy} error={error} onEmail={setEmail} onPassword={setPassword} onLogin={()=>void signIn()} onRequestLoginOtp={requestLoginOtp} onVerifyLoginOtp={verifyLoginOtp} onSignup={beginSignup} onVerify={(phone,code)=>void verifySignup(phone,code)} onResend={resendSignup} onChangeRole={changeRole} onTheme={toggleTheme}/>;
  return <SafeAreaView style={s.safe}>
    <StatusBar barStyle={isDark?'light-content':'dark-content'}/>
    {role==='VENDOR'&&vendorOnIndex?<VendorStickyHeader storeName={vendorStoreName} unreadCount={notificationInbox.unreadCount} isDark={isDark} colors={c} onNotifications={()=>{setVendorNotificationsOpen(true);if(token)void loadNotifications(token);}} onToggleTheme={toggleTheme}/>:role!=='RIDER'&&role!=='VENDOR'&&<View style={s.header}>
      <View style={{flexDirection:'row',alignItems:'center',gap:7}}><Image accessibilityLabel="Smile logo" source={require('../../assets/logo-transparent.png')} resizeMode="contain" style={{width:38,height:38}}/><Text style={s.ops}>OPS</Text></View>
      <View style={s.headerActions}>
        <Pressable accessibilityRole="button" accessibilityLabel={isDark?'Switch to light mode':'Switch to dark mode'} onPress={toggleTheme} style={s.themeToggle}><Ionicons name={isDark?'sunny-outline':'moon-outline'} size={20} color={c.green}/></Pressable>
        {session&&<Pressable accessibilityRole="button" onPress={()=>void signOut()}><Text style={s.signOut}>Sign out</Text></Pressable>}
      </View>
    </View>}
    {session&&<>
        {role==='VENDOR'&&<VendorWorkspace token={token??''} authorized={session.user.roles.includes('VENDOR')} orders={vendorOrders} busyId={busy} loading={loading} error={error} notice={notice} colors={c} notifications={notificationInbox.items} unreadNotifications={notificationInbox.unreadCount} notificationsLoading={notificationsLoading} notificationsError={notificationsError} notificationsOpen={vendorNotificationsOpen} onCloseNotifications={()=>setVendorNotificationsOpen(false)} onReloadNotifications={()=>token&&void loadNotifications(token)} onReadNotification={item=>void readNotification(item)} onReadAllNotifications={()=>void readAllNotifications()} onToggleTheme={toggleTheme} onReload={()=>token&&void loadVendorOrders(token)} onOrderAction={(id,status,reason)=>void updateOrder(id,status,reason)} onVerifyPickup={(id,code)=>void verifyVendorPickup(id,code)} onCancelOrder={(id,reason,details)=>void cancelRoleOrder('vendor',id,reason,details)} onSignOut={()=>void signOut()} onAccountDeleted={()=>void completeAccountDeletion()} onStoreName={setVendorStoreName} onIndexChange={setVendorOnIndex} onAuthorized={()=>{const updated={...session,user:{...session.user,roles:Array.from(new Set([...session.user.roles,'VENDOR']))}};void writeStorage('makanza-ops-session',JSON.stringify(updated));setSession(updated);void loadVendorOrders(token??'');}}/>}
      {role==='RIDER'&&<RiderWorkspace token={token??''} user={session.user} name={session.user.name} authorized={session.user.roles.includes('RIDER')} profile={riderProfile} offers={offers} deliveries={deliveries} pickupRequests={pickupRequests} onMarkPickupRequest={id=>void markPickupRequest(id)} onVerifyPickupRequest={(id,code)=>void verifyPickupRequest(id,code)} notifications={notificationInbox.items} unreadNotifications={notificationInbox.unreadCount} notificationsLoading={notificationsLoading} notificationsError={notificationsError} notificationsOpenSignal={notificationOpenSignal} activeDeliverySignal={activeDeliverySignal} onReloadNotifications={()=>token&&void loadNotifications(token)} onReadNotification={item=>void readNotification(item)} onReadAllNotifications={()=>void readAllNotifications()} loading={loading} busy={busy} error={error} notice={notice} applicationError={riderApplicationError} applicationNotice={riderApplicationNotice} locationMessage={locationMessage} locationSharing={locationSharing} locationPermissionNeeded={locationPermissionNeeded} vehicleType={vehicleType} serviceArea={serviceArea} termsAccepted={termsAccepted} riderApplication={riderApplication} onRiderApplicationChange={(key,value)=>setRiderApplication(current=>({...current,[key]:value}))} completionCodes={completionCodes} colors={c} onCancel={(id,reason,details)=>void cancelRoleOrder('rider',id,reason,details)} onReload={()=>token&&void loadRiderData(token)} onAvailability={available=>void setAvailability(available)} onAccept={offer=>void acceptOffer(offer)} onReject={offer=>void rejectOffer(offer)} onPickup={delivery=>void confirmErrandPickup(delivery)} onComplete={delivery=>void complete(delivery)} onCode={(id,code)=>setCompletionCodes(current=>({...current,[id]:code}))} onShareLocation={()=>void startForegroundLocation().catch(e=>setLocationMessage(e instanceof Error?e.message:'Location sharing could not start.'))} onOpenSettings={()=>void Linking.openSettings()} onVehicle={setVehicleType} onArea={setServiceArea} onTerms={()=>setTermsAccepted(value=>!value)} onApply={()=>void applyForRider()} onSignOut={()=>void signOut()} onAccountDeleted={()=>void completeAccountDeletion()} onTheme={toggleTheme} autoRefresh={riderAutoRefresh} newsletter={riderNewsletter} onAutoRefresh={value=>{setRiderAutoRefresh(value);void writeStorage('makanza-operations-auto-refresh-v1',String(value));}} onNewsletter={value=>{setRiderNewsletter(value);void writeStorage('makanza-operations-newsletter-v1',String(value));}} onProfileSaved={(name,phone)=>{const updated={...session,user:{...session.user,name,phone}};setSession(updated);void writeStorage('makanza-ops-session',JSON.stringify(updated));}}/>}
    </>}
  </SafeAreaView>;
}

function VendorStickyHeader({storeName,unreadCount,isDark,colors,onNotifications,onToggleTheme}:{storeName:string;unreadCount:number;isDark:boolean;colors:AppColors;onNotifications:()=>void;onToggleTheme:()=>void}){
  const s=vendorStickyStyles(colors);
  return <View style={s.container}>
    <View style={s.identity}>
      <View style={s.storeMark}><Ionicons name="storefront-outline" size={21} color={colors.green}/></View>
      <View style={s.storeCopy}>
        <Text style={s.eyebrow}>SMILE VENDOR</Text>
        <Text numberOfLines={1} style={s.storeName}>{storeName||'Vendor workspace'}</Text>
      </View>
    </View>
    <View style={s.actions}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Vendor notifications, ${unreadCount} unread`} onPress={onNotifications} style={s.action}>
        <Ionicons name="notifications-outline" size={20} color={colors.green}/>
        {unreadCount>0&&<View style={s.unreadDot}/>}
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={isDark?'Switch to light mode':'Switch to dark mode'} onPress={onToggleTheme} style={s.action}>
        <Ionicons name={isDark?'sunny-outline':'moon-outline'} size={20} color={colors.green}/>
      </Pressable>
    </View>
  </View>;
}

const vendorStickyStyles=(c:AppColors)=>StyleSheet.create({
  container:{height:68,paddingHorizontal:16,flexDirection:'row',alignItems:'center',justifyContent:'space-between',backgroundColor:c.paper,borderBottomWidth:1,borderBottomColor:c.line,zIndex:10,elevation:0,shadowOpacity:0},
  identity:{flex:1,minWidth:0,flexDirection:'row',alignItems:'center',gap:10},
  storeMark:{width:42,height:42,alignItems:'center',justifyContent:'center',borderRadius:14,backgroundColor:c.mint},
  storeCopy:{flex:1,minWidth:0,gap:2},
  eyebrow:{fontSize:8,fontWeight:'900',letterSpacing:1.15,color:c.green},
  storeName:{fontSize:15,fontWeight:'900',letterSpacing:-.2,color:c.ink},
  actions:{flexDirection:'row',alignItems:'center',gap:8,marginLeft:10},
  action:{position:'relative',width:42,height:42,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:c.line,borderRadius:14,backgroundColor:c.card},
  unreadDot:{position:'absolute',top:7,right:7,width:8,height:8,borderRadius:4,borderWidth:1.5,borderColor:c.card,backgroundColor:'#d66b45'},
});

const createStyles=(c:AppColors)=>StyleSheet.create({safe:{flex:1,backgroundColor:c.paper},headerActions:{flexDirection:'row',alignItems:'center',gap:9},storeHeaderName:{flex:1,fontSize:18,fontWeight:'900',color:c.ink,marginRight:8},themeToggle:{paddingHorizontal:9,paddingVertical:7,borderRadius:0,backgroundColor:c.card},themeText:{fontSize:11,fontWeight:'800',color:c.green},flex:{flex:1},header:{height:62,paddingHorizontal:18,backgroundColor:c.cream,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},brand:{fontSize:23,fontWeight:'800',color:c.ink,letterSpacing:-.6},mark:{backgroundColor:c.green,color:c.lime,borderRadius:0,overflow:'hidden',paddingHorizontal:7,fontFamily:'serif'},ops:{fontSize:11,color:c.orange,letterSpacing:1.2},signOut:{fontSize:13,color:c.green,fontWeight:'700'},login:{padding:23,justifyContent:'center',flexGrow:1},eyebrow:{fontSize:11,letterSpacing:1.4,color:'#1E5B3A',fontWeight:'800',marginBottom:12},title:{fontSize:35,lineHeight:42,fontWeight:'700',letterSpacing:-1,color:c.ink},subtitle:{fontSize:15,lineHeight:22,color:c.muted,marginTop:8,marginBottom:15},label:{fontSize:13,color:c.ink,fontWeight:'700',marginTop:12,marginBottom:6},inputGroup:{marginTop:4},input:{height:45,borderColor:c.isDark?c.line:'#9aa99f',borderWidth:1,borderRadius:0,paddingHorizontal:12,backgroundColor:c.card,fontSize:15,color:c.ink},button:{minHeight:41,paddingHorizontal:14,borderRadius:0,backgroundColor:c.green,justifyContent:'center',alignItems:'center'},buttonText:{fontSize:13,fontWeight:'800',color:c.isDark?'#17231b':'white'},buttonSecondary:{backgroundColor:c.card,borderWidth:1,borderColor:c.line},buttonSecondaryText:{color:c.green},disabled:{opacity:.5},error:{fontSize:13,lineHeight:21,color:'#a44232',marginVertical:10},hero:{padding:20,backgroundColor:c.isDark?'#1E5B3A':c.green,borderBottomLeftRadius: 0,borderBottomRightRadius: 0},refresh:{backgroundColor:'rgba(255,255,255,.14)',paddingHorizontal:11,paddingVertical:8,borderRadius:0},refreshText:{fontSize:12,color:c.lime,fontWeight:'800'},vendorEyebrow:{fontSize:11,letterSpacing:1.4,color:'#F2A33A',fontWeight:'800',marginBottom:8},vendorHeroTitle:{fontSize:32,lineHeight:38,fontWeight:'800',letterSpacing:-1,color:'white'},vendorHeroSubtitle:{fontSize:13,lineHeight:19,color:'#E3EFE6',marginTop:8,marginBottom:14},metrics:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',backgroundColor:'rgba(255,255,255,.10)',paddingVertical:12,paddingHorizontal:10,borderRadius:0,marginTop:7},metric:{flex:1,alignItems:'center'},metricValue:{fontSize:24,fontWeight:'800',color:'white'},metricLabel:{fontSize:9,letterSpacing:.7,fontWeight:'800',color:'#E3EFE6',marginTop:2},metricDivider:{width:1,height:28,backgroundColor:'rgba(255,255,255,.2)'},switchLink:{fontSize:12,color:c.lime,fontWeight:'700',marginTop:13},roleSwitch:{height:48,flexDirection:'row',borderBottomWidth:1,borderBottomColor:c.line},roleTab:{flex:1,alignItems:'center',justifyContent:'center'},roleTabActive:{borderBottomWidth:2,borderBottomColor:c.green},roleTabText:{fontSize:15,color:c.muted},roleTabTextActive:{fontWeight:'700',color:c.green},state:{padding:20,alignItems:'center',justifyContent:'center',gap:8},stateTitle:{fontSize:17,fontWeight:'700',color:c.ink},list:{padding:13,gap:10},orderCard:{padding:14,gap:11,borderWidth:0,borderColor:'transparent',borderRadius:0,backgroundColor:c.card,borderBottomWidth:1,borderBottomColor:c.line,shadowOpacity:0,elevation:0},row:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10},orderId:{fontSize:15,fontWeight:'700',color:c.ink},status:{fontSize:11,color:c.green,backgroundColor:c.cream,paddingHorizontal:8,paddingVertical:5,borderRadius:0,textTransform:'capitalize'},items:{fontSize:13,lineHeight:21,color:c.muted},date:{fontSize:11,color:c.muted,flex:1},total:{fontSize:13,fontWeight:'700',color:c.green},actions:{flexDirection:'row',gap:8,justifyContent:'flex-end',marginTop:8},rider:{padding:16,gap:13,paddingBottom:30},riderHero:{minHeight:154,padding:19,borderRadius:0,backgroundColor:c.green,flexDirection:'row',alignItems:'center',justifyContent:'space-between',overflow:'hidden'},riderEyebrow:{fontSize:11,letterSpacing:1.3,color:c.lime,fontWeight:'800',marginBottom:8},riderTitle:{fontSize:28,lineHeight:34,fontWeight:'800',letterSpacing:-.7,color:'white'},riderLead:{fontSize:12,color:'#E3EFE6',marginTop:7},riderOrbit:{width:70,height:70,borderRadius:0,backgroundColor:'rgba(242,163,58,.17)',alignItems:'center',justifyContent:'center',marginRight:2},riderOrbitIcon:{fontSize:43,color:c.lime,fontWeight:'700'},riderIntroRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:2},notice:{padding:16,borderRadius:0,backgroundColor:c.cream,borderWidth:1,borderColor:c.line},noticeTitle:{fontSize:17,fontWeight:'700',color:c.ink,marginBottom:7},muted:{fontSize:12,lineHeight:19,color:c.muted},terms:{flexDirection:'row',alignItems:'center',gap:9,marginTop:15},checkbox:{fontSize:24,color:c.green},termsText:{fontSize:13,color:c.ink,flex:1},riderSummary:{padding:15,borderRadius:0,borderWidth:0,borderColor:'transparent',backgroundColor:c.card,borderBottomWidth:1,borderBottomColor:c.line,gap:10},onlinePill:{paddingHorizontal:9,paddingVertical:5,borderRadius:0,backgroundColor:'#f1f2ed'},onlinePillActive:{backgroundColor:'#E3EFE6'},onlineText:{fontSize:10,fontWeight:'800',color:c.muted},onlineTextActive:{color:c.green},locationText:{fontSize:11,color:c.muted},sectionTitle:{fontSize:17,fontWeight:'700',color:c.ink,marginVertical:5},deliveryCard:{padding:16,gap:10,marginTop:10,borderWidth:0,borderColor:'transparent',borderRadius:0,backgroundColor:c.card,borderBottomWidth:1,borderBottomColor:c.line,shadowOpacity:0,elevation:0},offerCard:{padding:16,gap:10,marginTop:10,borderWidth:0,borderColor:'transparent',borderRadius:0,backgroundColor:c.card,borderBottomWidth:1,borderBottomColor:c.line,shadowOpacity:0,elevation:0},offerExpires:{fontSize:11,color:'#9a6836'},empty:{padding:18,alignItems:'center',gap:6,backgroundColor:c.cream,borderRadius:0}});
