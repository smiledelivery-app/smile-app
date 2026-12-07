import { AppText as Text } from '@makanza/mobile-ui';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Modal, Platform, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { Ionicons } from '../components/AppIcon';
import { darkColors, lightColors } from '../theme/colors';
import type { AppColors } from '../theme/colors';
import type { Product, ProductAddon, Vendor } from '@makanza/mobile-core';
import { distanceInKm } from '../utils/distance';
import { customerPalette, customerRadius, customerSpace } from '../theme/customer';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export type Choice={addon:ProductAddon;quantity:number};
type Props={
  vendor:Vendor|null;
  products:Product[];
  loading:boolean;
  error:string;
  dark:boolean;
  userLocation:{latitude:number;longitude:number}|null;
  favoriteVendor:boolean;
  favoriteProductIds:string[];
  initialProductId?:string|null;
  cartCount?:number;
  cartTotalMinor?:number;
  onOpenCart?:()=>void;
  onBack:()=>void;
  onRetry:()=>void;
  onAdd:(product:Product,addons:Choice[],quantity?:number)=>void;
  onToggleVendorFavorite:()=>void;
  onToggleProductFavorite:(product:Product)=>void;
};
const money=(minor:number)=>`₦${(minor/100).toLocaleString('en-NG')}`;

function SafeItemImage({
  productImage,
  storeImage,
  style,
  fallbackStyle,
  icon='restaurant-outline',
  iconSize=24,
  iconColor,
}:{
  productImage?:string|null;
  storeImage?:string|null;
  style:any;
  fallbackStyle:any;
  icon?:any;
  iconSize?:number;
  iconColor:string;
}){
  const [triedStore,setTriedStore]=useState(false);
  const [failed,setFailed]=useState(false);
  const productUri=productImage?.trim()||null;
  const storeUri=storeImage?.trim()||null;
  const activeUri=!failed?(!triedStore&&productUri?productUri:storeUri):null;

  if(activeUri){
    return <Image
      source={{uri:activeUri}}
      style={style}
      onError={()=>{
        if(!triedStore&&productUri&&storeUri&&productUri!==storeUri){
          setTriedStore(true);
        }else{
          setFailed(true);
        }
      }}
    />;
  }
  return <View style={fallbackStyle}>
    <Ionicons name={icon} size={iconSize} color={iconColor}/>
  </View>;
}

