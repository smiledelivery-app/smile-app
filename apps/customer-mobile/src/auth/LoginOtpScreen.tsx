import { AppText as Text } from '@makanza/mobile-ui';
import { Pressable } from 'react-native';
import { Ionicons } from '../components/AppIcon';
import FormField from '../components/FormField';
import { Button } from '../components/ui';
import { darkColors, lightColors } from '../theme/colors';
import AuthLayout, { authTextStyles as t } from './AuthLayout';

type Props = {
  dark: boolean;
  identifier: string;
  channel: 'sms' | 'whatsapp';
  code: string;
  error: string;
  busy: boolean;
  onCode: (value: string) => void;
  onVerify: () => void;
  onResend: () => void;
  onBack: () => void;
  onTheme: () => void;
};

export default function LoginOtpScreen(p: Props) {
  const colors = p.dark ? darkColors : lightColors;

  return (
    <AuthLayout dark={p.dark} onTheme={p.onTheme}>
      <Text style={[t.kicker, p.dark && t.mutedDark]}>{p.channel.toUpperCase()} SIGN-IN</Text>
      <Text style={[t.title, p.dark && t.textDark]}>Check your email or messages.</Text>
      <Text style={[t.body, p.dark && t.mutedDark]}>
        If an account matches {p.identifier}, check its email and {p.channel==='sms'?'SMS':'WhatsApp'} for the four-digit sign-in code. If one method has a delivery issue, use the code sent to your email.
      </Text>
      <FormField
        dark={p.dark}
        label="Verification code"
        value={p.code}
        onChangeText={value => p.onCode(value.replace(/\D/g, '').slice(0, 4))}
        placeholder="0000"
        keyboardType="number-pad"
        autoComplete="one-time-code"
        maxLength={4}
      />
      {p.error ? <Text accessibilityRole="alert" style={t.error}>{p.error}</Text> : null}
      <Button
        title={p.busy ? 'Verifying…' : 'Verify and sign in'}
        colors={colors}
        loading={p.busy}
        disabled={p.code.length !== 4}
        onPress={p.onVerify}
        style={{ marginTop: 18 }}
      />
      <Pressable accessibilityRole="button" disabled={p.busy} onPress={p.onResend} style={t.backLink}>
        <Text style={[t.link, p.dark && t.textDark]}>Resend {p.channel==='sms'?'SMS':'WhatsApp'} code</Text>
      </Pressable>
      <Pressable accessibilityRole="button" disabled={p.busy} onPress={p.onBack} style={t.backLink}>
        <Ionicons name="chevron-back" size={21} color={p.dark ? '#eff0e7' : '#1E5B3A'} />
        <Text style={[t.link, p.dark && t.textDark]}>Back to sign in</Text>
      </Pressable>
    </AuthLayout>
  );
}
