import { AppTextInput as TextInput } from '@makanza/mobile-ui';
import { AppText as Text } from '@makanza/mobile-ui';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '../components/AppIcon';
import EmptyBasketIllustration from '../components/EmptyBasketIllustration';
import type { Product, Vendor } from '@makanza/mobile-core';
import { distanceInKm } from '../utils/distance';
import { customerPalette, customerRadius, customerSpace } from '../theme/customer';
import { darkColors, lightColors } from '../theme/colors';

type PopularProduct={product:Product;vendor:Vendor};
type UserLocation={latitude:number;longitude:number};
type Props={vendors:Vendor[];userLocation:UserLocation|null;popularProducts:PopularProduct[];popularLoading:boolean;popularError:string;loading:boolean;error:string;query:string;dark:boolean;customerName?:string;favoriteVendorIds:string[];onToggleFavorite:(vendorId:string)=>void;onQuery:(value:string)=>void;onSearch:(term?:string)=>void;onOpen:(vendor:Vendor)=>void;onOpenProduct:(vendor:Vendor,productId:string)=>void;onRetry:()=>void;onPickup:()=>void};
type HomeListRow=
  |{key:string;type:'hero'}
  |{key:string;type:'search'}
  |{key:string;type:'categories'}
  |{key:string;type:'sections'}
  |{key:'nearby';type:'nearby'}
  |{key:string;type:'vendor';vendor:Vendor};
type Category={name:'Restaurants'|'Groceries'|'Pharmacy'|'Pickup';term:string;icon:'silverware-fork-knife'|'cart-outline'|'medical-bag'|'package-variant-closed'};
const categories:Category[]=[
  {name:'Restaurants',term:'restaurant',icon:'silverware-fork-knife'},
  {name:'Groceries',term:'groceries',icon:'cart-outline'},
  {name:'Pharmacy',term:'pharmacy',icon:'medical-bag'},
  {name:'Pickup',term:'',icon:'package-variant-closed'},
];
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

function travelText(vendor:Vendor,userLocation:UserLocation|null){
  const eta=vendor.eta==='Estimate at checkout'?'ETA at checkout':vendor.eta;
  if(!userLocation||vendor.latitude==null||vendor.longitude==null)return `${eta} · distance unavailable`;
  const km=distanceInKm(userLocation,{latitude:vendor.latitude,longitude:vendor.longitude});
  return km===null?`${eta} · distance unavailable`:`${eta} · about ${km.toFixed(1)} km`;
}

