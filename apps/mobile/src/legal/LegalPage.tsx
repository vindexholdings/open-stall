import { colors, spacing, typography } from '@open-stall/ui';
import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { Screen } from '../components/Screen';
import { Section } from '../components/Section';
import { SecondaryButton } from '../components/SecondaryButton';
import { StatusBanner } from '../components/StatusBanner';
import { LEGAL_DOCUMENTS, LEGAL_KINDS, legalDocument, legalPageModel, legalStatusLabel } from './documents';

/**
 * Read-only legal page. All text is inert plain text from the local records (no HTML, no remote fetch, no storage, no identifier, no
 * Agree control). The status banner is always present and always says whether the text is approved.
 */
export function LegalPage({ kind }: { kind: unknown }) {
  const router = useRouter();
  const record = legalDocument(kind);
  if (!record) {
    return (
      <Screen back="pushed" moveFocus title="That page isn’t available" form>
        <StatusBanner tone="info" title="We couldn’t find that page." message="Choose one of the pages below.">
          <SecondaryButton label="Privacy, Terms and Guidelines" onPress={() => router.replace('/legal')} />
        </StatusBanner>
      </Screen>
    );
  }
  const m = legalPageModel(record);
  return (
    <Screen back="pushed" moveFocus title={m.title} form>
      <StatusBanner tone={m.tone} title={m.statusTitle} message={m.statusMessage} />
      {m.paragraphs.map((p, i) => (
        <Text key={i} style={styles.body}>{p}</Text>
      ))}
      {m.missing.length > 0 ? (
        <Section title="What is still needed" hint="These come from the Open Stall owner. They are not legal advice and not promises.">
          <View style={styles.list}>
            {m.missing.map((t, i) => (
              <Text key={i} style={styles.body}>• {t}</Text>
            ))}
          </View>
        </Section>
      ) : null}
      <Section title="Other pages">
        {LEGAL_KINDS.filter((k) => k !== record.kind).map((k) => (
          <SecondaryButton key={k} label={LEGAL_DOCUMENTS[k].title} onPress={() => router.replace(`/legal/${k}`)} accessibilityHint={`${legalStatusLabel(LEGAL_DOCUMENTS[k])}.`} />
        ))}
      </Section>
    </Screen>
  );
}

export function LegalIndex() {
  const router = useRouter();
  return (
    <Screen back="pushed" moveFocus title="Privacy, Terms and Guidelines" form>
      <StatusBanner tone="warning" title="Not available yet" message="The approved text for these pages has not been provided. Nothing here is a legal document, and nothing here asks you to agree to anything." />
      {LEGAL_KINDS.map((k) => (
        <Section key={k} title={LEGAL_DOCUMENTS[k].title} hint={legalStatusLabel(LEGAL_DOCUMENTS[k])}>
          <SecondaryButton label={`Open ${LEGAL_DOCUMENTS[k].title}`} onPress={() => router.push(`/legal/${k}`)} />
        </Section>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { ...typography.body, color: colors.text },
  list: { gap: spacing.xs },
});
