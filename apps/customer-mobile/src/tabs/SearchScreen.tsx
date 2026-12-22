import { AppTextInput as TextInput } from '@makanza/mobile-ui';
import { AppText as Text } from '@makanza/mobile-ui';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '../components/AppIcon';
import type { Product, Vendor } from '@makanza/mobile-core';
import { darkColors, lightColors } from '../theme/colors';
import { customerPalette, customerRadius, customerSpace } from '../theme/customer';

type Props={
  query:string;recentSearches:string[];vendors:Vendor[];products:{product:Product;vendor:Vendor}[];loading:boolean;error:string;dark:boolean;
  onQuery:(value:string)=>void;onSearch:(term?:string)=>void;onBack:()=>void;
  onRecentSearch:(term:string)=>void;onClearRecent:()=>void;
  onOpen:(vendor:Vendor)=>void;onOpenProduct:(vendor:Vendor,productId:string)=>void;onRetry:()=>void;
};
const filters=[
  {label:'All',term:''},
  {label:'Restaurants',term:'restaurant'},
  {label:'Groceries',term:'groceries'},
  {label:'Pharmacy',term:'pharmacy'},
] as const;
type FilterName=typeof filters[number]['label']|'';
const money=(minor:number)=>`₦${(minor/100).toLocaleString('en-NG')}`;

