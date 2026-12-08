import { createHmac, timingSafeEqual } from 'node:crypto';

const baseUrl='https://api.paystack.co';

export class PaystackError extends Error {
  readonly status?:number;
  constructor(message:string,status?:number){super(message);this.name='PaystackError';this.status=status;}
}
export class PaystackAccountResolutionError extends PaystackError {}
export type PaystackInitialization={authorizationUrl:string;accessCode:string;reference:string};
export type PaystackVerification={reference:string;amountMinor:number;currency:string;status:string;metadata:Record<string,unknown>;channel:string|null;customerCode:string|null;receiverAccountNumber:string|null};
export type PaystackBank={name:string;code:string};
export type PaystackTransfer={reference:string;transferCode:string|null;status:string};
export type PaystackRefund={id:string|null;status:string;amountMinor:number|null;transactionReference:string|null};
export type PaystackListedTransaction={id:string|number;reference:string;status:string;amount:number;currency:string;channel:string|null;paidAt:string|null;createdAt:string|null;customerCode:string|null};

function readString(value:unknown) { return typeof value==='string'?value:null; }
function readRecord(value:unknown):Record<string,unknown> { return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{}; }

export function verifyPaystackSignature(raw:Buffer,signature:string|undefined,secret:string) {
  if(!signature||!secret) return false;
  const expected=createHmac('sha512',secret).update(raw).digest('hex');
  const received=Buffer.from(signature,'hex'); const expectedBuffer=Buffer.from(expected,'hex');
  return received.length===expectedBuffer.length&&timingSafeEqual(received,expectedBuffer);
}

async function request<T>(path:string,secret:string,init:RequestInit={},fetcher:typeof fetch=fetch):Promise<T> {
  if(!secret) throw new PaystackError('Paystack is not configured.');
  const response=await fetcher(`${baseUrl}${path}`,{...init,headers:{authorization:`Bearer ${secret}`,accept:'application/json','content-type':'application/json',...init.headers}});
  const body=readRecord(await response.json().catch(()=>null));
  if(!response.ok||body.status!==true) throw new PaystackError(readString(body.message)??'Paystack request failed.',response.status);
  return body.data as T;
}

export async function initializePaystackTransaction(input:{email:string;amountMinor:number;reference:string;metadata:Record<string,unknown>},secret:string,fetcher?:typeof fetch):Promise<PaystackInitialization> {
  const data=readRecord(await request<unknown>('/transaction/initialize',secret,{method:'POST',body:JSON.stringify({email:input.email,amount:input.amountMinor,reference:input.reference,metadata:input.metadata,currency:'NGN'})},fetcher));
  const authorizationUrl=readString(data.authorization_url),accessCode=readString(data.access_code),reference=readString(data.reference);
  if(!authorizationUrl||!accessCode||!reference) throw new PaystackError('Paystack returned an incomplete transaction authorization.');
  return {authorizationUrl,accessCode,reference};
}

export async function verifyPaystackTransaction(reference:string,secret:string,fetcher?:typeof fetch):Promise<PaystackVerification> {
  const data=readRecord(await request<unknown>(`/transaction/verify/${encodeURIComponent(reference)}`,secret,{},fetcher));
  const amount=data.amount; const amountMinor=typeof amount==='number'?amount:Number(amount);
  if(!Number.isSafeInteger(amountMinor)||amountMinor<1) throw new PaystackError('Paystack returned an invalid amount.');
  const customer=readRecord(data.customer),authorization=readRecord(data.authorization);
  return {reference:readString(data.reference)??reference,amountMinor,currency:readString(data.currency)??'',status:readString(data.status)??'',metadata:readRecord(data.metadata),channel:readString(data.channel)??readString(authorization.channel),customerCode:readString(customer.customer_code),receiverAccountNumber:readString(authorization.receiver_bank_account_number)??readString(data.receiver_bank_account_number)};
}

/** Lists successful transfers credited to one assigned Titan virtual account. */
export async function listTitanAccountTransactions(accountNumber:string,secret:string,fetcher?:typeof fetch):Promise<PaystackListedTransaction[]> {
  const rows:PaystackListedTransaction[]=[];
  for(let page=1;page<=20;page++){
    const query=new URLSearchParams({virtual_account_number:accountNumber,status:'success',per_page:'100',page:String(page)});
    const response=await request<unknown>(`/transaction?${query.toString()}`,secret,{},fetcher);
    const data=Array.isArray(response)?response:[];
    for(const value of data){
      const row=readRecord(value),customer=readRecord(row.customer);
      if(typeof row.reference!=='string'||typeof row.amount!=='number'||!Number.isSafeInteger(row.amount)||row.amount<1)continue;
      rows.push({id:typeof row.id==='string'||typeof row.id==='number'?row.id:row.reference,reference:row.reference,status:typeof row.status==='string'?row.status:'',amount:row.amount,currency:typeof row.currency==='string'?row.currency:'NGN',channel:typeof row.channel==='string'?row.channel:null,paidAt:typeof row.paid_at==='string'?row.paid_at:null,createdAt:typeof row.created_at==='string'?row.created_at:null,customerCode:typeof customer.customer_code==='string'?customer.customer_code:null});
    }
    if(!data.length||data.length<100)break;
  }
  return rows;
}

