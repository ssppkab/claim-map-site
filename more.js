'use strict';
// Claims sheet inside the app, the phone watch list, and sending it on. Loaded after app.js and shares its globals.

// ---------- the claims sheet ----------
let SHEET = null;
async function loadSheet() {
  if (SHEET) return SHEET;
  try { SHEET = await getBin('sheet.bin'); } catch (e) { SHEET = { t: [] }; }
  return SHEET;
}
const cellText = v => Array.isArray(v) ? v[0] : (v ?? '');
const cellHtml = v => {
  if (!Array.isArray(v)) return esc(v).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>').replace(/\n/g, '<br>');
  const [t, u] = v, m = mapLinkTarget(u);
  if (m) return `<a href="#" data-goto='${esc(JSON.stringify(m))}'>${esc(t)}</a>`;
  return `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>`;
};
// Links into the Claude claim map become in-app moves: #at-38p43504-m117p58443 or #nv101882752
function mapLinkTarget(u) {
  const h = String(u).split('#')[1] || ''; if (!/4B3uqX4n1wmQcTcGhas3m6/.test(u)) return null;
  let m = h.match(/^at-(m?)(\d+)p(\d+)-(m?)(\d+)p(\d+)/);
  if (m) return { la: (m[1] ? -1 : 1) * +(m[2] + '.' + m[3]), lo: (m[4] ? -1 : 1) * +(m[5] + '.' + m[6]) };
  m = h.match(/^([a-z]{2}\d{6,})/i); if (m) return { serial: m[1].toUpperCase() };
  return null;
}
function rowGeo(tab, vals) {
  // a row's place: its lat/lon columns, a "lat, lon" cell, a map link, or a serial
  const H = tab.h.map(x => String(x).toLowerCase());
  let la = null, lo = null;
  const iLa = H.findIndex(x => /^lat/.test(x)), iLo = H.findIndex(x => /^lon/.test(x));
  if (iLa >= 0 && iLo >= 0 && +cellText(vals[iLa]) && +cellText(vals[iLo])) { la = +cellText(vals[iLa]); lo = +cellText(vals[iLo]); }
  if (la == null) for (const v of vals) { const m = String(cellText(v)).match(/(-?\d{2}\.\d{3,})\s*,\s*(-?\d{2,3}\.\d{3,})/); if (m && Math.abs(+m[1]) < 70) { la = +m[1]; lo = +m[2]; break; } }
  let serial = null;
  for (const v of vals) { if (Array.isArray(v)) { const t = mapLinkTarget(v[1]); if (t && t.la != null && la == null) { la = t.la; lo = t.lo; } if (t && t.serial) serial = serial || t.serial; } }
  if (!serial) for (const v of vals) { const m = String(cellText(v)).match(/\b([A-Z]{2}\d{9})\b/); if (m) { serial = m[1]; break; } }
  return { la, lo, serial };
}
function rowTitle(tab, vals) {
  const parts = vals.slice(0, 3).map(cellText).filter(x => x && String(x).length < 90);
  return parts.length ? parts.join(' · ') : String(cellText(vals.find(v => cellText(v)) || '')).slice(0, 90);
}
let sheetTab = 0, sheetOpenRow = null;
async function openSheet(tabName, rowNum) {
  await loadSheet();
  const p = $('#sheet'); p.style.display = 'flex'; $('#lay').style.display = 'none'; $('#res').style.display = 'none'; $('#wl').style.display = 'none';
  if (tabName != null) { const i = SHEET.t.findIndex(t => t.n === tabName || t.k === tabName); if (i >= 0) sheetTab = i; }
  const sel = $('#stab');
  sel.innerHTML = SHEET.t.map((t, i) => `<option value="${i}">${esc(t.n)} (${t.r.length})</option>`).join('');
  sel.value = sheetTab; sheetOpenRow = rowNum ?? null; drawSheet();
}
function drawSheet() {
  const tab = SHEET.t[sheetTab]; if (!tab) { $('#slist').innerHTML = '<div class="sr"><small>The sheet was not included in this build.</small></div>'; return; }
  const q = $('#sq').value.trim().toLowerCase();
  let rows = tab.r;
  if (q) rows = rows.filter(([, v]) => v.some(c => String(cellText(c)).toLowerCase().includes(q)));
  if (sheetOpenRow != null) {
    const r = tab.r.find(x => x[0] === sheetOpenRow);
    if (r) return drawRow(tab, r);
  }
  $('#slist').innerHTML = rows.slice(0, 300).map(([n, v]) => {
    const g = rowGeo(tab, v);
    return `<div class="sr" data-row="${n}"><span class="rn">${n}</span>${esc(rowTitle(tab, v))}${g.la != null || g.serial ? ' <span class="pin">⌖</span>' : ''}</div>`;
  }).join('') + (rows.length > 300 ? `<div class="sr"><small>${rows.length - 300} more rows: search to narrow</small></div>` : '') + (!rows.length ? '<div class="sr"><small>No rows match</small></div>' : '');
  $('#slist').querySelectorAll('[data-row]').forEach(el => el.onclick = () => { sheetOpenRow = +el.dataset.row; drawSheet(); });
}
function drawRow(tab, [n, v]) {
  const g = rowGeo(tab, v);
  const link = tab.gid != null ? `${SHEET.sheet}#gid=${tab.gid}&range=A${n}` : SHEET.sheet + (tab.k ? `#sheet-${tab.k}~A${n}-${String.fromCharCode(64 + Math.min(26, Math.max(1, tab.h.length)))}${n}` : '');
  let h = `<div class="rowhead"><button class="btn" id="sback">‹ ${esc(tab.n)}</button> <small>row ${n}</small></div><div class="links">`;
  if (g.la != null || g.serial) h += `<a class="lb" href="#" id="sgo">Show on map</a>`;
  if (g.la != null) h += `<a class="lb" href="${gmaps(g.la, g.lo)}" target="_blank" rel="noopener">Google Maps</a>`;
  const sf = g.serial && findClaim(g.serial)?.[0][9];
  if (sf) h += `<a class="lb" href="${mlrs(sf)}" target="_blank" rel="noopener">MLRS</a>`;
  h += `<a class="lb" href="${esc(link)}" target="_blank" rel="noopener">Open in sheet</a>`;
  if (g.la != null || g.serial) h += `<a class="lb" href="#" id="swatch">☆ Watch</a>`;
  h += '</div><dl>';
  tab.h.forEach((hd, i) => { const c = v[i]; if (cellText(c) !== '' && cellText(c) != null) h += `<dt>${esc(hd || '')}</dt><dd>${cellHtml(c)}</dd>`; });
  for (let i = tab.h.length; i < v.length; i++) if (cellText(v[i])) h += `<dt></dt><dd>${cellHtml(v[i])}</dd>`;
  $('#slist').innerHTML = h + '</dl>';
  $('#sback').onclick = () => { sheetOpenRow = null; drawSheet(); };
  const go = $('#sgo'); if (go) go.onclick = e => { e.preventDefault(); gotoPlace(g); };
  const sw = $('#swatch'); if (sw) sw.onclick = async e => {
    e.preventDefault(); let la = g.la, lo = g.lo;
    if (la == null && g.serial) { await loadAll(); const c = findClaim(g.serial); if (c) { [la, lo] = center(c[0][8]); } }
    addWatch({ name: rowTitle(tab, v), serial: g.serial || '', lat: la, lon: lo, sf: sf || '', from: `${tab.n} row ${n}` });
  };
  $('#slist').querySelectorAll('[data-goto]').forEach(a => a.onclick = e => { e.preventDefault(); gotoPlace(JSON.parse(a.dataset.goto)); });
}
function findClaim(serial) { serial = (serial || '').toUpperCase(); return ALL.find(([row]) => row[2] === serial); }
async function gotoPlace(g) {
  $('#sheet').style.display = 'none';
  if (g.serial) {
    let c = findClaim(g.serial);
    if (!c) { msg('Finding claim…', 0); await loadAll(); msg(''); c = findClaim(g.serial); }
    if (c) { const lay = c[2]; if (!map.hasLayer(lay)) lay.addTo(map); map.fitBounds(lay.getBounds(), { maxZoom: 17, padding: [40, 40] }); setTimeout(() => lay.openPopup(), 450); return; }
    if (g.la == null) return msg('That claim has no shape on the map yet', 3500);
  }
  if (g.la != null) { map.setView([g.la, g.lo], 16); L.popup().setLatLng([g.la, g.lo]).setContent(pointPopup('Sheet point', g.la, g.lo)).openOn(map); }
}
$('#sheetb').onclick = () => { const p = $('#sheet'); if (p.style.display === 'flex') p.style.display = 'none'; else openSheet(); };
$('#sclose').onclick = () => { $('#sheet').style.display = 'none'; };
$('#stab').onchange = () => { sheetTab = +$('#stab').value; sheetOpenRow = null; $('#sq').value = ''; drawSheet(); };
$('#sq').oninput = () => { sheetOpenRow = null; drawSheet(); };
// "In your sheet" links in popups open the row here
document.addEventListener('click', e => {
  const a = e.target.closest('[data-sheet]'); if (!a) return;
  e.preventDefault(); const u = a.dataset.sheet, m = u.match(/#sheet-(sht_[a-z0-9]+\.\d)~A(\d+)/);
  if (m) openSheet(m[1], +m[2]); else window.open(u, '_blank');
});

// ---------- my watch list (kept on this phone, then sent on) ----------
const WKEY = 'cmWatch';
let WATCH = JSON.parse(localStorage.getItem(WKEY) || '[]');
const saveWatch = () => { localStorage.setItem(WKEY, JSON.stringify(WATCH)); drawWatchLayer(); updWBadge(); };
function isWatched(serial, la, lo) {
  return WATCH.some(w => (serial && w.serial === serial) || (!serial && w.lat != null && Math.abs(w.lat - la) < 2e-4 && Math.abs(w.lon - lo) < 2e-4));
}
function addWatch(it) {
  if (isWatched(it.serial, it.lat, it.lon)) { msg('Already on your watch list'); return openWatch(); }
  const note = prompt(`Add to your watch list:\n${it.name || 'Spot'}\n\nNote (optional):`, '');
  if (note === null) return;
  WATCH.unshift({ id: Date.now().toString(36), name: it.name || 'Spot', serial: it.serial || '', sf: it.sf || '', lat: it.lat ?? null, lon: it.lon ?? null,
    note, from: it.from || '', added: new Date().toISOString(), sent: false });
  saveWatch(); map.closePopup(); msg('Added to your watch list'); trySend(true);
}
document.addEventListener('click', e => {
  const a = e.target.closest('[data-watch]'); if (!a) return;
  e.preventDefault(); addWatch(JSON.parse(a.dataset.watch));
});
const WL = L.layerGroup();
function drawWatchLayer() {
  WL.clearLayers();
  for (const w of WATCH) if (w.lat != null) {
    const ic = L.divIcon({ className: '', html: `<div class="star${w.sent ? '' : ' unsent'}">★</div>`, iconSize: [22, 22], iconAnchor: [11, 11] });
    L.marker([w.lat, w.lon], { icon: ic }).bindPopup(() => `<b>★ ${esc(w.name)}</b>${w.serial ? '<br><small>' + esc(w.serial) + '</small>' : ''}${w.note ? '<br>' + esc(w.note) : ''}<br><small>Added ${w.added.slice(0, 10)} · ${w.sent ? 'sent to the daily check' : 'not sent yet'}</small><div class="links"><a class="lb" href="${gmaps(w.lat, w.lon)}" target="_blank" rel="noopener">Google Maps</a>${w.sf ? `<a class="lb" href="${mlrs(w.sf)}" target="_blank" rel="noopener">MLRS</a>` : ''}<a class="lb" href="#" data-wopen="1">Watch list</a></div>`).addTo(WL);
  }
}
document.addEventListener('click', e => { if (e.target.closest('[data-wopen]')) { e.preventDefault(); openWatch(); } });
function updWBadge() { const n = WATCH.filter(w => !w.sent).length; $('#wlb').textContent = n ? `★${n}` : '★'; }
function openWatch() {
  const p = $('#wl'); p.style.display = 'flex'; $('#sheet').style.display = 'none'; $('#lay').style.display = 'none'; map.closePopup();
  const un = WATCH.filter(w => !w.sent).length;
  let h = `<div class="links"><a class="lb" href="#" id="wadd">＋ Add my location</a><a class="lb" href="#" id="wctr">＋ Add map center</a></div>` +
    `<div class="links"><a class="lb" href="#" id="wsend">${un ? `Send ${un} to the daily check` : 'All sent'}</a><a class="lb" href="#" id="wshare">Share as text</a></div>` +
    `<small class="hint">Tip: press and hold on the map to add that spot. Items stay on this phone, and sending needs signal.</small>`;
  h += WATCH.length ? WATCH.map((w, i) => `<div class="sr" data-w="${i}"><b>${esc(w.name)}</b>${w.serial ? ' <small>' + esc(w.serial) + '</small>' : ''}${w.note ? '<br><small>' + esc(w.note) + '</small>' : ''}<br><small>${w.added.slice(0, 10)}${w.lat != null ? ` · ${w.lat}, ${w.lon}` : ''} · ${w.sent ? 'sent' : '<span class="fee">not sent</span>'}</small> <a href="#" data-wdel="${i}" class="del">remove</a></div>`).join('') : '<div class="sr"><small>Nothing yet. Tap ☆ Watch on a claim or a sheet row, or add a spot.</small></div>';
  $('#wlist').innerHTML = h;
  $('#wadd').onclick = e => { e.preventDefault(); here(ll => addWatch({ name: 'Spot found ' + new Date().toLocaleDateString(), lat: +ll.lat.toFixed(5), lon: +ll.lng.toFixed(5) })); };
  $('#wctr').onclick = e => { e.preventDefault(); const c = map.getCenter(); addWatch({ name: 'Spot ' + new Date().toLocaleDateString(), lat: +c.lat.toFixed(5), lon: +c.lng.toFixed(5) }); };
  $('#wsend').onclick = e => { e.preventDefault(); trySend(false); };
  $('#wshare').onclick = e => { e.preventDefault(); shareText(); };
  $('#wlist').querySelectorAll('[data-w]').forEach(el => el.onclick = ev => {
    if (ev.target.closest('[data-wdel]')) return;
    const w = WATCH[+el.dataset.w]; p.style.display = 'none';
    if (w.lat != null) { map.setView([w.lat, w.lon], 16); } else if (w.serial) gotoPlace({ serial: w.serial });
  });
  $('#wlist').querySelectorAll('[data-wdel]').forEach(a => a.onclick = e => {
    e.preventDefault(); const w = WATCH[+a.dataset.wdel];
    if (!confirm(`Remove ${w.name} from this phone's list?${w.sent ? '\n(It was already sent, so it stays on the sheet.)' : ''}`)) return;
    WATCH.splice(+a.dataset.wdel, 1); saveWatch(); openWatch();
  });
}
function here(cb) {
  if (me) return cb(me.getLatLng());
  msg('Finding you…', 0);
  navigator.geolocation.getCurrentPosition(p => { msg(''); cb(L.latLng(p.coords.latitude, p.coords.longitude)); }, err => msg('Location: ' + err.message, 4000), { enableHighAccuracy: true, timeout: 20000 });
}
$('#wlb').onclick = () => { const p = $('#wl'); if (p.style.display === 'flex') p.style.display = 'none'; else openWatch(); };
$('#wclose').onclick = () => { $('#wl').style.display = 'none'; };
map.on('contextmenu', e => addWatch({ name: 'Spot ' + new Date().toLocaleDateString(), lat: +e.latlng.lat.toFixed(5), lon: +e.latlng.lng.toFixed(5) }));
const wText = list => list.map(w => `${w.name}${w.serial ? ' (' + w.serial + ')' : ''}${w.lat != null ? ` at ${w.lat}, ${w.lon}` : ''}${w.note ? ' - ' + w.note : ''}${w.from ? ' [from ' + w.from + ']' : ''}`).join('\n');
async function shareText() {
  const t = 'Add to my claims watch list:\n' + wText(WATCH.filter(w => !w.sent).length ? WATCH.filter(w => !w.sent) : WATCH);
  if (navigator.share) { try { await navigator.share({ text: t }); return; } catch (e) { } }
  try { await navigator.clipboard.writeText(t); msg('Copied: paste it into Claude or a text', 4000); } catch (e) { prompt('Copy this:', t); }
}
// Sending: a Netlify form named "watch" stores each item, and the daily check reads them from there.
async function trySend(quiet) {
  const list = WATCH.filter(w => !w.sent);
  if (!list.length) { if (!quiet) msg('Nothing new to send'); return; }
  if (!navigator.onLine) { if (!quiet) msg('No signal: they will send when you are back online', 4000); return; }
  let ok = 0;
  for (const w of list) {
    const body = new URLSearchParams({ 'form-name': 'watch', name: w.name, serial: w.serial, lat: w.lat ?? '', lon: w.lon ?? '', note: w.note, from: w.from, added: w.added, id: w.id });
    try {
      const r = await fetch('/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
      if (r.ok) { w.sent = true; ok++; }
    } catch (e) { }
  }
  saveWatch();
  if (ok === list.length) msg(`Sent ${ok} to the daily check`, 3500);
  else if (!quiet) msg(`Could not send ${list.length - ok}. Use "Share as text" to send them to Claude instead.`, 6000);
  if ($('#wl').style.display === 'flex') openWatch();
}
window.addEventListener('online', () => trySend(true));

// ---------- sheet rows in the main search ----------
$('#q').addEventListener('input', async () => {
  const q = $('#q').value.trim().toLowerCase(); if (q.length < 3) return;
  await loadSheet(); if ($('#q').value.trim().toLowerCase() !== q) return;
  const hits = [];
  for (const [ti, t] of SHEET.t.entries()) for (const [n, v] of t.r) { if (v.some(c => String(cellText(c)).toLowerCase().includes(q))) { hits.push([ti, n, t, v]); if (hits.length >= 25) break; } }
  if (!hits.length) return;
  setTimeout(() => {
    const box = $('#res'); if (box.style.display !== 'block') box.style.display = 'block';
    box.querySelectorAll('.sh').forEach(x => x.remove());
    box.insertAdjacentHTML('beforeend', hits.map(([ti, n, t, v]) => `<div class="sh" data-ti="${ti}" data-n="${n}">${esc(rowTitle(t, v))} <small>Sheet · ${esc(t.n)} row ${n}</small></div>`).join(''));
    box.querySelectorAll('.sh').forEach(el => el.onclick = () => { box.style.display = 'none'; sheetTab = +el.dataset.ti; openSheet(null, +el.dataset.n); });
  }, 150);
});

// ---------- start-up hooks ----------
const _start = start;
start = async function () {
  await _start();
  WL.addTo(map); drawWatchLayer(); updWBadge(); trySend(true);
  if (META && META.built) $('#built').textContent = 'Data ' + META.built;
};
