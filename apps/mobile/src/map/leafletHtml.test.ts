/// <reference types="node" />
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { leafletAssets, tileConfig, type LeafletAssets } from './config';
import type { MapLayer } from './layers';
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
    expect(parseMapMessage('{"type":"select","page":0,"id":"a"}')).toEqual({ type: 'select', page: 0, id: 'a' });
    expect(parseMapMessage('{"type":"tiles","page":0,"layer":"street","seq":0,"loaded":3,"errored":1,"offline":true}')).toEqual({ type: 'tiles', page: 0, layer: 'street', seq: 0, loaded: 3, errored: 1, offline: true });
    expect(parseMapMessage('{"type":"library-error","page":0}')).toEqual({ type: 'library-error', page: 0 });
  });
  it('drops anything else and clamps bad counts', () => {
    for (const bad of ['', 'nope', 'null', '[]', '{"type":"navigate","url":"https://x"}', '{"type":"select","id":5}', 'x'.repeat(2001), '{"type":"tiles","loaded":1,"errored":0,"offline":false}', '{"type":"tiles","layer":"terrain","seq":0,"loaded":1,"errored":0,"offline":false}']) expect(parseMapMessage(bad)).toBeNull();
    expect(parseMapMessage('{"type":"tiles","page":0,"layer":"street","seq":0,"loaded":-4,"errored":"9","offline":"yes"}')).toEqual({ type: 'tiles', page: 0, layer: 'street', seq: 0, loaded: 0, errored: 0, offline: false });
  });
});

