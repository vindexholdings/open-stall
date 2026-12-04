/// <reference types="node" />
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { leafletAssets, tileConfig, type LeafletAssets } from './config';
import { buildLeafletHtml, parseMapMessage, parseSelectMessage } from './leafletHtml';

const cdn: LeafletAssets = { cssUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.css', jsUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js', integrity: { css: 'sha256-AAAA', js: 'sha256-BBBB' } };
const colors = { marker: '#0B63C4', selected: '#00776E', unverified: '#92400E', user: '#111827' };

describe('buildLeafletHtml', () => {
  it('escapes hostile labels so they cannot break out of the script', () => {
    const html = buildLeafletHtml(
      {
        center: { latitude: 1, longitude: 2 },
        markers: [
          { id: 'a', coordinates: { latitude: 1, longitude: 2 }, label: '</script><script>alert(1)</script>' },
        ],
      },
      tileConfig,
      14,
      colors,
      cdn,
    );
    expect(html).not.toContain('</script><script>alert(1)');
    expect(html).toContain('\\u003c/script\\u003e');
    expect((html.match(/<script/g) ?? []).length).toBe(2); // leaflet.js + inline
  });
});

describe('buildLeafletHtml assets', () => {
  const props = { center: { latitude: 1, longitude: 2 }, markers: [] };
  it('pins the CDN files with subresource integrity', () => {
    const html = buildLeafletHtml(props, tileConfig, 14, colors, cdn);
    expect(html).toContain('integrity="sha256-AAAA" crossorigin="anonymous"');
    expect(html).toContain('integrity="sha256-BBBB" crossorigin="anonymous"');
  });
  it('serves the files from a local QA base without any third-party host and without a pin', () => {
    const local: LeafletAssets = { cssUrl: 'http://10.0.2.2:54800/leaflet/leaflet.css', jsUrl: 'http://10.0.2.2:54800/leaflet/leaflet.js', integrity: null };
    const html = buildLeafletHtml(props, tileConfig, 14, colors, local);
    expect(html).toContain('http://10.0.2.2:54800/leaflet/leaflet.js');
    expect(html).not.toContain('cdnjs.cloudflare.com');
    expect(html).not.toContain('integrity=');
  });
});

describe('parseSelectMessage', () => {
  it('accepts only well-formed select messages', () => {
    expect(parseSelectMessage('{"type":"select","id":"abc"}')).toBe('abc');
    expect(parseSelectMessage('{"type":"select","id":5}')).toBeNull();
    expect(parseSelectMessage('{"type":"other","id":"abc"}')).toBeNull();
    expect(parseSelectMessage('not json')).toBeNull();
  });
});

describe('default Leaflet assets', () => {
  it('are pinned to the exact files of the installed Leaflet package', () => {
    const dist = createRequire(import.meta.url).resolve('leaflet/dist/leaflet.js').replace(/leaflet\.js$/, '');
    const sri = (f: string) => `sha256-${createHash('sha256').update(readFileSync(dist + f)).digest('base64')}`;
    // (the test environment sets no EXPO_PUBLIC_LEAFLET_BASE_URL, so the defaults apply)
    expect(leafletAssets.integrity).toEqual({ css: sri('leaflet.css'), js: sri('leaflet.js') });
    expect(leafletAssets.jsUrl).toBe('https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js');
  });
});

describe('parseMapMessage', () => {
  it('accepts only the three known messages', () => {
    expect(parseMapMessage('{"type":"select","id":"a"}')).toEqual({ type: 'select', id: 'a' });
    expect(parseMapMessage('{"type":"tiles","loaded":3,"errored":1,"offline":true}')).toEqual({ type: 'tiles', loaded: 3, errored: 1, offline: true });
    expect(parseMapMessage('{"type":"library-error"}')).toEqual({ type: 'library-error' });
  });
  it('drops anything else and clamps bad counts', () => {
    for (const bad of ['', 'nope', 'null', '[]', '{"type":"navigate","url":"https://x"}', '{"type":"select","id":5}', 'x'.repeat(2001)]) expect(parseMapMessage(bad)).toBeNull();
    expect(parseMapMessage('{"type":"tiles","loaded":-4,"errored":"9","offline":"yes"}')).toEqual({ type: 'tiles', loaded: 0, errored: 0, offline: false });
  });
});

