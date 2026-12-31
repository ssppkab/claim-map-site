'use strict';
// Turquoise Claim Map: standalone web version. Claim data is AES-GCM encrypted; the password unlocks it on the phone.
const $ = s => document.querySelector(s);
const msg = (t, ms = 2500) => { const m = $('#msg'); m.textContent = t; m.style.display = t ? 'block' : 'none'; clearTimeout(msg.t); if (t && ms) msg.t = setTimeout(() => m.style.display = 'none', ms); };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
let KEY = null, META = null;

async function deriveKey(pw) {
  const k = await (await fetch('data/key.json', { cache: 'no-cache' })).json();
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(k.salt), iterations: k.iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, true, ['decrypt']);
  await decBytes(b64(k.check), key); // throws on a wrong password
  return key;
}
async function decBytes(u8, key = KEY) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u8.slice(0, 12) }, key, u8.slice(12));
  return JSON.parse(new TextDecoder().decode(pt));
}
async function getBin(name) { return decBytes(new Uint8Array(await (await fetch('data/' + name)).arrayBuffer())); }

// ---------- unlock ----------
async function tryStored() {
  const raw = localStorage.getItem('cmKey');
  if (!raw) return false;
  try {
    const key = await crypto.subtle.importKey('raw', b64(raw), 'AES-GCM', true, ['decrypt']);
    const k = await (await fetch('data/key.json', { cache: 'no-cache' })).json();
    await decBytes(b64(k.check), key); KEY = key; return true;
  } catch (e) { localStorage.removeItem('cmKey'); return false; }
}
$('#lf').addEventListener('submit', async e => {
  e.preventDefault(); $('#lockmsg').textContent = 'Opening…';
  try {
    KEY = await deriveKey($('#pw').value);
    if ($('#rem').checked) {
      const raw = new Uint8Array(await crypto.subtle.exportKey('raw', KEY));
      localStorage.setItem('cmKey', btoa(String.fromCharCode(...raw)));
    }
    start();
  } catch (err) { $('#lockmsg').textContent = window.isSecureContext ? 'Wrong password' : 'This page must be opened over https'; }
});
tryStored().then(ok => ok && start());

// ---------- map ----------
const map = L.map('map', { preferCanvas: true, zoomControl: false, maxZoom: 21, tap: true }).setView([38.6, -117.3], 7);
const R = L.canvas({ padding: 0.3, tolerance: 6 });
const esri = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 19, maxZoom: 21, attribution: 'Esri, Maxar, Earthstar Geographics', crossOrigin: true });
const usgs = L.tileLayer('https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 16, maxZoom: 21, attribution: 'USGS The National Map', crossOrigin: true });
const topo = L.tileLayer('https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 16, maxZoom: 21, attribution: 'USGS The National Map', crossOrigin: true });
const roads = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 19, maxZoom: 21, pane: 'overlayPane', crossOrigin: true });
const roads2 = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 19, maxZoom: 21, pane: 'overlayPane', crossOrigin: true });
const PLSS = L.TileLayer.extend({
  getTileUrl(c) {
    const s = 256 * Math.pow(2, c.z), o = 20037508.342789244, w = 2 * o / Math.pow(2, c.z);
    const x0 = -o + c.x * w, y1 = o - c.y * w;
    return 'https://gis.blm.gov/arcgis/rest/services/Cadastral/BLM_Natl_PLSS_CadNSDI/MapServer/export?bbox=' + [x0, y1 - w, x0 + w, y1].join(',') + '&bboxSR=3857&imageSR=3857&size=256,256&format=png32&transparent=true&layers=show:1,2&dpi=96&f=image';
  }
});
const plss = new PLSS('', { minZoom: 11, maxZoom: 21, opacity: 0.8, crossOrigin: true });
esri.addTo(map); roads2.addTo(map);
let base = esri;

