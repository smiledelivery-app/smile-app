import { AppText as Text, AppTextInput as TextInput } from '@makanza/mobile-ui';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '../components/AppIcon';
import FormField from '../components/FormField';
import PrimaryButton from '../components/PrimaryButton';
import type { AppColors } from '../theme/colors';
import { api } from '../services/api';
import { formatMoney } from '../utils/format';
import { vendorRadius, vendorSpace, vendorType } from '../theme/vendor';

type Bank={name:string;code:string};
type WalletTransaction={id:string;type:string;direction:string;status:string;amountMinor:number;balanceAfter:number;reference:string;orderId:string|null;createdAt:string};
type WalletData={vendorStatus?:string;riderStatus?:string;balanceMinor:number;currency:string;status:string;dva?:{accountNumber:string|null;accountName:string|null;bankName:string|null;status:string;error:string|null};payoutAccount?:{accountLast4:string|null;accountName:string|null;bankName:string|null;bankCode:string|null;status:string};transactions:WalletTransaction[]};
type HistoryFilter='ALL'|'PENDING'|'SUCCESS'|'FAILED';
const historyFilters:HistoryFilter[]=['ALL','PENDING','SUCCESS','FAILED'];

export default function VendorWalletScreen({token,colors:c,role='VENDOR'}:{token:string;colors:AppColors;role?:'VENDOR'|'RIDER'}){
  const insets=useSafeAreaInsets();
  const s=styles(c);const [wallet,setWallet]=useState<WalletData|null>(null);const [loading,setLoading]=useState(true);const [refreshing,setRefreshing]=useState(false);const [dvaRetryBusy,setDvaRetryBusy]=useState(false);const [error,setError]=useState('');const [historyError,setHistoryError]=useState('');const [notice,setNotice]=useState('');const [visible,setVisible]=useState(true);
  const [banks,setBanks]=useState<Bank[]>([]);const [payoutModal,setPayoutModal]=useState(false);const [bankModal,setBankModal]=useState(false);const [bankLoading,setBankLoading]=useState(false);const [bankSearch,setBankSearch]=useState('');const [bank,setBank]=useState<Bank|null>(null);const [accountNumber,setAccountNumber]=useState('');const [accountBusy,setAccountBusy]=useState(false);const [withdrawModal,setWithdrawModal]=useState(false);const [withdrawAmount,setWithdrawAmount]=useState('');const [withdrawBusy,setWithdrawBusy]=useState(false);
  const [historyFilter,setHistoryFilter]=useState<HistoryFilter>('ALL');

  const load=useCallback(async(quiet=false)=>{if(!quiet)setLoading(true);setError('');setHistoryError('');try{setWallet(await api.get<WalletData>(role==='VENDOR'?'/vendor/wallet':'/rider/wallet',token));}catch(e){setError(e instanceof Error?e.message:role==='VENDOR'?'Could not load your vendor wallet.':'Could not load your rider wallet.');}finally{if(!quiet)setLoading(false);}},[token,role]);
  useEffect(()=>{void load();},[load]);
  useEffect(()=>{const timer=setInterval(()=>void load(true),5000);return()=>clearInterval(timer);},[load]);
  const refresh=async()=>{setRefreshing(true);try{await load(true);}finally{setRefreshing(false);}};
  const retryDva=async()=>{setDvaRetryBusy(true);setError('');setNotice('');try{const result=await api.post<{status:string}>(role==='VENDOR'?'/vendor/wallet/dva/retry':'/rider/wallet/dva/retry',{},token);setWallet(current=>current?{...current,dva:{...(current.dva??{accountNumber:null,accountName:null,bankName:null,status:'PENDING',error:null}),status:result.status,error:null}}:current);setNotice(result.status==='ACTIVE'?'Your Titan account is ready.':'Titan account setup restarted. This screen will update automatically.');await load(true);}catch(e){setError(e instanceof Error?e.message:'Could not restart Titan account setup.');}finally{setDvaRetryBusy(false);}};
  useEffect(()=>{if(wallet?.payoutAccount?.bankCode&&wallet.payoutAccount?.bankName)setBank({code:wallet.payoutAccount.bankCode,name:wallet.payoutAccount.bankName});},[wallet?.payoutAccount?.bankCode,wallet?.payoutAccount?.bankName]);

  const openBanks=async()=>{setBankSearch('');setBankModal(true);if(banks.length)return;setBankLoading(true);try{setBanks(await api.get<Bank[]>(role==='VENDOR'?'/vendor/wallet/banks':'/rider/payout-banks',token));}catch(e){setError(e instanceof Error?e.message:'Could not load supported banks.');setBankModal(false);}finally{setBankLoading(false);}};
  const savePayoutAccount=async()=>{if(!bank||!/^\d{10}$/.test(accountNumber)){setError('Choose a bank and enter its 10 digit NUBAN account number.');return;}setAccountBusy(true);setError('');setNotice('');try{const saved=await api.put<{accountLast4:string;accountName:string;bankName:string;bankCode:string;status:string}>(role==='VENDOR'?'/vendor/wallet/payout-account':'/rider/wallet/payout-account',{accountNumber,bankCode:bank.code},token);setNotice('Verified account: '+saved.accountName+' - '+saved.bankName+'.');setAccountNumber('');setPayoutModal(false);setBankModal(false);await load(true);}catch(e){setError(e instanceof Error?e.message:'Could not verify this bank account.');}finally{setAccountBusy(false);}};
  const withdraw=async()=>{const amountMinor=Math.round(Number(withdrawAmount)*100);if(!Number.isSafeInteger(amountMinor)||amountMinor<10000){setError('Enter a valid withdrawal amount of at least NGN 100.');return;}if(!wallet||amountMinor>wallet.balanceMinor){setError('The withdrawal amount is greater than your available balance.');return;}setWithdrawBusy(true);setError('');setNotice('');try{const result=await api.post<{status:string;reference:string;balanceMinor:number}>(role==='VENDOR'?'/vendor/wallet/withdraw':'/rider/wallet/withdraw',{amountMinor,idempotencyKey:makeUuid()},token);setNotice(result.status==='SUCCEEDED'?'Your withdrawal was sent.':'Your withdrawal is processing. Reference '+result.reference.slice(-8)+'.');setWithdrawAmount('');setWithdrawModal(false);await load(true);}catch(e){setError(e instanceof Error?e.message:'Could not start this withdrawal.');await load(true);}finally{setWithdrawBusy(false);}};

  const accountReady=wallet?.payoutAccount?.status==='VERIFIED';const canWithdraw=role==='VENDOR'?wallet?.vendorStatus==='APPROVED':wallet?.riderStatus==='APPROVED';
  const payoutStatus=wallet?.payoutAccount?.status??'NOT_SET';
  const payoutStatusLabel=accountReady?'Verified':payoutStatus==='PENDING'?'Verification pending':payoutStatus==='FAILED'?'Verification failed':'Not set up';
  const history=useMemo(()=>{
    const rows=wallet?.transactions??[];
    if(historyFilter==='ALL')return rows;
    if(historyFilter==='SUCCESS')return rows.filter(row=>['SUCCEEDED','SUCCESS','COMPLETED'].includes(row.status.toUpperCase()));
    if(historyFilter==='PENDING')return rows.filter(row=>['PENDING','PROCESSING','REFUND_PENDING'].includes(row.status.toUpperCase()));
    return rows.filter(row=>['FAILED','REVERSED','CANCELLED','DECLINED'].includes(row.status.toUpperCase()));
  },[wallet?.transactions,historyFilter]);
  const filteredBanks=useMemo(()=>{const query=bankSearch.trim().toLocaleLowerCase();return banks.filter(item=>item.name.toLocaleLowerCase().includes(query)||item.code.toLocaleLowerCase().includes(query));},[banks,bankSearch]);
  return <View style={s.screen}><View style={s.fixedHeader}><View style={s.headingRow}><View><Text style={s.kicker}>{role==='VENDOR'?'STORE FINANCES':'RIDER FINANCES'}</Text><Text style={s.title}>Wallet</Text><Text style={s.subtitle}>Your role's earnings and payouts.</Text></View><Pressable accessibilityRole="button" accessibilityLabel="Refresh wallet" disabled={refreshing} onPress={()=>void refresh()} style={s.refresh}>{refreshing?<ActivityIndicator size="small" color={c.green}/>:<Ionicons name="refresh-outline" size={21} color={c.green}/>}</Pressable></View></View><ScrollView contentContainerStyle={s.page}>
    {error?<View accessibilityRole="alert" style={s.errorBox}><Text style={s.error}>{error}</Text></View>:null}
    {notice?<View style={s.notice}><Text style={s.noticeText}>{notice}</Text><Pressable accessibilityRole="button" accessibilityLabel="Dismiss message" onPress={()=>setNotice('')}><Ionicons name="close" size={19} color={c.green}/></Pressable></View>:null}
    {loading&&!wallet?<ActivityIndicator style={{margin:28}} color={c.green}/>:wallet&&<>
      <View style={s.balanceCard}>
        <View pointerEvents="none" style={s.balanceOrb}/>
        <View style={s.balanceTop}>
          <View style={s.walletMark}><Ionicons name="wallet-outline" size={22} color="#e5efdc"/></View>
          <View style={s.balanceHeading}><Text style={s.balanceCaption}>AVAILABLE BALANCE</Text><Text style={s.balanceCurrency}>{role==='VENDOR'?'SMILE BUSINESS · NGN':`SMILE RIDER · ${wallet.currency}`}</Text></View>
          <Pressable accessibilityRole="button" accessibilityLabel={visible?'Hide balance':'Show balance'} onPress={()=>setVisible(v=>!v)} style={s.balanceEye}><Ionicons name={visible?'eye-outline':'eye-off-outline'} size={20} color="white"/></Pressable>
        </View>
        <Text style={s.balance}>{visible?formatMoney(wallet.balanceMinor):'••••••••'}</Text>
        <Text style={s.balanceNote}>Earnings settle after completed deliveries</Text>
        <View style={s.balanceFoot}><View style={s.balanceStatus}><View style={s.balanceStatusDot}/><Text style={s.balanceStatusText}>Wallet active</Text></View><View style={s.balanceSecure}><Ionicons name="shield-checkmark-outline" size={14} color="#E3EFE6"/><Text style={s.balanceSecureText}>Secured</Text></View></View>
      </View>

      <View style={s.card}>
        <View style={s.sectionTop}><View style={s.sectionIcon}><Ionicons name="business-outline" size={20} color={c.green}/></View><View style={s.flex}><Text style={s.sectionTitle}>Add money by bank transfer</Text><Text style={s.copy}>Your personal Smile wallet account</Text></View>{wallet.dva?.status==='ACTIVE'&&wallet.dva.accountNumber?<View style={[s.statusPill,s.statusGood]}><Text style={s.statusText}>ACTIVE</Text></View>:null}</View>
        {wallet.dva?.status==='ACTIVE'&&wallet.dva.accountNumber?<View style={{marginTop:9}}><Text style={s.copyStrong}>{wallet.dva.bankName??'Titan bank account'}</Text><Text selectable style={{fontSize:20,fontWeight:'900',color:c.ink,letterSpacing:.8,marginTop:3}}>{wallet.dva.accountNumber}</Text><Text selectable style={s.copyStrong}>{wallet.dva.accountName??'Account name unavailable'}</Text><Text style={[s.copy,{marginTop:6}]}>Transfer to this account to fund your {role==='VENDOR'?'vendor':'rider'} wallet. Your balance updates after Paystack confirms the transfer.</Text></View>:<View style={{marginTop:9}}>{wallet.dva?.status==='PENDING'?<View style={{flexDirection:'row',alignItems:'center',gap:9}}><ActivityIndicator color={c.green}/><Text style={s.copy}>Setting up your Paystack Titan account…</Text></View>:<><Text style={s.copy}>{wallet.dva?.error||'Titan account setup has not completed.'}</Text><PrimaryButton title={dvaRetryBusy?'Retrying account setup…':'Retry Titan account setup'} secondary disabled={dvaRetryBusy} onPress={()=>void retryDva()} style={s.button}/></>}</View>}
      </View>

      <View style={s.quickActions}>
        <Pressable accessibilityRole="button" accessibilityLabel="Withdraw" onPress={()=>setWithdrawModal(true)} disabled={!canWithdraw||!accountReady||(wallet.balanceMinor<10000)} style={[s.quickAction,s.quickActionPrimary,(!canWithdraw||!accountReady||(wallet.balanceMinor<10000))&&s.quickActionDisabled]}>
          <View style={s.quickActionIconPrimary}><Ionicons name="add" size={20} color="white"/></View>
          <Text style={s.quickActionPrimaryText}>Withdraw</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={()=>{setError('');setBankModal(false);setPayoutModal(true);}} style={s.quickAction}>
          <View style={s.quickActionIcon}><Ionicons name="card-outline" size={20} color={c.green}/></View>
          <Text style={s.quickActionText}>{accountReady?'Bank account':'Add account'}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={()=>void load()} style={s.quickAction}>
          <View style={s.quickActionIcon}><Ionicons name="refresh-outline" size={20} color={c.green}/></View>
          <Text style={s.quickActionText}>Refresh</Text>
        </Pressable>
      </View>

      {role==='RIDER'&&<View style={s.card}>
        <View style={s.sectionTop}>
          <View style={s.sectionIcon}><Ionicons name="card-outline" size={20} color={c.green}/></View>
          <View style={s.flex}><Text style={s.sectionTitle}>Rider payout account</Text><Text style={s.copy}>Account used to receive your delivery earnings.</Text></View>
          <View style={[s.statusPill,accountReady?s.statusGood:payoutStatus==='FAILED'?s.statusFailed:s.statusWait]}><Text style={[s.statusText,payoutStatus==='FAILED'&&s.statusFailedText]}>{payoutStatusLabel}</Text></View>
        </View>
        <Text style={s.copyStrong}>{accountReady
          ? `Verified with ${wallet.payoutAccount?.bankName??'your bank'}, account ending ${wallet.payoutAccount?.accountLast4??'----'}. You can update it any time.`
          : payoutStatus==='PENDING'
            ? 'Your account is awaiting verification. Withdrawals stay unavailable until verification is complete.'
            : payoutStatus==='FAILED'
              ? 'Verification failed. Update your bank details and try again. Withdrawals stay unavailable until an account is verified.'
              : 'No verified payout account yet. Add one to receive withdrawals. You can set this up now or later.'}</Text>
        <PrimaryButton title={accountReady?'Update payout account':'Set up payout account'} secondary disabled={accountBusy||bankLoading} onPress={()=>{setError('');setBankModal(false);setPayoutModal(true);}} style={s.button}/>
      </View>}

      <View style={s.historyHeading}><View><Text style={s.sectionTitle}>Account history</Text><Text style={s.copy}>{role==='VENDOR'?'Earnings and withdrawals':'Earnings and payouts'}</Text></View><Text style={s.historyCount}>{history.length} {history.length===1?'record':'records'}</Text></View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.historyFilterScroller} contentContainerStyle={s.historyFilters}>
        {historyFilters.map(filter=>{
          const selected=historyFilter===filter;
          return <Pressable key={filter} accessibilityRole="button" accessibilityState={{selected}} onPress={()=>setHistoryFilter(filter)} style={[s.historyFilter,selected&&s.historyFilterSelected]}><Text style={[s.historyFilterText,selected&&s.historyFilterTextSelected]}>{filter==='SUCCESS'?'Success':filter.charAt(0)+filter.slice(1).toLowerCase()}</Text></Pressable>;
        })}
      </ScrollView>
      {historyError?<View accessibilityRole="alert" style={s.historyEmpty}><Text style={s.error}>{historyError}</Text></View>:history.length?history.map(row=><TransactionRow key={row.id} row={row} colors={c}/>):<View style={s.historyEmpty}><View style={[s.emptyIcon,{width:40,height:40,borderRadius:vendorRadius.sm}]}><Ionicons name="receipt-outline" size={21} color={c.green}/></View><Text style={s.emptyTitle}>No {historyFilter==='ALL'?'wallet':historyFilter.toLowerCase()} activity</Text><Text style={[s.copy,{textAlign:'center',marginTop:2}]}>Transactions matching this filter will appear here.</Text></View>}
    </>}
  </ScrollView>
  <Modal visible={payoutModal} transparent animationType="slide" onRequestClose={()=>{setPayoutModal(false);setBankModal(false);}}>
    <View style={s.modalBackdrop}><View style={[s.modal,{paddingBottom:Math.max(insets.bottom+vendorSpace.md,vendorSpace.xl)}]}>
      <View style={s.modalHead}>
        <View><Text style={s.modalTitle}>{bankModal?'Choose a bank':accountReady?(role==='RIDER'?'Update payout account':'Update withdrawal account'):(role==='RIDER'?'Set up payout account':'Set up withdrawal account')}</Text><Text style={s.copy}>{bankModal?'Nigerian banks supported by Paystack':role==='RIDER'?'Verify a Nigerian bank account for rider payouts.':'Verify a Nigerian bank account for payouts.'}</Text></View>
        <Pressable accessibilityRole="button" accessibilityLabel={bankModal?'Back to payout account':'Close payout account setup'} onPress={()=>{if(bankModal){setBankModal(false);setBankSearch('');}else setPayoutModal(false);}}><Ionicons name={bankModal?'chevron-back':'close'} size={24} color={c.ink}/></Pressable>
      </View>
      {bankModal?bankLoading?<ActivityIndicator style={{margin:28}} color={c.green}/>:banks.length?<View style={s.bankSearchPanel}>
        <View style={s.bankSearch}><Ionicons name="search-outline" size={19} color={c.muted}/><TextInput accessibilityLabel="Search banks" value={bankSearch} onChangeText={setBankSearch} placeholder="Search bank name" placeholderTextColor={c.muted} returnKeyType="search" autoCorrect={false} style={s.bankSearchInput}/>{bankSearch.length>0&&<Pressable accessibilityRole="button" accessibilityLabel="Clear bank search" onPress={()=>setBankSearch('')}><Ionicons name="close-circle" size={18} color={c.muted}/></Pressable>}</View>
        {filteredBanks.length?<ScrollView keyboardShouldPersistTaps="handled" style={{maxHeight:340}}>{filteredBanks.map(item=><Pressable key={item.code} accessibilityRole="button" onPress={()=>{setBank(item);setBankModal(false);setBankSearch('');}} style={s.bankOption}><Text style={s.bankName}>{item.name}</Text>{bank?.code===item.code&&<Ionicons name="checkmark-circle" size={20} color={c.green}/>}</Pressable>)}</ScrollView>:<View style={s.noBankResults}><Text style={s.emptyTitle}>No matching banks</Text><Text style={s.copy}>Try another bank name.</Text></View>}
      </View>:<View style={s.empty}><View style={[s.emptyIcon,{width:56,height:56,borderRadius:0}]}><Ionicons name="business-outline" size={27} color={c.green}/></View><Text style={s.emptyTitle}>No banks to show</Text><Text style={[s.copy,{textAlign:'center'}]}>Refresh and try loading the supported banks again.</Text></View>:<ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{paddingBottom:8}}><Pressable accessibilityRole="button" onPress={()=>void openBanks()} style={s.selectBank}><Text style={bank?s.selectBankValue:s.selectBankPlaceholder}>{bank?.name??wallet?.payoutAccount?.bankName??'Choose your bank'}</Text><Ionicons name="chevron-down" size={19} color={c.green}/></Pressable><FormField label="10 digit account number" value={accountNumber} onChangeText={value=>setAccountNumber(value.replace(/\D/g,'').slice(0,10))} placeholder={accountReady?'Enter the new account number':'Enter NUBAN'} keyboardType="number-pad" maxLength={10} dark={c.isDark}/>{error?<Text style={s.error}>{error}</Text>:null}<PrimaryButton title={accountBusy?'Verifying account...':accountReady?'Verify & update bank':'Verify & save bank'} onPress={()=>void savePayoutAccount()} disabled={accountBusy||bankLoading} style={s.button}/></ScrollView>}
    </View></View>
  </Modal>
  <Modal visible={withdrawModal} transparent animationType="slide" onRequestClose={()=>setWithdrawModal(false)}><View style={s.modalBackdrop}><View style={[s.modal,{paddingBottom:Math.max(insets.bottom+vendorSpace.md,vendorSpace.xl)}]}><View style={s.modalHead}><View><Text style={s.modalTitle}>Withdraw funds</Text><Text style={s.copy}>Available balance: {formatMoney(wallet?.balanceMinor??0)}</Text></View><Pressable accessibilityRole="button" accessibilityLabel="Close withdrawal" onPress={()=>setWithdrawModal(false)}><Ionicons name="close" size={24} color={c.ink}/></Pressable></View><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{paddingBottom:8}}>{wallet?.payoutAccount?.status==='VERIFIED'&&<Text style={s.copyStrong}>{wallet.payoutAccount?.bankName} - account ending {wallet.payoutAccount?.accountLast4}</Text>}<FormField label="Amount" value={withdrawAmount} onChangeText={setWithdrawAmount} placeholder="e.g. 5000" keyboardType="decimal-pad" dark={c.isDark}/>{!canWithdraw?<Text style={s.hint}>{role==='VENDOR'?'Withdrawals unlock after your store is approved.':'Withdrawals unlock after your rider account is approved.'}</Text>:!accountReady&&<Text style={s.hint}>Set up and verify your withdrawal account first.</Text>}{error?<Text style={s.error}>{error}</Text>:null}<PrimaryButton title={withdrawBusy?'Requesting payout...':'Withdraw to bank'} onPress={()=>void withdraw()} disabled={!canWithdraw||!accountReady||withdrawBusy||(wallet?.balanceMinor??0)<10000} style={s.button}/></ScrollView></View></View></Modal>
  </View>;
}