export default function HomeScreen({vendors,userLocation,popularProducts,popularLoading,popularError,loading,error,query,dark,customerName,favoriteVendorIds,onToggleFavorite,onQuery,onSearch,onOpen,onOpenProduct,onRetry,onPickup}:Props){
  const c=customerPalette(dark?darkColors:lightColors);
  const s=styles(c);
  const {width:screenWidth}=useWindowDimensions();
  const featuredVendorWidth=Math.min(270,screenWidth-customerSpace.lg*2-24);
  const heroCardWidth=screenWidth-customerSpace.lg*2;
  const heroCardStride=heroCardWidth-20;
  const heroCarouselRef=useRef<ScrollView>(null);
  const heroIndexRef=useRef(0);
  const [selectedCategory,setSelectedCategory]=useState<Category['name']|''>('Restaurants');
  const [heroIndex,setHeroIndex]=useState(0);
  const featuredVendors=vendors.filter(vendor=>!vendor.demo||vendor.cuisine.toLowerCase().includes('restaurant')).slice(0,6);
  const hour=new Date().getHours();
  const greeting=hour<12?'Good morning':hour<17?'Good afternoon':'Good evening';
  const heroSlides=[
    {title:customerName?`${greeting},\n${customerName} 👋`:greeting,body:'What would you like to get today?',art:'rider'},
    {title:'Find a new\nfavourite.',body:'Browse the kitchens and stores around you.',art:'store'},
    {title:'Fresh picks,\njust for you.',body:'Discover something delicious from a kitchen nearby.',art:'delivery'},
  ] as const;
  const heroCarouselSlides=[...heroSlides,heroSlides[0]];

  useEffect(()=>{
    const timer=setInterval(()=>{
      const next=(heroIndexRef.current+1)%heroSlides.length;
      heroIndexRef.current=next;
      setHeroIndex(next);
      heroCarouselRef.current?.scrollTo({x:next*heroCardStride,animated:true});
    },5000);
    return()=>clearInterval(timer);
  },[heroCardWidth,heroSlides.length]);

  const search=()=>onSearch(query);
  const selectCategory=(category:Category)=>{
    if(category.name==='Pickup'){onPickup();return;}
    setSelectedCategory(category.name);
    onQuery(category.term);
    onSearch(category.term);
  };

  const rows:HomeListRow[]=[
    {key:'search',type:'search'},
    {key:'categories',type:'categories'},
    {key:'hero',type:'hero'},
    {key:'sections',type:'sections'},
    {key:'nearby',type:'nearby'},
  ];

  return <FlatList
    data={rows}
    keyExtractor={item=>item.key}
    style={s.listView}
    contentContainerStyle={s.list}
    keyboardShouldPersistTaps="handled"
    refreshing={loading}
    onRefresh={onRetry}
    stickyHeaderIndices={[0]}
    renderItem={({item})=>{
      if(item.type==='hero')return <View style={s.heroCarousel}>
        <ScrollView
          ref={heroCarouselRef}
          horizontal
          contentContainerStyle={{paddingRight:heroCardStride}}
          snapToInterval={heroCardStride}
          snapToAlignment="start"
          showsHorizontalScrollIndicator={false}
          decelerationRate="fast"
          onMomentumScrollEnd={event=>{const next=Math.min(heroSlides.length-1,Math.max(0,Math.round(event.nativeEvent.contentOffset.x/heroCardStride)));heroIndexRef.current=next;setHeroIndex(next);}}
        >
          {heroCarouselSlides.map((slide,index)=>{
            const slideIndex=index%heroSlides.length;
            const slideColors=slideIndex===0?{backgroundColor:c.primary,text:c.onPrimary,eyebrow:c.accent,button:c.accent,buttonText:c.onAccent}:slideIndex===1?{backgroundColor:c.accent,text:c.onAccent,eyebrow:c.primaryDark,button:c.primaryDark,buttonText:c.onPrimary}:{backgroundColor:c.primarySoft,text:c.primaryDark,eyebrow:c.primary,button:c.primary,buttonText:c.onPrimary};
            return <View key={`${slide.art}-${index}`} style={[s.greetingRow,{width:heroCardStride-10,marginRight:10,backgroundColor:slideColors.backgroundColor}]}>
            <Text style={[s.heroEyebrow,{color:slideColors.eyebrow}]}>{index===0?'WELCOME TO SMILE':index===1?'YOUR NEIGHBOURHOOD':'MADE FOR YOUR CRAVINGS'}</Text>
            <Text style={[s.greeting,{color:slideColors.text}]}>{slide.title}</Text>
            {index<heroSlides.length&&<Pressable accessibilityRole="button" onPress={()=>onSearch()} style={[s.heroButton,{backgroundColor:slideColors.button}]}><Text style={[s.heroButtonText,{color:slideColors.buttonText}]}>{slideIndex===0?'Browse nearby':slideIndex===1?'See offers':'Explore now'}</Text></Pressable>}
          </View>;})}
        </ScrollView>
        <View style={s.heroPagination}>{heroSlides.map((slide,index)=><Pressable key={slide.art} accessibilityRole="button" accessibilityLabel={`Show hero card ${index+1}`} accessibilityState={{selected:heroIndex===index}} onPress={()=>{heroIndexRef.current=index;setHeroIndex(index);heroCarouselRef.current?.scrollTo({x:index*heroCardStride,animated:true});}} style={s.heroProgressHit}><View style={[s.heroProgressMark,heroIndex===index&&s.heroProgressMarkActive]}/></Pressable>)}</View>
      </View>;

      if(item.type==='search')return <View style={s.searchStickyWrapper}>
        <View style={s.searchControls}><View style={s.searchRow}>
          <Ionicons name="search-outline" size={20} color={c.muted}/>
          <TextInput value={query} onChangeText={(value:string)=>{setSelectedCategory('');onQuery(value);}} onSubmitEditing={search} returnKeyType="search" placeholder="Search kitchens, dishes, stores" placeholderTextColor={c.muted} style={s.searchInput}/>
          {!!query&&<Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={()=>{setSelectedCategory('');onQuery('');}} hitSlop={8}><Ionicons name="close" size={19} color={c.muted}/></Pressable>}
        </View><Pressable accessibilityRole="button" accessibilityLabel="Open filters" onPress={()=>onSearch()} style={s.filterButton}><Ionicons name="options-outline" size={21} color={c.onPrimary}/></Pressable></View>
      </View>;

      if(item.type==='categories')return <View style={s.quickCategories}>
        {categories.map(category=>{
          const selected=selectedCategory===category.name;
          const label=category.name==='Restaurants'?'Food':category.name;
          return <Pressable key={category.name} accessibilityRole="button" accessibilityState={{selected}} onPress={()=>selectCategory(category)} style={s.quickCategory}>
            <View style={[s.quickCategoryIcon,selected&&s.quickCategoryIconSelected]}>
              <MaterialCommunityIcons name={category.icon} size={25} color={selected?c.surface:c.primary}/>
            </View>
            <Text style={[s.quickCategoryText,selected&&s.categoryTextSelected]} numberOfLines={1}>{label}</Text>
          </Pressable>;
        })}
      </View>;

      if(item.type==='sections')return <>
        {featuredVendors.length>0&&<View style={s.section}>
          <View style={s.sectionHeading}><Text style={s.sectionTitle}>Popular vendors</Text><Pressable accessibilityRole="button" onPress={()=>onSearch('restaurant')} hitSlop={8}><Text style={s.seeAll}>See all →</Text></Pressable></View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.featuredList}>
            {featuredVendors.map(vendor=><Pressable key={vendor.id} accessibilityRole="button" accessibilityHint={`Opens the ${vendor.name} menu`} onPress={()=>onOpen(vendor)} style={[s.featuredCard,{width:featuredVendorWidth}]}>
              <View style={s.featuredImageWrap}>
                <SafeItemImage storeImage={vendor.image} style={s.featuredImage} fallbackStyle={s.imageFallback} iconColor={c.primary} iconSize={25}/>
                <View style={s.ratingBadge}><Ionicons name="star" size={11} color={c.accent}/><Text style={s.ratingText}>{vendor.rating?.toFixed(1)??'New'}</Text></View>
                <Pressable accessibilityRole="button" accessibilityLabel={`${favoriteVendorIds.includes(vendor.id)?'Remove':'Add'} ${vendor.name} ${favoriteVendorIds.includes(vendor.id)?'from':'to'} favourites`} onPress={event=>{event.stopPropagation();onToggleFavorite(vendor.id);}} style={s.favoriteButton}><Ionicons name={favoriteVendorIds.includes(vendor.id)?'heart':'heart-outline'} size={17} color={favoriteVendorIds.includes(vendor.id)?c.danger:c.ink}/></Pressable>
              </View>
              <View style={s.featuredDetails}>
                <Text numberOfLines={1} style={s.vendorTitle}>{vendor.name}</Text>
                <Text numberOfLines={1} style={s.meta}>{money(vendor.fee*100)} delivery</Text>
              </View>
            </Pressable>)}
          </ScrollView>
        </View>}

        <View style={[s.section,s.popularSection]}>
          <View style={s.sectionHeading}><View><Text style={s.sectionTitle}>Popular near you</Text><Text style={s.sectionSubtitle}>Dishes people are enjoying</Text></View><Pressable accessibilityRole="button" onPress={()=>onSearch()} hitSlop={8}><Text style={s.seeAll}>See all</Text></Pressable></View>
          {popularLoading&&!popularProducts.length?<ActivityIndicator color={c.primary} style={s.loader}/>
          :popularProducts.length===0?(popularError?<View style={s.inlineState}><Ionicons name="alert-circle-outline" size={19} color={c.danger}/><Text style={s.inlineStateText}>{popularError}</Text></View>
          :<View style={s.emptyState}><View accessibilityRole="image" accessibilityLabel="Empty basket illustration" style={s.emptyBasket}><EmptyBasketIllustration primary={c.primary} accent={c.accent}/></View><Text style={s.stateTitle}>No popular dishes yet</Text><Text style={s.stateText}>Dishes will appear here as nearby kitchens add their menus.</Text></View>)
          :<View style={s.popularHeroList}>
            {popularProducts.slice(0,12).map(entry=><Pressable key={`${entry.vendor.id}:${entry.product.id}`} accessibilityRole="button" accessibilityHint={`Browse ${entry.vendor.name}'s menu`} onPress={()=>onOpen(entry.vendor)} style={s.popularHeroCard}>
              <View style={s.popularHeroImageWrap}>
                <SafeItemImage productImage={entry.product.imageUrl} storeImage={entry.vendor.image} style={s.popularHeroImage} fallbackStyle={s.popularHeroFallback} iconColor={c.primary} iconSize={28}/>
                <View style={s.vendorRatingBadge}><Ionicons name="star" size={12} color={c.accent}/><Text style={s.ratingText}>{entry.vendor.rating?.toFixed(1)??'New'}</Text></View>
              </View>
              <View style={s.popularHeroDetails}><Text numberOfLines={1} style={s.popularName}>{entry.product.name}</Text><Text numberOfLines={1} style={s.popularVendor}>{entry.vendor.name}</Text><View style={s.popularFooter}><Text style={s.popularPrice}>{money(entry.product.priceMinor)}</Text><Pressable accessibilityRole="button" accessibilityLabel={`Choose ${entry.product.name}`} onPress={event=>{event.stopPropagation();onOpenProduct(entry.vendor,entry.product.id);}} style={s.popularAdd}><Ionicons name="add" size={17} color={c.onPrimary}/></Pressable></View></View>
            </Pressable>)}
          </View>}
          {popularError&&popularProducts.length>0?<Text style={s.softError}>{popularError}</Text>:null}
        </View>
      </>;

      if(item.type==='nearby')return <>
        <View style={s.sectionHeadingList}><View><Text style={s.sectionTitle}>All nearby places</Text><Text style={s.sectionSubtitle}>Browse what’s open around you</Text></View><Text style={s.count}>{vendors.length} places</Text></View>
        {loading&&!vendors.length?<ActivityIndicator color={c.primary} style={s.loader}/>
        :error==='__startup__'&&!vendors.length?<View style={s.state}><Text style={s.stateTitle}>Connecting to Smile</Text><Text style={s.stateText}>We’re getting things ready. Try again in a moment.</Text><Pressable accessibilityRole="button" onPress={onRetry} style={s.retry}><Text style={s.retryText}>Try again</Text></Pressable></View>
        :error&&!vendors.length?<View style={s.state}><View style={s.stateIcon}><Ionicons name="alert-circle-outline" size={22} color={c.danger}/></View><Text style={s.stateTitle}>Places didn’t load</Text><Text style={s.stateText}>{error}</Text><Pressable accessibilityRole="button" onPress={onRetry} style={s.retry}><Text style={s.retryText}>Try again</Text></Pressable></View>
        :!vendors.length?<View style={s.state}><View accessibilityRole="image" accessibilityLabel="Empty basket illustration" style={s.emptyBasket}><EmptyBasketIllustration primary={c.primary} accent={c.accent}/></View><Text style={s.stateTitle}>No places nearby yet</Text><Text style={s.stateText}>Try another category or check back later.</Text></View>
        :<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.nearbyCards}>{vendors.map(vendor=><Pressable key={vendor.id} accessibilityRole="button" accessibilityHint={`Opens the ${vendor.name} menu`} onPress={()=>onOpen(vendor)} style={({pressed})=>[s.nearbyCard,pressed&&s.pressed]}>
          <View style={s.nearbyImageWrap}><SafeItemImage storeImage={vendor.image} style={s.nearbyImage} fallbackStyle={s.nearbyFallback} iconColor={c.primary} icon="storefront-outline" iconSize={25}/><View style={s.vendorRatingBadge}><Ionicons name="star" size={12} color={c.accent}/><Text style={s.ratingText}>{vendor.rating?.toFixed(1)??'New'}</Text></View><Pressable accessibilityRole="button" accessibilityLabel={`${favoriteVendorIds.includes(vendor.id)?'Remove':'Add'} ${vendor.name} ${favoriteVendorIds.includes(vendor.id)?'from':'to'} favourites`} onPress={event=>{event.stopPropagation();onToggleFavorite(vendor.id);}} style={s.vendorFavorite}><Ionicons name={favoriteVendorIds.includes(vendor.id)?'heart':'heart-outline'} size={18} color={favoriteVendorIds.includes(vendor.id)?c.danger:c.ink}/></Pressable></View>
          <View style={s.nearbyDetails}><Text style={s.vendorTitle} numberOfLines={1}>{vendor.name}</Text><Text style={s.meta} numberOfLines={1}>{vendor.cuisine} · {vendor.neighborhood}</Text><Text style={s.deliveryMeta} numberOfLines={1}>{travelText(vendor,userLocation)} · {money(vendor.fee*100)} delivery</Text></View>
        </Pressable>)}</ScrollView>}
      </>;

      return <Pressable accessibilityRole="button" accessibilityHint={`Opens the ${item.vendor.name} menu`} onPress={()=>onOpen(item.vendor)} style={({pressed})=>[s.vendorRow,pressed&&s.pressed]}>
        <View style={s.vendorImageWrap}>
          <SafeItemImage storeImage={item.vendor.image} style={s.vendorImage} fallbackStyle={s.vendorFallback} iconColor={c.primary} icon="storefront-outline" iconSize={28}/>
          <View style={s.vendorRatingBadge}><Ionicons name="star" size={12} color={c.accent}/><Text style={s.ratingText}>{item.vendor.rating?.toFixed(1)??'New'}</Text></View>
          <Pressable accessibilityRole="button" accessibilityLabel={`${favoriteVendorIds.includes(item.vendor.id)?'Remove':'Add'} ${item.vendor.name} ${favoriteVendorIds.includes(item.vendor.id)?'from':'to'} favourites`} onPress={event=>{event.stopPropagation();onToggleFavorite(item.vendor.id);}} style={s.vendorFavorite}><Ionicons name={favoriteVendorIds.includes(item.vendor.id)?'heart':'heart-outline'} size={19} color={favoriteVendorIds.includes(item.vendor.id)?c.danger:c.ink}/></Pressable>
        </View>
        <View style={s.vendorCopy}>
          <View style={s.vendorTitleRow}><Text style={s.vendorTitle} numberOfLines={1}>{item.vendor.name}</Text><Ionicons name="chevron-forward" size={18} color={c.muted}/></View>
          <Text style={s.meta} numberOfLines={1}>{item.vendor.cuisine} · {item.vendor.neighborhood}</Text>
          <Text style={s.deliveryMeta} numberOfLines={1}>{travelText(item.vendor,userLocation)} · {money(item.vendor.fee*100)} delivery</Text>
          {item.vendor.demo&&<Text style={s.demoTag}>DEMO KITCHEN</Text>}
        </View>
      </Pressable>;
    }}
    ListFooterComponent={<>
      <View style={s.exploreSection}>
        <Text style={s.sectionTitle}>Explore categories</Text>
        <View style={s.categoryGrid}>
          {categories.map(category=>{
            const selected=selectedCategory===category.name;
            return <Pressable key={category.name} accessibilityRole="button" accessibilityState={{selected}} onPress={()=>selectCategory(category)} style={[s.category,selected&&s.categorySelected]}>
              <MaterialCommunityIcons name={category.icon} size={21} color={c.primary}/>
              <Text style={[s.categoryText,selected&&s.categoryTextSelected]} numberOfLines={1}>{category.name}</Text>
            </Pressable>;
          })}
        </View>
      </View>
      <View style={s.footer}/>
    </>}
  />;
}