// ---------- colors ----------
const KIND = {
  e: { n: 'Exact (case map)', c: '#22d3ee' },
  p: { n: 'From county plat', c: '#f97316' },
  b: { n: 'BLM box (approx.)', c: '#a78bfa', dash: '5 4' },
  c: { n: 'Closed / old', c: '#cbd5e1', dash: '3 4', off: true },
  a: { n: 'Approximate (from old map)', c: '#38bdf8', dash: '6 3' },
  s: { n: 'Search area (not a claim)', c: '#fde047', dash: '2 4' },
  l: { n: 'Lost mines (closed turquoise)', c: '#fde047' },
};
const LAND = {
  pvt: { n: 'Private', c: '#ec4899' }, ms: { n: 'Patented surveys', c: '#d946ef' }, msx: { n: 'Patented surveys', c: '#d946ef' },
  par: { n: 'County parcels', c: '#fda4af' }, parx: { n: 'County parcels', c: '#fda4af' },
  blml: { n: 'BLM', c: '#d6b370' }, state: { n: 'State', c: '#3b82f6' }, usfs: { n: 'Forest Service', c: '#15803d' },
  bia: { n: 'Tribal', c: '#b45309' }, fed: { n: 'Other federal', c: '#64748b' }, gap: { n: 'Open ground', c: '#4ade80' },
};
const G = {}; // layer groups by key
let GEM = null;
const grp = k => G[k] || (G[k] = L.layerGroup());
const ON = JSON.parse(localStorage.getItem('cmOn') || 'null') || {};
const isOn = (k, def = true) => ON[k] ?? def;