function TransactionRow({row,colors:c}:{row:WalletTransaction;colors:AppColors}){
  const s=styles(c);
  const earning=row.direction==='CREDIT';
  const status=row.status.toUpperCase();
  const statusColor=['SUCCEEDED','SUCCESS','COMPLETED'].includes(status)?c.green:['PENDING','PROCESSING'].includes(status)?'#9a6a18':c.isDark?'#f0877a':'#a34232';
  const statusBackground=['SUCCEEDED','SUCCESS','COMPLETED'].includes(status)?c.mint:['PENDING','PROCESSING'].includes(status)?c.cream:c.isDark?'#392a20':'#fdf0ed';
  const title=row.type==='ORDER_EARNING'?'Order earning':row.type==='DELIVERY_EARNING'?'Delivery earning':row.type==='WITHDRAWAL'?'Bank withdrawal':row.type==='WITHDRAWAL_REVERSAL'?'Withdrawal returned':row.type.replaceAll('_',' ').toLowerCase();
  return <View style={s.transaction}>
    <View style={[s.txIcon,earning?s.txIn:s.txOut]}><Ionicons name={earning?'arrow-down-left':'arrow-up-right'} size={19} color={earning?c.green:c.isDark?'#f0877a':'#a34232'}/></View>
    <View style={s.txCopy}>
      <Text style={s.txTitle}>{title}</Text>
      <Text style={s.copy}>{row.orderId?`Order ${row.orderId.slice(-8)}`:new Date(row.createdAt).toLocaleDateString('en-NG',{day:'numeric',month:'short',year:'numeric'})}</Text>
      <View style={[s.txStatusBadge,{backgroundColor:statusBackground}]}><View style={[s.txStatusDot,{backgroundColor:statusColor}]}/><Text style={[s.txStatus,{color:statusColor}]}>{status.replaceAll('_',' ').toLowerCase()}</Text></View>
    </View>
    <Text style={[s.txAmount,!earning&&s.txDebit]}>{earning?'+':'−'}{formatMoney(row.amountMinor)}</Text>
  </View>;
}

