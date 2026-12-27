import { describe, expect, it } from 'vitest';
import { clampZoom, getChosenLayer, layerList, layerSwitch, resolveLayers, safeAttributionHtml, SATELLITE_DEFAULT_MAX_ZOOM, setChosenLayer } from './layers';

const SAT = 'https://imagery.example/{z}/{x}/{y}.jpg';
const OK = { satelliteUrl: SAT, satelliteAttribution: 'Imagery © <a href="https://imagery.example/terms">Example</a>' };

describe('resolveLayers', () => {
  it('has only street, and no problem, when no satellite source is configured (no dead toggle)', () => {
    const r = resolveLayers({});
    expect(r.satellite).toBeNull();
    expect(r.satelliteProblem).toBeNull();
    expect(layerList(r).map((l) => l.id)).toEqual(['street']);
    expect(resolveLayers({ satelliteUrl: '   ' }).satellite).toBeNull();
  });
  it('keeps the street defaults and the street QA placeholder flag', () => {
    expect(resolveLayers({}).street).toMatchObject({ id: 'street', label: 'Street', maxZoom: 19, placeholder: false });
    expect(resolveLayers({}).street.urlTemplate).toContain('tile.openstreetmap.org');
    expect(resolveLayers({ streetUrl: 'http://127.0.0.1:1/t/{z}/{x}/{y}.png', streetAttribution: 'QA', streetPlaceholder: '1' }).street).toMatchObject({ placeholder: true, attribution: 'QA' });
  });
  it('offers satellite only with its own URL AND its own non-empty attribution, with an explicit maxZoom', () => {
    const r = resolveLayers(OK);
    expect(r.satellite).toMatchObject({ id: 'satellite', label: 'Satellite', urlTemplate: SAT, maxZoom: SATELLITE_DEFAULT_MAX_ZOOM, placeholder: false });
    expect(layerList(r).map((l) => l.id)).toEqual(['street', 'satellite']);
    expect(resolveLayers({ ...OK, satelliteMaxZoom: '16' }).satellite?.maxZoom).toBe(16);
  });
  it('never borrows the street attribution or URL for the satellite layer', () => {
    const r = resolveLayers({ streetUrl: 'https://tiles.example/{z}/{x}/{y}.png', streetAttribution: 'Street credit', satelliteUrl: SAT });
    expect(r.satellite).toBeNull();
    expect(r.satelliteProblem).toBe('attribution-missing');
  });
  it.each([
    ['empty attribution', { satelliteUrl: SAT, satelliteAttribution: '' }, 'attribution-missing'],
    ['whitespace attribution', { satelliteUrl: SAT, satelliteAttribution: '   ' }, 'attribution-missing'],
    ['markup-only attribution', { satelliteUrl: SAT, satelliteAttribution: '<a href="https://x.example"></a>' }, 'attribution-missing'],
    ['no placeholders', { ...OK, satelliteUrl: 'https://imagery.example/tile.jpg' }, 'invalid-url'],
    ['a missing {y}', { ...OK, satelliteUrl: 'https://imagery.example/{z}/{x}.jpg' }, 'invalid-url'],
    ['plain http to a real host', { ...OK, satelliteUrl: 'http://imagery.example/{z}/{x}/{y}.jpg' }, 'invalid-url'],
    ['a non-URL', { ...OK, satelliteUrl: 'not a url {z}{x}{y}' }, 'invalid-url'],
    ['a javascript: URL', { ...OK, satelliteUrl: 'javascript:alert({z}{x}{y})' }, 'invalid-url'],
    ['credentials in the URL', { ...OK, satelliteUrl: 'https://u:p@imagery.example/{z}/{x}/{y}.jpg' }, 'invalid-url'],
    ['maxZoom not a number', { ...OK, satelliteMaxZoom: 'high' }, 'invalid-max-zoom'],
    ['maxZoom too large', { ...OK, satelliteMaxZoom: '40' }, 'invalid-max-zoom'],
    ['maxZoom fractional', { ...OK, satelliteMaxZoom: '16.5' }, 'invalid-max-zoom'],
  ])('rejects %s (no satellite layer, street unaffected)', (_n, env, problem) => {
    const r = resolveLayers(env);
    expect(r.satellite).toBeNull();
    expect(r.satelliteProblem).toBe(problem);
    expect(r.street.id).toBe('street');
  });
  it('allows plain http only for a loopback / emulator QA mock, and marks QA placeholders honestly', () => {
    const r = resolveLayers({ satelliteUrl: 'http://127.0.0.1:54800/sat/{z}/{x}/{y}.png', satelliteAttribution: 'QA mock imagery', satellitePlaceholder: '1' });
    expect(r.satellite).toMatchObject({ placeholder: true });
    expect(resolveLayers({ satelliteUrl: 'http://10.0.2.2:54800/sat/{z}/{x}/{y}.png', satelliteAttribution: 'QA' }).satellite).not.toBeNull();
  });
  it('never echoes a configured URL or attribution in the problem it reports', () => {
    const r = resolveLayers({ satelliteUrl: 'https://u:p@secret-host.example/{z}/{x}/{y}.jpg', satelliteAttribution: 'x' });
    expect(JSON.stringify(r.satelliteProblem)).not.toMatch(/secret|host|u:p/);
  });
});

