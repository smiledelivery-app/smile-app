import { AppTextInput as TextInput } from '@makanza/mobile-ui';
import { AppText as Text } from '@makanza/mobile-ui';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '../components/AppIcon';
import type { Product, Session, Vendor } from '@makanza/mobile-core';
import type { AppColors } from '../theme/colors';
import { api } from '../services/api';
import { BackHeader } from '../components/ui';
import { customerPalette, customerRadius, customerSpace } from '../theme/customer';

export type AccountProfile={id:string;publicId?:string;name:string;email:string|null;phone:string|null};
export type FavoriteProduct={id:string;name:string;imageUrl:string|null;priceMinor:number;vendor:Vendor};

export function EditProfileScreen({session,colors,demoMode,onBack,onSaved}:{session:Session;colors:AppColors;demoMode:boolean;onBack:()=>void;onSaved:(profile:AccountProfile)=>void}){
  const [name,setName]=useState(session.user.name);
  const [phone,setPhone]=useState(session.user.phone??'');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const s=styles(colors);
  useEffect(()=>{if(demoMode)return;let active=true;void api.get<AccountProfile>('/auth/profile',session.token).then(profile=>{if(active){setName(profile.name);setPhone(profile.phone??'');}}).catch(reason=>{if(active)setError(reason instanceof Error?reason.message:'Could not load your profile.');});return()=>{active=false;};},[demoMode,session.token]);
  const save=async()=>{
    setError('');
    if(name.trim().length<2){setError('Enter a name with at least 2 characters.');return;}
    if(phone.trim()&&phone.trim().length<7){setError('Enter a valid phone number.');return;}
    if(demoMode){onSaved({id:session.user.id,name:name.trim(),email:session.user.email,phone:phone.trim()||null});onBack();return;}
    setBusy(true);
    try{
      const profile=await api.patch<AccountProfile>('/auth/profile',{name:name.trim(),phone:phone.trim()||null},session.token);
      onSaved(profile);
      onBack();
    }catch(reason){setError(reason instanceof Error?reason.message:'Could not update your profile.');}
    finally{setBusy(false);}
  };
  return <ScrollView style={s.screen} contentContainerStyle={s.page}>
    <Header title="Edit profile" colors={colors} onBack={onBack}/>
    <View style={s.editIntro}>
      <Text style={s.editHeroTitle}>The details behind your deliveries</Text>
      <Text style={s.body}>Keep your contact information up to date so every order gets to you smoothly.</Text>
    </View>
    <Text style={s.cardEyebrow}>PERSONAL INFORMATION</Text>
    <Field label="Full name" value={name} onChangeText={setName} colors={colors}/>
    <Field label="Phone number" value={phone} onChangeText={setPhone} colors={colors} keyboardType="phone-pad"/>
    <Text style={s.label}>Email address</Text>
    <View style={s.readonly}><Text style={s.readonlyText}>{session.user.email||'No email added'}</Text><Ionicons name="lock-closed-outline" size={15} color={colors.muted}/></View>
    <Text style={s.hint}>Email changes are not currently available.</Text>
    {error?<Text accessibilityRole="alert" style={s.error}>{error}</Text>:null}
    <Pressable disabled={busy} onPress={()=>void save()} style={[s.primary,busy&&{opacity:.6}]}>
      {busy?<ActivityIndicator color="white"/>:<Text style={s.primaryText}>Save changes</Text>}
    </Pressable>
  </ScrollView>;
}