export default function SearchScreen({query,recentSearches,vendors,products,loading,error,dark,onQuery,onSearch,onBack,onRecentSearch,onClearRecent,onOpen,onOpenProduct,onRetry}:Props){
  const c=customerPalette(dark?darkColors:lightColors);
  const s=styles(c);
  const categoryFilter=filters.find(filter=>filter.term!==''&&filter.term===query.trim().toLowerCase());
  const visibleQuery=categoryFilter?'':query;
  const selectedFilter:FilterName=categoryFilter?.label??(query.trim()===''?'All':'');

  const search=()=>onSearch(query);
  const selectFilter=(filter:typeof filters[number])=>{
    onQuery('');
    onSearch(filter.term);
  };
  const clearSearch=()=>{
    onQuery('');
    onSearch('');
  };

  return <View style={s.screen}>
    <View style={s.topRow}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={s.backButton}>
        <Ionicons name="chevron-back" size={23} color={c.primary}/>
      </Pressable>
      <View style={s.searchBox}>
        <Ionicons name="search-outline" size={19} color={c.muted}/>
        <TextInput value={visibleQuery} onChangeText={(value:string)=>onQuery(value)} onSubmitEditing={search} placeholder="Search for food, stores..." placeholderTextColor={c.muted} returnKeyType="search" style={s.input}/>
        {!!visibleQuery&&<Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={clearSearch} hitSlop={8} style={s.clearButton}><Ionicons name="close" size={15} color={c.muted}/></Pressable>}
      </View>
    </View>

    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.filterScroll} contentContainerStyle={s.filters}>
      {filters.map(filter=>{
        const selected=selectedFilter===filter.label;
        return <Pressable key={filter.label} accessibilityRole="button" accessibilityState={{selected}} onPress={()=>selectFilter(filter)} style={[s.filter,selected&&s.filterSelected]}>
          <Text style={[s.filterText,selected&&s.filterTextSelected]}>{filter.label}</Text>
        </Pressable>;
      })}
    </ScrollView>

    <ScrollView style={s.results} keyboardShouldPersistTaps="handled">
      {recentSearches.length>0&&<View style={s.recentSection}>
        <View style={s.recentHeading}>
          <Text style={s.recentTitle}>Recent searches</Text>
          <Pressable accessibilityRole="button" onPress={onClearRecent} hitSlop={8}><Text style={s.clearRecent}>Clear</Text></Pressable>
        </View>
        <View style={s.recentList}>
          {recentSearches.map(term=><Pressable key={term} accessibilityRole="button" onPress={()=>onRecentSearch(term)} style={s.recentChip}>
            <Ionicons name="time-outline" size={14} color={c.muted}/>
            <Text style={s.recentText}>{term}</Text>
          </Pressable>)}
        </View>
      </View>}
      {loading&&!vendors.length?<ActivityIndicator color={c.primary} style={s.loader}/>
      :error&&!vendors.length?<View style={s.state}><Text style={s.stateTitle}>Search is unavailable</Text><Text style={s.stateText}>{error}</Text><Pressable accessibilityRole="button" onPress={onRetry} style={s.retry}><Text style={s.retryText}>Try again</Text></Pressable></View>
      :!vendors.length&&!products.length?<View style={s.state}><Text style={s.stateTitle}>{query.trim()?'No matches yet':'No places nearby yet'}</Text><Text style={s.stateText}>{query.trim()?'Try another dish, shop, or neighbourhood.':'Try another category or check back later.'}</Text></View>
      :<>
      {products.length>0&&<><Text style={s.resultsHeading}>Items</Text>{products.map(({product,vendor})=><View key={`${vendor.id}:${product.id}`} style={s.result}>
        <Pressable accessibilityRole="button" accessibilityHint={`Opens ${product.name} at ${vendor.name}`} onPress={()=>onOpenProduct(vendor,product.id)} style={({pressed})=>[s.resultMain,pressed&&s.pressed]}>
          {product.imageUrl?<Image source={{uri:product.imageUrl}} style={s.image}/>:<View style={s.imageFallback}><Ionicons name="restaurant-outline" size={21} color={c.primary}/></View>}
          <View style={s.copy}><Text numberOfLines={2} style={s.name}>{product.name}</Text><Text numberOfLines={1} style={s.productVendor}>{vendor.name}</Text><View style={s.metaRow}><Text style={s.productPrice}>{money(product.priceMinor)}</Text><Text style={s.meta}> · {product.category}</Text></View></View>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`Choose ${product.name}`} onPress={()=>onOpenProduct(vendor,product.id)} style={s.addButton}><Ionicons name="add" size={19} color="#ffffff"/></Pressable>
      </View>)}</>}
      {vendors.length>0&&<><Text style={s.resultsHeading}>{products.length?'Places':'Results'}</Text>{vendors.map(item=><View key={item.id} style={s.result}>
        <Pressable accessibilityRole="button" accessibilityHint={`Opens the ${item.name} menu`} onPress={()=>onOpen(item)} style={({pressed})=>[s.resultMain,pressed&&s.pressed]}>
          {item.image?<Image source={{uri:item.image}} style={s.image}/>:<View style={s.imageFallback}><Ionicons name="storefront-outline" size={21} color={c.primary}/></View>}
          <View style={s.copy}>
            <Text numberOfLines={1} style={s.name}>{item.name}</Text>
            <View style={s.metaRow}>
              <Ionicons name="star" size={11} color={c.accent}/>
              <Text style={s.meta}>{item.rating?.toFixed(1)??'New'} · {item.eta} · {money(item.fee*100)}</Text>
            </View>
            {item.demo&&<Text style={s.demo}>DEMO KITCHEN</Text>}
          </View>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`View ${item.name}`} onPress={()=>onOpen(item)} style={s.addButton}>
          <Ionicons name="add" size={19} color="#ffffff"/>
        </Pressable>
      </View>)}</>}
      </>}
      {error&&vendors.length>0?<Text style={s.softError}>{error}</Text>:null}
    </ScrollView>
  </View>;
}