function pointPopup(name, la, lo, sub, more) {
  const refs = sheetRefs('', la, lo), w = isWatched('', la, lo);
  return `<b>${esc(name)}</b>${sub ? '<br>' + esc(sub) : ''}${more ? '<br><small>' + esc(more) + '</small>' : ''}` +
    `<div class="links"><a class="lb" href="${gmaps(la, lo)}" target="_blank" rel="noopener">Google Maps</a>` +
    `<a class="lb" href="#" data-watch='${esc(JSON.stringify({ name, lat: +(+la).toFixed(5), lon: +(+lo).toFixed(5) }))}'>${w ? '★ Watching' : '☆ Watch'}</a></div>` +
    (refs.length ? `<div class="refs"><small>In your sheet:</small> ${refLinks(refs)}</div>` : '') + `<small>${(+la).toFixed(5)}, ${(+lo).toFixed(5)}</small>`;
}
// ---------- data ----------
const LOADED = {}, LOADING = {};
const ALL = []; // [row, district idx, layer]
function ringsToLL(r) { return r.map(ring => ring.map(([x, y]) => [y, x])); }
function center(rings) { let cy = 0, cx = 0, n = 0; rings[0].forEach(([x, y]) => { cx += x; cy += y; n++; }); return [cy / n, cx / n]; }
const gmaps = (la, lo) => `https://www.google.com/maps/search/?api=1&query=${(+la).toFixed(5)},${(+lo).toFixed(5)}`;
const mlrs = sf => `https://mlrs.blm.gov/s/blm-case/${sf}/x`;
function sheetRefs(serial, la, lo) {
  const R = META.refs || {}, out = [], seen = new Set();
  for (const i of (R[(serial || '').toLowerCase()] || [])) { const r = R._rows[i]; if (r && !seen.has(r[1])) { seen.add(r[1]); out.push(r); } }
  if (R._pts && la != null) {
    const K = Math.cos(la * Math.PI / 180);
    R._pts.map(p => [Math.hypot((p[0] - la) * 111.2, (p[1] - lo) * 111.2 * K), p]).filter(([d]) => d <= 0.5).sort((a, b) => a[0] - b[0])
      .forEach(([d, p]) => { const r = R._rows[p[2]]; if (r && !seen.has(r[1])) { seen.add(r[1]); out.push([r[0] + (d > 0.05 ? ` (${Math.round(d * 1000)} m away)` : ''), r[1]]); } });
  }
  return out.slice(0, 12);
}
function refLinks(refs) {
  return refs.map(([lab, url]) => `<a href="#" data-sheet="${esc(url)}">${esc(lab)}</a>`).join(' · ');
}
function popupFor(row) {
  const [k, name, serial, disp, owner, fee, info, trs, rings, sf, src] = row;
  const [cy, cx] = center(rings);
  const refs = sheetRefs(serial, cy, cx), w = isWatched(serial, cy, cx);
  return `<b>${esc(name)}</b><br>${serial ? '<small>' + esc(serial) + '</small><br>' : ''}` +
    `<span class="pill">${esc(KIND[k]?.n || k)}</span> ${disp ? '<span class="pill">' + esc(disp) + '</span>' : ''}` +
    (fee ? `<br><span class="fee">Fee not paid: ${esc(fee)}</span>` : '') +
    (owner ? `<br>Owner: ${esc(owner)}` : '') + (trs ? `<br><small>${esc(trs)}</small>` : '') +
    `<div class="links"><a class="lb" href="${gmaps(cy, cx)}" target="_blank" rel="noopener">Google Maps</a>` +
    (sf ? `<a class="lb" href="${mlrs(sf)}" target="_blank" rel="noopener">MLRS</a>` : serial ? `<a class="lb" href="https://mlrs.blm.gov/s/research-map" target="_blank" rel="noopener">MLRS</a>` : '') +
    `<a class="lb" href="#" data-watch='${esc(JSON.stringify({ name, serial, lat: +cy.toFixed(5), lon: +cx.toFixed(5), sf }))}'>${w ? '★ Watching' : '☆ Watch'}</a></div>` +
    (refs.length ? `<div class="refs"><small>In your sheet:</small> ${refLinks(refs)}</div>` : '') +
    (info || src ? `<details><summary>Details</summary><small>${esc(info)}${src && !info.includes(src) ? '<br>Source: ' + esc(src) : ''}</small></details>` : '') +
    `<small>${cy.toFixed(5)}, ${cx.toFixed(5)}</small>`;
}
async function loadDistrict(i) {
  const d = META.d[i]; if (!d) return;
  const f = d.f; if (LOADED[f] || LOADING[f]) return LOADING[f];
  LOADING[f] = (async () => {
    const x = await getBin(f);
    for (const q of x.l) {
      const st = LAND[q[0]]; if (!st) continue;
      L.polygon(ringsToLL(q[2]), { renderer: R, color: st.c, weight: 1.2, fillColor: st.c, fillOpacity: q[0] === 'gap' ? 0.25 : 0.12, interactive: true })
        .bindPopup(`<b>${esc(st.n)}</b>${q[1] ? '<br>' + esc(q[1]) : ''}`).addTo(grp('land_' + st.n));
    }
    for (const row of x.c) {
      const k = row[0], st = KIND[k] || KIND.b, fee = !!row[5];
      const lay = L.polygon(ringsToLL(row[8]), { renderer: R, color: fee ? '#ef4444' : st.c, weight: fee ? 2.6 : 1.6, dashArray: fee ? null : st.dash, fillColor: st.c, fillOpacity: k === 'b' || k === 'c' ? 0.04 : 0.16 })
        .bindPopup(() => popupFor(row), { maxWidth: 300 });
      // Turquoise and variscite claims (data/gem.json) keep their usual layers; every other claim goes on "Other claims"
      // watched and fee-unpaid claims always stay visible
      const other = GEM && k !== 'l' && row[2] && !GEM.has(row[2]) && !fee && !(typeof isWatched === 'function' && isWatched(row[2]));
      if (other) row.other = 1;
      lay.addTo(grp(other ? 'other' : fee ? 'fee' : 'k_' + k)); ALL.push([row, i, lay]);
    }
    for (const s of x.s) L.circleMarker([s[1], s[2]], { renderer: R, radius: 6, color: '#000', weight: 1, fillColor: '#facc15', fillOpacity: 1 })
      .bindPopup(() => pointPopup(s[0], s[1], s[2], 'Turquoise site')).addTo(grp('sites'));
    LOADED[f] = true;
  })().catch(e => { console.error(e); delete LOADING[f]; });
  return LOADING[f];
}
function loadVisible() {
  if (!META) return; const b = map.getBounds(), z = map.getZoom();
  META.d.forEach((d, i) => {
    const [w, s, e, n] = d.b;
    if (e < b.getWest() || w > b.getEast() || n < b.getSouth() || s > b.getNorth()) return;
    if (z < 9 && (e - w) < 0.05) return; // tiny spots wait until zoomed in a little
    loadDistrict(i);
  });
}
map.on('moveend', loadVisible);