describe('safeAttributionHtml', () => {
  it('keeps plain text and https links, with noopener', () => {
    expect(safeAttributionHtml('© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors')).toBe(
      '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
    );
    expect(safeAttributionHtml('&copy; Example &amp; Co')).toBe('&copy; Example &amp; Co');
  });
  it.each([
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '<a href="javascript:alert(1)">x</a>',
    '<a href="http://insecure.example">x</a>',
    '<a href="https://ok.example" onclick="alert(1)">x</a>',
    '<a href="https://ok.example"><b>x</b></a>',
    '"><svg onload=alert(1)>',
  ])('turns %s into inert text', (bad) => {
    const out = safeAttributionHtml(bad);
    expect(out).not.toMatch(/<(?!a href="https:\/\/|\/a>)/);
    // whatever remains as markup is only an https anchor; everything else is escaped text, so no handler or script can run
    const tags = out.match(/<[^>]*>/g) ?? [];
    for (const t of tags) expect(t).toMatch(/^(<a href="https:\/\/[^"<>]*" target="_blank" rel="noopener noreferrer">|<\/a>)$/);
  });
  it('escapes a stray ampersand and quotes', () => {
    expect(safeAttributionHtml('A & B "q"')).toBe('A &amp; B &quot;q&quot;');
  });
});

describe('layer helpers', () => {
  it('clamps a zoom to what the selected layer supports and never raises it', () => {
    expect(clampZoom(18, { maxZoom: 16 })).toBe(16);
    expect(clampZoom(12, { maxZoom: 16 })).toBe(12);
    expect(clampZoom(19, { maxZoom: 19 })).toBe(19);
  });
  it('remembers the chosen layer in memory, and falls back to street when it is not offered', () => {
    const both = layerList(resolveLayers(OK));
    const solo = layerList(resolveLayers({}));
    expect(getChosenLayer(both)).toBe('street');
    setChosenLayer('satellite');
    expect(getChosenLayer(both)).toBe('satellite');
    expect(getChosenLayer(solo)).toBe('street');
    setChosenLayer('street');
  });
});

describe('layerSwitch (choosing a layer)', () => {
  const both = layerList(resolveLayers(OK));
  it('choosing the layer that is already shown is a no-op (null), for either layer', () => {
    expect(layerSwitch('street', 'street', both)).toBeNull();
    expect(layerSwitch('satellite', 'satellite', both)).toBeNull();
  });
  it('choosing the other layer returns it; an unoffered layer is a no-op', () => {
    expect(layerSwitch('street', 'satellite', both)?.id).toBe('satellite');
    expect(layerSwitch('satellite', 'street', both)?.id).toBe('street');
    expect(layerSwitch('street', 'satellite', layerList(resolveLayers({})))).toBeNull();
  });
});