const styles=(c:ReturnType<typeof customerPalette>)=>StyleSheet.create({
  screen:{flex:1,backgroundColor:c.canvas},
  topRow:{flexDirection:'row',alignItems:'center',gap:9,paddingHorizontal:customerSpace.lg,paddingTop:customerSpace.sm,paddingBottom:customerSpace.sm},
  backButton:{width:28,height:42,alignItems:'center',justifyContent:'center'},
  searchBox:{height:42,flex:1,minWidth:0,flexDirection:'row',alignItems:'center',gap:9,paddingHorizontal:12,borderRadius:customerRadius.pill,backgroundColor:'#f1f1f1'},
  input:{flex:1,minWidth:0,height:42,fontSize:12,color:c.ink},
  clearButton:{width:22,height:22,borderRadius:customerRadius.pill,alignItems:'center',justifyContent:'center',backgroundColor:'#d9d9d9'},
  filterScroll:{height:42,flexGrow:0,flexShrink:0},
  filters:{flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:customerSpace.lg,paddingTop:customerSpace.xs,paddingBottom:customerSpace.xs},
  filter:{minHeight:34,alignItems:'center',justifyContent:'center',paddingHorizontal:14,borderWidth:1,borderColor:c.border,borderRadius:customerRadius.pill,backgroundColor:c.surface},
  filterSelected:{borderColor:c.primary,backgroundColor:c.primary},
  filterText:{fontSize:11,fontWeight:'700',color:c.ink},
  filterTextSelected:{color:'#ffffff'},
  results:{flex:1},
  resultsHeading:{fontSize:15,lineHeight:20,fontWeight:'900',color:c.ink,paddingHorizontal:customerSpace.lg,paddingTop:customerSpace.md,paddingBottom:customerSpace.xs},
  recentSection:{paddingTop:customerSpace.xs,paddingBottom:customerSpace.xs},
  recentHeading:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:customerSpace.lg,marginBottom:customerSpace.sm},
  recentTitle:{fontSize:13,lineHeight:18,fontWeight:'800',color:c.ink},
  clearRecent:{fontSize:11,fontWeight:'700',color:c.primary},
  recentList:{flexDirection:'row',flexWrap:'wrap',paddingHorizontal:customerSpace.lg,gap:8},
  recentChip:{minHeight:32,flexDirection:'row',alignItems:'center',gap:6,paddingHorizontal:10,borderWidth:1,borderColor:c.border,borderRadius:customerRadius.pill,backgroundColor:c.surface},
  recentText:{fontSize:10,fontWeight:'600',color:c.ink},
  result:{minHeight:128,flexDirection:'row',alignItems:'center',gap:12,paddingHorizontal:customerSpace.lg,paddingVertical:9,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:c.border,backgroundColor:c.surface},
  resultMain:{flex:1,minWidth:0,flexDirection:'row',alignItems:'center',gap:13},
  image:{width:118,height:110,borderRadius:customerRadius.md,backgroundColor:c.surfaceAlt},
  imageFallback:{width:118,height:110,borderRadius:customerRadius.md,alignItems:'center',justifyContent:'center',backgroundColor:c.primarySoft},
  copy:{flex:1,minWidth:0,justifyContent:'center'},
  name:{fontSize:13,lineHeight:18,fontWeight:'800',color:c.ink},
  productVendor:{fontSize:11,lineHeight:15,color:c.muted,marginTop:3},
  productPrice:{fontSize:13,lineHeight:17,fontWeight:'900',color:c.primary},
  metaRow:{flexDirection:'row',alignItems:'center',gap:4,marginTop:4},
  meta:{flexShrink:1,fontSize:9,lineHeight:14,color:c.ink},
  demo:{fontSize:8,lineHeight:12,fontWeight:'900',letterSpacing:.6,color:c.accent,marginTop:3},
  addButton:{width:34,height:34,alignItems:'center',justifyContent:'center',borderRadius:customerRadius.pill,backgroundColor:c.primary},
  loader:{margin:28},
  state:{alignItems:'center',padding:22,marginHorizontal:customerSpace.lg,marginTop:8,borderRadius:customerRadius.lg,backgroundColor:c.surface},
  stateTitle:{fontSize:14,fontWeight:'800',color:c.ink},
  stateText:{fontSize:11,lineHeight:17,color:c.muted,textAlign:'center',marginTop:5},
  retry:{minHeight:40,justifyContent:'center',paddingHorizontal:16,borderRadius:customerRadius.sm,backgroundColor:c.primary,marginTop:12},
  retryText:{fontSize:11,fontWeight:'800',color:'white'},
  softError:{fontSize:10,lineHeight:15,color:c.danger,marginHorizontal:customerSpace.lg,marginTop:8},
  pressed:{opacity:.78},
});
