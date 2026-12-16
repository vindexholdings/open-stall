import {
  amenityField, CHECKIN_RADIUS_METERS, OBSERVATIONS, ratingChoiceLabel, toggleObservation, uncertainWriteMessage, validateRating,
  type Fact, type ObservationKey, type PublicLocation,
} from '@open-stall/domain';
import { colors, spacing, typography } from '@open-stall/ui';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { addFavorite, checkIn, deleteMyReview, fetchMyReview, removeFavorite, submitReview, listFavorites } from '../account/api';
import { usePreferences } from '../account/preferences';
import { RequireAuth } from '../auth/RequireAuth';
import { useAuth } from '../auth/AuthProvider';
import { useUserLocation } from '../location/useUserLocation';
import { Chip } from './Chip';
import { RadioGroup } from './RadioGroup';
import { PrimaryButton } from './PrimaryButton';
import { Disclosure } from './Disclosure';
import { SecondaryButton } from './SecondaryButton';
import { StatusBanner } from './StatusBanner';

type Notice = { text: string; error: boolean; uncertain?: boolean } | null;

/**
 * The lower-emphasis account actions for one restroom (save, rate, suggest a correction, report), under one labeled disclosure so the
 * facts and the one Check In action stay on the first screen. Discovery above this component never depends on it.
 */
export function LocationActions({ location }: { location: PublicLocation }) {
  const router = useRouter();
  return (
    <Disclosure id="save-rate-report" title="Save, rate or report">
      <RequireAuth reason="Sign in to save this restroom, rate it, or suggest a fix. Finding restrooms never needs an account." next={`/location/${location.id}`}>
        <Signed location={location} />
      </RequireAuth>
      <Text accessibilityRole="header" aria-level={3} style={styles.sub}>Something wrong?</Text>
      <Text style={styles.hint}>Corrections and reports are reviewed by a person. Signing in is required so we can keep them trustworthy.</Text>
      <SecondaryButton label="Suggest a correction" onPress={() => router.push({ pathname: '/contribute', params: { id: location.id, name: location.name } })} />
      <SecondaryButton label="Report a problem" onPress={() => router.push({ pathname: '/report', params: { id: location.id, name: location.name } })} />
    </Disclosure>
  );
}

/**
 * The one prominent Check In action. It reuses the existing guarded check-in: nothing is written and no location is requested until
 * the person presses the button; signed out it goes to sign-in and returns here; the device position is asked for only by this press
 * (and is not stored); a synchronous lock stops a double tap sending twice; an unconfirmed result says so and never retries by itself.
 * A check-in is NOT a verification of the restroom or of any amenity, and it earns no points here. After a success a short optional
 * confirmation offers to add a detail (each opens the existing moderated single-field proposal) or just Skip/Done.
 */
