import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

export type PhoneVerificationChannel = 'sms' | 'whatsapp';
export const PHONE_VERIFICATION_EXPIRY_MINUTES = 15;

type ProviderResponse = { pinId?: string; verified?: boolean; status?: string; message?: string };
type WhatsAppProviderResponse = {
  messages?: Array<{ messageId?: string; status?: { groupName?: string; name?: string } }>;
  requestError?: { serviceException?: { messageId?: string } };
};

export type PhoneVerificationProviderResponse = {
  httpStatus: number;
  messageId?: string;
  statusGroup?: string;
  statusName?: string;
  errorCode?: string;
};

export type PhoneVerificationResult = {
  pinId: string;
  providerResponse?: PhoneVerificationProviderResponse;
};

function resendSettings() {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.OTP_EMAIL_FROM?.trim();
  const missing = [!apiKey && 'RESEND_API_KEY', !from && 'OTP_EMAIL_FROM'].filter(Boolean);
  if (missing.length) throw new PhoneVerificationError(`Email verification is missing server configuration: ${missing.join(', ')}.`, 503);
  return { apiKey: apiKey!, from: from! };
}

async function sendOtpEmail(email: string, code: string, fetcher: typeof fetch): Promise<void> {
  const config = resendSettings();
  let response: Response;
  try {
    response = await fetcher('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: config.from, to: [email], subject: 'Your Smile verification code', text: `Your Smile verification code is ${code}. It expires in ${PHONE_VERIFICATION_EXPIRY_MINUTES} minutes.` }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new PhoneVerificationError('Could not reach the email delivery service.');
  }
  if (!response.ok) throw new PhoneVerificationError(`Resend rejected the verification email (HTTP ${response.status}).`);
}

export class PhoneVerificationError extends Error {
  readonly status: number;
  readonly providerResponse?: PhoneVerificationProviderResponse;
  constructor(message: string, status = 502, providerResponse?: PhoneVerificationProviderResponse) {
    super(message);
    this.status = status;
    this.providerResponse = providerResponse;
    this.name = 'PhoneVerificationError';
  }
}

function infobipBaseUrl(): string {
  const value = process.env.INFOBIP_BASE_URL?.trim();
  if (!value) throw new PhoneVerificationError('Phone verification is missing server configuration: INFOBIP_BASE_URL.', 503);
  let url: URL;
  try { url = new URL(value); }
  catch { throw new PhoneVerificationError('INFOBIP_BASE_URL must be the HTTPS API base URL from Infobip.', 503); }
  if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash) {
    throw new PhoneVerificationError('INFOBIP_BASE_URL must be the HTTPS API hostname from Infobip, without a path.', 503);
  }
  return url.origin;
}

function infobipSettings() {
  const baseUrl = infobipBaseUrl();
  const apiKey = process.env.INFOBIP_API_KEY?.trim();
  const applicationId = process.env.INFOBIP_2FA_APPLICATION_ID?.trim();
  const messageId = process.env.INFOBIP_2FA_MESSAGE_ID?.trim();
  const sender = process.env.INFOBIP_2FA_SENDER?.trim();
  const missing = [!apiKey && 'INFOBIP_API_KEY', !applicationId && 'INFOBIP_2FA_APPLICATION_ID', !messageId && 'INFOBIP_2FA_MESSAGE_ID', !sender && 'INFOBIP_2FA_SENDER'].filter(Boolean);
  if (missing.length) throw new PhoneVerificationError(`Phone verification is missing server configuration: ${missing.join(', ')}.`, 503);
  return { baseUrl, apiKey: apiKey!, applicationId: applicationId!, messageId: messageId!, sender: sender! };
}

function sendarSettings() {
  const apiUrl = process.env.SENDAR_API_URL?.trim() || 'https://sms-submit.sendar.io';
  let url: URL;
  try { url = new URL(apiUrl); } catch { throw new PhoneVerificationError('SENDAR_API_URL must be a valid HTTPS URL.', 503); }
  if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash) throw new PhoneVerificationError('SENDAR_API_URL must be an HTTPS origin without a path.', 503);
  const apiKey = process.env.SENDAR_API_KEY?.trim();
  const senderId = process.env.SENDAR_SENDER_ID?.trim();
  const walletType = process.env.SENDAR_WALLET_TYPE?.trim() || 'transactional';
  const missing = [!apiKey && 'SENDAR_API_KEY', !senderId && 'SENDAR_SENDER_ID'].filter(Boolean);
  if (missing.length) throw new PhoneVerificationError(`Sendar SMS is missing server configuration: ${missing.join(', ')}.`, 503);
  return { apiUrl: url.origin, apiKey: apiKey!, senderId: senderId!, walletType };
}

