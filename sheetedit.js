'use strict';
// Live Google Sheet link: read the sheet's current tabs and edit cells or add rows from the phone.
// The script address and passphrase are typed once on this phone and kept only here (never in the site's code).
// Edits wait in a queue on the phone until there is signal; the sheet script saves a cell only if it still
// holds what the phone saw, so newer changes made by anyone else are never overwritten.
const SL = {
  get link() { try { return JSON.parse(localStorage.getItem('sheetLink') || 'null'); } catch (e) { return null; } },
  set link(v) { v ? localStorage.setItem('sheetLink', JSON.stringify(v)) : localStorage.removeItem('sheetLink'); },
  get queue() { try { return JSON.parse(localStorage.getItem('sheetQueue') || '[]'); } catch (e) { return []; } },
  set queue(v) { localStorage.setItem('sheetQueue', JSON.stringify(v)); },
  busy: false,
};
async function slCall(body) {
  const l = SL.link; if (!l) throw new Error('no sheet link set up');
  const r = await fetch(l.url, { method: 'POST', body: JSON.stringify({ ...body, key: l.key }), headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow' });
  const j = await r.json(); if (!j.ok) throw new Error(j.error || 'sheet script error'); return j;
}
// Turn the script's answer into the app's sheet format: tabs of {n, h, r: [[row, cells]]}
function slTabs(j) { let K = {}; try { K = JSON.parse(localStorage.getItem('sheetK') || '{}'); } catch (e) {}
  return { t: j.t.map(t => ({ n: t.n, k: K[t.n] || '', gid: t.id, h: t.h, r: t.r.map(x => [x[0], x.slice(1)]) })), sheet: j.url, live: true, asof: j.asof }; }
async function slRefresh(quiet) {
  if (!SL.link || !navigator.onLine) return false;
  try {
    const j = await slCall({ action: 'read' });
    const s = slTabs(j); localStorage.setItem('sheetLive', JSON.stringify(s));
    const keepTab = SHEET && SHEET.t[sheetTab] ? SHEET.t[sheetTab].n : null;
    SHEET = s; if (keepTab) { const i = SHEET.t.findIndex(t => t.n === keepTab); sheetTab = i >= 0 ? i : 0; }
    if (!quiet) msg('Sheet updated', 2000);
    return true;
  } catch (e) { if (!quiet) msg('Could not read the sheet: ' + e.message, 4000); return false; }
}
// Start from the last live copy kept on the phone, then refresh when online
const _loadSheetBaked = loadSheet;
loadSheet = async function () {
  if (SHEET) return SHEET;
  if (SL.link) { try { const s = JSON.parse(localStorage.getItem('sheetLive') || 'null'); if (s) { SHEET = s; slRefresh(true).then(ok => ok && $('#sheet').style.display === 'flex' && openSheet()); return SHEET; } } catch (e) {} }
  await _loadSheetBaked();
  try { localStorage.setItem('sheetK', JSON.stringify(Object.fromEntries(SHEET.t.filter(t => t.k).map(t => [t.n, t.k])))); } catch (e) {}
  if (SL.link) slRefresh(true).then(ok => ok && $('#sheet').style.display === 'flex' && openSheet());
  return SHEET;
};
// Pending edits shown on top of what the sheet holds
function slPendingFor(tabName, row) { return SL.queue.filter(o => o.tab === tabName && o.row === row && !o.append); }
function slQueue(op) { const q = SL.queue; op.id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6); op.at = new Date().toISOString(); q.push(op); SL.queue = q; slBadge(); slSend(); }
function slBadge() {
  const n = SL.queue.length, b = $('#sledits');
  if (b) { b.textContent = n ? `✎ ${n} to send` : '✎ Sheet link'; b.classList.toggle('fee', n > 0); }
}
async function slSend() {
  if (SL.busy || !SL.link || !navigator.onLine) return;
  const q = SL.queue.filter(o => o.status !== 'conflict'); if (!q.length) return;
  SL.busy = true;
  try {
    const j = await slCall({ action: 'edit', ops: q.map(({ id, tab, row, col, old, val, append }) => ({ id, tab, row, col, old, val, append })), who: 'phone app' });
    const res = Object.fromEntries(j.results.map(r => [r.id, r]));
    let saved = 0, conf = 0;
    SL.queue = SL.queue.filter(o => {
      const r = res[o.id]; if (!r) return true;
      if (r.status === 'saved' || r.status === 'added') { saved++; return false; }
      if (r.status === 'conflict') { o.status = 'conflict'; o.now = r.now; conf++; return true; }
      o.status = 'error'; o.err = r.status; return true;
    });
    msg(`${saved} sheet edit${saved === 1 ? '' : 's'} saved${conf ? `, ${conf} not saved because the cell changed (see ✎)` : ''}`, 4000);
    await slRefresh(true);
    if ($('#sheet').style.display === 'flex') drawSheet();
  } catch (e) { msg('Sheet edits kept on this phone: ' + e.message, 4000); }
  SL.busy = false; slBadge();
}
window.addEventListener('online', () => { slSend(); });

// ---------- the editing screens ----------
function slEditRow(tab, n, v) {
  const pend = slPendingFor(tab.n, n);
  let h = `<div class="rowhead"><button class="btn" id="sback2">‹ Cancel</button> <small>Editing ${esc(tab.n)} row ${n}</small></div><div class="sform">`;
  tab.h.forEach((hd, i) => {
    const p = pend.filter(o => o.col === i + 1).pop(), cur = cellText(v[i]) ?? '';
    h += `<label>${esc(hd || 'Column ' + (i + 1))}<textarea rows="${String(p ? p.val : cur).length > 60 ? 3 : 1}" data-col="${i + 1}" data-old="${esc(cur)}">${esc(p ? p.val : cur)}</textarea></label>`;
  });
  h += `<button class="btn lb" id="ssave">Save changes</button><small>Changes wait on this phone until there is signal, then go to the sheet.</small></div>`;
  $('#slist').innerHTML = h;
  $('#sback2').onclick = () => drawSheet();
  $('#ssave').onclick = () => {
    let k = 0;
    $('#slist').querySelectorAll('textarea[data-col]').forEach(t => {
      const col = +t.dataset.col, old = t.dataset.old, val = t.value;
      const p = pend.filter(o => o.col === col).pop();
      if (val === (p ? p.val : old)) return;
      if (p) { SL.queue = SL.queue.filter(o => o.id !== p.id); }
      if (val !== old) { slQueue({ tab: tab.n, row: n, col, old, val }); k++; }
    });
    slBadge(); msg(k ? `${k} change${k === 1 ? '' : 's'} queued` : 'No changes', 2500); drawSheet();
  };
}
function slNewRow(tab, pre) {
  let h = `<div class="rowhead"><button class="btn" id="sback2">‹ Cancel</button> <small>New row in ${esc(tab.n)}</small></div><div class="sform">`;
  tab.h.forEach((hd, i) => { h += `<label>${esc(hd || 'Column ' + (i + 1))}<textarea rows="1" data-col="${i + 1}">${esc((pre && pre[i]) || '')}</textarea></label>`; });
  h += `<button class="btn lb" id="ssave">Add row</button><small>Added at the bottom of the tab when there is signal.</small></div>`;
  $('#slist').innerHTML = h;
  $('#sback2').onclick = () => drawSheet();
  $('#ssave').onclick = () => {
    const vals = [...$('#slist').querySelectorAll('textarea[data-col]')].map(t => t.value);
    if (!vals.join('').trim()) return msg('The row is empty', 2500);
    slQueue({ tab: tab.n, append: vals }); msg('Row queued', 2500); drawSheet();
  };
}
function slPanel() {
  const l = SL.link, q = SL.queue;
  let h = `<div class="rowhead"><button class="btn" id="sback2">‹ Sheet</button> <small>Sheet link and edits</small></div><div class="sform">`;
  h += l ? `<p>Linked to your Google Sheet. ${SHEET && SHEET.live ? 'Showing the live sheet as of ' + esc((SHEET.asof || '').slice(0, 16).replace('T', ' ')) + ' UTC.' : ''}</p><button class="btn lb" id="slref">Refresh now</button> <button class="btn" id="slsend">Send edits now</button> <button class="btn" id="sloff">Unlink this phone</button>`
    : `<p>Paste the sheet script's web address and type your passphrase. Both stay on this phone only.</p><label>Script web address<textarea rows="2" id="slurl" placeholder="https://script.google.com/macros/s/…/exec"></textarea></label><label>Passphrase<input id="slkey" type="password" autocomplete="off"></label><button class="btn lb" id="slok">Link</button>`;
  h += `<h4>Waiting to send (${q.length})</h4>` + (q.length ? q.map(o => `<div class="sr"><b>${esc(o.tab)}</b> ${o.append ? 'new row: ' + esc(o.append.filter(Boolean).join(' · ').slice(0, 120)) : `row ${o.row}, col ${o.col}: “${esc(String(o.old).slice(0, 40))}” → “${esc(String(o.val).slice(0, 80))}”`}${o.status === 'conflict' ? `<br><span class="fee">Not saved: the cell now says “${esc(String(o.now).slice(0, 80))}”.</span> <a href="#" data-mine="${o.id}">Save mine anyway</a>` : ''}${o.status === 'error' ? `<br><span class="fee">${esc(o.err || 'error')}</span>` : ''} <a href="#" data-drop="${o.id}" class="del">drop</a></div>`).join('') : '<div class="sr"><small>Nothing waiting.</small></div>');
  $('#slist').innerHTML = h + '</div>';
  $('#sback2').onclick = () => drawSheet();
  const ok = $('#slok'); if (ok) ok.onclick = async () => {
    const url = $('#slurl').value.trim(), key = $('#slkey').value;
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) return msg('That is not a script web address (it ends in /exec)', 4000);
    SL.link = { url, key }; SHEET = null;
    if (await slRefresh()) { slBadge(); openSheet(); slSend(); } else { SL.link = null; }
  };
  const rf = $('#slref'); if (rf) rf.onclick = async () => { if (await slRefresh()) openSheet(); };
  const sd = $('#slsend'); if (sd) sd.onclick = () => slSend();
  const of = $('#sloff'); if (of) of.onclick = () => { if (confirm('Unlink this phone from the sheet? Edits waiting to send are kept.')) { SL.link = null; localStorage.removeItem('sheetLive'); SHEET = null; slBadge(); openSheet(); } };
  $('#slist').querySelectorAll('[data-drop]').forEach(a => a.onclick = e => { e.preventDefault(); SL.queue = SL.queue.filter(o => o.id !== a.dataset.drop); slBadge(); slPanel(); });
  $('#slist').querySelectorAll('[data-mine]').forEach(a => a.onclick = e => { e.preventDefault(); SL.queue = SL.queue.map(o => o.id === a.dataset.mine ? { ...o, old: o.now, status: null, now: null } : o); slBadge(); slSend().then(slPanel); });
}