export function FavoritesScreen({colors,token,vendors,favoriteIds,products,onBack,onOpen,onOpenProduct,onToggleVendor,onToggleProduct}:{colors:AppColors;token:string|null;vendors:Vendor[];favoriteIds:string[];products:FavoriteProduct[];onBack:()=>void;onOpen:(vendor:Vendor)=>void;onOpenProduct:(vendor:Vendor,productId:string)=>void;onToggleVendor:(id:string)=>void;onToggleProduct:(id:string,vendorId:string)=>void}){
  const s=styles(colors);
  const p=customerPalette(colors);
  const favorites=vendors.filter(vendor=>favoriteIds.includes(vendor.id));
  const [catalogProducts,setCatalogProducts]=useState<Record<string,Product>>({});
  const [catalogLoading,setCatalogLoading]=useState(false);
  const [catalogError,setCatalogError]=useState('');
  useEffect(()=>{
    let active=true;
    if(products.length===0){setCatalogProducts({});setCatalogError('');setCatalogLoading(false);return()=>{active=false;};}
    setCatalogProducts({});
    setCatalogLoading(true);
    setCatalogError('');
    const vendorIds=[...new Set(products.map(product=>product.vendor.id))];
    void Promise.all(vendorIds.map(async vendorId=>({
      vendorId,
      products:await api.get<Product[]>(`/vendors/${encodeURIComponent(vendorId)}/products`,token??undefined),
    }))).then(groups=>{
      if(!active)return;
      const current:Record<string,Product>={};
      for(const group of groups)for(const product of group.products)current[`${group.vendorId}:${product.id}`]=product;
      setCatalogProducts(current);
    }).catch(reason=>{
      if(active)setCatalogError(reason instanceof Error?reason.message:'Could not refresh saved dishes.');
    }).finally(()=>{if(active)setCatalogLoading(false);});
    return()=>{active=false;};
  },[products,token]);
  return <ScrollView style={s.screen} contentContainerStyle={s.page}>
    <Header title="Favourites" subtitle="Your personal shortlist" colors={colors} onBack={onBack}/>
    <View style={s.favoritesSummary}>
      <Text style={s.favoritesCount}>{favorites.length+products.length} saved</Text>
      <Text style={s.favoritesSummaryText}>Kitchens and dishes you love, together.</Text>
    </View>
    {catalogError?<Text accessibilityRole="alert" style={s.error}>{catalogError}</Text>:null}
    {catalogLoading?<ActivityIndicator color={p.primary} style={{marginTop:12}}/>:null}
    {favorites.length>0&&<Text style={s.favoriteHeading}>SAVED KITCHENS</Text>}
    {favorites.length?favorites.map(vendor=><View key={vendor.id} style={s.favorite}>
      <Pressable accessibilityRole="button" onPress={()=>onOpen(vendor)} style={s.favoriteMain}>
        {vendor.image?<Image accessibilityLabel={`${vendor.name} image`} source={{uri:vendor.image}} resizeMode="cover" style={s.favoriteImage}/>:<View style={[s.favoriteImage,s.favoriteImageFallback]}><Ionicons name="storefront-outline" size={23} color={p.primary}/></View>}
        <View style={{flex:1,gap:5}}><Text style={s.rowTitle}>{vendor.name}</Text><Text style={s.body}>{vendor.cuisine} · {vendor.neighborhood}</Text></View>
        <Ionicons name="chevron-forward" size={22} color={colors.muted}/>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${vendor.name} from favourites`} onPress={()=>onToggleVendor(vendor.id)} style={s.heart}>
        <Ionicons name="heart" size={23} color={colors.accent}/>
      </Pressable>
    </View>):null}
    {products.length>0&&<Text style={s.favoriteHeading}>SAVED DISHES</Text>}
    {products.map(product=>{
      const currentProduct=catalogProducts[`${product.vendor.id}:${product.id}`];
      const vendor=vendors.find(item=>item.id===product.vendor.id)??product.vendor;
      const name=currentProduct?.name??product.name;
      return <View key={`${product.vendor.id}:${product.id}`} style={s.favoriteProduct}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Open ${name} at ${vendor.name}`} accessibilityHint="Opens this dish in its kitchen menu" onPress={()=>onOpenProduct(vendor,product.id)} style={s.favoriteProductOpen}>
          {currentProduct?.imageUrl?<Image accessibilityLabel={name} source={{uri:currentProduct.imageUrl}} resizeMode="cover" style={s.favoriteProductImage}/>:<View style={[s.favoriteProductImage,s.favoriteProductImageFallback]}><Ionicons name="restaurant-outline" size={25} color={p.primary}/></View>}
          <View style={s.favoriteProductDetails}>
            <Text style={s.rowTitle}>{name}</Text>
            <Text style={s.body}>{vendor.name}</Text>
            <Text style={s.favoritePrice}>₦{((currentProduct?.priceMinor??product.priceMinor)/100).toLocaleString('en-NG')}</Text>
          </View>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${name} from favourites`} onPress={()=>onToggleProduct(product.id,product.vendor.id)} style={s.favoriteProductHeart}>
          <Ionicons name="heart" size={22} color={colors.accent}/>
        </Pressable>
      </View>;
    })}
    {!favorites.length&&!products.length&&<View style={s.empty}><Ionicons name="heart-outline" size={36} color={colors.green}/><Text style={s.rowTitle}>No favourites yet</Text><Text style={s.body}>Save kitchens and dishes you love and they’ll show up here.</Text></View>}
  </ScrollView>;
}

type InfoKind='help'|'about'|'privacy'|'account-required';
const CUSTOMER_APP_VERSION='0.1.0';
const PRIVACY_POLICY_URL='https://smiledelivery24.com/privacy';
const ABOUT_FEATURES=[
  {icon:'storefront-outline',title:'Discover nearby places',detail:'Browse local kitchens and stores around your delivery area.'},
  {icon:'bag-handle-outline',title:'Order with confidence',detail:'Choose your items, confirm your address, and review fees before checkout.'},
  {icon:'bicycle-outline',title:'Follow your delivery',detail:'Check your order status and open its details for delivery updates.'},
] as const;
const HELP_FAQS = [
  {
    question: 'How do I place an order?',
    answer: 'Choose a kitchen, add items to your bag, select a delivery address, then review the order total and payment options before placing your order.',
  },
  {
    question: 'Where can I track my order?',
    answer: 'Open Orders and select Ongoing. The order card and order details show the latest status; rider and route information appear when a delivery is assigned.',
  },
  {
    question: 'Can I cancel or change an order?',
    answer: 'You can cancel while the kitchen has not started preparing your order. You cannot edit submitted items; if the order is still cancellable, cancel it and place a new order.',
  },
  {
    question: 'How do I pay?',
    answer: 'Choose one of the payment options shown at checkout. In demo mode, checkout uses a development mock payment and does not charge real money.',
  },
  {
    question: 'How do I sign in without WhatsApp?',
    answer: 'Enter your email or phone number to request a WhatsApp sign-in code. If you cannot access WhatsApp, choose the password sign-in option instead.',
  },
  {
    question: 'Where can I manage my delivery addresses?',
    answer: 'Open Profile, choose Addresses, and add or update saved locations. You can select a saved address when checking out.',
  },
  {
    question: 'What makes up my order total?',
    answer: 'The checkout summary shows the item subtotal, delivery fee, service fee, and final total before you confirm payment.',
  },
] as const;

export function AccountInfoScreen({kind,colors,onBack}:{kind:InfoKind;colors:AppColors;onBack:()=>void}){
  const s=styles(colors);
  const p=customerPalette(colors);
  const [expandedFaq,setExpandedFaq]=useState<number|null>(0);
  const content={
    help:{title:'FAQs',intro:'Quick answers about orders, payments, and your account.',items:[]},
    about:{title:'About Smile',intro:'Local favourites, delivered with a smile.',items:[]},
    privacy:{title:'Privacy policy',intro:'A quick overview of account data used by Smile.',items:[['Account details','Your name, email, and phone number help identify your account.'],['Delivery','Saved addresses and order details are used to fulfil and show your orders.'],['Your choices','You can edit your profile, manage saved addresses, or delete your account from the app.'],['Order records','Some order records may be retained after account deletion for operational and legal recordkeeping.']]},
    'account-required':{title:'Sign in required',intro:'This account feature needs a connected Smile account.',items:[['Demo profile','You can preview and edit sample profile details on this device.'],['Account security','Password changes and account deletion are available after signing in to a connected account.']]},
  }[kind];
  const heroIcon=kind==='help'?'help-circle-outline':kind==='privacy'?'shield-checkmark-outline':kind==='account-required'?'lock-closed-outline':'information-circle-outline';
  return <ScrollView style={s.screen} contentContainerStyle={s.page}>
    <Header title={content.title} colors={colors} onBack={onBack}/>
    {kind!=='about'&&<View style={s.infoHero}>
      <View style={s.infoHeroIcon}><Ionicons name={heroIcon} size={21} color={p.primary}/></View>
      <Text style={s.infoHeroTitle}>{content.intro}</Text>
    </View>}
    {kind==='about'?<View style={s.aboutContent}>
      <View style={s.aboutHero}>
        <View style={s.aboutLogoFrame}>
          <Image accessibilityLabel="Smile logo" source={require('../../assets/logo-transparent.png')} resizeMode="contain" style={s.aboutLogo}/>
        </View>
        <Text style={s.aboutWordmark}>Smile</Text>
        <Text style={s.aboutTagline}>{content.intro}</Text>
      </View>
      <Text style={s.aboutEyebrow}>MADE FOR LOCAL DISCOVERY</Text>
      <View style={s.aboutFeatureList}>{ABOUT_FEATURES.map(feature=><View key={feature.title} style={s.aboutFeature}>
        <View style={s.aboutFeatureIcon}><Ionicons name={feature.icon} size={20} color={p.primary}/></View>
        <View style={s.aboutFeatureCopy}><Text style={s.aboutFeatureTitle}>{feature.title}</Text><Text style={s.aboutFeatureDetail}>{feature.detail}</Text></View>
      </View>)}</View>
      <View style={s.aboutVersion}>
        <View><Text style={s.aboutVersionTitle}>Smile Customer</Text><Text style={s.aboutVersionDetail}>App version {CUSTOMER_APP_VERSION}</Text></View>
        <Ionicons name="information-circle-outline" size={19} color={p.muted}/>
      </View>
    </View>:kind==='help'?<View style={s.faqList}>{HELP_FAQS.map((faq,index)=>{
      const expanded=expandedFaq===index;
      return <View key={faq.question} style={s.faqCard}>
        <Pressable accessibilityRole="button" accessibilityState={{expanded}} onPress={()=>setExpandedFaq(expanded?null:index)} style={s.faqQuestion}>
          <Text style={s.faqQuestionText}>{faq.question}</Text>
          <Ionicons name={expanded?'chevron-up':'chevron-down'} size={19} color={p.primary}/>
        </Pressable>
        {expanded&&<Text style={s.faqAnswer}>{faq.answer}</Text>}
      </View>;
    })}</View>:<View style={s.infoList}>{content.items.map(([title,detail],index)=><View key={title} style={[s.infoCard,index===content.items.length-1&&s.infoCardLast]}>
      <View style={s.infoBullet}><Ionicons name={kind==='privacy'?'shield-checkmark-outline':'checkmark'} size={17} color={p.primary}/></View>
      <View style={{flex:1}}><Text style={s.rowTitle}>{title}</Text><Text style={s.body}>{detail}</Text></View>
    </View>)}</View>}
    {kind==='privacy'&&<Pressable accessibilityRole="link" onPress={()=>void Linking.openURL(PRIVACY_POLICY_URL).catch(()=>Alert.alert('Privacy policy','Could not open the full privacy policy.'))} style={{padding:16,alignItems:'center'}}><Text style={{color:p.primary,fontSize:14,fontWeight:'800'}}>Read the full Privacy Policy</Text></Pressable>}
  </ScrollView>;
}

export function DeleteAccountScreen({token,colors,onBack,onDeleted}:{token:string;colors:AppColors;onBack:()=>void;onDeleted:()=>void}){
  const [password,setPassword]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const s=styles(colors);
  const confirm=()=>{
    const message='Your contact details and saved addresses will be removed. Existing order records may be retained for operational and legal purposes. This cannot be undone.';
    if(Platform.OS==='web'){if(window.confirm(`Delete your Smile account?\n\n${message}`))void remove();return;}
    Alert.alert('Delete your Smile account?',message,[{text:'Keep account',style:'cancel'},{text:'Delete account',style:'destructive',onPress:()=>void remove()}]);
  };
  const remove=async()=>{
    setError('');
    if(!password){setError('Enter your password to continue.');return;}
    setBusy(true);
    try{await api.delete('/auth/account',token,{password});onDeleted();}
    catch(reason){setError(reason instanceof Error?reason.message:'Could not delete your account.');}
    finally{setBusy(false);}
  };
  return <ScrollView style={s.screen} contentContainerStyle={s.page}>
    <Header title="Delete account" colors={colors} onBack={onBack}/>
    <View style={s.warning}><Ionicons name="warning-outline" size={25} color="#a34232"/><Text style={s.warningText}>This action is permanent. Your account access and saved addresses will be removed. Order records may be retained where required.</Text></View>
    <View style={s.formCard}>
      <Text style={s.cardEyebrow}>CONFIRM YOUR IDENTITY</Text>
      <Text style={s.body}>Enter your current password to continue.</Text>
      <Field label="Current password" value={password} onChangeText={setPassword} colors={colors} secureTextEntry/>
    </View>
    {error?<Text accessibilityRole="alert" style={s.error}>{error}</Text>:null}
    <Pressable disabled={busy} onPress={confirm} style={[s.danger,busy&&{opacity:.6}]}>
      {busy?<ActivityIndicator color="white"/>:<Text style={s.primaryText}>Permanently delete account</Text>}
    </Pressable>
  </ScrollView>;
}

function Header({title,subtitle,colors,onBack}:{title:string;subtitle?:string;colors:AppColors;onBack:()=>void}){
  return <BackHeader title={title} subtitle={subtitle} colors={colors} onBack={onBack}/>;
}

function Field({label,value,onChangeText,colors,keyboardType,secureTextEntry}:{label:string;value:string;onChangeText:(value:string)=>void;colors:AppColors;keyboardType?:'phone-pad';secureTextEntry?:boolean}){
  const s=styles(colors);
  const [visible,setVisible]=useState(false);
  return <View style={s.field}><Text style={s.label}>{label}</Text><View><TextInput value={value} onChangeText={onChangeText} keyboardType={keyboardType} secureTextEntry={secureTextEntry&&!visible} autoCapitalize={secureTextEntry?'none':'words'} style={[s.input,secureTextEntry&&{paddingRight:48}]}/>{secureTextEntry&&<Pressable accessibilityRole="button" accessibilityLabel={`${visible?'Hide':'Show'} ${label.toLowerCase()}`} onPress={()=>setVisible(current=>!current)} style={{position:'absolute',right:7,top:0,bottom:0,width:38,alignItems:'center',justifyContent:'center'}}><Ionicons name={visible?'eye-off-outline':'eye-outline'} size={19} color={colors.muted}/></Pressable>}</View></View>;
}

const styles=(colors:AppColors)=>{
  const c=customerPalette(colors);
  return StyleSheet.create({
    screen:{flex:1,backgroundColor:c.canvas},
    page:{paddingHorizontal:customerSpace.lg,paddingTop:customerSpace.md,paddingBottom:customerSpace.xxl},
    header:{minHeight:42,flexDirection:'row',alignItems:'center',gap:6,marginBottom:13},
    back:{width:42,height:42,borderRadius:customerRadius.sm,alignItems:'center',justifyContent:'center',backgroundColor:c.surfaceAlt},
    title:{fontSize:27,lineHeight:33,fontWeight:'900',letterSpacing:-.7,color:c.ink},
    body:{fontSize:12,lineHeight:19,color:c.muted,marginTop:5},
    editIntro:{marginTop:5,marginBottom:8},
    editHeroTitle:{fontSize:16,lineHeight:21,fontWeight:'900',color:c.ink},
    formCard:{padding:15,marginTop:14,borderWidth:1,borderColor:c.border,borderRadius:customerRadius.lg,backgroundColor:c.surface},
    cardEyebrow:{fontSize:9,fontWeight:'900',letterSpacing:1,color:c.primary},
    field:{marginTop:15},
    label:{fontSize:11,fontWeight:'800',color:c.ink,marginBottom:7},
    input:{minHeight:50,borderWidth:1,borderColor:c.border,borderRadius:customerRadius.sm,paddingHorizontal:13,color:c.ink,backgroundColor:c.surface,fontSize:14},
    readonly:{minHeight:48,flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:13,borderWidth:1,borderColor:c.border,borderRadius:customerRadius.sm,backgroundColor:c.surfaceAlt},
    readonlyText:{fontSize:12,color:c.muted},
    hint:{fontSize:10,lineHeight:15,color:c.muted,marginTop:5},
    primary:{minHeight:48,alignItems:'center',justifyContent:'center',backgroundColor:c.primary,borderRadius:customerRadius.sm,marginTop:customerSpace.xl},
    primaryText:{fontSize:12,fontWeight:'900',color:'white'},
    danger:{minHeight:48,alignItems:'center',justifyContent:'center',backgroundColor:c.danger,borderRadius:customerRadius.sm,marginTop:customerSpace.xl},
    error:{fontSize:11,lineHeight:17,color:c.danger,marginTop:11},
    favoritesSummary:{flexDirection:'row',alignItems:'baseline',gap:9,paddingBottom:11,marginTop:5,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:c.border},
    favoritesCount:{fontSize:15,fontWeight:'900',color:c.ink},
    favoritesSummaryText:{fontSize:11,lineHeight:16,color:c.muted},
    favorite:{minHeight:84,flexDirection:'row',alignItems:'center',padding:9,marginTop:9,borderWidth:1,borderColor:c.border,borderRadius:customerRadius.md,backgroundColor:c.surface},
    favoriteMain:{flex:1,flexDirection:'row',alignItems:'center',gap:11},
    favoriteImage:{width:72,height:72,borderRadius:customerRadius.sm,backgroundColor:c.surfaceAlt},
    favoriteImageFallback:{alignItems:'center',justifyContent:'center'},
    favoriteHeading:{fontSize:9,fontWeight:'900',letterSpacing:1.1,color:c.primary,marginTop:customerSpace.lg,marginBottom:2},
    heart:{width:44,height:44,alignItems:'center',justifyContent:'center'},
    favoriteProduct:{minHeight:88,flexDirection:'row',alignItems:'center',gap:10,padding:8,marginTop:9,borderWidth:1,borderColor:c.border,borderRadius:customerRadius.md,backgroundColor:c.surface},
    favoriteProductOpen:{flex:1,minWidth:0,flexDirection:'row',alignItems:'center',gap:10},
    favoriteProductImage:{width:72,height:72,borderRadius:customerRadius.sm,backgroundColor:c.surfaceAlt},
    favoriteProductImageFallback:{alignItems:'center',justifyContent:'center'},
    favoriteProductDetails:{flex:1,minWidth:0},
    favoritePrice:{fontSize:12,fontWeight:'900',color:c.primary,marginTop:4},
    favoriteProductHeart:{width:38,height:42,alignItems:'center',justifyContent:'center'},
    empty:{alignItems:'center',gap:8,padding:24,marginTop:customerSpace.xl,borderRadius:customerRadius.lg,backgroundColor:c.surfaceAlt},
    rowTitle:{fontSize:14,fontWeight:'800',color:c.ink},
    infoHero:{flexDirection:'row',alignItems:'center',gap:11,marginTop:5},
    infoHeroIcon:{width:24,height:24,alignItems:'center',justifyContent:'center'},
    infoHeroTitle:{flex:1,fontSize:15,lineHeight:22,fontWeight:'700',color:c.ink},
    infoList:{marginTop:14},
    infoCard:{flexDirection:'row',alignItems:'flex-start',gap:11,paddingVertical:14,borderBottomWidth:1,borderBottomColor:c.primarySoft},
    infoCardLast:{borderBottomWidth:0},
    infoBullet:{width:31,height:31,alignItems:'center',justifyContent:'center',borderRadius:customerRadius.sm,backgroundColor:c.primarySoft},
    aboutContent:{marginTop:5},
    aboutHero:{alignItems:'center',paddingHorizontal:18,paddingVertical:23,borderRadius:customerRadius.lg,backgroundColor:c.primarySoft},
    aboutLogoFrame:{width:72,height:72,alignItems:'center',justifyContent:'center',borderRadius:customerRadius.lg,backgroundColor:c.surface},
    aboutLogo:{width:48,height:48},
    aboutWordmark:{fontSize:24,lineHeight:29,fontWeight:'900',letterSpacing:-.8,color:c.primary,marginTop:10},
    aboutTagline:{maxWidth:250,fontSize:12,lineHeight:18,color:c.muted,textAlign:'center',marginTop:3},
    aboutEyebrow:{fontSize:9,fontWeight:'900',letterSpacing:1.1,color:c.primary,marginTop:21,marginBottom:9},
    aboutFeatureList:{},
    aboutFeature:{flexDirection:'row',alignItems:'center',gap:11,paddingVertical:12,borderBottomWidth:1,borderBottomColor:c.primarySoft},
    aboutFeatureIcon:{width:38,height:38,alignItems:'center',justifyContent:'center',borderRadius:customerRadius.sm,backgroundColor:c.primarySoft},
    aboutFeatureCopy:{flex:1},
    aboutFeatureTitle:{fontSize:11,fontWeight:'900',color:c.ink},
    aboutFeatureDetail:{fontSize:10,lineHeight:15,color:c.muted,marginTop:3},
    aboutVersion:{minHeight:60,flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingVertical:10,marginTop:12,borderTopWidth:1,borderTopColor:c.primarySoft},
    aboutVersionTitle:{fontSize:11,fontWeight:'800',color:c.ink},
    aboutVersionDetail:{fontSize:10,color:c.muted,marginTop:3},
    faqList:{marginTop:14},
    faqCard:{width:'100%',borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:c.primarySoft},
    faqQuestion:{width:'100%',minHeight:54,flexDirection:'row',alignItems:'center',gap:12,paddingVertical:12},
    faqQuestionText:{flex:1,minWidth:0,fontSize:12,lineHeight:17,fontWeight:'800',color:c.ink},
    faqAnswer:{width:'100%',alignSelf:'stretch',flexShrink:0,fontSize:12,lineHeight:19,color:c.muted,paddingTop:10,paddingBottom:16},
    warning:{flexDirection:'row',gap:10,padding:15,marginTop:10,borderWidth:1,borderColor:c.accent,borderRadius:customerRadius.md,backgroundColor:c.accentSoft},
    warningText:{flex:1,fontSize:11,lineHeight:17,color:c.danger},
  });
};
