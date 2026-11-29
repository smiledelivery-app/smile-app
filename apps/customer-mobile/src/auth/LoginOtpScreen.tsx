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
      <Text style={[t.kicker, p.dark && t.mutedDark]}>WHATSAPP SIGN-IN</Text>
      <Text style={[t.title, p.dark && t.textDark]}>Check WhatsApp.</Text>
      <Text style={[t.body, p.dark && t.mutedDark]}>
        If an account matches {p.identifier}, we sent a six-digit sign-in code to its phone number on WhatsApp.
      </Text>
      <FormField
        dark={p.dark}
        label="Six-digit code"
        value={p.code}
        onChangeText={value => p.onCode(value.replace(/\D/g, '').slice(0, 6))}
        placeholder="000000"
        keyboardType="number-pad"
        autoComplete="one-time-code"
        maxLength={6}
      />
      {p.error ? <Text accessibilityRole="alert" style={t.error}>{p.error}</Text> : null}
      <Button
        title={p.busy ? 'Verifying…' : 'Verify and sign in'}
        colors={colors}
        loading={p.busy}
        disabled={p.code.length !== 6}
        onPress={p.onVerify}
        style={{ marginTop: 18 }}
      />
      <Pressable accessibilityRole="button" disabled={p.busy} onPress={p.onResend} style={t.backLink}>
        <Text style={[t.link, p.dark && t.textDark]}>Resend WhatsApp code</Text>
      </Pressable>
      <Pressable accessibilityRole="button" disabled={p.busy} onPress={p.onBack} style={t.backLink}>
        <Ionicons name="chevron-back" size={21} color={p.dark ? '#eff0e7' : '#00666f'} />
        <Text style={[t.link, p.dark && t.textDark]}>Back to sign in</Text>
      </Pressable>
    </AuthLayout>
  );
}
