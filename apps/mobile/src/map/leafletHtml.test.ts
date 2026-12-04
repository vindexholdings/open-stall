/// <reference types="node" />
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { leafletAssets, tileConfig, type LeafletAssets } from './config';
import { buildLeafletHtml, parseMapMessage, parseSelectMessage } from './leafletHtml';
import { summarizeTiles } from './tileStatus';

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
  type Tile = { z: number; state: 'loaded' | 'failed' | 'pending'; inView: boolean; started: number; classList: { contains: (c: string) => boolean }; getBoundingClientRect: () => { left: number; right: number; top: number; bottom: number } };
  function harness() {
    const posted: Record<string, unknown>[] = [];
    const timers: { at: number; fn: () => void; id: number; dead?: boolean }[] = [];
    let now = 1000;
    let nextId = 1;
    const tiles: Tile[] = [];
    const layerHandlers: Record<string, ((e?: unknown) => void)[]> = {};
    const mapHandlers: Record<string, (() => void)[]> = {};
    let zoom = 14;
    let online = true;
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
      Date: { now: () => now },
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
    // advance() runs timers in order, including ones that earlier timers schedule inside the window.
    const advance = (ms: number) => {
      const end = now + ms;
      for (;;) {
        const due = timers.filter((t) => !t.dead && t.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        now = Math.max(now, due.at);
        due.dead = true;
        due.fn();
      }
      now = end;
    };
    const begin = (z = 14, inView = true): Tile => {
      const t: Tile = { z, state: 'pending', inView, started: now, classList: { contains: (c) => c === 'leaflet-tile-loaded' && t.state === 'loaded' }, getBoundingClientRect: () => (t.inView ? { left: 10, right: 50, top: 10, bottom: 50 } : { left: 900, right: 940, top: 900, bottom: 940 }) };
      tiles.push(t);
      fire('tileloadstart', { tile: t, coords: { z } });
      return t;
    };
    const finish = (t: Tile) => { t.state = 'loaded'; fire('tileload', { tile: t, coords: { z: t.z } }); };
    const breakIt = (t: Tile) => { t.state = 'failed'; fire('tileerror', { tile: t, coords: { z: t.z } }); };
    return {
      posted,
      advance,
      begin,
      finish,
      breakIt,
      load: (z = 14, inView = true) => { const t = begin(z, inView); finish(t); return t; },
      fail: (z = 14, inView = true) => { const t = begin(z, inView); breakIt(t); return t; },
      zoomTo: (z: number) => { zoom = z; (mapHandlers.zoomend ?? []).forEach((h) => h()); },
      setOnline: (v: boolean) => { online = v; (mapHandlers.moveend ?? []).forEach((h) => h()); },
      samples: () => tiles.map((t) => ({ zoom: t.z, inView: t.inView, state: t.state, startedAt: t.started })),
      zoom: () => zoom,
      now: () => now,
      last: () => posted[posted.length - 1],
    };
  }
  const LIMIT = 10000;

  it('one tile loaded then twelve failed reports the failures (not only the first success)', () => {
    const h = harness();
    h.load();
    for (let i = 0; i < 12; i++) h.fail();
    h.advance(200);
    expect(h.last()).toEqual({ type: 'tiles', loaded: 1, errored: 12, offline: false });
  });
  it('after a zoom, cached tiles of the old zoom do not count, so a fully failing new view is an error', () => {
    const h = harness();
    h.load(); h.load(); h.advance(200);
    expect(h.last()).toMatchObject({ loaded: 2, errored: 0 });
    h.zoomTo(15); h.fail(15); h.fail(15); h.advance(200);
    expect(h.last()).toEqual({ type: 'tiles', loaded: 0, errored: 2, offline: false });
  });
  it('tiles outside the viewport are ignored, and a retried tile that loads clears its failure (no latch)', () => {
    const h = harness();
    h.fail(14, false); const bad = h.fail(); h.load(); h.advance(200);
    expect(h.last()).toMatchObject({ loaded: 1, errored: 1 });
    h.finish(bad); h.advance(200);
    expect(h.last()).toMatchObject({ loaded: 2, errored: 0 });
  });
  it('success, then a wholly pending viewport: the old success is REPLACED (0 loaded), then the hung tiles are reported missing by their own age', () => {
    const h = harness();
    h.load(); h.load(); h.advance(200);
    expect(h.last()).toMatchObject({ loaded: 2, errored: 0 });
    h.zoomTo(15); h.begin(15); h.begin(15); h.begin(15); h.advance(200);
    expect(h.last()).toEqual({ type: 'tiles', loaded: 0, errored: 0, offline: false });
    h.advance(LIMIT);
    expect(h.last()).toEqual({ type: 'tiles', loaded: 0, errored: 3, offline: false });
  });
  it('an empty viewport (a zoom before any tile exists) reports nothing loaded rather than keeping the last view', () => {
    const h = harness();
    h.load(); h.advance(200);
    h.zoomTo(16); h.advance(200);
    expect(h.last()).toMatchObject({ loaded: 0, errored: 0 });
  });
  it('partial completion with another hung visible tile: finishing other tiles never clears the hung one', () => {
    const h = harness();
    const a = h.begin(); const b = h.begin(); h.begin(); // c hangs
    h.advance(1000); h.finish(a); h.finish(b); h.advance(200);
    expect(h.last()).toMatchObject({ loaded: 2, errored: 0 }); // c is still within its time limit
    h.advance(LIMIT);
    expect(h.last()).toMatchObject({ loaded: 2, errored: 1 }); // c has hung past its own limit
    const d = h.begin(); h.finish(d); h.advance(300); // unrelated tiles complete later
    expect(h.last()).toMatchObject({ loaded: 3, errored: 1 });
    const e = h.begin(); h.breakIt(e); h.advance(300);
    expect(h.last()).toMatchObject({ loaded: 3, errored: 2 });
  });
  it('Work’s late-success sequence: 3 visible pending, 1st succeeds, past the limit, 2nd succeeds, 3rd never answers: stays missing, not ready', () => {
    const h = harness();
    const a = h.begin(); const b = h.begin(); h.begin();
    h.advance(500); h.finish(a);
    h.advance(LIMIT + 100);
    expect(h.last()).toEqual({ type: 'tiles', loaded: 1, errored: 2, offline: false }); // partial once the limit passes
    h.finish(b); h.advance(300);
    expect(h.last()).toEqual({ type: 'tiles', loaded: 2, errored: 1, offline: false }); // the third is still missing
    h.advance(30000);
    expect(h.last()).toEqual({ type: 'tiles', loaded: 2, errored: 1, offline: false }); // and stays missing, 30 s later
  });
  it('recovery: a hung tile that finally loads, or leaves the view, stops counting', () => {
    const h = harness();
    const c = h.begin(); h.load(); h.advance(LIMIT + 300);
    expect(h.last()).toMatchObject({ loaded: 1, errored: 1 });
    h.finish(c); h.advance(300);
    expect(h.last()).toMatchObject({ loaded: 2, errored: 0 });
    const h2 = harness();
    h2.begin(); h2.load(); h2.advance(LIMIT + 300);
    expect(h2.last()).toMatchObject({ loaded: 1, errored: 1 });
    h2.zoomTo(15); h2.load(15); h2.advance(300);
    expect(h2.last()).toMatchObject({ loaded: 1, errored: 0 });
  });
  it('the report follows the connection', () => {
    const h = harness();
    h.load(); h.advance(200);
    h.setOnline(false); h.advance(200);
    expect(h.last()).toMatchObject({ offline: true });
  });
  it('the page and the shared rule (summarizeTiles) agree on every step of a mixed scenario', () => {
    const h = harness();
    const steps: (() => void)[] = [
      () => { h.load(); h.fail(); h.begin(); },
      () => h.advance(LIMIT + 50),
      () => { h.zoomTo(15); h.begin(15); h.load(15); },
      () => h.advance(LIMIT + 50),
      () => { h.fail(15, false); h.fail(15); },
    ];
    for (const step of steps) {
      step();
      h.advance(300);
      const want = summarizeTiles(h.samples(), h.zoom(), h.now(), LIMIT);
      expect(h.last()).toMatchObject({ loaded: want.loaded, errored: want.errored });
    }
  });
});