export default function VendorMenuScreen({
  vendor,
  products,
  loading,
  error,
  dark,
  userLocation,
  favoriteVendor,
  favoriteProductIds,
  initialProductId,
  cartCount=0,
  cartTotalMinor=0,
  onOpenCart,
  onBack,
  onRetry,
  onAdd,
  onToggleVendorFavorite,
  onToggleProductFavorite
}:Props){
  const [selected,setSelected]=useState<Product|null>(null);
  const [choices,setChoices]=useState<Record<string,number>>({});
  const [quantities,setQuantities]=useState<Record<string,number>>({});
  const [activeTab,setActiveTab]=useState<'Menu'|'Reviews'|'Info'>('Menu');
  const c=dark?darkColors:lightColors;
  const p=customerPalette(c);
  const s=styles(c);
  const insets=useSafeAreaInsets();
  const price=(product:Product)=>product.priceMinor+(product.addons??[]).filter(addon=>addon.available).reduce((sum,addon)=>sum+addon.priceMinor*(choices[addon.id]??0),0);
  const vendorCoordinates=vendor?.latitude==null||vendor.longitude==null?null:{latitude:vendor.latitude,longitude:vendor.longitude};
  const km=vendorCoordinates&&userLocation?distanceInKm(userLocation,vendorCoordinates):null;
  const distance=km===null?'Set location':`${km.toFixed(1)} km`;
  const adjustQuantity=(productId:string,delta:number)=>setQuantities(current=>({...current,[productId]:Math.max(1,(current[productId]??1)+delta)}));
  const shareVendor=()=>{if(vendor)void Share.share({message:`${vendor.name} · ${vendor.neighborhood} on Smile`});};
  useEffect(()=>{
    if(!initialProductId||loading)return;
    const product=products.find(item=>item.id===initialProductId);
    if(product)setSelected(product);
  },[initialProductId,loading,products]);

  return <View style={[s.screen,dark&&s.screenDark]}>
    {vendor&&<>
      <ScrollView style={s.scroll} contentContainerStyle={[s.page,cartCount>0&&s.pageWithCart]}>
      <View style={s.cover}>
        <SafeItemImage storeImage={vendor.image} style={s.coverImage} fallbackStyle={s.coverPlaceholder} iconColor={p.primary} iconSize={40}/>
        <View style={s.coverShade}/>
        <View style={[s.coverActions,{top:insets.top+8}]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back to nearby places" onPress={onBack} style={s.coverButton}><Ionicons name="chevron-back" size={22} color={p.primary}/></Pressable>
          <View style={s.coverActionGroup}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Share ${vendor.name}`} onPress={shareVendor} style={s.coverButton}><Ionicons name="share-outline" size={19} color={p.primary}/></Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={`${favoriteVendor?'Remove':'Add'} ${vendor.name} ${favoriteVendor?'from':'to'} favourites`} accessibilityState={{selected:favoriteVendor}} onPress={onToggleVendorFavorite} style={s.coverButton}>
              <Ionicons name={favoriteVendor?'heart':'heart-outline'} size={20} color={favoriteVendor?'#e85f54':p.primary}/>
            </Pressable>
          </View>
        </View>
      </View>

      <View style={s.detailsSheet}>
        <View style={s.vendorIntro}>
          <View style={s.logoWrap}>
            <SafeItemImage storeImage={vendor.image} style={s.logoImage} fallbackStyle={s.logoPlaceholder} iconColor={p.primary} iconSize={28}/>
          </View>
          <View style={s.vendorDetails}>
            <Text style={s.vendorName}>{vendor.name}</Text>
            <View style={s.ratingLine}><Ionicons name="star" size={13} color={p.accent}/><Text style={s.ratingValue}>{vendor.rating?.toFixed(1)??'New'}</Text><Text style={s.detailSeparator}>·</Text><Text style={s.vendorCuisine}>{vendor.cuisine}</Text></View>
            <View style={s.metaLine}><Ionicons name="time-outline" size={13} color={p.primary}/><Text style={s.metaText}>{vendor.eta}</Text><Text style={s.detailSeparator}>·</Text><Text style={s.metaText}>{money(vendor.fee*100)}</Text></View>
          </View>
        </View>

        {!!vendor.description?.trim()&&<Text style={s.vendorDescription}>{vendor.description.trim()}</Text>}

        <View style={s.tabs}>
          {(['Menu','Reviews','Info'] as const).map(tab=><Pressable key={tab} accessibilityRole="tab" accessibilityState={{selected:activeTab===tab}} onPress={()=>setActiveTab(tab)} style={s.tab}>
            <Text style={[s.tabText,activeTab===tab&&s.tabTextActive]}>{tab}</Text>
            {activeTab===tab&&<View style={s.tabUnderline}/>}
          </Pressable>)}
        </View>

        {activeTab==='Menu'&&<View style={s.menuContent}>
          {loading?<ActivityIndicator color={p.primary} style={s.loader}/>
          :error?<View style={s.state}><Text style={s.stateText}>{error}</Text><Pressable accessibilityRole="button" onPress={onRetry}><Text style={s.action}>Try again</Text></Pressable></View>
          :products.length===0?<View style={s.state}><Text style={s.stateText}>Nothing on the menu right now. Check back soon.</Text></View>
          :products.map(product=>{
            const extras=(product.addons??[]).filter(addon=>addon.available);
            return <View key={product.id} style={s.productRow}>
              <SafeItemImage productImage={product.imageUrl} storeImage={vendor.image} style={s.photo} fallbackStyle={s.photoPlaceholder} iconColor={p.primary} iconSize={24}/>
              <View style={s.productCopy}>
                <View style={s.productTitleLine}>
                  <Text style={s.productName} numberOfLines={1}>{product.name}</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel={`${favoriteProductIds.includes(product.id)?'Remove':'Add'} ${product.name} ${favoriteProductIds.includes(product.id)?'from':'to'} favourites`} accessibilityState={{selected:favoriteProductIds.includes(product.id)}} onPress={()=>onToggleProductFavorite(product)} hitSlop={6} style={s.productFavorite}>
                    <Ionicons name={favoriteProductIds.includes(product.id)?'heart':'heart-outline'} size={16} color={favoriteProductIds.includes(product.id)?'#e85f54':c.muted}/>
                  </Pressable>
                </View>
                {!!product.description&&<Text style={s.description} numberOfLines={1}>{product.description}</Text>}
                <Text style={s.price}>{money(product.priceMinor)}</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={`Add ${product.name} to cart`} onPress={()=>extras.length?(setSelected(product),setChoices({})):onAdd(product,[],1)} style={s.addProduct}>
                <Ionicons name="add" size={20} color="#ffffff"/>
              </Pressable>
            </View>;
          })}
        </View>}

        {activeTab==='Reviews'&&<View style={s.reviewContent}>
          <View style={s.reviewRating}><Ionicons name="star" size={20} color={p.accent}/><Text style={s.reviewScore}>{vendor.rating?.toFixed(1)??'New'}</Text></View>
          <Text style={s.reviewMessage}>Customer reviews aren’t available here yet.</Text>
        </View>}

        {activeTab==='Info'&&<View style={s.infoContent}>
          {[
            {label:'Cuisine',value:vendor.cuisine},
            {label:'Location',value:vendor.neighborhood},
            {label:'Delivery time',value:vendor.eta},
            {label:'Delivery fee',value:money(vendor.fee*100)},
            {label:'Distance',value:distance},
          ].map(row=><View key={row.label} style={s.infoRow}><Text style={s.infoLabel}>{row.label}</Text><Text style={s.infoValue}>{row.value}</Text></View>)}
        </View>}
      </View>
      </ScrollView>

      {cartCount>0&&onOpenCart&&<View style={s.bottomCartBar}>
      <Pressable accessibilityRole="button" accessibilityLabel={`View bag with ${cartCount} ${cartCount===1?'item':'items'}, total ${money(cartTotalMinor)}`} onPress={onOpenCart} style={({pressed})=>[s.bottomCartButton,pressed&&s.bottomCartButtonPressed]}>
        <View style={s.bottomCartBadge}>
          <Text style={s.bottomCartBadgeText}>{cartCount}</Text>
        </View>
        <Text style={s.bottomCartText}>View bag</Text>
        <Text style={s.bottomCartTotal}>{money(cartTotalMinor)}</Text>
        <Ionicons name="arrow-forward" size={17} color="white"/>
      </Pressable>
      </View>}
      <Modal visible={!!selected} transparent animationType="slide" onRequestClose={()=>setSelected(null)}>
        <View style={s.modalOverlay}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close item options" style={s.modalBackdrop} onPress={()=>setSelected(null)}/>
          {selected&&<View style={[s.modalSheet,{paddingBottom:Math.max(insets.bottom+48,48)}]}>
            <View style={s.modalHeader}>
              <View style={s.modalCopy}><Text style={s.modalTitle}>{selected.name}</Text><Text style={s.modalSubtitle}>Choose extras · priced per piece</Text></View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close item options" onPress={()=>setSelected(null)} style={s.modalClose}><Ionicons name="close" size={19} color={p.ink}/></Pressable>
            </View>
            {selected.addons?.filter(addon=>addon.available).map(addon=><View key={addon.id} style={s.extraRow}>
              <View style={s.extraCopy}><Text style={s.productName}>{addon.name}</Text><Text style={s.description}>{money(addon.priceMinor)} each</Text></View>
              <Pressable accessibilityRole="button" accessibilityLabel={`Remove one ${addon.name}`} style={s.qty} onPress={()=>setChoices(current=>({...current,[addon.id]:Math.max(0,(current[addon.id]??0)-1)}))}><Text style={s.qtyLabel}>−</Text></Pressable>
              <Text style={s.qtyValue}>{choices[addon.id]??0}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={`Add one ${addon.name}`} style={s.qty} onPress={()=>setChoices(current=>({...current,[addon.id]:(current[addon.id]??0)+1}))}><Text style={s.qtyLabel}>+</Text></Pressable>
            </View>)}
            <View style={s.modalQuantity}>
              <Text style={s.modalSubtitle}>Quantity</Text>
              <View style={s.quantity}>
                <Pressable accessibilityRole="button" accessibilityLabel="Decrease quantity" onPress={()=>adjustQuantity(selected.id,-1)} style={s.qty}><Text style={s.qtyLabel}>−</Text></Pressable>
                <Text style={s.qtyValue}>{quantities[selected.id]??1}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel="Increase quantity" onPress={()=>adjustQuantity(selected.id,1)} style={s.qty}><Text style={s.qtyLabel}>+</Text></Pressable>
              </View>
            </View>
            <Pressable accessibilityRole="button" style={s.addConfirm} onPress={()=>{onAdd(selected,(selected.addons??[]).filter(addon=>(choices[addon.id]??0)>0).map(addon=>({addon,quantity:choices[addon.id]})),quantities[selected.id]??1);setSelected(null);}}>
              <Text style={s.addConfirmText}>Add to cart · {money(price(selected)*(quantities[selected.id]??1))}</Text>
            </Pressable>
          </View>}
        </View>
      </Modal>
    </>}
  </View>;
}
const styles=(colors:AppColors)=>{
  const c=customerPalette(colors);
  return StyleSheet.create({
    screen:{flex:1,backgroundColor:c.canvas},screenDark:{backgroundColor:c.canvas},
    cover:{height:238,position:'relative',backgroundColor:c.primary,overflow:'hidden'},coverImage:{...StyleSheet.absoluteFill},coverPlaceholder:{...StyleSheet.absoluteFill,alignItems:'center',justifyContent:'center',backgroundColor:c.primarySoft},coverShade:{...StyleSheet.absoluteFill,backgroundColor:'rgba(0,0,0,.12)'},coverActions:{position:'absolute',left:customerSpace.lg,right:customerSpace.lg,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},coverActionGroup:{flexDirection:'row',alignItems:'center',gap:10},coverButton:{width:40,height:40,alignItems:'center',justifyContent:'center',borderRadius:customerRadius.pill,backgroundColor:'#ffffff',shadowColor:'#000',shadowOpacity:.12,shadowRadius:4,shadowOffset:{width:0,height:2},elevation:2},
    detailsSheet:{marginTop:-38,borderTopLeftRadius:54,borderTopRightRadius:54,backgroundColor:c.canvas},
    scroll:{flex:1},page:{paddingBottom:customerSpace.xl},pageWithCart:{paddingBottom:112},
    vendorIntro:{minHeight:112,flexDirection:'row',alignItems:'flex-start',paddingHorizontal:customerSpace.lg,zIndex:1},
    logoWrap:{width:76,height:76,borderRadius:38,borderWidth:4,borderColor:c.surface,backgroundColor:c.surface,overflow:'hidden'},
    logoImage:{...StyleSheet.absoluteFill},logoPlaceholder:{width:68,height:68,alignItems:'center',justifyContent:'center',borderRadius:34,backgroundColor:c.primarySoft},
    vendorDetails:{flex:1,minWidth:0,paddingTop:34,paddingLeft:customerSpace.sm},
    vendorName:{fontSize:19,lineHeight:24,fontWeight:'900',letterSpacing:-.4,color:c.ink},
    vendorDescription:{paddingHorizontal:customerSpace.lg,fontSize:12,lineHeight:18,color:c.ink,marginTop:4,marginBottom:customerSpace.md},
    ratingLine:{flexDirection:'row',alignItems:'center',gap:5,marginTop:4},ratingValue:{fontSize:11,fontWeight:'800',color:c.ink},detailSeparator:{fontSize:12,color:c.muted},vendorCuisine:{flexShrink:1,fontSize:10,color:c.muted},
    metaLine:{flexDirection:'row',alignItems:'center',gap:5,marginTop:6},metaText:{fontSize:10,fontWeight:'700',color:c.ink},
    tabs:{height:48,flexDirection:'row',alignItems:'stretch',marginTop:4,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:c.border},
    tab:{flex:1,alignItems:'center',justifyContent:'center',position:'relative'},tabText:{fontSize:12,fontWeight:'700',color:c.muted},tabTextActive:{color:c.primary,fontWeight:'900'},tabUnderline:{position:'absolute',left:0,right:0,bottom:0,height:2,backgroundColor:c.primary},
    menuContent:{paddingBottom:customerSpace.xl},
    productRow:{minHeight:92,flexDirection:'row',alignItems:'center',gap:11,paddingHorizontal:customerSpace.lg,paddingVertical:10,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:c.border},
    photo:{width:68,height:68,borderRadius:customerRadius.sm,backgroundColor:c.surfaceAlt},photoPlaceholder:{width:68,height:68,alignItems:'center',justifyContent:'center',borderRadius:customerRadius.sm,backgroundColor:c.primarySoft},
    productCopy:{flex:1,minWidth:0,gap:3},productTitleLine:{flexDirection:'row',alignItems:'center',gap:5},productName:{flex:1,fontSize:13,lineHeight:18,fontWeight:'800',color:c.ink},productFavorite:{width:26,height:26,alignItems:'center',justifyContent:'center'},
    description:{fontSize:10,lineHeight:14,color:c.muted},price:{fontSize:12,lineHeight:17,fontWeight:'900',color:c.ink},
    addProduct:{width:30,height:30,alignItems:'center',justifyContent:'center',borderRadius:customerRadius.pill,backgroundColor:c.primary},
    state:{padding:customerSpace.xl,alignItems:'center',gap:8},stateText:{fontSize:12,lineHeight:19,textAlign:'center',color:c.muted},action:{fontSize:11,fontWeight:'900',color:c.primary,marginTop:3},loader:{margin:25},
    reviewContent:{alignItems:'center',padding:customerSpace.xl},reviewRating:{flexDirection:'row',alignItems:'center',gap:7},reviewScore:{fontSize:18,fontWeight:'900',color:c.ink},reviewMessage:{fontSize:12,lineHeight:18,color:c.muted,textAlign:'center',marginTop:10},
    infoContent:{paddingHorizontal:customerSpace.lg,paddingTop:customerSpace.sm},infoRow:{minHeight:48,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:c.border},infoLabel:{fontSize:12,color:c.muted},infoValue:{flexShrink:1,fontSize:12,fontWeight:'700',color:c.ink,textAlign:'right'},
    bottomCartBar:{position:'absolute',left:0,right:0,bottom:0,paddingHorizontal:customerSpace.lg,paddingTop:10,paddingBottom:Platform.OS==='ios'?24:14,backgroundColor:c.canvas,borderTopWidth:1,borderTopColor:c.border,shadowColor:'#000',shadowOffset:{width:0,height:-3},shadowOpacity:.12,shadowRadius:8,elevation:8},
    bottomCartButton:{minHeight:50,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10,paddingHorizontal:16,borderRadius:customerRadius.md,backgroundColor:c.primary},bottomCartButtonPressed:{opacity:.85},bottomCartBadge:{minWidth:24,height:24,borderRadius:12,backgroundColor:'rgba(255,255,255,.25)',alignItems:'center',justifyContent:'center',paddingHorizontal:6},bottomCartBadgeText:{fontSize:12,fontWeight:'900',color:'#fff'},bottomCartText:{flex:1,fontSize:13,fontWeight:'800',color:'#fff'},bottomCartTotal:{fontSize:13,fontWeight:'900',color:'#fff'},
    modalOverlay:{flex:1,justifyContent:'flex-end',backgroundColor:'rgba(0,0,0,.42)'},modalBackdrop:{...StyleSheet.absoluteFill},modalSheet:{paddingHorizontal:customerSpace.lg,paddingTop:customerSpace.lg,paddingBottom:Platform.OS==='ios'?28:customerSpace.lg,borderTopLeftRadius:customerRadius.lg,borderTopRightRadius:customerRadius.lg,backgroundColor:c.surface},modalHeader:{flexDirection:'row',alignItems:'center',marginBottom:customerSpace.md},modalCopy:{flex:1},modalTitle:{fontSize:17,fontWeight:'900',color:c.ink},modalSubtitle:{fontSize:11,lineHeight:16,color:c.muted,marginTop:3},modalClose:{width:34,height:34,alignItems:'center',justifyContent:'center',borderRadius:customerRadius.pill,backgroundColor:c.surfaceAlt},
    extraRow:{minHeight:54,flexDirection:'row',alignItems:'center',gap:11,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:c.border},extraCopy:{flex:1},qty:{width:34,height:34,alignItems:'center',justifyContent:'center',borderRadius:customerRadius.pill,backgroundColor:c.primarySoft},qtyLabel:{fontSize:18,fontWeight:'900',color:c.primary},qtyValue:{minWidth:18,textAlign:'center',fontSize:13,fontWeight:'900',color:c.ink},modalQuantity:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingVertical:customerSpace.md,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:c.border},quantity:{flexDirection:'row',alignItems:'center',gap:10},
    addConfirm:{minHeight:48,alignItems:'center',justifyContent:'center',borderRadius:customerRadius.sm,backgroundColor:c.primary,marginTop:customerSpace.sm},addConfirmText:{fontSize:13,fontWeight:'900',color:'#fff'},
  });
};
