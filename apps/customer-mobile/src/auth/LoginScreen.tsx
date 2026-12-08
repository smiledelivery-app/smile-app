import { AppText as Text } from '@makanza/mobile-ui';
import { Pressable, StyleSheet, View } from 'react-native';
import FormField from '../components/FormField';
import { Button } from '../components/ui';
import { Ionicons } from '../components/AppIcon';
import { darkColors, lightColors } from '../theme/colors';
import AuthLayout, { authTextStyles as t } from './AuthLayout';

type Props = {
  dark: boolean;
  identifier: string;
  password: string;
  error: string;
  busy: boolean;
  passwordMode: boolean;
  channel: 'sms' | 'whatsapp';
  onChannel: (channel: 'sms' | 'whatsapp') => void;
  onIdentifier: (value: string) => void;
  onPassword: (value: string) => void;
  onRequestCode: () => void;
  onPasswordLogin: () => void;
  onUsePassword: () => void;
  onUseWhatsApp: () => void;
  onSignup: () => void;
  onForgot: () => void;
  onTheme: () => void;
};

export default function LoginScreen(p: Props) {
  const colors = p.dark ? darkColors : lightColors;

  return (
    <AuthLayout dark={p.dark} onTheme={p.onTheme}>
      <Text style={[t.kicker, p.dark && t.mutedDark]}>WELCOME TO SMILE</Text>
      <Text style={[t.title, p.dark && t.textDark]}>Good to see you again.</Text>
      <Text style={[t.body, p.dark && t.mutedDark]}>
        {p.passwordMode
          ? 'Sign in with the password you set up for your account.'
          : `Enter your email or phone number and we’ll send a sign-in code by ${p.channel === 'sms' ? 'SMS' : 'WhatsApp'} and email.`}
      </Text>

      <FormField
        dark={p.dark}
        label="Email or phone number"
        value={p.identifier}
        onChangeText={p.onIdentifier}
        placeholder="you@example.com or +234 801 234 5678"
        autoCapitalize="none"
        autoComplete="username"
        keyboardType="email-address"
      />

      {p.passwordMode && (
        <FormField
          dark={p.dark}
          label="Password"
          value={p.password}
          onChangeText={p.onPassword}
          placeholder="Your password"
          secureTextEntry
          autoComplete="current-password"
        />
      )}

      {!p.passwordMode && <View style={s.channels}>{(['sms','whatsapp'] as const).map(channel=><Pressable key={channel} accessibilityRole="radio" accessibilityState={{checked:p.channel===channel}} onPress={()=>p.onChannel(channel)} style={[s.channel,p.channel===channel&&s.channelSelected]}><Ionicons name={channel==='sms'?'chatbubble-outline':'logo-whatsapp'} size={17} color={p.channel===channel?'#1E5B3A':p.dark?'#b5bcb3':'#4f5451'}/><Text style={[t.link,p.dark&&t.textDark]}>{channel==='sms'?'SMS':'WhatsApp'}</Text></Pressable>)}</View>}

      {p.error ? <Text accessibilityRole="alert" style={t.error}>{p.error}</Text> : null}

      <Button
        title={p.busy ? (p.passwordMode ? 'Signing in…' : 'Sending code…') : p.passwordMode ? 'Sign in with password' : `Send ${p.channel==='sms'?'SMS':'WhatsApp'} code`}
        colors={colors}
        loading={p.busy}
        onPress={p.passwordMode ? p.onPasswordLogin : p.onRequestCode}
        style={s.primary}
      />

      {!p.passwordMode ? (
        <Pressable accessibilityRole="button" onPress={p.onUsePassword} style={s.alternative}>
          <Ionicons name="lock-closed-outline" size={16} color={p.dark ? '#F2A33A' : '#1E5B3A'} />
          <Text style={[t.link, p.dark && t.textDark]}>Use password instead</Text>
        </Pressable>
      ) : (
        <View style={s.passwordLinks}>
          <Pressable accessibilityRole="button" onPress={p.onForgot}>
            <Text style={[t.link, p.dark && t.textDark]}>Forgot password?</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={p.onUseWhatsApp}>
            <Text style={[t.link, p.dark && t.textDark]}>Use WhatsApp code instead</Text>
          </Pressable>
        </View>
      )}

      <Pressable accessibilityRole="button" onPress={p.onSignup} style={s.signup}>
        <Text style={[t.link, p.dark && t.textDark]}>New to Smile? Create an account</Text>
      </Pressable>
    </AuthLayout>
  );
}

const s = StyleSheet.create({
  primary: { marginTop: 18 },
  alternative: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, marginTop: 7 },
  passwordLinks: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 },
  signup: { alignItems: 'center', marginTop: 8 },
  channels:{flexDirection:'row',gap:8,marginTop:12},
  channel:{flex:1,minHeight:44,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:7,borderWidth:1,borderColor:'#eaeae7',borderRadius:10},
  channelSelected:{borderColor:'#1E5B3A',backgroundColor:'#E3EFE6'},
});
