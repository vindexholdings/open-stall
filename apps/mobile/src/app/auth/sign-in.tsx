import { safeNextPath } from '@open-stall/domain';
import { colors, radii, typography } from '@open-stall/ui';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, Text } from 'react-native';
import { PrimaryButton } from '../../components/PrimaryButton';
import { Screen } from '../../components/Screen';
import { StatusBanner } from '../../components/StatusBanner';
import { SecondaryButton } from '../../components/SecondaryButton';
import { TextField } from '../../components/TextField';
import { QA_ACCOUNT, signInOptions } from '../../auth/signInOptions';
import { useAuth } from '../../auth/AuthProvider';
import {
  requestPasswordReset, signInWithApple, signInWithEmail, signInWithGoogleNative, signInWithGoogleWeb, signUpWithEmail, type Result,
} from '../../auth/authService';

WebBrowser.maybeCompleteAuthSession();

type Mode = 'sign-in' | 'sign-up';
type Notice = { kind: 'error' | 'warning' | 'info'; title: string; message?: string; /** A user-initiated Try again is offered (email-sending requests that were refused or whose outcome is unknown). */ retry?: boolean } | null;

export default function SignInScreen() {
  const { client, status, redirectUrl } = useAuth();
  const router = useRouter();
  const { next } = useLocalSearchParams<{ next?: string }>();
  const target = safeNextPath(next);

  const [mode, setMode] = useState<Mode>('sign-in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [appleAvailable, setAppleAvailable] = useState(false);
  const running = useRef(false); // synchronous lock: a double tap must not start two sign-ins
  const retryRef = useRef<(() => void) | null>(null); // the last email request, re-run ONLY when the user taps Try again (never automatically)

  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    void AppleAuthentication.isAvailableAsync().then(setAppleAvailable).catch(() => setAppleAvailable(false));
  }, []);

  // Already signed in (or just became signed in): leave this screen.
  useEffect(() => {
    // dismissTo pops back to the screen that asked for sign-in when it is in the history (so Back does not return to a stale sign-in prompt) and otherwise opens the target.
    if (status === 'signed-in') router.dismissTo(target as never);
  }, [status, target, router]);

  if (status === 'unavailable' || !client) {
    return (
      <Screen back="pushed" moveFocus title="Sign in" form>
        <StatusBanner tone="info" title="Accounts aren’t available in this build." message="You can still find restrooms without signing in.">
          <SecondaryButton label="Back to restrooms" onPress={() => router.replace('/')} />
        </StatusBanner>
      </Screen>
    );
  }

  async function run(action: () => Promise<Result<object>>, onOk?: (r: Result<object>) => void, opts: { email?: boolean } = {}) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setNotice(null);
    retryRef.current = null;
    try {
      const r = await action();
      if (r.ok) onOk?.(r);
      else if (!r.cancelled) {
        // Only a request whose job was to SEND an email gets a Try again, and only when it was definitively throttled or its outcome is unknown.
        const canRetry = opts.email === true && (r.kind === 'email-rate-limit' || r.kind === 'network');
        if (canRetry) retryRef.current = () => void run(action, onOk, opts);
        setNotice({ kind: r.kind === 'email-rate-limit' ? 'warning' : 'error', title: r.message, message: r.help, retry: canRetry });
      }
    } catch {
      setNotice({ kind: 'error', title: 'Something went wrong. Please try again.' });
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  const submit = () =>
    run(
      () => (mode === 'sign-in' ? signInWithEmail(client, email, password) : signUpWithEmail(client, email, password, redirectUrl)),
      (r) => {
        if ('needsEmailConfirmation' in r && r.needsEmailConfirmation) {
          setNotice({ kind: 'info', title: 'Almost done', message: 'We sent a confirmation link. Open it on this device, then sign in.' });
          setMode('sign-in');
          setPassword('');
        }
      },
      { email: mode === 'sign-up' },
    );

  const forgot = () =>
    run(
      () => requestPasswordReset(client, email, redirectUrl),
      () => setNotice({ kind: 'info', title: 'Check your inbox', message: 'If that email has an account, we sent a reset link.' }),
      { email: true },
    );

  const google = () =>
    run(() =>
      Platform.OS === 'web'
        ? signInWithGoogleWeb(client, redirectUrl)
        : signInWithGoogleNative(client, redirectUrl, (url, redirect) => WebBrowser.openAuthSessionAsync(url, redirect)),
    );

  const apple = () =>
    run(() =>
      signInWithApple(client, {
        randomHex: async () => Array.from(await Crypto.getRandomBytesAsync(32), (b) => b.toString(16).padStart(2, '0')).join(''),
        sha256Hex: (v) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, v),
        requestCredential: (hashedNonce) =>
          AppleAuthentication.signInAsync({
            requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
            nonce: hashedNonce,
          }),
      }),
    );

  return (
    <Screen back="pushed" moveFocus title={mode === 'sign-in' ? 'Sign in' : 'Create account'} form>
      <Text style={styles.body}>
        An account lets you save favorites and contribute. You never need one to find a restroom.
      </Text>

      {signInOptions.qaMock ? (
        <StatusBanner
          tone="info"
          title="QA test build"
          message={`Sign in with the test account ${QA_ACCOUNT.email} and the password "${QA_ACCOUNT.password}". It exists only on the local QA test server; it is not a real account and does not work anywhere else. Google and Apple sign-in are not part of this test.`}
        />
      ) : null}

      {notice ? (
        <StatusBanner tone={notice.kind === 'error' ? 'danger' : notice.kind === 'warning' ? 'warning' : 'success'} urgent={notice.kind !== 'info'} title={notice.title} message={notice.message}>
          {notice.retry ? <SecondaryButton label="Try again" onPress={() => retryRef.current?.()} disabled={busy} accessibilityHint="Sends the same request once more. Your email and password are kept." /> : null}
        </StatusBanner>
      ) : null}

      <TextField label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" textContentType="emailAddress" returnKeyType="next" />
      <TextField
        label="Password"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
        textContentType={mode === 'sign-in' ? 'password' : 'newPassword'}
        hint={mode === 'sign-up' ? 'At least 8 characters. A short phrase works well.' : undefined}
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
      />

      <PrimaryButton label={busy ? 'Please wait…' : mode === 'sign-in' ? 'Sign in' : 'Create account'} onPress={() => void submit()} disabled={busy} />
      {mode === 'sign-in' ? <SecondaryButton label="Forgot password?" onPress={() => void forgot()} disabled={busy} accessibilityHint="Enter your email above first. We email a reset link." /> : null}
      <SecondaryButton
        label={mode === 'sign-in' ? 'New here? Create an account' : 'Have an account? Sign in'}
        onPress={() => { setMode(mode === 'sign-in' ? 'sign-up' : 'sign-in'); setNotice(null); }}
        disabled={busy}
      />

      {signInOptions.google || (signInOptions.apple && appleAvailable) ? (
        <>
          <Text style={styles.divider}>or</Text>
          {signInOptions.google ? <SecondaryButton label="Continue with Google" onPress={() => void google()} disabled={busy} /> : null}
          {signInOptions.apple && appleAvailable ? (
            <AppleAuthentication.AppleAuthenticationButton
              buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
              buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
              cornerRadius={radii.lg}
              style={styles.apple}
              onPress={() => void apple()}
            />
          ) : null}
        </>
      ) : (
        <Text style={styles.body}>Sign-in with Google or Apple isn’t available in this build yet. Use your email and password.</Text>
      )}
      {mode === 'sign-up' ? <SecondaryButton label="Privacy, Terms and Guidelines" onPress={() => router.push('/legal')} accessibilityHint="Opens read-only pages. Their text is not available yet, and creating an account does not ask you to agree to them." /> : null}
      <SecondaryButton label="Not now, back to restrooms" onPress={() => router.replace('/')} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { ...typography.body, color: colors.textMuted },
  divider: { ...typography.label, color: colors.textMuted, textAlign: 'center' },
  apple: { height: 56, width: '100%' },
});
