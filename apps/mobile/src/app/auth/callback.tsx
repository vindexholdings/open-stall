import { CALLBACK_MESSAGES, classifyCallbackFailure, safeNextPath, type AuthCallbackFailure } from '@open-stall/domain';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { Screen } from '../../components/Screen';
import { SecondaryButton } from '../../components/SecondaryButton';
import { StatusBanner } from '../../components/StatusBanner';
import { useAuth } from '../../auth/AuthProvider';
import { completeAuthCallback } from '../../auth/authService';

/**
 * Return point for Google sign-in, confirmation emails and password-reset links.
 * Web: the auth client picks the PKCE code out of the URL by itself. Native: we exchange it here.
 */
export default function AuthCallback() {
  const { client, status, recovery } = useAuth();
  const router = useRouter();
  const params = useLocalSearchParams<{ code?: string; error?: string; error_code?: string; error_description?: string; next?: string }>();
  const [failure, setFailure] = useState<AuthCallbackFailure | null>(null);
  const started = useRef(false);
  // The reason comes from STRUCTURED parameters only; the backend's free-text description is never rendered.
  const paramFailure: AuthCallbackFailure | null = params.error || params.error_description ? classifyCallbackFailure({ error: params.error, error_code: params.error_code }) : null;
  const shown = paramFailure ?? failure;

  useEffect(() => {
    if (started.current || !client) return;
    started.current = true;
    if (params.error || params.error_description) return;
    if (Platform.OS !== 'web' && typeof params.code === 'string') {
      void completeAuthCallback(client, `app://auth/callback?code=${encodeURIComponent(params.code)}`).then((r) => {
        if (r.ok) return;
        // Explicit reasons only for structured evidence; a transport failure or any other result is `incomplete` (never "expired or used").
        const reason = typeof r.kind === 'string' && r.kind.startsWith('link-') ? (r.kind.slice(5) as AuthCallbackFailure) : 'incomplete';
        setFailure(reason in CALLBACK_MESSAGES ? reason : 'incomplete');
      });
    }
  }, [client, params.code, params.error, params.error_description]);

  useEffect(() => {
    if (status !== 'signed-in') return;
    router.replace(recovery ? '/auth/reset' : (safeNextPath(params.next) as never));
  }, [status, recovery, params.next, router]);

  // Give the web client a moment to finish the exchange before saying it did not complete. A timeout is NOT evidence of expiry or use, so the copy only says it
  // could not be completed; if a session still arrives later, the redirect effect above takes the user on (a valid eventual session is never discarded).
  useEffect(() => {
    const t = setTimeout(() => setFailure((f) => f ?? (status === 'signed-in' ? null : 'incomplete')), 10_000);
    return () => clearTimeout(t);
  }, [status]);

  return (
    <Screen moveFocus title="Signing you in" form>
      {shown ? (
        <StatusBanner tone="danger" urgent title={CALLBACK_MESSAGES[shown].title} message={CALLBACK_MESSAGES[shown].message}>
          <SecondaryButton label="Back to sign in" onPress={() => router.replace('/auth/sign-in')} />
        </StatusBanner>
      ) : (
        <StatusBanner tone="info" title="One moment…" message="Finishing sign-in." />
      )}
    </Screen>
  );
}

