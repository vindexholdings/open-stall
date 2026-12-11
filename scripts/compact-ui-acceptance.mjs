// BR-11A acceptance checks, run by scripts/e2e-compact-ui.mjs (default AFTER phase) against the same fixture and viewport as the BEFORE capture.
// The context carries the harness helpers; every check here is a rendered-browser assertion, not a source grep.

export async function runAcceptance(ctx) {
  const { base, newPage, check, record, ROWS, ID, requests, scaleText, openNearby, shot } = ctx;
  const LIB = ROWS[0];

  // ---- Nearby 390x844: at least three usable places above the bottom navigation, no duplicated featured row
  const n = record['nearby-390'];
  check(n.usableAboveNav.length >= 3, `Nearby 390x844: at least 3 unique places are usable above the bottom nav (${n.usableAboveNav.length}: ${n.usableAboveNav.join(', ')})`, JSON.stringify(n.usableAboveNav));
  check(n.rows.every((r) => r.top !== undefined) && new Set(n.rows.map((r) => r.name)).size === n.rows.length, 'Nearby: every place appears once (the closest match is the featured first row, not a duplicate card)');
  console.log(`INFO Nearby: the first place name sits at ${n.firstRowTop} px (BEFORE measured the hero card name at 204 px, which was one of only 1 usable place; the filter/search/switch controls above it are unchanged)`);
  check(n.scrollHeight > 0 && n.scrollHeight < 1649, `Nearby: the list is shorter than before (${n.scrollHeight} px vs 1649 px before)`);
  const n320 = record['nearby-320'];
  check(n320.usableAboveNav.length >= 1, `Nearby 320x640: at least one place is usable above the nav (${n320.usableAboveNav.length})`);
  const n200 = record['nearby-390-text200'];
  check(n200.rows.every((r) => r.dirH === null || r.dirH >= 44) && n200.rows[0].boxHeight < 600, `Nearby at 200% text: Directions keeps its 44 px target and the featured row reflows (${n200.rows[0].boxHeight} px tall; ${n200.usableAboveNav.length} usable above the nav, BEFORE also 0)`);

  // ---- Detail 390x844: name, Check In and Navigate above the fold; map deferred; targets 44 px
  const d = record['detail-390'];
  check(d.nameAboveFold && d.checkInAboveFold && d.directionsAboveFold, `Detail 390x844: name, Check In and external Directions are all above the fold (checkIn bottom ${d.checkIn?.bottom}, nav top ${d.navTop})`, JSON.stringify(d));
  check(d.checkIn && d.checkIn.height < 56 && d.checkIn.height >= 44, `Detail: Check In is moderate (${d.checkIn?.height} px; was 56 px before) and still at least 44 px`);
  check(!d.anyTargetBelow44, 'Detail: Check In and Directions are at least 44 px tall');
  check(d.map === null || d.map.top >= d.navTop || d.map.top > 700, `Detail: the map is deferred (disclosure closed; map top ${d.map?.top ?? 'not rendered'} px, was 697 px, below the fold)`);
  check(d.corrections.every((c) => c.height >= 44 && c.width >= 44) && d.corrections.length >= 1, `Detail: correction "?" controls keep 44 px hit areas (${d.corrections.length} measured)`, JSON.stringify(d.corrections));
  check(!record['detail-320'].anyTargetBelow44, 'Detail 320: targets keep at least 44 px');

  // ---- Row open vs Directions isolation, targets, accessible names (390)
  {
    const { ctx: c, page } = await newPage();
    await openNearby(page);
    const row = page.getByRole('link', { name: /^Nearest\. Cody Library Restroom/ });
    const dirs = page.getByRole('button', { name: 'Directions to Cody Library Restroom', exact: true });
    const rb = await row.boundingBox(); const db = await dirs.boundingBox();
    check(rb && db && db.width >= 44 && db.height >= 44 && (db.x >= rb.x + rb.width - 1 || db.y >= rb.y + rb.height - 1), 'Row: Directions is a separate 44 px target that does not overlap the details link', JSON.stringify({ rb, db }));
    check((await dirs.innerText()).trim() === 'Directions', 'Row: the Directions button shows a visible text label that its accessible name contains (label-in-name)');
    const popup = page.context().waitForEvent('page', { timeout: 5000 }).catch(() => null);
    await dirs.click();
    const p = await popup; if (p) await p.close().catch(() => {});
    check(new URL(page.url()).pathname === '/', 'Row: pressing Directions did not also open the details');
    await row.click();
    await page.getByRole('button', { name: 'Map and travel mode', exact: true }).waitFor({ state: 'visible' });
    check(page.url().includes(`/location/${LIB.id}`), 'Row: pressing the row opens the details');
    await c.close();
  }

  // ---- Fact icons: available shown, unavailable struck with a negative accessible label, unknown distinct; restrictions prominent
  {
    const { ctx: c, page } = await newPage();
    await openNearby(page);
    const library = (await page.getByRole('link', { name: /^Nearest\. Cody Library Restroom/ }).getAttribute('aria-label')) ?? '';
    check(/No key/.test(library) && /Wheelchair/.test(library), 'Facts: the row\'s spoken name lists known facts', library);
    const gas = (await page.getByRole('link', { name: /Corner Gas Station/ }).first().getAttribute('aria-label')) ?? '';
    check(/(Key|Purchase) required/.test(gas), 'Facts: restrictions (key / purchase needed) are present in the row\'s spoken name', gas);
    const far = (await page.getByRole('link', { name: /Far Trailhead Restroom/ }).first().getAttribute('aria-label')) ?? '';
    check(!/\bNo (key|purchase|fee)\b/.test(far) || /not reported/i.test(far), 'Facts: a place with unreported facts never turns unknown into "No"', far);
    await c.close();
  }

  // ---- Detail disclosures: unverified / offline notice, correction path, Back
  {
    const { ctx: c, page } = await newPage();
    await page.goto(`${base}/location/${ID(2)}`);
    await page.getByRole('button', { name: /^Show details: Unverified restroom/ }).waitFor({ state: 'visible' });
    const toggle = page.getByRole('button', { name: /^Show details: Unverified restroom/ });
    const tb = await toggle.boundingBox();
    check(tb && tb.height >= 44, `Notice: the unverified notice is one line with a 44 px "Details" control (${tb?.height})`);
    check((await toggle.getAttribute('aria-expanded')) === 'false' && (await page.getByText('hasn’t confirmed this restroom yet', { exact: false }).count()) === 0, 'Notice: the explanation is folded while collapsed, and the notice still states "Unverified restroom"');
    await toggle.click();
    check(await page.getByText('hasn’t confirmed this restroom yet', { exact: false }).first().isVisible(), 'Notice: opening it shows the full unverified explanation (safety meaning kept)');
    await c.close();
  }
  {
    const { ctx: c, page } = await newPage();
    await page.goto(`${base}/location/${LIB.id}`);
    await page.getByRole('button', { name: 'Map and travel mode', exact: true }).waitFor({ state: 'visible' });
    const mapBtn = page.getByRole('button', { name: 'Map and travel mode', exact: true });
    check((await mapBtn.getAttribute('aria-expanded')) === 'false', 'Detail: the map disclosure starts closed');
    await mapBtn.click();
    check((await page.getByLabel(`Map showing where ${LIB.name} is`).count()) >= 1 && (await page.getByRole('button', { name: 'Pin in the wrong place?', exact: true }).count()) === 1, 'Detail: opening the disclosure shows the map preview and the pin correction');
    check((await page.getByRole('button', { name: /^Navigate in / }).count()) === 1, 'Detail: exactly one external Navigate action');
    const sheetBefore = requests.length;
    await page.getByRole('button', { name: /^(Correct|Add) hours$/ }).first().click();
    await page.getByRole('dialog').waitFor({ state: 'visible' });
    check((await page.getByRole('dialog').count()) === 1, 'Detail: the "?" correction opens the existing moderated sheet (nothing is sent until submitted)');
    check(requests.slice(sheetBefore).every((r) => !/rpc\/(submit|propose|report)/.test(r.path)), 'Detail: opening a correction does not write anything');
    await page.keyboard.press('Escape');
    await c.close();
  }

  // ---- List/Map state: the switch still works and the list returns
  {
    const { ctx: c, page } = await newPage();
    await openNearby(page);
    await page.getByRole('radio', { name: 'Map' }).click();
    check((await page.getByRole('radio', { name: 'Map' }).getAttribute('aria-checked')) === 'true' && (await page.getByRole('region', { name: /Map of nearby restrooms/ }).count()) >= 1, 'List/Map: Map shows the map');
    await page.getByRole('radio', { name: 'List' }).click();
    check((await page.getByRole('radio', { name: 'List' }).getAttribute('aria-checked')) === 'true' && (await page.getByRole('link', { name: /Cody Library Restroom/ }).count()) >= 1, 'List/Map: List returns to the rows');
    await c.close();
  }

  // ---- Detail reflow and reachability (Work C1): at 320 px default text and 390 px / 200% text, every text leaf of the REAL Detail content stays
  // inside the viewport and inside any clipping ancestor, the rating headline is complete, nothing scrolls sideways, and each control can be scrolled
  // to, focused and is then fully above the sticky bottom navigation and not covered by it. Text is scaled, never shrunk or hidden.
  const RATING = 'Community rating 4.5 / 5 (12 ratings)';
  for (const [w, h, k, label] of [[320, 640, 1, '320 default text'], [390, 844, 2, '390 at 200% text']]) {
    const { ctx: c, page } = await newPage({ width: w, height: h });
    await page.goto(`${base}/location/${LIB.id}`);
    await page.getByRole('button', { name: 'Map and travel mode', exact: true }).waitFor({ state: 'visible' });
    if (k !== 1) { await scaleText(page, k); await page.waitForTimeout(500); }
    const bounds = await page.evaluate((rating) => {
      const W = window.innerWidth;
      const leaves = [...document.querySelectorAll('body *')].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && e.getBoundingClientRect().width > 0 && !e.closest('[aria-hidden="true"]'));
      const clippedBy = (e) => { const r = e.getBoundingClientRect(); for (let a = e.parentElement; a && a !== document.documentElement; a = a.parentElement) { const s = getComputedStyle(a); if (/(hidden|clip)/.test(s.overflowX)) { const b = a.getBoundingClientRect(); if (r.right > b.right + 1 || r.left < b.left - 1) return a.tagName; } } return null; };
      const bad = leaves.filter((e) => { const r = e.getBoundingClientRect(); return r.right > W + 1 || r.left < -1 || clippedBy(e) || (getComputedStyle(e).overflowX !== 'visible' && e.scrollWidth > e.clientWidth + 1); }).map((e) => (e.textContent || '').trim().slice(0, 50));
      const ratingEl = leaves.find((e) => (e.textContent || '').trim().replace(/\s+/g, ' ').endsWith(rating.replace('Community rating ', '')));
      const rr = ratingEl ? ratingEl.getBoundingClientRect() : null;
      return { bad, sideways: document.documentElement.scrollWidth > W + 1, rating: ratingEl ? { text: (ratingEl.textContent || '').trim(), right: Math.round(rr.right), left: Math.round(rr.left), W } : null };
    }, RATING);
    check(bounds.bad.length === 0 && !bounds.sideways, `Detail ${label}: every text leaf stays inside the viewport and its clipping ancestors, nothing scrolls sideways`, JSON.stringify(bounds));
    check(!!bounds.rating && /4\.5 \/ 5 \(12 ratings\)/.test(bounds.rating.text) && bounds.rating.right <= bounds.rating.W + 1 && bounds.rating.left >= 0, `Detail ${label}: the full rating headline and count are present and inside the viewport`, JSON.stringify(bounds.rating));
    const targets = [
      ['Check in', page.getByRole('button', { name: 'Check in', exact: true })],
      ['Navigate', page.getByRole('button', { name: /^Navigate in / })],
      ['a "?" correction', page.getByRole('button', { name: /^(Correct|Add) / }).first()],
      ['Map and travel mode', page.getByRole('button', { name: 'Map and travel mode', exact: true })],
      ['More details', page.getByRole('button', { name: 'More details', exact: true })],
      ['About these details', page.getByRole('button', { name: 'About these details', exact: true })],
    ];
    const unreachable = [];
    for (const [name, loc] of targets) {
      await loc.scrollIntoViewIfNeeded(); await loc.focus(); await page.waitForTimeout(80);
      const r = await loc.evaluate((el) => {
        const b = el.getBoundingClientRect(); const nav = document.querySelector('[role="navigation"][aria-label="Main"]');
        const navTop = nav ? nav.getBoundingClientRect().top : window.innerHeight;
        const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        return { top: Math.round(b.top), bottom: Math.round(b.bottom), navTop: Math.round(navTop), height: Math.round(b.height), covered: !(hit && (el === hit || el.contains(hit) || hit.contains(el))) };
      });
      if (r.top < 0 || r.bottom > r.navTop + 1 || r.covered || r.height < 40) unreachable.push({ name, ...r });
    }
    check(unreachable.length === 0, `Detail ${label}: Check in, Navigate, a "?" correction and the disclosures can be scrolled to, focused and used above the sticky navigation (not covered)`, JSON.stringify(unreachable));
    if (k !== 1) {
      await shot(page, 'detail-390-text200-corrected-bottom');
      await page.evaluate(() => { for (const d of document.querySelectorAll('div')) if (d.scrollTop > 0) d.scrollTop = 0; window.scrollTo(0, 0); });
      await page.waitForTimeout(200);
      await shot(page, 'detail-390-text200-corrected-top');
    }
    await c.close();
  }

  // ---- Nearby: no horizontal scroll at 320 and 200% text
  for (const [w, h, k, label] of [[320, 640, 1, '320'], [390, 844, 2, '390 @200%']]) {
    const { ctx: c, page } = await newPage({ width: w, height: h });
    await openNearby(page);
    if (k !== 1) await scaleText(page, k);
    const ox = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(!ox, `Nearby ${label}: nothing scrolls sideways`);
    await c.close();
  }
}