/** Sends a delivery handoff code by plain SMS; the code is valid until the rider verifies it. */
export async function sendPersistentDeliveryCode(phone:string,fetcher:typeof fetch=fetch):Promise<{code:string}> {
  const configured=configuredTestCode();
  const code=configured??randomInt(0,10_000).toString().padStart(4,'0');
  if(configured)return {code};
  const provider=process.env.SMS_PROVIDER?.trim().toLowerCase()||'infobip';
  const bodyText=`Smile pickup delivery code: ${code}. Give this code to your rider to confirm delivery.`;
  try{
    if(provider==='sendar'){
      const config=sendarSettings();
      const response=await fetcher(`${config.apiUrl}/api/sms/send`,{method:'POST',headers:{'API-KEY':config.apiKey,'content-type':'application/json',accept:'application/json'},body:JSON.stringify({contact:[{number:phone.replace(/^\+/,''),body:bodyText,sms_type:'plain'}],wallet_type:config.walletType,sender_id:config.senderId}),signal:AbortSignal.timeout(10_000)});
      const result=await response.json().catch(()=>null) as SendarResponse|null;
      if(!response.ok||result?.status!==true)throw new PhoneVerificationError(`Sendar rejected the delivery code SMS (HTTP ${response.status}).`,502);
      return {code};
    }
    if(provider!=='infobip')throw new PhoneVerificationError('SMS_PROVIDER must be either sendar or infobip.',503);
    const config=infobipSettings();
    const response=await fetcher(`${config.baseUrl}/sms/2/text/advanced`,{method:'POST',headers:{authorization:`App ${config.apiKey}`,'content-type':'application/json',accept:'application/json'},body:JSON.stringify({messages:[{from:config.sender,to:phone.replace(/^\+/,''),content:{text:bodyText}}]}),signal:AbortSignal.timeout(10_000)});
    const result=await response.json().catch(()=>null) as {messages?:Array<{messageId?:string}>}|null;
    if(!response.ok||!result?.messages?.[0]?.messageId)throw new PhoneVerificationError(`Infobip rejected the delivery code SMS (HTTP ${response.status}).`,502);
    return {code};
  }catch(error){if(error instanceof PhoneVerificationError)throw error;throw new PhoneVerificationError('Could not send the delivery code SMS.');}
}

type SendarResponse = { status?: boolean; data?: Array<{ message_id?: string; status?: string }> };

