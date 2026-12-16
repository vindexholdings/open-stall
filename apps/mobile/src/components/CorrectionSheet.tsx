import {
  amenityInventory, amenityField, ATTESTATION_TEXT, buildAmenityCorrection, buildHoursCorrection, buildPinCorrection, describeMove, distanceMeters, FAR_PIN_MOVE_M, nudgeCoordinates,
  PIN_STEPS_M, uncertainWriteMessage, type Choice, type CorrectionResult, type Coordinates, type LocationFix, type PinDirection, type PublicLocation,
} from '@open-stall/domain';
import { colors, radii, shadows, spacing, touchTarget, typography } from '@open-stall/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { submitEdit } from '../account/api';
import { useAuth } from '../auth/AuthProvider';
import { RequireAuth } from '../auth/RequireAuth';
import { getCurrentFix } from '../location/currentFix';
import { MapView, type MapMarker } from '../map';
import { Chip } from './Chip';
import { Icon } from './Icon';
import { PrimaryButton } from './PrimaryButton';
import { RadioGroup } from './RadioGroup';
import { SecondaryButton } from './SecondaryButton';
import { StatusBanner } from './StatusBanner';
import { TextField } from './TextField';
import { useFocusStyle } from './focus';

/** What a correction sheet is open for. */
export type CorrectionTarget =
  | { kind: 'amenity'; factKey: string; /** What is listed now (shown to the person; never changed by Not sure). */ current: boolean | null }
  | { kind: 'hours'; current: string | null }
  | { kind: 'inventory'; confirm: boolean }
  | { kind: 'pin' };

const CHOICES: readonly { value: Choice; label: string }[] = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
  { value: 'unsure', label: 'Not sure' },
];
const STEP_OPTIONS = PIN_STEPS_M.map((m) => ({ value: m, label: `${m} m` }));

type Props = { location: PublicLocation; target: CorrectionTarget | null; onDismiss: () => void };

/**
 * One small sheet for the three corrections: a single amenity (Yes / No / Not sure), the hours, and the pin. It is a real dialog: focus enters it,
 * Escape and the native back action dismiss it, and the background is inert. It only PROPOSES: the page behind it never changes, nothing is shown
 * as verified, and every proposal waits for a person to review it. Signed-out visitors are asked to sign in and return to this restroom.
 */
export function CorrectionSheet({ location, target, onDismiss }: Props) {
  return (
    <Modal visible={target !== null} transparent animationType="slide" onRequestClose={onDismiss} statusBarTranslucent aria-label="Suggest a correction">
      {target ? <Body location={location} target={target} onDismiss={onDismiss} /> : null}
    </Modal>
  );
}

function title(t: CorrectionTarget): string {
  if (t.kind === 'inventory') return t.confirm ? 'Confirm listed amenities' : 'Correct amenities';
  if (t.kind === 'amenity') return amenityField(t.factKey)?.question ?? 'Suggest a correction';
  return t.kind === 'hours' ? 'Suggest the hours' : 'Fix the pin';
}

