import { useState } from 'react';
import LoginScreen from './LoginScreen';
import LoginOtpScreen from './LoginOtpScreen';
import SignupScreen from './SignupScreen';
import ForgotPasswordScreen from './ForgotPasswordScreen';
import OtpVerificationScreen from './OtpVerificationScreen';
import ChangePasswordScreen from './ChangePasswordScreen';
import PhoneVerificationScreen from './PhoneVerificationScreen';

type Route = 'login' | 'login-otp' | 'signup' | 'verify-phone' | 'forgot' | 'otp' | 'change';
type Channel = 'sms' | 'whatsapp';

type Props = {
  dark: boolean;
  busy: boolean;
  loginError: string;
  signupError: string;
  onLogin: (identifier: string, password: string) => void;
  onRequestLoginOtp: (identifier: string, channel: Channel) => Promise<boolean>;
  onVerifyLoginOtp: (identifier: string, code: string) => Promise<boolean>;
  onSignup: (name: string, email: string, phone: string, password: string, channel: Channel) => Promise<string | null>;
  onVerifyPhone: (phone: string, code: string) => void;
  onResendPhone: (phone: string) => Promise<boolean>;
  onTheme: () => void;
};

export default function AuthNavigator({
  dark,
  busy,
  loginError,
  signupError,
  onLogin,
  onRequestLoginOtp,
  onVerifyLoginOtp,
  onSignup,
  onVerifyPhone,
  onResendPhone,
  onTheme,
}: Props) {
  const [route, setRoute] = useState<Route>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [passwordMode, setPasswordMode] = useState(false);
  const [channel, setChannel] = useState<Channel>('sms');
  const [verifyPhone, setVerifyPhone] = useState('');
  const [phoneCode, setPhoneCode] = useState('');
  const [loginCode, setLoginCode] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [code, setCode] = useState('');
  const [recoveryError, setRecoveryError] = useState('');

  const beginSignup = async () => {
    const destination = await onSignup(name, email, phone, password, channel);
    if (destination) {
      setVerifyPhone(destination);
      setPhoneCode('');
      setRoute('verify-phone');
    }
  };

  const beginLoginOtp = async () => {
    const identifier = email.trim();
    if (!identifier) return;
    if (await onRequestLoginOtp(identifier, channel)) {
      setLoginCode('');
      setRoute('login-otp');
    }
  };

  if (route === 'signup') {
    return (
      <SignupScreen
        dark={dark}
        name={name}
        email={email}
        phone={phone}
        password={password}
        channel={channel}
        error={signupError}
        busy={busy}
        onName={setName}
        onEmail={setEmail}
        onPhone={setPhone}
        onPassword={setPassword}
        onChannel={setChannel}
        onSubmit={() => void beginSignup()}
        onLogin={() => {
          setPasswordMode(false);
          setRoute('login');
        }}
        onTheme={onTheme}
      />
    );
  }

  if (route === 'verify-phone') {
    return (
      <PhoneVerificationScreen
        dark={dark}
        phone={verifyPhone}
        channel={channel}
        code={phoneCode}
        error={signupError}
        busy={busy}
        onCode={setPhoneCode}
        onVerify={() => onVerifyPhone(verifyPhone, phoneCode)}
        onResend={() => onResendPhone(verifyPhone)}
        onBack={() => setRoute('signup')}
        onTheme={onTheme}
      />
    );
  }

  if (route === 'login-otp') {
    return (
      <LoginOtpScreen
        dark={dark}
        identifier={email}
        channel={channel}
        code={loginCode}
        error={loginError}
        busy={busy}
        onCode={setLoginCode}
        onVerify={() => void onVerifyLoginOtp(email.trim(), loginCode)}
        onResend={() => void onRequestLoginOtp(email.trim(), channel)}
        onBack={() => setRoute('login')}
        onTheme={onTheme}
      />
    );
  }

  if (route === 'forgot') {
    return (
      <ForgotPasswordScreen
        dark={dark}
        email={email}
        error={recoveryError}
        onEmail={setEmail}
        onRequest={() => setRecoveryError('Password recovery is unavailable until a secure email or SMS delivery service is configured.')}
        onEnterCode={() => {
          setRecoveryError('');
          setRoute('otp');
        }}
        onBack={() => setRoute('login')}
        onTheme={onTheme}
      />
    );
  }

  if (route === 'otp') {
    return (
      <OtpVerificationScreen
        dark={dark}
        email={email}
        code={code}
        error={recoveryError || 'Request a recovery code first. Code verification is not enabled yet.'}
        onCode={setCode}
        onVerify={() => setRecoveryError('Recovery code verification is not connected yet.')}
        onBack={() => setRoute('forgot')}
        onTheme={onTheme}
      />
    );
  }

  if (route === 'change') {
    return (
      <ChangePasswordScreen
        dark={dark}
        password={password}
        confirmation={confirmation}
        error={recoveryError}
        onPassword={setPassword}
        onConfirmation={setConfirmation}
        onSubmit={() => setRecoveryError('Password reset cannot be completed until recovery verification is configured.')}
        onBack={() => setRoute('login')}
        onTheme={onTheme}
      />
    );
  }

  return (
    <LoginScreen
      dark={dark}
      identifier={email}
      password={password}
      error={loginError}
      busy={busy}
      passwordMode={passwordMode}
      channel={channel}
      onChannel={setChannel}
      onIdentifier={setEmail}
      onPassword={setPassword}
      onRequestCode={() => void beginLoginOtp()}
      onPasswordLogin={() => onLogin(email.trim(), password)}
      onUsePassword={() => setPasswordMode(true)}
      onUseWhatsApp={() => setPasswordMode(false)}
      onSignup={() => {
        const identifier = email.trim();
        if (identifier && !identifier.includes('@')) {
          setPhone(identifier);
          setEmail('');
        }
        setRoute('signup');
      }}
      onForgot={() => {
        setRecoveryError('');
        setRoute('forgot');
      }}
      onTheme={onTheme}
    />
  );
}