async function sendSendarSmsVerification(phone: string, fetcher: typeof fetch, email?: string): Promise<PhoneVerificationResult> {
  const config = sendarSettings();
  const code = randomInt(0, 10_000).toString().padStart(4, '0');
  let response: Response;
  try {
    response = await fetcher(`${config.apiUrl}/api/sms/send`, {
      method: 'POST',
      headers: { 'API-KEY': config.apiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        contact: [{ number: phone.replace(/^\+/, ''), body: `Your Smile verification code is ${code}. It expires in ${PHONE_VERIFICATION_EXPIRY_MINUTES} minutes.`, sms_type: 'plain' }],
        wallet_type: config.walletType,
        sender_id: config.senderId,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    throw new PhoneVerificationError(timedOut ? 'Sendar SMS request timed out.' : 'Could not reach the Sendar SMS API.');
  }
  const body = await response.json().catch(() => null) as SendarResponse | null;
  if (!response.ok || body?.status !== true) {
    console.error(JSON.stringify({ event: 'sendar_sms_send_rejected', status: response.status }));
    throw new PhoneVerificationError(`Sendar rejected the verification SMS (HTTP ${response.status}).`, 502, { httpStatus: response.status });
  }
  if (email) await sendOtpEmail(email, code, fetcher);
  const messageId = body.data?.[0]?.message_id;
  console.info(JSON.stringify({ event: 'sendar_sms_message_accepted', providerMessageId: messageId ?? null }));
  const digest = createHmac('sha256', config.apiKey).update(`${phone}:${code}`).digest('hex');
  return { pinId: `sendar:${digest}`, providerResponse: { httpStatus: response.status, ...(messageId ? { messageId } : {}) } };
}

function whatsappSettings() {
  const baseUrl = infobipBaseUrl();
  const apiKey = process.env.INFOBIP_API_KEY?.trim();
  const sender = process.env.INFOBIP_WHATSAPP_SENDER?.trim();
  const templateName = process.env.INFOBIP_WHATSAPP_TEMPLATE_NAME?.trim();
  const language = process.env.INFOBIP_WHATSAPP_TEMPLATE_LANGUAGE?.trim() || 'en';
  const missing = [!apiKey && 'INFOBIP_API_KEY', !sender && 'INFOBIP_WHATSAPP_SENDER', !templateName && 'INFOBIP_WHATSAPP_TEMPLATE_NAME'].filter(Boolean);
  if (missing.length) throw new PhoneVerificationError(`WhatsApp verification is missing server configuration: ${missing.join(', ')}.`, 503);
  return { baseUrl, apiKey: apiKey!, sender: sender!, templateName: templateName!, language };
}

function configuredTestCode(): string | undefined {
  if (process.env.NODE_ENV === 'production') return undefined;
  const code = process.env.PHONE_VERIFICATION_TEST_CODE?.trim();
  if (!code) return undefined;
  if (!/^\d{4}$/.test(code)) throw new PhoneVerificationError('PHONE_VERIFICATION_TEST_CODE must contain exactly 4 digits.', 503);
  return code;
}

async function sendWhatsAppVerification(phone: string, fetcher: typeof fetch = fetch, email?: string): Promise<PhoneVerificationResult> {
  const config = whatsappSettings();
  const code = randomInt(0, 10_000).toString().padStart(4, '0');
  let response: Response;
  try {
    response = await fetcher(`${config.baseUrl}/whatsapp/1/message/template`, {
      method: 'POST',
      headers: { authorization: `App ${config.apiKey}`, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ messages: [{
        from: config.sender.replace(/^\+/, ''),
        to: phone.replace(/^\+/, ''),
        content: {
          templateName: config.templateName,
          templateData: {
            body: { placeholders: [code, String(PHONE_VERIFICATION_EXPIRY_MINUTES)] },
            buttons: [{ type: 'URL', parameter: code }],
          },
          language: config.language,
        },
      }] }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    console.error(JSON.stringify({ event: 'infobip_whatsapp_transport_error', errorType: error instanceof Error ? error.name : 'unknown' }));
    throw new PhoneVerificationError(timedOut ? 'Infobip WhatsApp request timed out.' : 'Could not reach the Infobip WhatsApp API.');
  }
  const body = await response.json().catch(() => null) as WhatsAppProviderResponse | null;
  if (!response.ok) {
    const errorCode = body?.requestError?.serviceException?.messageId;
    console.error(JSON.stringify({ event: 'infobip_whatsapp_send_rejected', status: response.status, providerErrorCode: errorCode ?? null }));
    throw new PhoneVerificationError(
      `Infobip rejected the WhatsApp message (HTTP ${response.status}${errorCode ? `, ${errorCode}` : ''}). Check the Infobip message logs and approved template.`,
      502,
      { httpStatus: response.status, ...(errorCode ? { errorCode } : {}) },
    );
  }
  const providerMessage = body?.messages?.[0];
  if (!providerMessage?.messageId) {
    console.error(JSON.stringify({ event: 'infobip_whatsapp_send_missing_message_id', status: response.status }));
    throw new PhoneVerificationError('Infobip did not return a WhatsApp message reference. Check the Infobip message logs.', 502, { httpStatus: response.status });
  }
  const statusGroup = providerMessage.status?.groupName?.toUpperCase();
  const providerResponse: PhoneVerificationProviderResponse = {
    httpStatus: response.status,
    messageId: providerMessage.messageId,
    ...(statusGroup ? { statusGroup } : {}),
    ...(providerMessage.status?.name ? { statusName: providerMessage.status.name } : {}),
  };
  if (statusGroup && ['REJECTED', 'UNDELIVERABLE', 'FAILED', 'SKIPPED'].includes(statusGroup)) {
    console.error(JSON.stringify({ event: 'infobip_whatsapp_message_rejected', statusGroup }));
    throw new PhoneVerificationError(`Infobip rejected the WhatsApp message (${statusGroup}). Check the Infobip message logs.`, 502, providerResponse);
  }
  if (email) await sendOtpEmail(email, code, fetcher);
  console.info(JSON.stringify({ event: 'infobip_whatsapp_message_accepted', providerMessageId: providerMessage.messageId, statusGroup: statusGroup ?? null }));
  const digest = createHmac('sha256', config.apiKey).update(`${phone}:${code}`).digest('hex');
  return { pinId: `whatsapp:${digest}`, providerResponse };
}

async function infobipRequest(path: string, payload: Record<string, string>, fetcher: typeof fetch = fetch): Promise<ProviderResponse> {
  const config = infobipSettings();
  const response = await fetcher(`${config.baseUrl}${path}`, {
    method: 'POST',
    headers: { authorization: `App ${config.apiKey}`, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000),
  });
  const body = await response.json().catch(() => null) as ProviderResponse | null;
  if (!response.ok) throw new PhoneVerificationError('Infobip could not complete phone verification. Check the number and your Infobip 2FA setup.');
  return body ?? {};
}

export async function sendPhoneVerification(phone: string, channel: PhoneVerificationChannel, fetcher: typeof fetch = fetch, email?: string): Promise<PhoneVerificationResult> {
  if (configuredTestCode()) return { pinId: 'test-code' };
  try {
    if (channel === 'whatsapp') return await sendWhatsAppVerification(phone, fetcher, email);
    if ((process.env.SMS_PROVIDER?.trim().toLowerCase() || 'infobip') === 'sendar') return await sendSendarSmsVerification(phone, fetcher, email);
    if (process.env.SMS_PROVIDER && process.env.SMS_PROVIDER.trim().toLowerCase() !== 'infobip') throw new PhoneVerificationError('SMS_PROVIDER must be either sendar or infobip.', 503);
    const config = infobipSettings();
    const response = await infobipRequest('/2fa/2/pin', {
      applicationId: config.applicationId, messageId: config.messageId, from: config.sender, to: phone.replace(/^\+/, ''),
    }, fetcher);
    if (!response.pinId) throw new PhoneVerificationError('Infobip did not return a verification reference. Check your 2FA application and message template.');
    return { pinId: response.pinId };
  } catch (phoneError) {
    if (!email) throw phoneError;
    const code = randomInt(0, 10_000).toString().padStart(4, '0');
    await sendOtpEmail(email, code, fetcher);
    const emailKey = resendSettings().apiKey;
    const digest = createHmac('sha256', emailKey).update(`${phone}:${code}`).digest('hex');
    console.info(JSON.stringify({ event: 'phone_verification_email_fallback_sent', channel }));
    return { pinId: `email:${digest}` };
  }
}

export async function checkPhoneVerification(pinId: string, phone: string, code: string): Promise<boolean> {
  if (!pinId) return false;
  if (pinId === 'test-code') {
    const expectedCode = configuredTestCode();
    if (!expectedCode) return false;
    const expected = Buffer.from(expectedCode);
    const provided = Buffer.from(code);
    return expected.length === provided.length && timingSafeEqual(expected, provided);
  }
  if (pinId.startsWith('whatsapp:')) {
    const config = whatsappSettings();
    const storedDigest = Buffer.from(pinId.slice('whatsapp:'.length));
    const phoneAndCodeDigest = Buffer.from(createHmac('sha256', config.apiKey).update(`${phone}:${code}`).digest('hex'));
    return storedDigest.length === phoneAndCodeDigest.length && timingSafeEqual(storedDigest, phoneAndCodeDigest);
  }
  if (pinId.startsWith('sendar:')) {
    const config = sendarSettings();
    const storedDigest = Buffer.from(pinId.slice('sendar:'.length));
    const phoneAndCodeDigest = Buffer.from(createHmac('sha256', config.apiKey).update(`${phone}:${code}`).digest('hex'));
    return storedDigest.length === phoneAndCodeDigest.length && timingSafeEqual(storedDigest, phoneAndCodeDigest);
  }
  if (pinId.startsWith('email:')) {
    const emailKey = resendSettings().apiKey;
    const storedDigest = Buffer.from(pinId.slice('email:'.length));
    const phoneAndCodeDigest = Buffer.from(createHmac('sha256', emailKey).update(`${phone}:${code}`).digest('hex'));
    return storedDigest.length === phoneAndCodeDigest.length && timingSafeEqual(storedDigest, phoneAndCodeDigest);
  }
  const response = await infobipRequest(`/2fa/2/pin/${encodeURIComponent(pinId)}/verify`, { pin: code });
  return response.verified === true;
}