function Body({ location, target, onDismiss }: { location: PublicLocation; target: CorrectionTarget; onDismiss: () => void }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const wide = width >= 700;
  const closeFocus = useFocusStyle();
  const { rpc } = useAuth();
  const sending = useRef(false); // synchronous lock: a double tap must never send two proposals
  const [answers, setAnswers] = useState<Record<string, Choice>>({});
  const inventory = amenityInventory(location);
  const [attested, setAttested] = useState(false);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [hours, setHours] = useState('');
  const [step, setStep] = useState<number>(PIN_STEPS_M[0]);
  const [pin, setPin] = useState<Coordinates | null>(null);
  const [fix, setFix] = useState<LocationFix | null>(null);
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'info' | 'danger' | 'warning'; text: string } | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const markers = useMemo<MapMarker[]>(
    () => [
      { id: 'current', coordinates: location.coordinates, label: 'Current pin', variant: 'verified' },
      ...(pin ? [{ id: 'new', coordinates: pin, label: 'New pin', selected: true, variant: 'verified' as const }] : []),
    ],
    [location.coordinates, pin],
  );

  // The sheet never keeps a position: the fix lives in this component only while the sheet is open.
  useEffect(() => () => setFix(null), []);

  const build = (): CorrectionResult & { far?: boolean } => {
    if (target.kind === 'inventory') {
      const proposed: Record<string, boolean | string | number> = {};
      for (const item of inventory) {
        const answer = target.confirm ? item.value : answers[item.key];
        if (!answer || answer === 'unknown' || answer === 'unsure' || (!target.confirm && answer === item.value)) continue;
        const result = buildAmenityCorrection(item.key, answer, attested);
        if (!result.ok) return result;
        Object.assign(proposed, result.proposed);
      }
      if (!Object.keys(proposed).length) return { ok: false, kind: 'nothing-sent', message: 'No changes to send. Not sure leaves the listing unchanged.' };
      return { ok: true, proposed, summary: 'Amenities' };
    }
    if (target.kind === 'amenity') return buildAmenityCorrection(target.factKey, choice, attested);
    if (target.kind === 'hours') return buildHoursCorrection(hours, attested);
    return buildPinCorrection(location.coordinates, pin, attested, fix && pin && fix.latitude === pin.latitude && fix.longitude === pin.longitude ? { kind: 'device', fix } : { kind: 'chosen' });
  };

  const send = async () => {
    if (!rpc || sending.current) return;
    const built = build();
    if (!built.ok) {
      setNotice({ tone: built.kind === 'nothing-sent' ? 'info' : 'danger', text: built.message });
      return;
    }
    sending.current = true;
    setBusy(true);
    setNotice(null);
    try {
      const r = await submitEdit(rpc, location.id, built.proposed, null);
      if (r.ok) setDone('Thank you. Your suggestion was sent for review. The listing won’t change until a person has checked it.');
      else if (r.uncertain) setNotice({ tone: 'warning', text: uncertainWriteMessage('your suggestion was sent for review') });
      else setNotice({ tone: 'danger', text: r.message });
    } catch {
      setNotice({ tone: 'warning', text: uncertainWriteMessage('your suggestion was sent for review') });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  const chooseMyPosition = async () => {
    if (locating) return;
    setLocating(true);
    setNotice(null);
    const r = await getCurrentFix();
    setLocating(false);
    if (!r.ok) return setNotice({ tone: 'danger', text: r.message });
    setFix(r.fix);
    setPin({ latitude: r.fix.latitude, longitude: r.fix.longitude });
  };

  const move = (d: PinDirection) => {
    setNotice(null);
    setFix(null);
    setPin((p) => nudgeCoordinates(p ?? location.coordinates, d, step));
  };

  const far = pin !== null && distanceMeters(location.coordinates, pin) > FAR_PIN_MOVE_M;

  return (
    <View style={[styles.backdropWrap, wide && styles.backdropWide]}>
      {/* A tap outside dismisses it. It is not a control for assistive technology: Cancel and Escape do the same. */}
      <Pressable accessible={false} importantForAccessibility="no" aria-hidden onPress={onDismiss} style={StyleSheet.absoluteFill} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={wide ? undefined : styles.kav}>
        <View
          accessibilityViewIsModal
          style={[styles.sheet, wide ? styles.sheetWide : { maxHeight: height * 0.92, paddingBottom: Math.max(insets.bottom, spacing.sm) }, shadows.hero]}
        >
          {/* The title and Cancel scroll with the form (they used to be pinned and ate a third of a 320x568 screen at 200% text); Send stays pinned. Cancel is also Escape, Back and a tap outside. */}
          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
            <View style={styles.header}>
              <Text accessibilityRole="header" aria-level={2} style={styles.title}>{title(target)}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel and close"
                onPress={onDismiss}
                {...closeFocus.handlers}
                style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed, closeFocus.style]}
              >
                <Icon name="close" size={20} color={colors.text} />
                <Text style={styles.closeText}>Cancel</Text>
              </Pressable>
            </View>
            <Text style={styles.subject}>{location.name}</Text>
            {target.kind === 'amenity' && !done ? <Text style={styles.definition}>{amenityField(target.factKey)?.definition}</Text> : null}
            {done ? (
              <StatusBanner tone="success" title="Sent for review" message={done}>
                <PrimaryButton label="Done" onPress={onDismiss} />
              </StatusBanner>
            ) : (
              <RequireAuth reason="Sign in to suggest a correction. This helps us keep the map trustworthy. Finding restrooms never needs an account." next={`/location/${location.id}`}>
                {target.kind === 'inventory' ? <>
                  <Text style={styles.definition}>{target.confirm
                    ? 'Confirm only if you observed all listed facts. Unknowns are excluded. A moderator reviews this report.'
                    : 'Only changed answers go to review. Not sure leaves the listing unchanged.'}</Text>
                  {inventory.map(item => {
                    const answer = answers[item.key] ?? (item.value === 'unknown' ? 'unsure' : item.value);
                    const changed = answer !== 'unsure' && answer !== item.value;
                    if (target.confirm && item.value === 'unknown') return null;
                    return <View key={item.key}>
                      <Text style={styles.subject}>{item.emoji} {item.label} · {item.stateText}</Text>
                      {!target.confirm ? <>
                        <RadioGroup label={item.label} options={CHOICES} value={answer}
                          onChange={value => { setAnswers(old => ({ ...old, [item.key]: value })); setNotice(null); }} />
                        <Text style={styles.definition}>{changed ? 'Correction' : 'Unchanged'}</Text>
                      </> : null}
                    </View>;
                  })}
                </> : null}
                {target.kind === 'amenity' ? (
                  <View style={styles.stack}>
                    <Text style={styles.body}>
                      {target.current === null ? 'This isn’t reported yet.' : `Listed now: ${target.current ? 'yes' : 'no'}.`} “Not sure” sends nothing and changes nothing.
                    </Text>
                    <RadioGroup label={title(target)} options={CHOICES} value={choice} onChange={(c) => { setChoice(c); setNotice(null); }} />
                  </View>
                ) : null}
                {target.kind === 'hours' ? (
                  <View style={styles.stack}>
                    <Text style={styles.body}>{target.current ? `Listed now: ${target.current}` : 'Hours aren’t reported yet.'}</Text>
                    <TextField label="Hours" value={hours} onChangeText={(v) => { setHours(v); setNotice(null); }} maxLength={300} hint="For example: Mo-Su 06:00-22:00. No links or phone numbers." />
                  </View>
                ) : null}
                {target.kind === 'pin' ? (
                  <View style={styles.stack}>
                    <Text style={styles.body}>Move the new pin to where the restroom really is. You don’t need to be there. Your position is used only if you choose it.</Text>
                    <MapView center={pin ?? location.coordinates} markers={markers} height={200} label={`Map to correct the pin for ${location.name}`} />
                    <RadioGroup label="Distance per move" options={STEP_OPTIONS} value={step} onChange={setStep} />
                    <View style={styles.pad}>
                      <SecondaryButton label="Move north" onPress={() => move('north')} />
                      <SecondaryButton label="Move south" onPress={() => move('south')} />
                      <SecondaryButton label="Move east" onPress={() => move('east')} />
                      <SecondaryButton label="Move west" onPress={() => move('west')} />
                    </View>
                    <SecondaryButton label={locating ? 'Getting your position…' : 'Use my current position'} disabled={locating || busy} onPress={() => void chooseMyPosition()} accessibilityHint="Uses your device location once. Nothing else is shared or stored." />
                    {pin ? (
                      <Text style={styles.body} accessibilityLiveRegion="polite">{describeMove(location.coordinates, pin)}</Text>
                    ) : (
                      <Text style={styles.body}>The pin has not moved yet.</Text>
                    )}
                    {pin ? <SecondaryButton label="Reset the pin" onPress={() => { setPin(null); setFix(null); setNotice(null); }} /> : null}
                    {far ? <Text style={styles.warn}>That’s more than {FAR_PIN_MOVE_M} m from the current pin. Check it is right before you send.</Text> : null}
                  </View>
                ) : null}

                <Chip label={ATTESTATION_TEXT} selected={attested} onPress={() => { setAttested((a) => !a); setNotice(null); }} />
                {notice ? <StatusBanner tone={notice.tone} urgent={notice.tone !== 'info'} title={notice.text} /> : null}
              </RequireAuth>
            )}
          </ScrollView>
          {done || !rpc ? null : (
            <View style={styles.footer}>
              <PrimaryButton label={busy ? 'Sending…' : 'Send for review'} disabled={busy || locating} onPress={() => void send()} />
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  definition: { ...typography.body, fontWeight: '600', color: colors.text },
  backdropWrap: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(15, 23, 42, 0.45)' },
  backdropWide: { justifyContent: 'center', alignItems: 'center' },
  kav: { width: '100%' },
  sheet: { backgroundColor: colors.background, borderTopLeftRadius: radii.lg + 4, borderTopRightRadius: radii.lg + 4, width: '100%', overflow: 'hidden' },
  sheetWide: { width: 560, maxWidth: '92%', maxHeight: '86%', borderRadius: radii.lg + 4 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, paddingTop: spacing.md, paddingBottom: spacing.xs },
  title: { ...typography.heading, color: colors.text, flex: 1 },
  closeBtn: { minHeight: touchTarget.min, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm },
  closeText: { ...typography.label, fontSize: 15, color: colors.text },
  pressed: { opacity: 0.8 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  scrollContent: { gap: spacing.md, paddingHorizontal: spacing.md, paddingBottom: spacing.md },
  subject: { ...typography.label, color: colors.textMuted },
  stack: { gap: spacing.sm },
  body: { ...typography.body, color: colors.text },
  warn: { ...typography.body, color: colors.status.unverified.fg },
  pad: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  footer: { padding: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
});