export function CheckInAction({ location, suggestions, onSuggest, compact = false, afterCheckIn }: { afterCheckIn?: () => void; location: PublicLocation; suggestions: Fact[]; onSuggest: (fact: Fact) => void; compact?: boolean }) {
  const { rpc, status } = useAuth();
  const router = useRouter();
  const { state: access, request } = useUserLocation();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [confirming, setConfirming] = useState(false);
  const inFlight = useRef(false);

  if (status === 'unavailable') {
    if (afterCheckIn) return null;
    return <StatusBanner tone="info" title="Check-in needs an account" message="Accounts aren’t available in this build." />;
  }

  const press = async () => {
    if (status !== 'signed-in' || !rpc) {
      router.push({ pathname: '/auth/sign-in', params: { next: `/location/${location.id}` } });
      return;
    }
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setNotice(null);
    setConfirming(false);
    try {
      let here = access;
      if (here.kind !== 'ready') here = await request();
      if (here.kind !== 'ready') {
        setNotice({ text: 'We need your location to confirm you’re at the restroom. Your position isn’t stored.', error: true });
        return;
      }
      let r: { ok: boolean; message?: string; uncertain?: boolean };
      try {
        r = await checkIn(rpc, location.id, here.coordinates);
      } catch {
        r = { ok: false, uncertain: true };
      }
      if (r.ok) {
        setNotice({ text: 'Checked in. Thanks!', error: false });
        if (afterCheckIn) afterCheckIn();
        else setConfirming(true);
      } else if (r.uncertain) {
        setNotice({ text: uncertainWriteMessage('your check-in was recorded'), error: true, uncertain: true });
      } else {
        setNotice({ text: r.message ?? 'Something went wrong. Please try again.', error: true });
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const offered = suggestions.filter((f) => amenityField(f.key)).slice(0, 3);
  return (
    <View style={styles.stack}>
      <SecondaryButton
        label={busy ? 'Checking in…' : afterCheckIn ? 'Check In + Amenities Correct' : 'Check in'}
        tall={!compact}
        disabled={busy}
        onPress={() => void press()}
        accessibilityHint={status === 'signed-in' ? `Confirms you are within ${CHECKIN_RADIUS_METERS} meters of this restroom. Your position is not stored.` : 'Opens the sign-in screen, then returns you here.'}
      />
      {notice ? (
        notice.uncertain ? (
          <StatusBanner tone="warning" urgent title="Not confirmed" message={notice.text} />
        ) : (
          <StatusBanner tone={notice.error ? 'danger' : 'success'} urgent={notice.error} title={notice.text} />
        )
      ) : null}
      {confirming ? (
        <View role="group" aria-label="Optional: anything to add?" style={styles.confirm}>
          <Text style={styles.hint}>
            Anything to add? Totally optional. A check-in does not verify this restroom{offered.length ? '. A suggestion is reviewed by a person before it is listed.' : '.'}
          </Text>
          {offered.map((f) => {
            const field = amenityField(f.key);
            return <SecondaryButton key={f.key} label={`Add ${field?.name ?? f.key}`} onPress={() => onSuggest(f)} />;
          })}
          <SecondaryButton label={offered.length ? 'Skip' : 'Done'} onPress={() => setConfirming(false)} />
        </View>
      ) : null}
    </View>
  );
}

export function Signed({ location, ratingOnly = false, onRatingChange }: { location: PublicLocation; ratingOnly?: boolean; onRatingChange?: () => void }) {
  const { rpc } = useAuth();
  const { prefs } = usePreferences();
  const [saved, setSaved] = useState<boolean | null>(null);
  const [rating, setRating] = useState<number | null>(null);
  const [obs, setObs] = useState<ObservationKey[]>([]);
  const [reviewState, setReviewState] = useState<'loading' | 'failed' | 'ready'>('loading');
  const [hasReview, setHasReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [statusProblem, setStatusProblem] = useState(false); // could not check whether this restroom is already saved
  const [attempt, setAttempt] = useState(0);
  // A synchronous lock: `busy` only updates after a render, so a fast double tap could otherwise send twice.
  const inFlight = useRef(false);

  useEffect(() => {
    if (!rpc) return;
    let cancelled = false;
    void (async () => {
      const [favs, mine] = await Promise.all([ratingOnly ? null : listFavorites(rpc, null), fetchMyReview(rpc, location.id)]);
      if (cancelled) return;
      setReviewState(mine.ok ? 'ready' : 'failed');
      setStatusProblem(!!favs && !favs.ok);
      if (favs?.ok) setSaved(favs.locations.some((l) => l.id === location.id));
      if (mine.ok && mine.review) {
        setRating(mine.review.rating);
        setObs(mine.review.observations);
        setHasReview(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [rpc, location.id, attempt, ratingOnly]);

  if (!rpc) return null;
  const act = async (fn: () => Promise<{ ok: boolean; message?: string; uncertain?: boolean }>, success: string, uncertainWhat: string, after?: () => void) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setNotice(null);
    let r: { ok: boolean; message?: string; uncertain?: boolean };
    try {
      r = await fn();
    } catch {
      r = { ok: false, uncertain: true };
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
    setNotice(
      r.ok
        ? { text: success, error: false }
        : r.uncertain
          ? { text: uncertainWriteMessage(uncertainWhat), error: true, uncertain: true }
          : { text: r.message ?? 'Something went wrong. Please try again.', error: true },
    );
    if (r.ok) after?.();
  };

  const toggleSaved = () =>
    saved
      ? act(() => removeFavorite(rpc, location.id), 'Removed from favorites.', 'your favorite was removed', () => setSaved(false))
      : act(() => addFavorite(rpc, location.id), 'Saved to favorites.', 'your favorite was saved', () => setSaved(true));

  const rate = () => {
    const bad = validateRating(rating);
    if (bad) return setNotice({ text: bad, error: true });
    return act(() => submitReview(rpc, location.id, rating!, prefs.mode, obs), 'Thanks. Your rating was saved.', 'your rating was saved', () => { setHasReview(true); onRatingChange?.(); });
  };

  return (
    <View style={styles.stack}>
      {notice ? (
        notice.uncertain ? (
          <StatusBanner tone="warning" urgent title="Not confirmed" message={notice.text} />
        ) : (
          <StatusBanner tone={notice.error ? 'danger' : 'success'} urgent={notice.error} title={notice.text} />
        )
      ) : null}

      {!ratingOnly ? <>
      {statusProblem ? (
        <StatusBanner tone="warning" title="We couldn’t check your favorites" message="Saving is paused until we can tell whether this restroom is already saved.">
          <SecondaryButton label="Check again" onPress={() => setAttempt((n) => n + 1)} />
        </StatusBanner>
      ) : null}

      <PrimaryButton
        label={saved ? 'Remove from favorites' : 'Save to favorites'}
        disabled={busy || saved === null}
        onPress={() => void toggleSaved()}
      />

      </> : null}
      {reviewState === 'failed' ? (
        <StatusBanner tone="warning" title="Couldn’t load your rating" message="Try again before making changes.">
          <SecondaryButton label="Retry rating" onPress={() => setAttempt(n => n + 1)} />
        </StatusBanner>
      ) : reviewState === 'loading' ? <Text style={styles.hint}>Loading your rating…</Text> : <>
      <Text accessibilityRole="header" aria-level={3} style={styles.sub}>Rate this restroom</Text>
      <RadioGroup
        label="Rating"
        options={[1, 2, 3, 4, 5].map((n) => ({ value: n, label: ratingChoiceLabel(n, prefs.mode) }))}
        value={rating}
        onChange={setRating}
      />
      <View role="group" aria-label="What did you notice? Optional" style={styles.row}>
        {OBSERVATIONS.map((o) => (
          <Chip key={o.key} label={o.label} selected={obs.includes(o.key)} onPress={() => setObs((s) => toggleObservation(s, o.key))} />
        ))}
      </View>
      <PrimaryButton label={busy ? 'Saving…' : hasReview ? 'Update my rating' : 'Save rating'} disabled={busy} onPress={() => void rate()} />
      {hasReview ? (
        <SecondaryButton
          label="Remove my rating"
          disabled={busy}
          onPress={() => void act(() => deleteMyReview(rpc, location.id), 'Your rating was removed.', 'your rating was removed', () => { setHasReview(false); setRating(null); setObs([]); onRatingChange?.(); })}
        />
      ) : null}
      </>}
    </View>
  );
}

const styles = StyleSheet.create({
  sub: { ...typography.label, color: colors.text, marginTop: spacing.sm },
  hint: { ...typography.body, color: colors.textMuted },
  confirm: { gap: spacing.sm, padding: spacing.sm, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  stack: { gap: spacing.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