/** Ask Paystack to check for a transfer that has not appeared in transactions yet. */
export async function requeryTitanAccount(accountNumber:string,providerSlug:string,secret:string,fetcher?:typeof fetch):Promise<void> {
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Lagos',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const date=`${parts.find(part=>part.type==='year')?.value}-${parts.find(part=>part.type==='month')?.value}-${parts.find(part=>part.type==='day')?.value}`;
  const query=new URLSearchParams({account_number:accountNumber,provider_slug:providerSlug,date});
  await request<unknown>(`/dedicated_account/requery?${query.toString()}`,secret,{},fetcher);
}

export async function createPaystackCustomer(input:{email:string;firstName:string;lastName:string;phone?:string|null},secret:string,fetcher?:typeof fetch) {
  const data=readRecord(await request<unknown>('/customer',secret,{method:'POST',body:JSON.stringify({email:input.email,first_name:input.firstName,last_name:input.lastName,phone:input.phone??undefined})},fetcher));
  const code=readString(data.customer_code); if(!code) throw new PaystackError('Paystack did not return a customer code.'); return code;
}

export async function assignTitanDva(input:{customerCode:string},secret:string,fetcher?:typeof fetch) {
  // Paystack's sandbox uses its test bank provider slug. The Titan provider is
  // only valid when assigning real accounts with a live key.
  const preferredBank=secret.startsWith('sk_test_')?'test-bank':'titan-paystack';
  const data=readRecord(await request<unknown>('/dedicated_account',secret,{method:'POST',body:JSON.stringify({customer:input.customerCode,preferred_bank:preferredBank})},fetcher));
  const bank=readRecord(data.bank);
  const id=typeof data.id==='string'||typeof data.id==='number'?String(data.id):null;
  const accountNumber=readString(data.account_number);
  if(!id||!accountNumber)throw new PaystackError('Paystack did not return the dedicated account details.');
  return {id,accountNumber,accountName:readString(data.account_name),bankName:readString(bank.name),bankSlug:readString(bank.slug)};
}

export async function listPaystackBanks(secret:string,fetcher?:typeof fetch):Promise<PaystackBank[]> {
  const rows=await request<unknown>('/bank?currency=NGN&perPage=100',secret,{},fetcher);
  if(!Array.isArray(rows))throw new PaystackError('Paystack returned an invalid bank list.');
  return rows.map(value=>readRecord(value)).filter(row=>row.active!==false).map(row=>({name:readString(row.name)??'',code:readString(row.code)??''})).filter(bank=>bank.name&&bank.code);
}

export async function resolvePaystackBankAccount(accountNumber:string,bankCode:string,secret:string,fetcher?:typeof fetch) {
  const query=new URLSearchParams({account_number:accountNumber,bank_code:bankCode});
  let result:unknown;
  try{result=await request<unknown>(`/bank/resolve?${query.toString()}`,secret,{},fetcher);}
  catch(error){if(error instanceof PaystackError&&(error.status===400||error.status===422))throw new PaystackAccountResolutionError('Paystack could not match this account number to the selected bank.');throw error;}
  const data=readRecord(result);
  const resolvedNumber=readString(data.account_number),accountName=readString(data.account_name);
  if(resolvedNumber!==accountNumber||!accountName)throw new PaystackAccountResolutionError('Paystack could not match this account number to the selected bank.');
  return {accountNumber:resolvedNumber,accountName};
}

export async function createPaystackTransferRecipient(input:{name:string;accountNumber:string;bankCode:string},secret:string,fetcher?:typeof fetch) {
  const data=readRecord(await request<unknown>('/transferrecipient',secret,{method:'POST',body:JSON.stringify({type:'nuban',name:input.name,account_number:input.accountNumber,bank_code:input.bankCode,currency:'NGN'})},fetcher));
  const code=readString(data.recipient_code);
  if(!code)throw new PaystackError('Paystack did not return a transfer recipient code.');
  return {recipientCode:code};
}

export async function initiatePaystackTransfer(input:{amountMinor:number;recipientCode:string;reference:string;reason:string},secret:string,fetcher?:typeof fetch):Promise<PaystackTransfer> {
  const data=readRecord(await request<unknown>('/transfer',secret,{method:'POST',body:JSON.stringify({source:'balance',amount:input.amountMinor,recipient:input.recipientCode,reference:input.reference,reason:input.reason,currency:'NGN'})},fetcher));
  return {reference:readString(data.reference)??input.reference,transferCode:readString(data.transfer_code),status:readString(data.status)??'pending'};
}

/** Initiates a Paystack refund for a settled transaction reference. */
export async function createPaystackRefund(
  input: { transactionReference: string; amountMinor?: number; merchantNote?: string },
  secret: string,
  fetcher?: typeof fetch,
): Promise<PaystackRefund> {
  const payload: Record<string, unknown> = { transaction: input.transactionReference };
  if (input.amountMinor !== undefined) {
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor < 1) {
      throw new PaystackError('Refund amount must be a positive integer in minor units.');
    }
    payload.amount = input.amountMinor;
  }
  if (input.merchantNote) payload.merchant_note = input.merchantNote;
  const data = readRecord(await request<unknown>('/refund', secret, { method: 'POST', body: JSON.stringify(payload) }, fetcher));
  const transaction = readRecord(data.transaction);
  const id = typeof data.id === 'string' || typeof data.id === 'number' ? String(data.id) : null;
  const rawAmount = data.amount;
  const amountMinor = typeof rawAmount === 'number' && Number.isSafeInteger(rawAmount) ? rawAmount : null;
  return {
    id,
    status: (readString(data.status) ?? 'pending').toLowerCase(),
    amountMinor,
    transactionReference: readString(transaction.reference) ?? readString(data.transaction_reference) ?? input.transactionReference,
  };
}
