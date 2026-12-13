import { useLocalSearchParams } from 'expo-router';
import { LegalPage } from '../../legal/LegalPage';

export default function LegalKindScreen() {
  const { kind } = useLocalSearchParams<{ kind?: string | string[] }>();
  return <LegalPage kind={Array.isArray(kind) ? kind[0] : kind} />;
}