const styles=(c:ReturnType<typeof customerPalette>)=>StyleSheet.create({
  listView:{flex:1,backgroundColor:c.canvas},
  list:{paddingBottom:customerSpace.lg,backgroundColor:c.canvas,gap:customerSpace.section},
  heroCarousel:{marginHorizontal:customerSpace.lg,marginTop:0,marginBottom:0},
  greetingRow:{height:150,flexDirection:'column',alignItems:'flex-start',justifyContent:'center',paddingHorizontal:18,paddingVertical:12,marginTop:0,marginBottom:0,borderRadius:customerRadius.xl,overflow:'hidden'},
  heroEyebrow:{fontSize:9,lineHeight:13,fontWeight:'900',letterSpacing:1.35,color:'rgba(255,255,255,.82)',marginBottom:6},
  greetingCopy:{flex:1,minWidth:0,paddingRight:customerSpace.sm,justifyContent:'center'},
  greeting:{fontSize:22,lineHeight:26,fontWeight:'800',letterSpacing:-.6},
  greetingPrompt:{fontSize:13,lineHeight:19,fontWeight:'600',letterSpacing:.05,marginTop:7,opacity:.96},
  heroButton:{minHeight:36,paddingHorizontal:16,justifyContent:'center',alignItems:'center',borderRadius:customerRadius.pill,marginTop:9},
  heroButtonText:{fontSize:13,fontWeight:'800'},
  heroPagination:{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:5,marginTop:8},
  heroProgressHit:{minWidth:12,minHeight:14,alignItems:'center',justifyContent:'center'},
  heroProgressMark:{width:4,height:4,borderRadius:2,backgroundColor:'#b9c2c2'},
  heroProgressMarkActive:{width:12,height:3,borderRadius:2,backgroundColor:c.primary},
  searchStickyWrapper:{paddingHorizontal:customerSpace.lg,paddingTop:customerSpace.xs,paddingBottom:customerSpace.xs,backgroundColor:c.canvas},
  searchControls:{flexDirection:'row',alignItems:'center',gap:10},
  searchRow:{height:46,flex:1,flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:11,borderRadius:14,borderWidth:1,borderColor:c.border,backgroundColor:c.surface},
  searchInput:{flex:1,minWidth:0,height:44,fontSize:12,color:c.ink},
  filterButton:{width:46,height:46,alignItems:'center',justifyContent:'center',borderRadius:14,backgroundColor:c.primary},
  quickCategories:{flexDirection:'row',justifyContent:'space-between',paddingHorizontal:customerSpace.lg,paddingTop:0,paddingBottom:0},
  quickCategory:{width:'23%',alignItems:'center',gap:6},
  quickCategoryIcon:{width:48,height:48,alignItems:'center',justifyContent:'center',borderRadius:15,borderWidth:1,borderColor:c.border,backgroundColor:c.surface},
  quickCategoryIconSelected:{borderColor:c.primary,backgroundColor:c.primary},
  quickCategoryText:{fontSize:10,fontWeight:'700',color:c.ink,textAlign:'center'},
  categoryGrid:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',rowGap:9,marginTop:customerSpace.md},
  category:{width:'23%',minHeight:67,alignItems:'center',justifyContent:'center',gap:5,paddingHorizontal:4,borderWidth:1,borderColor:c.border,borderRadius:customerRadius.md,backgroundColor:c.surface},
  categorySelected:{borderColor:c.primary,backgroundColor:c.primarySoft},
  categoryText:{fontSize:9,fontWeight:'700',color:c.ink,textAlign:'center'},
  categoryTextSelected:{color:c.primary,fontWeight:'900'},
  exploreSection:{paddingHorizontal:customerSpace.lg,marginTop:customerSpace.xl},
  section:{marginTop:0},
  popularSection:{marginTop:customerSpace.section},
  sectionHeading:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10,paddingHorizontal:customerSpace.lg,marginBottom:customerSpace.md},
  sectionHeadingList:{flexDirection:'row',alignItems:'flex-end',justifyContent:'space-between',gap:8,paddingHorizontal:customerSpace.lg,paddingTop:customerSpace.xl,paddingBottom:customerSpace.sm},
  sectionTitle:{fontSize:17,lineHeight:22,fontWeight:'900',letterSpacing:-.4,color:c.ink},
  sectionSubtitle:{fontSize:10,lineHeight:15,color:c.muted,marginTop:3},
  seeAll:{fontSize:12,fontWeight:'800',color:c.primary},
  featuredList:{paddingHorizontal:customerSpace.lg,gap:11},
  featuredCard:{overflow:'hidden',borderWidth:1,borderColor:c.border,borderRadius:customerRadius.lg,backgroundColor:c.surface},
  featuredImageWrap:{height:132,position:'relative',backgroundColor:c.surfaceAlt},
  featuredImage:{width:'100%',height:'100%',backgroundColor:c.surfaceAlt},
  imageFallback:{width:'100%',height:'100%',alignItems:'center',justifyContent:'center',backgroundColor:c.primarySoft},
  featuredDetails:{paddingHorizontal:12,paddingTop:10,paddingBottom:12},
  ratingBadge:{position:'absolute',left:8,bottom:8,flexDirection:'row',alignItems:'center',gap:3,paddingHorizontal:7,paddingVertical:4,borderRadius:customerRadius.pill,backgroundColor:c.surface},
  favoriteButton:{position:'absolute',right:8,top:8,width:34,height:34,alignItems:'center',justifyContent:'center',borderRadius:17,backgroundColor:c.surface},
  vendorTitleRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8},
  vendorTitle:{flex:1,fontSize:14,lineHeight:19,fontWeight:'800',color:c.ink},
  rating:{flexDirection:'row',alignItems:'center',gap:3},
  ratingText:{fontSize:10,fontWeight:'800',color:c.ink},
  meta:{fontSize:10,lineHeight:15,color:c.muted,marginTop:4},
  deliveryMeta:{fontSize:10,lineHeight:15,fontWeight:'700',color:c.primary,marginTop:5},
  popularList:{paddingHorizontal:customerSpace.lg,paddingBottom:2,gap:10},
  popularCard:{width:268,height:210,flexDirection:'column',alignItems:'stretch',overflow:'hidden',borderWidth:1,borderColor:c.border,borderRadius:customerRadius.md,backgroundColor:c.surface},
  popularImage:{width:'100%',height:112,backgroundColor:c.surfaceAlt},
  popularFallback:{width:'100%',height:112,alignItems:'center',justifyContent:'center',backgroundColor:c.primarySoft},
  popularDetails:{flex:1,minWidth:0,justifyContent:'space-between',paddingHorizontal:12,paddingTop:10,paddingBottom:11},
  popularFooter:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8},
  popularHeroList:{gap:customerSpace.md},
  popularHeroCard:{overflow:'hidden',marginHorizontal:customerSpace.lg,marginTop:0,borderWidth:1,borderColor:c.border,borderRadius:customerRadius.lg,backgroundColor:c.surface},
  popularHeroImageWrap:{height:174,position:'relative',backgroundColor:c.surfaceAlt},
  popularHeroImage:{width:'100%',height:'100%',backgroundColor:c.surfaceAlt},
  popularHeroFallback:{width:'100%',height:'100%',alignItems:'center',justifyContent:'center',backgroundColor:c.primarySoft},
  popularHeroDetails:{paddingHorizontal:14,paddingTop:11,paddingBottom:13},
  popularName:{fontSize:13,lineHeight:17,fontWeight:'800',color:c.ink},
  popularVendor:{fontSize:11,lineHeight:15,color:c.muted,marginTop:3},
  popularPrice:{fontSize:15,lineHeight:18,fontWeight:'900',color:c.primary,marginTop:5},
  inlineState:{flexDirection:'row',alignItems:'center',gap:9,padding:14,marginHorizontal:customerSpace.lg,borderRadius:customerRadius.md,backgroundColor:c.surfaceAlt},
  inlineStateText:{flex:1,fontSize:11,lineHeight:16,color:c.muted},
  softError:{fontSize:10,lineHeight:15,color:c.danger,marginHorizontal:customerSpace.lg,marginTop:8},
  count:{fontSize:10,lineHeight:15,color:c.muted},
  vendorRow:{overflow:'hidden',marginHorizontal:customerSpace.lg,marginTop:0,borderWidth:1,borderColor:c.border,borderRadius:customerRadius.lg,backgroundColor:c.surface},
  vendorImageWrap:{height:174,position:'relative',backgroundColor:c.surfaceAlt},
  vendorImage:{width:'100%',height:'100%',backgroundColor:c.surfaceAlt},
  vendorFallback:{width:'100%',height:'100%',alignItems:'center',justifyContent:'center',backgroundColor:c.primarySoft},
  vendorRatingBadge:{position:'absolute',left:10,bottom:10,flexDirection:'row',alignItems:'center',gap:4,paddingHorizontal:8,paddingVertical:5,borderRadius:customerRadius.pill,backgroundColor:c.surface},
  vendorFavorite:{position:'absolute',right:10,top:10,width:36,height:36,alignItems:'center',justifyContent:'center',borderRadius:18,backgroundColor:c.surface},
  vendorCopy:{minWidth:0,paddingHorizontal:14,paddingTop:11,paddingBottom:13},
  nearbyCards:{paddingHorizontal:customerSpace.lg,gap:10},
  nearbyCard:{width:268,overflow:'hidden',borderWidth:1,borderColor:c.border,borderRadius:customerRadius.md,backgroundColor:c.surface},
  nearbyImageWrap:{height:112,position:'relative',backgroundColor:c.surfaceAlt},
  nearbyImage:{width:'100%',height:'100%',backgroundColor:c.surfaceAlt},
  nearbyFallback:{width:'100%',height:'100%',alignItems:'center',justifyContent:'center',backgroundColor:c.primarySoft},
  nearbyDetails:{paddingHorizontal:12,paddingTop:10,paddingBottom:12},
  demoTag:{fontSize:8,lineHeight:12,fontWeight:'900',letterSpacing:.7,color:c.accent,marginTop:5},
  pressed:{opacity:.82},
  loader:{margin:20},
  state:{alignItems:'center',padding:22,marginHorizontal:customerSpace.lg,marginTop:8,borderRadius:customerRadius.lg,backgroundColor:c.surface},
  stateIcon:{width:42,height:42,borderRadius:customerRadius.md,alignItems:'center',justifyContent:'center',backgroundColor:c.accentSoft},
  emptyState:{alignItems:'center',padding:18,marginHorizontal:customerSpace.lg,borderRadius:customerRadius.md,backgroundColor:c.surfaceAlt},
  emptyBasket:{width:52,height:52,alignItems:'center',justifyContent:'center',borderRadius:customerRadius.md,backgroundColor:c.primarySoft},
  stateTitle:{fontSize:14,lineHeight:19,fontWeight:'800',color:c.ink,marginTop:10},
  stateText:{fontSize:11,lineHeight:17,color:c.muted,textAlign:'center',marginTop:4},
  retry:{minHeight:40,justifyContent:'center',paddingHorizontal:16,borderRadius:customerRadius.sm,backgroundColor:c.primary,marginTop:12},
  retryText:{fontSize:11,fontWeight:'800',color:c.onPrimary},
  popularAdd:{width:28,height:28,alignItems:'center',justifyContent:'center',borderRadius:14,backgroundColor:c.primary},
  footer:{height:18},
});

