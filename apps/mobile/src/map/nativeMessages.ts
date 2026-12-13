import { parseMapMessage } from './leafletHtml';
import type { MapLayerId } from './layers';

/** What the native map wrapper is showing RIGHT NOW: the generated page (one per build or retry), and that page's layer and switch counter. */
export type NativeMapCtx = { page: number; layer: MapLayerId; seq: number };

export type NativeDecision =
  | { accepted: false }
  | { accepted: true; kind: 'select'; id: string }
  | { accepted: true; kind: 'library-error' }
  | { accepted: true; kind: 'tiles'; loaded: number; errored: number; offline: boolean }
  /** `resync` is set when the page is on a different layer or switch than the app now wants (it was chosen while the page loaded). */
  | { accepted: true; kind: 'ready'; resync: { layer: MapLayerId; seq: number } | null };

/**
 * The single place the native wrapper decides what a WebView message means. A message is ACCEPTED only if it comes from the page being shown
 * now; tile reports must also match the current layer and switch. Nothing from a previous page (a retry, replaced content) or a previous layer
 * may change state, select a restroom, flag a library failure or satisfy the no-report watchdog: only an accepted message may.
 */
export function decideNativeMessage(raw: string, ctx: NativeMapCtx): NativeDecision {
  const msg = parseMapMessage(raw);
  if (!msg || msg.page !== ctx.page) return { accepted: false };
  switch (msg.type) {
    case 'select':
      return { accepted: true, kind: 'select', id: msg.id };
    case 'library-error':
      return { accepted: true, kind: 'library-error' };
    case 'ready':
      return { accepted: true, kind: 'ready', resync: msg.layer === ctx.layer && msg.seq === ctx.seq ? null : { layer: ctx.layer, seq: ctx.seq } };
    case 'tiles':
      if (msg.layer !== ctx.layer || msg.seq !== ctx.seq) return { accepted: false };
      return { accepted: true, kind: 'tiles', loaded: msg.loaded, errored: msg.errored, offline: msg.offline };
  }
}

/** The script the app injects to move the page to a layer. Guarded, because it can run before the page has defined `__setLayer`. */
export const setLayerScript = (layer: MapLayerId, seq: number): string =>
  `window.__setLayer&&window.__setLayer(${JSON.stringify(layer)},${Math.max(0, Math.trunc(seq))});true;`;