// Hook into the sheet screens drawn by more.js
const _drawSheet = drawSheet;
drawSheet = function () {
  _drawSheet();
  const tab = SHEET && SHEET.t[sheetTab]; if (!tab) return;
  const list = $('#slist');
  if (sheetOpenRow == null) {
    list.insertAdjacentHTML('afterbegin', `<div class="sr sbar"><a href="#" id="snew">+ New row</a> <a href="#" id="sledits">✎ Sheet link</a>${SHEET.live ? ' <small>live</small>' : ' <small>copy from ' + esc(SHEET.asof || 'last update') + '</small>'}</div>`);
    $('#snew').onclick = e => { e.preventDefault(); slNewRow(tab); };
  } else {
    const links = list.querySelector('.links'); if (!links) return;
    links.insertAdjacentHTML('beforeend', `<a class="lb" href="#" id="sedit">✎ Edit</a>`);
    const r = tab.r.find(x => x[0] === sheetOpenRow);
    $('#sedit').onclick = e => { e.preventDefault(); slEditRow(tab, r[0], r[1]); };
    const pend = slPendingFor(tab.n, sheetOpenRow);
    if (pend.length) list.insertAdjacentHTML('beforeend', `<div class="sr"><span class="fee">${pend.length} change${pend.length === 1 ? '' : 's'} waiting to send</span></div>`);
  }
  const b = $('#sledits'); if (b) b.onclick = e => { e.preventDefault(); slPanel(); };
  slBadge();
};
slBadge(); setTimeout(slSend, 4000);