function makeUuid(){return'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,letter=>{const value=Math.floor(Math.random()*16);return(letter==='x'?value:(value&3)|8).toString(16);});}

const styles=(c:AppColors)=>StyleSheet.create({
  screen:{flex:1,backgroundColor:c.paper},
  fixedHeader:{paddingHorizontal:vendorSpace.lg,paddingTop:vendorSpace.md,backgroundColor:c.paper},
  page:{paddingHorizontal:vendorSpace.lg,paddingTop:vendorSpace.sm,paddingBottom:vendorSpace.xxl},
  headingRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:vendorSpace.md},
  kicker:{fontSize:vendorType.label,fontWeight:'900',letterSpacing:1.1,color:c.green},
  title:{fontSize:vendorType.display,fontWeight:'900',letterSpacing:-.6,color:c.ink,marginTop:4},
  subtitle:{fontSize:12,color:c.muted,marginTop:3},
  refresh:{width:42,height:42,borderRadius:vendorRadius.md,backgroundColor:c.cream,alignItems:'center',justifyContent:'center'},
  balanceCard:{position:'relative',overflow:'hidden',padding:vendorSpace.md,borderRadius:vendorRadius.sm,backgroundColor:c.green,marginBottom:vendorSpace.sm},
  balanceOrb:{display:'none'},
  balanceTop:{flexDirection:'row',alignItems:'center',gap:9},
  walletMark:{width:34,height:34,borderRadius:vendorRadius.sm,alignItems:'center',justifyContent:'center',backgroundColor:'rgba(255,255,255,.14)'},
  balanceHeading:{flex:1},
  balanceCaption:{fontSize:9,fontWeight:'900',letterSpacing:1,color:'#e5efdc'},
  balanceCurrency:{fontSize:8,fontWeight:'800',letterSpacing:.5,color:'#cddbd1',marginTop:3},
  balanceEye:{width:34,height:34,alignItems:'center',justifyContent:'center',borderRadius:vendorRadius.pill,backgroundColor:'rgba(255,255,255,.12)'},
  balance:{fontSize:30,fontWeight:'900',letterSpacing:-.5,color:'white',marginTop:vendorSpace.sm},
  balanceNote:{fontSize:10,color:'#E3EFE6',marginTop:3},
  balanceFoot:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,paddingTop:vendorSpace.xs,marginTop:vendorSpace.sm,borderTopWidth:1,borderTopColor:'rgba(255,255,255,.16)'},
  balanceStatus:{flexDirection:'row',alignItems:'center',gap:6},
  balanceStatusDot:{width:6,height:6,borderRadius:3,backgroundColor:'#E3EFE6'},
  balanceStatusText:{fontSize:9,fontWeight:'900',color:'#edf4e9'},
  balanceSecure:{flexDirection:'row',alignItems:'center',gap:4},
  balanceSecureText:{fontSize:9,fontWeight:'800',color:'#E3EFE6'},
  quickActions:{flexDirection:'row',gap:8,marginTop:8,marginBottom:4},
  quickAction:{flex:1,minHeight:62,alignItems:'center',justifyContent:'center',gap:4,borderWidth:1,borderColor:c.line,borderRadius:vendorRadius.sm,backgroundColor:c.card},
  quickActionPrimary:{borderColor:c.green,backgroundColor:c.green},
  quickActionDisabled:{opacity:.5},
  quickActionIconPrimary:{width:28,height:28,alignItems:'center',justifyContent:'center',borderRadius:vendorRadius.pill,backgroundColor:'rgba(255,255,255,.14)',borderWidth:1,borderColor:'rgba(255,255,255,.12)'},
  quickActionIcon:{width:28,height:28,alignItems:'center',justifyContent:'center',borderRadius:vendorRadius.pill,backgroundColor:c.mint},
  quickActionPrimaryText:{fontSize:10,fontWeight:'900',color:'white'},
  quickActionText:{fontSize:10,fontWeight:'900',color:c.ink},
  card:{padding:vendorSpace.sm,borderWidth:1,borderColor:c.line,borderRadius:vendorRadius.sm,backgroundColor:c.card,marginTop:vendorSpace.sm},
  sectionTop:{flexDirection:'row',alignItems:'center',gap:10},
  sectionIcon:{width:34,height:34,borderRadius:vendorRadius.sm,alignItems:'center',justifyContent:'center',backgroundColor:c.cream},
  cardAction:{width:42,height:42,borderRadius:vendorRadius.md,alignItems:'center',justifyContent:'center',backgroundColor:c.cream,borderWidth:1,borderColor:c.line},
  flex:{flex:1},
  sectionTitle:{fontSize:14,fontWeight:'900',color:c.ink},
  copy:{fontSize:11,lineHeight:17,color:c.muted,marginTop:3},
  copyStrong:{fontSize:12,lineHeight:18,color:c.ink,marginTop:13},
  statusPill:{paddingHorizontal:9,paddingVertical:6,borderRadius:vendorRadius.pill},
  statusGood:{backgroundColor:c.mint},
  statusWait:{backgroundColor:c.cream},
  statusFailed:{backgroundColor:c.isDark?'#392a20':'#fdf0ed'},
  statusFailedText:{color:c.isDark?'#f0877a':'#a34232'},
  statusText:{fontSize:9,fontWeight:'900',color:c.green},
  accountNumber:{marginTop:vendorSpace.md,padding:vendorSpace.md,borderRadius:vendorRadius.md,backgroundColor:c.cream},
  accountLabel:{fontSize:9,fontWeight:'900',letterSpacing:1,color:c.muted},
  number:{fontSize:22,fontWeight:'900',letterSpacing:1.3,color:c.ink,marginTop:5},
  button:{minHeight:48,marginTop:vendorSpace.md,borderRadius:vendorRadius.sm},
  verifiedName:{fontSize:12,fontWeight:'800',color:c.ink,marginTop:vendorSpace.sm},
  selectBank:{minHeight:50,paddingHorizontal:13,borderWidth:1,borderColor:c.isDark?c.line:'#cbd8cf',borderRadius:vendorRadius.sm,backgroundColor:c.card,flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginTop:14},
  selectBankValue:{fontSize:13,fontWeight:'700',color:c.ink},
  selectBankPlaceholder:{fontSize:13,color:c.muted},
  hint:{fontSize:10,lineHeight:16,color:c.muted,marginTop:8},
  historyHeading:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginTop:vendorSpace.xl,marginBottom:5},
  historyCount:{fontSize:10,fontWeight:'800',color:c.muted},
  historyFilterScroller:{flexGrow:0,marginTop:8,marginBottom:2},
  historyFilters:{flexDirection:'row',gap:7,paddingRight:8},
  historyFilter:{minHeight:36,justifyContent:'center',paddingHorizontal:14,borderWidth:1,borderColor:c.line,borderRadius:vendorRadius.pill,backgroundColor:c.card},
  historyFilterSelected:{borderColor:c.green,backgroundColor:c.green},
  historyFilterText:{fontSize:10,fontWeight:'800',color:c.muted},
  historyFilterTextSelected:{color:'white'},
  empty:{alignItems:'center',padding:vendorSpace.xl,borderWidth:1,borderColor:c.line,borderRadius:vendorRadius.lg,backgroundColor:c.card,marginTop:vendorSpace.sm},
  emptyIcon:{width:48,height:48,borderRadius:vendorRadius.md,backgroundColor:c.cream,alignItems:'center',justifyContent:'center'},
  emptyTitle:{fontSize:14,fontWeight:'900',color:c.ink,marginTop:10},
  transaction:{flexDirection:'row',alignItems:'center',gap:9,paddingHorizontal:2,paddingVertical:9,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:c.line,backgroundColor:'transparent'},
  txIcon:{width:32,height:32,borderRadius:vendorRadius.sm,alignItems:'center',justifyContent:'center'},
  txIn:{backgroundColor:c.mint},
  txOut:{backgroundColor:c.isDark?'#392a20':'#fdf0ed'},
  txCopy:{flex:1,minWidth:0},
  txTitle:{fontSize:12,fontWeight:'900',color:c.ink},
  txStatusBadge:{alignSelf:'flex-start',flexDirection:'row',alignItems:'center',gap:4,paddingHorizontal:6,paddingVertical:3,marginTop:3,borderRadius:vendorRadius.pill},
  txStatusDot:{width:5,height:5,borderRadius:3},
  txStatus:{fontSize:9,fontWeight:'800'},
  txAmount:{fontSize:12,fontWeight:'900',color:c.green},
  txDebit:{color:c.ink},
  historyEmpty:{alignItems:'center',paddingVertical:vendorSpace.lg,paddingHorizontal:vendorSpace.md,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:c.line},
  notice:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,padding:12,borderWidth:1,borderColor:c.line,borderRadius:vendorRadius.md,backgroundColor:c.mint,marginBottom:10},
  noticeText:{flex:1,fontSize:11,lineHeight:16,color:c.green},
  errorBox:{padding:11,borderWidth:1,borderColor:c.isDark?'#58332d':'#f1d8d2',borderRadius:vendorRadius.md,backgroundColor:c.isDark?'#392a20':'#fdf0ed',marginBottom:10},
  error:{fontSize:11,lineHeight:16,color:c.isDark?'#f0877a':'#a44232'},
  modalBackdrop:{flex:1,justifyContent:'flex-end',backgroundColor:'rgba(0,0,0,.42)'},
  modal:{maxHeight:'82%',padding:vendorSpace.lg,paddingBottom:vendorSpace.xl,backgroundColor:c.paper,borderTopLeftRadius:vendorRadius.lg,borderTopRightRadius:vendorRadius.lg},
  modalHead:{flexDirection:'row',alignItems:'flex-start',justifyContent:'space-between',gap:12,marginBottom:12},
  modalTitle:{fontSize:18,fontWeight:'900',color:c.ink},
  bankSearchPanel:{flexShrink:1},
  bankSearch:{minHeight:48,flexDirection:'row',alignItems:'center',gap:9,paddingHorizontal:13,marginBottom:8,borderWidth:1,borderColor:c.isDark?c.line:'#cbd8cf',borderRadius:vendorRadius.sm,backgroundColor:c.card},
  bankSearchInput:{flex:1,minWidth:0,paddingVertical:10,fontSize:13,color:c.ink},
  noBankResults:{alignItems:'center',padding:vendorSpace.lg},
  bankOption:{minHeight:50,flexDirection:'row',alignItems:'center',justifyContent:'space-between',borderBottomWidth:1,borderBottomColor:c.line,paddingVertical:9},
  bankName:{fontSize:12,fontWeight:'700',color:c.ink},
  payoutStatus:{alignSelf:'flex-start',marginTop:10},
});