// ---------- layers panel ----------
function buildLayers() {
  const claimRows = [['k_e', KIND.e.n, KIND.e.c], ['k_p', KIND.p.n, KIND.p.c], ['k_b', KIND.b.n, KIND.b.c], ['fee', 'Fee not paid', '#ef4444'], ['k_c', KIND.c.n, KIND.c.c, false]];
  const rows = [...(GEM ? [['Turquoise & variscite claims', claimRows], ['Other claims', [['other', 'All other claims (hidden at first)', '#94a3b8', false]]]] : [['Claims', claimRows]]),
  ['Leads', [['k_l', 'Lost mines', KIND.l.c], ['digs', 'LiDAR diggings', '#2dd4bf'], ['sites', 'Turquoise sites', '#facc15'], ['land_Open ground', 'Open ground', '#4ade80']]],
  ['Land', ['Private', 'Patented surveys', 'County parcels', 'BLM', 'State', 'Forest Service', 'Tribal', 'Other federal'].map(n => ['land_' + n, n, Object.values(LAND).find(v => v.n === n).c, n !== 'County parcels' && n !== 'BLM'])],
  ['Map', [['b_esri', 'Satellite (sharp)', null], ['b_usgs', 'Satellite (USGS)', null], ['b_topo', 'Topo map', null], ['roads', 'Roads and towns', null], ['plss', 'Section lines', null, false]]]];
  let h = '';
  for (const [t, items] of rows) {
    h += `<h3>${t}</h3>`;
    for (const [k, n, c, def = true] of items) {
      const radio = k.startsWith('b_');
      const chk = radio ? (k === 'b_' + (localStorage.getItem('cmBase') || 'esri')) : isOn(k, def);
      h += `<label><input type="${radio ? 'radio' : 'checkbox'}" name="${radio ? 'base' : k}" data-k="${k}" ${chk ? 'checked' : ''}>${c ? `<i style="background:${c}"></i>` : ''}${n}</label>`;
    }
  }
  $('#lay').innerHTML = h;
  $('#lay').querySelectorAll('input').forEach(inp => { inp.onchange = () => applyLayer(inp.dataset.k, inp.checked, true); applyLayer(inp.dataset.k, inp.checked); });
}
function applyLayer(k, on, save) {
  if (k.startsWith('b_')) {
    if (!on) return; map.removeLayer(base); base = { b_esri: esri, b_usgs: usgs, b_topo: topo }[k]; base.addTo(map); base.bringToBack();
    localStorage.setItem('cmBase', k.slice(2)); return;
  }
  const lay = k === 'roads' ? roads2 : k === 'plss' ? plss : grp(k);
  if (on) lay.addTo(map); else map.removeLayer(lay);
  if (k === 'roads') on ? roads.addTo(map) : map.removeLayer(roads);
  if (save) { ON[k] = on; localStorage.setItem('cmOn', JSON.stringify(ON)); }
}
$('#layb').onclick = () => { const l = $('#lay'); l.style.display = l.style.display === 'block' ? 'none' : 'block'; $('#res').style.display = 'none'; };
map.on('click', e => {
  $('#lay').style.display = 'none'; $('#res').style.display = 'none';
  // a hidden "other" claim still means the ground is taken: say so when the spot is tapped
  if (!GEM || map.hasLayer(grp('other'))) return;
  const x = e.latlng.lng, y = e.latlng.lat, hit = [];
  for (const [row] of ALL) {
    if (!row.other || row[0] === 'c' || /clos|void/i.test(row[3])) continue;
    let ins = false;
    for (const ring of row[8]) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) ins = !ins;
    }
    if (ins) { hit.push(row[1] + (row[2] ? ' (' + row[2] + ')' : '')); if (hit.length > 2) break; }
  }
  if (hit.length) msg('Hidden claim here (ground is taken): ' + hit.join(', ') + '. Turn on "All other claims" in Layers to see it.', 7000);
});

