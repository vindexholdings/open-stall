import { describe, expect, it } from 'vitest';
import { decideNativeMessage, setLayerScript, type NativeMapCtx } from './nativeMessages';

const msg = (o: Record<string, unknown>) => JSON.stringify(o);
const ctx: NativeMapCtx = { page: 5, layer: 'street', seq: 0 };
const tiles = (o: Record<string, unknown> = {}) => msg({ type: 'tiles', page: 5, layer: 'street', seq: 0, loaded: 9, errored: 0, offline: false, ...o });

describe('decideNativeMessage: only the page being shown can change anything', () => {
  it('accepts the current page’s reports of every kind', () => {
    expect(decideNativeMessage(tiles(), ctx)).toEqual({ accepted: true, kind: 'tiles', loaded: 9, errored: 0, offline: false });
    expect(decideNativeMessage(msg({ type: 'select', page: 5, id: 'abc' }), ctx)).toEqual({ accepted: true, kind: 'select', id: 'abc' });
    expect(decideNativeMessage(msg({ type: 'library-error', page: 5 }), ctx)).toEqual({ accepted: true, kind: 'library-error' });
    expect(decideNativeMessage(msg({ type: 'ready', page: 5, layer: 'street', seq: 0 }), ctx)).toEqual({ accepted: true, kind: 'ready', resync: null });
  });

  it('rejects a delayed report from a PREVIOUS page even when its layer and switch counter are identical (retry or changed content)', () => {
    // the new page is 6 after a retry or a content change; the old page 5 reported "street, switch 0, 9 loaded" late
    const next: NativeMapCtx = { page: 6, layer: 'street', seq: 0 };
    expect(decideNativeMessage(tiles(), next)).toEqual({ accepted: false });
    expect(decideNativeMessage(tiles({ loaded: 0, errored: 12 }), next)).toEqual({ accepted: false });
  });
  it('rejects a previous page’s library error and marker selection too', () => {
    const next: NativeMapCtx = { page: 6, layer: 'street', seq: 0 };
    expect(decideNativeMessage(msg({ type: 'library-error', page: 5 }), next)).toEqual({ accepted: false });
    expect(decideNativeMessage(msg({ type: 'select', page: 5, id: 'abc' }), next)).toEqual({ accepted: false });
    expect(decideNativeMessage(msg({ type: 'ready', page: 5, layer: 'street', seq: 0 }), next)).toEqual({ accepted: false });
  });
  it('rejects a current-page tiles report for a layer or switch that is no longer shown', () => {
    expect(decideNativeMessage(tiles({ layer: 'satellite', seq: 7 }), ctx)).toEqual({ accepted: false });
    expect(decideNativeMessage(tiles({ seq: 1 }), ctx)).toEqual({ accepted: false });
    expect(decideNativeMessage(tiles({ layer: 'satellite' }), { page: 5, layer: 'satellite', seq: 1 })).toEqual({ accepted: false });
  });
  it('rejects anything without a page identity, or malformed', () => {
    for (const bad of [msg({ type: 'tiles', layer: 'street', seq: 0, loaded: 1, errored: 0, offline: false }), msg({ type: 'select', id: 'abc' }), msg({ type: 'library-error' }), msg({ type: 'tiles', page: '5', layer: 'street', seq: 0 }), 'nope', '', 'null'])
      expect(decideNativeMessage(bad, ctx)).toEqual({ accepted: false });
  });

  it('a ready report that is behind what the app now wants asks for the chosen layer (chosen while the page was loading)', () => {
    const wants: NativeMapCtx = { page: 5, layer: 'satellite', seq: 2 };
    expect(decideNativeMessage(msg({ type: 'ready', page: 5, layer: 'street', seq: 0 }), wants)).toEqual({ accepted: true, kind: 'ready', resync: { layer: 'satellite', seq: 2 } });
    expect(decideNativeMessage(msg({ type: 'ready', page: 5, layer: 'satellite', seq: 2 }), wants)).toEqual({ accepted: true, kind: 'ready', resync: null });
  });
});

describe('the no-report watchdog (only an ACCEPTED current-page report satisfies it)', () => {
  // The wrapper sets "heard" only when decideNativeMessage accepted the report; this replays that rule over a message sequence.
  const heard = (raws: string[], c: NativeMapCtx) => raws.some((r) => decideNativeMessage(r, c).accepted);
  it('a rejected report from an old page/layer, then silence from the current page, leaves it unheard (so it reaches "unavailable")', () => {
    const current: NativeMapCtx = { page: 6, layer: 'satellite', seq: 1 };
    expect(heard([tiles({ layer: 'satellite', seq: 7 }), tiles()], current)).toBe(false);
  });
  it('the current page reporting normally, including after a switch, satisfies it', () => {
    expect(heard([tiles()], ctx)).toBe(true);
    expect(heard([tiles({ layer: 'satellite', seq: 1 })], { page: 5, layer: 'satellite', seq: 1 })).toBe(true);
  });
});

describe('setLayerScript', () => {
  it('is guarded against running before the page defined __setLayer, and only embeds a known layer name and an integer', () => {
    expect(setLayerScript('satellite', 3)).toBe('window.__setLayer&&window.__setLayer("satellite",3);true;');
    expect(setLayerScript('street', -2.9)).toContain(',0)');
  });
});