// The generated native page is run here against a fake Leaflet and DOM, so what the WebView would report is checked, not just the rule.
describe('native page tile reporting (executed against a fake Leaflet)', () => {
  type Tile = { z: number; state: 'loaded' | 'failed' | 'pending'; inView: boolean; started: number; classList: { contains: (c: string) => boolean }; getBoundingClientRect: () => { left: number; right: number; top: number; bottom: number } };
  function harness(opts?: { numbered?: boolean; satellite?: MapLayer | null; layer?: 'street' | 'satellite'; seq?: number; page?: number }) {
    const posted: Record<string, unknown>[] = [];
    const timers: { at: number; fn: () => void; id: number; dead?: boolean }[] = [];
    let now = 1000;
    let nextId = 1;
    const tiles: Tile[] = [];
    // Every tile layer the page creates, with its own handlers. `off()` is only RECORDED (handlers stay), so a test can still deliver a
    // late event from a replaced layer and prove the page itself ignores it, not just the library.
    type FakeLayer = { url: string; maxZoom: number; attribution: string; handlers: Record<string, ((e?: unknown) => void)[]>; offCalled: boolean; removed: boolean; added: boolean; on: (n: string | Record<string, (e?: unknown) => void>, fn?: (e?: unknown) => void) => FakeLayer; off: (hs?: unknown) => FakeLayer; addTo: () => FakeLayer };
    const layers: FakeLayer[] = [];
    let maxZoomSet: number | null = null;
    const mapHandlers: Record<string, (() => void)[]> = {};
    let zoom = 14;
    let online = true;
    const chain: Record<string, unknown> = {};
    chain.addTo = () => chain;
    chain.bringToBack = () => chain;
    chain.setLatLngs = () => chain;
    chain.bindTooltip = () => chain;
    chain.on = () => chain;
    const element = () => {
      const attributes: Record<string,string> = {};
      return { attributes, style: { display: '', outline: '' }, textContent: '',
        setAttribute: (name: string, value: string) => { attributes[name] = value; } };
    };
    type NodeStub = ReturnType<typeof element>;
    const notices: NodeStub[] = [];
    const digits: NodeStub[] = [];
    const point = (x: number, y: number) => ({ x, y,
      distanceTo: (other: {x: number; y: number}) => Math.hypot(x-other.x, y-other.y) });
    let width = 288;
    const map = {
      fitBounds: () => undefined,
      getContainer: () => ({ appendChild: (node: NodeStub) => notices.push(node) }),
      getSize: () => point(width, 90),
      getBounds: () => ({ contains: () => true }),
      latLngToContainerPoint: () => point(144, 45),
      containerPointToLatLng: (p: unknown) => p,
      setView: () => map,
      setMaxZoom: (z: number) => { maxZoomSet = z; if (zoom > z) zoom = z; return map; },
      removeLayer: (l: FakeLayer) => { l.removed = true; for (const t of tiles.splice(0)) void t; return map; },
      getZoom: () => zoom,
      invalidateSize: () => undefined,
      on: (names: string, fn: () => void) => { for (const n of names.split(' ')) (mapHandlers[n] ??= []).push(fn); return map; },
    };
    const makeLayer = (url: string, opts: { maxZoom: number; attribution: string }): FakeLayer => {
      const l: FakeLayer = {
        url,
        maxZoom: opts.maxZoom,
        attribution: opts.attribution,
        handlers: {},
        offCalled: false,
        removed: false,
        added: false,
        on: (n: string | Record<string, (e?: unknown) => void>, fn?: (e?: unknown) => void) => {
          if (typeof n === 'string') (l.handlers[n] ??= []).push(fn!);
          else for (const [k, f] of Object.entries(n)) (l.handlers[k] ??= []).push(f);
          return l;
        },
        off: (hs?: unknown) => { l.offCalled = hs !== undefined; return l; }, // a bare off() would strip Leaflet's own handlers, so the page must pass ITS handlers
        addTo: () => { l.added = true; return l; },
      };
      layers.push(l);
      return l;
    };
    const sandbox = {
      L: { map: () => map, tileLayer: makeLayer, point, divIcon: () => ({}), polyline: () => chain,
        circleMarker: () => {
          const path = element();
          const circle = { ...chain, addTo: () => circle, getElement: () => path,
            getLatLng: () => [44.5,-109], setLatLng: () => undefined, setStyle: () => undefined };
          return circle;
        },
        marker: () => {
          const digit = element();
          digits.push(digit);
          return { addTo: () => ({ getElement: () => digit, setLatLng: () => undefined }) };
        } },
      document: { getElementById: () => ({ getBoundingClientRect: () => ({ left: 0, right: 300, top: 0, bottom: 300 }), querySelectorAll: () => ({ forEach: (cb: (t: Tile) => void) => tiles.forEach(cb) }) }), createElement: element },
      window: { __selectPin: undefined as unknown as (index: number) => void, __setLayer: undefined as unknown as (id: string, seq: number) => void, ReactNativeWebView: { postMessage: (m: string) => posted.push(JSON.parse(m)) }, addEventListener: () => undefined },
      navigator: { get onLine() { return online; } },
      Date: { now: () => now },
      setTimeout: (fn: () => void, ms: number) => { const t = { at: now + ms, fn, id: nextId++ }; timers.push(t); return t.id; },
      clearTimeout: (id: number) => { const t = timers.find((x) => x.id === id); if (t) t.dead = true; },
      WeakMap,
      WeakSet,
      JSON,
      Math,
    };
    const html = buildLeafletHtml({ center: { latitude: 44.5, longitude: -109 }, markers: opts?.numbered ?
      Array.from({ length: 12 }, (_, i) => ({ id: String(i), label: String(i+1),
        selected: i === 0, coordinates: {latitude: 44.5, longitude: -109} })) : [] }, tileConfig, 14, colors, cdn, opts);
    const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!).pop()!;
    new Function(...Object.keys(sandbox), script)(...Object.values(sandbox));
    const current = () => layers[layers.length - 1]!;
    const fire = (n: string, e?: unknown) => (current().handlers[n] ?? []).forEach((h) => h(e));
    const fireOn = (l: FakeLayer, n: string, e?: unknown) => (l.handlers[n] ?? []).forEach((h) => h(e));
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
      notices, digits, select: sandbox.window.__selectPin,
      resize: (w: number) => { width = w; (mapHandlers.resize ?? []).forEach(fn => fn()); },
      posted,
      layers,
      current,
      fireOn,
      maxZoomSet: () => maxZoomSet,
      switchTo: (id: string, seq: number) => sandbox.window.__setLayer(id, seq),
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
  it('limits the notice to numbered maps and prioritizes a selected overflow pin', () => {
    expect(harness().notices).toHaveLength(0);
    const h = harness({ numbered: true });
    expect(h.notices[0]?.attributes.role).toBe('status');
    expect(h.notices[0]?.textContent).toBe('7 more in list');
    expect(h.digits[11]?.style.display).toBe('none');
    h.select(11);
    expect(h.digits[11]?.style.display).toBe('');
    expect(h.digits[11]?.style.outline).toContain('solid');
    expect(h.digits.filter(n => n.style.display === 'none')).toHaveLength(7);
    expect(h.notices[0]?.textContent).toBe('7 more in list');
    h.resize(240);
    expect(h.notices[0]?.textContent).toBe('8 more in list');
    expect(h.digits[11]?.style.display).toBe('');
  });

  const LIMIT = 10000;

  it('one tile loaded then twelve failed reports the failures (not only the first success)', () => {
    const h = harness();
    h.load();
    for (let i = 0; i < 12; i++) h.fail();
    h.advance(200);
    expect(h.last()).toEqual({ type: 'tiles', page: 0, layer: 'street', seq: 0, loaded: 1, errored: 12, offline: false });
  });
  it('after a zoom, cached tiles of the old zoom do not count, so a fully failing new view is an error', () => {
    const h = harness();
    h.load(); h.load(); h.advance(200);
    expect(h.last()).toMatchObject({ loaded: 2, errored: 0 });
    h.zoomTo(15); h.fail(15); h.fail(15); h.advance(200);
    expect(h.last()).toEqual({ type: 'tiles', page: 0, layer: 'street', seq: 0, loaded: 0, errored: 2, offline: false });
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
    expect(h.last()).toEqual({ type: 'tiles', page: 0, layer: 'street', seq: 0, loaded: 0, errored: 0, offline: false });
    h.advance(LIMIT);
    expect(h.last()).toEqual({ type: 'tiles', page: 0, layer: 'street', seq: 0, loaded: 0, errored: 3, offline: false });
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
    expect(h.last()).toEqual({ type: 'tiles', page: 0, layer: 'street', seq: 0, loaded: 1, errored: 2, offline: false }); // partial once the limit passes
    h.finish(b); h.advance(300);
    expect(h.last()).toEqual({ type: 'tiles', page: 0, layer: 'street', seq: 0, loaded: 2, errored: 1, offline: false }); // the third is still missing
    h.advance(30000);
    expect(h.last()).toEqual({ type: 'tiles', page: 0, layer: 'street', seq: 0, loaded: 2, errored: 1, offline: false }); // and stays missing, 30 s later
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
  const SAT: MapLayer = { id: 'satellite', label: 'Satellite', urlTemplate: 'https://imagery.example/{z}/{x}/{y}.jpg', attribution: 'Imagery', maxZoom: 16, placeholder: false };
  it('switching layers replaces the tile layer, clamps the zoom to the new layer and stamps reports with the layer and switch number', () => {
    const h = harness({ satellite: SAT });
    h.load(); h.advance(200);
    expect(h.last()).toMatchObject({ layer: 'street', seq: 0, loaded: 1 });
    h.zoomTo(18);
    h.switchTo('satellite', 1);
    expect(h.layers).toHaveLength(2);
    expect(h.layers[0]).toMatchObject({ offCalled: true, removed: true });
    expect(h.layers[1]).toMatchObject({ url: SAT.urlTemplate, maxZoom: 16, added: true });
    expect(h.maxZoomSet()).toBe(16);
    expect(h.zoom()).toBe(16); // current view kept, only lowered because the layer cannot go further
    h.advance(200);
    expect(h.last()).toEqual({ type: 'tiles', page: 0, layer: 'satellite', seq: 1, loaded: 0, errored: 0, offline: false });
  });
  it('a loaded old layer cannot hide a failing new one, and the old failure cannot poison a good new one', () => {
    const h = harness({ satellite: SAT });
    h.load(); h.load(); h.advance(200);
    h.switchTo('satellite', 1);
    h.fail(14); h.fail(14); h.advance(200);
    expect(h.last()).toMatchObject({ layer: 'satellite', seq: 1, loaded: 0, errored: 2 });
    h.switchTo('street', 2);
    h.load(14); h.advance(200);
    expect(h.last()).toMatchObject({ layer: 'street', seq: 2, loaded: 1, errored: 0 });
  });
  it('late events from a replaced layer are ignored by the page itself (not only removed from the library)', () => {
    const h = harness({ satellite: SAT });
    const old = h.current();
    h.switchTo('satellite', 1);
    h.advance(200);
    const before = h.posted.length;
    const t = { z: 14, state: 'failed' as const, inView: true, started: h.now(), classList: { contains: () => false }, getBoundingClientRect: () => ({ left: 10, right: 50, top: 10, bottom: 50 }) };
    h.fireOn(old, 'tileerror', { tile: t, coords: { z: 14 } });
    h.advance(1000);
    expect(h.posted.length).toBe(before);
    expect(h.last()).toMatchObject({ layer: 'satellite', errored: 0 });
  });
  it('a hung new layer is reported by its own age and switching back recovers', () => {
    const h = harness({ satellite: SAT });
    h.load(); h.advance(200);
    h.switchTo('satellite', 1);
    h.begin(14); h.advance(LIMIT + 200);
    expect(h.last()).toMatchObject({ layer: 'satellite', seq: 1, loaded: 0, errored: 1 });
    h.switchTo('street', 2);
    h.load(14); h.advance(200);
    expect(h.last()).toMatchObject({ layer: 'street', seq: 2, loaded: 1, errored: 0 });
  });
  it('every report carries the page identity, and the page says it is ready on which layer and switch', () => {
    const h = harness({ satellite: SAT, layer: 'satellite', seq: 4, page: 17 });
    h.load(); h.advance(200);
    expect(h.posted.every((m) => m.page === 17)).toBe(true);
    expect(h.posted.find((m) => m.type === 'ready')).toEqual({ type: 'ready', page: 17, layer: 'satellite', seq: 4 });
    expect(h.last()).toMatchObject({ type: 'tiles', page: 17, layer: 'satellite', seq: 4 });
  });
  it('the page can be moved to another layer once it exists (the resync an app sends after a "ready" that is out of date)', () => {
    const h = harness({ satellite: SAT, page: 3 });
    h.switchTo('satellite', 2);
    h.load(14); h.advance(200);
    expect(h.last()).toMatchObject({ type: 'tiles', page: 3, layer: 'satellite', seq: 2, loaded: 1 });
  });
  it('a request for an unknown layer changes nothing', () => {
    const h = harness({ satellite: SAT });
    h.switchTo('terrain', 1);
    expect(h.layers).toHaveLength(1);
    const solo = harness();
    solo.switchTo('satellite', 1);
    expect(solo.layers).toHaveLength(1);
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

describe('native page layer switching (executed against a fake Leaflet)', () => {
  const sat: MapLayer = { id: 'satellite', label: 'Satellite', urlTemplate: 'https://imagery.example/{z}/{x}/{y}.jpg', attribution: 'Imagery © <a href="https://imagery.example/terms">Example</a>', maxZoom: 16, placeholder: false };
  const props = { center: { latitude: 44.5, longitude: -109 }, markers: [] };
  const run = (extra?: { satellite?: MapLayer | null; layer?: 'street' | 'satellite'; seq?: number }) => {
    const html = buildLeafletHtml(props, tileConfig, 14, colors, cdn, extra);
    return html;
  };
  it('without a satellite layer the page carries only street and ignores a request for satellite', () => {
    const html = run();
    expect(html).not.toContain('satellite');
    expect(html).not.toContain('imagery.example');
  });
  it('embeds the satellite layer with its own attribution, escaped, and never a fallback URL', () => {
    const html = run({ satellite: sat });
    expect(html).toContain('imagery.example/{z}/{x}/{y}.jpg');
    expect(html).toContain('rel=\\"noopener noreferrer\\"');
    // the street layer is still there and is still the default
    expect(html).toContain('"layer":"street"');
  });
  it('a hostile attribution cannot add markup to the page or the map', () => {
    const evil: MapLayer = { ...sat, attribution: '<img src=x onerror=alert(1)></script><script>alert(2)</script> ok' };
    const html = run({ satellite: evil });
    expect(html).not.toContain('</script><script>alert(2)');
    expect((html.match(/<script/g) ?? []).length).toBe(2);
    expect(html).not.toMatch(/<img src=x/);
  });
  it('starts on the requested layer only when it is configured', () => {
    expect(run({ satellite: sat, layer: 'satellite', seq: 3 })).toContain('"layer":"satellite","seq":3');
    expect(run({ layer: 'satellite' })).toContain('"layer":"street"');
  });
});
