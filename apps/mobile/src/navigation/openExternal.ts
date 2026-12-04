import { Linking, Platform } from 'react-native';

/**
 * Launch an external URL and report failure. On the web, `window.open` returns null when a pop-up blocker refuses it, which the
 * stock Linking.openURL cannot see, so a refusal is turned into a rejected promise here; the new window gets no `opener`.
 */
export async function openExternal(url: string): Promise<void> {
  if (Platform.OS === 'web') {
    const w = window.open(url, '_blank');
    if (!w) throw new Error('The browser refused to open the link.');
    try {
      w.opener = null;
    } catch {
      // cross-origin windows may refuse; the link is still open
    }
    return;
  }
  await Linking.openURL(url);
}