// ---------- search ----------
let allLoaded = false;
async function loadAll() {
  if (allLoaded) return; msg('Loading all districts for search…', 0);
  await Promise.all(META.d.map((d, i) => loadDistrict(i))); allLoaded = true; msg('');
}
$('#q').addEventListener('focus', loadAll);
$('#q').addEventListener('input', async () => {
  const q = $('#q').value.trim().toLowerCase(), box = $('#res');
  if (q.length < 2) { box.style.display = 'none'; return; }
  await loadAll();
  const seen = new Set(), out = [];
  for (const [row, i, lay] of ALL) {
    const hay = (row[1] + ' ' + row[2] + ' ' + row[4]).toLowerCase();
    if (!hay.includes(q)) continue;
    const key = row[2] || row[1] + row[8][0][0]; if (seen.has(key)) continue; seen.add(key);
    out.push([row, i, lay]); if (out.length >= 60) break;
  }
  for (const g of META.dig) if ((g[1]).toLowerCase().includes(q)) out.push([null, -1, g]);
  box.innerHTML = out.length ? out.map(([row, i, x], n) => row ? `<div data-n="${n}">${esc(row[1])} <small>${[row[2], row[4], META.d[i].n].filter(Boolean).map(esc).join(' · ')}</small></div>` : `<div data-n="${n}">${esc(x[1])} <small>LiDAR digging</small></div>`).join('') : '<div><small>No match</small></div>';
  box.style.display = 'block';
  box.querySelectorAll('[data-n]').forEach(el => el.onclick = () => {
    const [row, , x] = out[+el.dataset.n]; box.style.display = 'none'; $('#q').blur();
    if (row) { if (!map.hasLayer(x)) x.addTo(map); map.fitBounds(x.getBounds(), { maxZoom: 17, padding: [40, 40] }); setTimeout(() => x.openPopup(), 400); }
    else { map.setView([x[2], x[3]], 17); }
  });
});

// ---------- districts dropdown ----------
function buildDist() {
  const sel = $('#dist'); let h = '<option value="">Go to district…</option><optgroup label="Districts">';
  META.d.forEach((d, i) => { if (d.g === 'main') h += `<option value="${i}">${esc(d.n)}</option>`; });
  h += '</optgroup><optgroup label="Lost mines">';
  META.d.forEach((d, i) => { if (d.g === 'lost') h += `<option value="${i}">${esc(d.n)}</option>`; });
  sel.innerHTML = h + '</optgroup>';
  sel.onchange = () => { const d = META.d[+sel.value]; if (!d) return; const [w, s, e, n] = d.b; map.fitBounds([[s, w], [n, e]]); loadDistrict(+sel.value); sel.value = ''; };
}

// ---------- LiDAR diggings ----------
function addDigs() {
  for (const g of META.dig) {
    const ic = L.divIcon({ className: '', html: '<div style="width:14px;height:14px;background:#2dd4bf;border:2px solid #042f2e;transform:rotate(45deg)"></div>', iconSize: [14, 14] });
    L.marker([g[2], g[3]], { icon: ic }).bindPopup(() => pointPopup('#' + g[0] + ' ' + g[1], g[2], g[3], g[4], g[5])).addTo(grp('digs'));
  }
}