// The generated native page is run here against a fake Leaflet and DOM, so what the WebView would report is checked, not just the rule.
describe('native page tile reporting (executed against a fake Leaflet)', () => {
  type Tile = { z: number; loadedClass: boolean; inView: boolean; classList: { contains: (c: string) => boolean }; getBoundingClientRect: () => { left: number; right: number; top: number; bottom: number } };
  function harness() {
    const posted: Record<string, unknown>[] = [];
    const timers: { at: number; fn: () => void; id: number; dead?: boolean }[] = [];
    let now = 0;
    let nextId = 1;
    const tiles: Tile[] = [];
    const layerHandlers: Record<string, ((e?: unknown) => void)[]> = {};
    const mapHandlers: Record<string, (() => void)[]> = {};
    let zoom = 14;
    let online = true;
    const mk = (z: number, inView = true): Tile => {
      const t: Tile = { z, loadedClass: false, inView, classList: { contains: (c) => c === 'leaflet-tile-loaded' && t.loadedClass }, getBoundingClientRect: () => (t.inView ? { left: 10, right: 50, top: 10, bottom: 50 } : { left: 900, right: 940, top: 900, bottom: 940 }) };
      tiles.push(t);
      return t;
    };
    const chain: Record<string, unknown> = {};
    chain.addTo = () => chain;
    chain.bindTooltip = () => chain;
    chain.on = () => chain;
    const map = {
      setView: () => map,
      getZoom: () => zoom,
      invalidateSize: () => undefined,
      on: (names: string, fn: () => void) => { for (const n of names.split(' ')) (mapHandlers[n] ??= []).push(fn); return map; },
    };
    const layer = { on: (n: string, fn: (e?: unknown) => void) => { (layerHandlers[n] ??= []).push(fn); return layer; }, addTo: () => layer };
    const sandbox = {
      L: { map: () => map, tileLayer: () => layer, circleMarker: () => chain },
      document: { getElementById: () => ({ getBoundingClientRect: () => ({ left: 0, right: 300, top: 0, bottom: 300 }), querySelectorAll: () => ({ forEach: (cb: (t: Tile) => void) => tiles.forEach(cb) }) }), createElement: () => ({}) },
      window: { ReactNativeWebView: { postMessage: (m: string) => posted.push(JSON.parse(m)) }, addEventListener: () => undefined },
      navigator: { get onLine() { return online; } },
      setTimeout: (fn: () => void, ms: number) => { const t = { at: now + ms, fn, id: nextId++ }; timers.push(t); return t.id; },
      clearTimeout: (id: number) => { const t = timers.find((x) => x.id === id); if (t) t.dead = true; },
      WeakMap,
      WeakSet,
      JSON,
      Math,
    };
    const html = buildLeafletHtml({ center: { latitude: 44.5, longitude: -109 }, markers: [] }, tileConfig, 14, colors, cdn);
    const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!).pop()!;
    new Function(...Object.keys(sandbox), script)(...Object.values(sandbox));
    const fire = (n: string, e?: unknown) => (layerHandlers[n] ?? []).forEach((h) => h(e));
    const advance = (ms: number) => {
      now += ms;
      for (const t of [...timers].sort((a, b) => a.at - b.at)) if (!t.dead && t.at <= now) { t.dead = true; t.fn(); }
    };
    return {
      posted,
      advance,
      load: (z = 14, inView = true) => { const t = mk(z, inView); t.loadedClass = true; fire('tileload', { tile: t, coords: { z } }); return t; },
      fail: (z = 14, inView = true) => { const t = mk(z, inView); fire('tileerror', { tile: t, coords: { z } }); return t; },
      reload: (t: Tile) => { t.loadedClass = true; fire('tileload', { tile: t, coords: { z: t.z } }); },
      start: () => fire('loading'),
      done: () => fire('load'),
      zoomTo: (z: number) => { zoom = z; (mapHandlers.zoomend ?? []).forEach((h) => h()); },
      setOnline: (v: boolean) => { online = v; },
      last: () => posted[posted.length - 1],
    };
  }

  it('one tile loaded then twelve failed reports the failures (not only the first success)', () => {
    const h = harness();
    h.start(); h.load();
    for (let i = 0; i < 12; i++) h.fail();
    h.advance(200);
    expect(h.last()).toEqual({ type: 'tiles', loaded: 1, errored: 12, offline: false });
  });
  it('after a zoom, cached tiles of the old zoom do not count, so a fully failing new view is an error', () => {
    const h = harness();
    h.start(); h.load(); h.load(); h.advance(200);
    expect(h.last()).toMatchObject({ loaded: 2, errored: 0 });
    h.zoomTo(15); h.start(); h.fail(15); h.fail(15); h.advance(200);
    expect(h.last()).toEqual({ type: 'tiles', loaded: 0, errored: 2, offline: false });
  });
  it('tiles outside the viewport are ignored, and a retried tile that loads clears its failure (no latch)', () => {
    const h = harness();
    h.start(); h.fail(14, false); const bad = h.fail(); h.load(); h.advance(200);
    expect(h.last()).toMatchObject({ loaded: 1, errored: 1 });
    h.reload(bad); h.advance(200);
    expect(h.last()).toMatchObject({ loaded: 2, errored: 0 });
  });
  it('tiles that never answer are reported as missing after the time limit, and the report goes online/offline with the connection', () => {
    const h = harness();
    h.start(); h.load(); h.advance(200);
    h.advance(10000); h.advance(200);
    expect(h.last()).toMatchObject({ loaded: 1, errored: 1 });
    h.setOnline(false); h.done(); h.advance(200);
    expect(h.last()).toMatchObject({ offline: true });
  });
});