// ---------- GPS ----------
let me = null, meAcc = null, follow = false;
$('#gps').onclick = () => { follow = true; map.locate({ watch: true, enableHighAccuracy: true, setView: false }); msg('Finding you…'); };
map.on('locationfound', e => {
  if (!me) { me = L.circleMarker(e.latlng, { radius: 8, color: '#fff', weight: 3, fillColor: '#3b82f6', fillOpacity: 1 }).addTo(map); meAcc = L.circle(e.latlng, { radius: e.accuracy, color: '#3b82f6', weight: 1, fillOpacity: 0.1, interactive: false }).addTo(map); }
  me.setLatLng(e.latlng); meAcc.setLatLng(e.latlng).setRadius(e.accuracy);
  if (follow) { map.setView(e.latlng, Math.max(map.getZoom(), 16)); follow = false; msg(`±${Math.round(e.accuracy)} m`); }
});
map.on('locationerror', e => msg('Location: ' + e.message, 4000));

// ---------- save area for no signal ----------
$('#save').onclick = async () => {
  if (!('caches' in window)) return msg('This browser cannot save offline');
  const b = map.getBounds(), z0 = Math.max(map.getZoom(), 10), urls = [];
  const lon2x = (lon, z) => Math.floor((lon + 180) / 360 * 2 ** z), lat2y = (lat, z) => Math.floor((1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** z);
  for (let z = z0; z <= Math.min(z0 + 4, 18); z++) {
    for (let x = lon2x(b.getWest(), z); x <= lon2x(b.getEast(), z); x++) for (let y = lat2y(b.getNorth(), z); y <= lat2y(b.getSouth(), z); y++) {
      urls.push(base._url.replace('{z}', z).replace('{x}', x).replace('{y}', y));
      if (isOn('roads')) urls.push(roads2._url.replace('{z}', z).replace('{x}', x).replace('{y}', y));
    }
    if (urls.length > 4000) break;
  }
  if (urls.length > 4000) return msg('Zoom in a bit more first (area too big to save)', 4000);
  if (!confirm(`Save ${urls.length} map pieces (about ${Math.round(urls.length * 0.025)} MB) for use without signal?`)) return;
  await loadAll().catch(() => {});
  const c = await caches.open('cm-tiles'); let done = 0, bad = 0;
  for (let i = 0; i < urls.length; i += 8) {
    await Promise.all(urls.slice(i, i + 8).map(u => fetch(u, { mode: 'cors' }).then(r => r.ok ? c.put(u, r) : bad++).catch(() => bad++)));
    done = Math.min(i + 8, urls.length); msg(`Saving ${done} / ${urls.length}`, 0);
  }
  msg(bad ? `Saved, ${bad} pieces failed` : 'Saved for use without signal', 4000);
};

// ---------- start ----------
async function start() {
  try { META = await getBin('meta.bin'); GEM = META.gem ? new Set(META.gem) : null; } catch (e) { localStorage.removeItem('cmKey'); location.reload(); return; }
  $('#lock').style.display = 'none';
  buildDist(); addDigs(); buildLayers();
  const h = location.hash.match(/^#(-?[\d.]+),(-?[\d.]+)(?:,(\d+))?/);
  if (h) map.setView([+h[1], +h[2]], +(h[3] || 16));
  else if (localStorage.getItem('cmView')) { const v = JSON.parse(localStorage.getItem('cmView')); map.setView([v[0], v[1]], v[2]); }
  loadVisible();
  map.on('moveend', () => { const c = map.getCenter(); localStorage.setItem('cmView', JSON.stringify([c.lat, c.lng, map.getZoom()])); });
}
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
