/* Firemný portál – lokálna verzia (prehliadačová časť).
   Načítava sa pred hlavným skriptom index.html, keď portál servíruje program na PC (local/server.js).
   Funkcie tu používajú globálne premenné z index.html (D, ME, enter, render, ...) až pri behu. */
'use strict';
let LINFO = {};
async function lapi(path, body) {
  const r = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-FP': '1' }, body: JSON.stringify(body), credentials: 'same-origin' } : { credentials: 'same-origin' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || ('Chyba ' + r.status)); e.code = r.status === 403 && j.error === 'permission-denied' ? 'permission-denied' : 'http-' + r.status; throw e; }
  return j;
}
function lapply(c, id, o) {
  if (!D[c]) return;
  if (o == null) delete D[c][id]; else D[c][id] = o;
  if (c === 'meta' && id === 'company') D.meta.company = o || {};
  if (c === 'users' && ME && id === ME.id) {
    if (!o || o.active === false || o.role !== ME.role) { location.reload(); return; }
    ME = Object.assign({ id }, o);
  }
  render();
}
const LDB = {
  async w(op, c, id, o) { try { const r = await lapi('/api/w', { op, c, id, o }); lapply(c, id, r.o); return id; } catch (e) { fail(e); } },
  set(c, id, o) { return this.w('set', c, id, o); },
  upd(c, id, p) { return this.w('upd', c, id, p); },
  del(c, id) { return this.w('del', c, id); },
};

let lES = null;
async function localSubscribe() {
  const load = async () => { const r = await lapi('/api/data'); COLS.forEach(c => D[c] = r.cols[c] || {}); D.meta.company = D.meta.company || {}; if (D.users[ME.id]) ME = Object.assign({ id: ME.id }, D.users[ME.id]); render(); };
  await load().catch(e => toast('Chyba: ' + e.message));
  if (lES) lES.close();
  let lost = false;
  lES = new EventSource('/api/events');
  lES.onmessage = ev => { const m = JSON.parse(ev.data); if (m.reload) return location.reload(); lapply(m.c, m.id, m.o); };
  lES.onerror = () => { if (!lost) { lost = true; toast('Spojenie s počítačom, kde beží portál, sa prerušilo. Skúšam znova…'); } };
  lES.onopen = () => { if (lost) { lost = false; load().then(() => toast('Spojenie obnovené')); } };
}

function localLoginForm(mode) {
  mode = mode || 'login';
  const reg = mode === 'reg';
  authScreen(`<p class="mut small">${reg ? 'Vytvor si účet s e-mailom a kódom z pozvánky.' : 'Prihlás sa do firemného portálu ' + esc(LINFO.company || '') + '.'}</p>
  <form class="f" id="lf"><label>E-mail<input id="le" type="email" required autocomplete="username"></label>
  ${reg ? '<label>Kód z pozvánky<input id="lc" required placeholder="napr. ABCD-EFGH" autocomplete="one-time-code"></label><label>Meno a priezvisko<input id="ln" autocomplete="name"></label>' : ''}
  <label>Heslo${reg ? ' (min. 8 znakov)' : ''}<input id="lp" type="password" required minlength="${reg ? 8 : 1}" autocomplete="${reg ? 'new-password' : 'current-password'}"></label>
  <button class="btn p">${reg ? 'Vytvoriť účet' : 'Prihlásiť sa'}</button></form>
  <p class="small" style="margin-top:14px"><a href="#" id="lsw">${reg ? 'Už mám účet – prihlásiť' : 'Mám pozvánku – vytvoriť účet'}</a></p>
  <p class="small mut">Zabudnuté heslo ti nastaví majiteľ v Nastaveniach.</p><div id="lerr" class="small" style="color:var(--bad)"></div>`);
  $('#lf').onsubmit = async e => {
    e.preventDefault(); $('#lerr').textContent = '';
    const b = { email: $('#le').value.trim(), password: $('#lp').value };
    if (reg) { b.code = $('#lc').value.trim(); b.name = $('#ln').value.trim(); }
    try { const r = await lapi(reg ? '/api/register' : '/api/login', b); enter(r.user); if (reg) toast('Vitaj v portáli!'); } catch (x) { $('#lerr').textContent = x.message; }
  };
  $('#lsw').onclick = e => { e.preventDefault(); localLoginForm(reg ? 'login' : 'reg'); };
}
function localSetupForm() {
  authScreen(`<p>Vitaj! Založ si svoj firemný portál. Ty budeš <b>Majiteľ</b> s plným prístupom.</p>
  <p class="small mut">Všetky dáta budú uložené iba na tomto počítači a automaticky sa zálohujú.</p>
  <form class="f" id="sf"><label>Názov firmy<input id="sc" required></label><label>Tvoje meno<input id="sn" required autocomplete="name"></label>
  <label>E-mail (slúži na prihlásenie)<input id="se" type="email" required autocomplete="username"></label>
  <label>Heslo (min. 8 znakov)<input id="sp" type="password" required minlength="8" autocomplete="new-password"></label>
  <button class="btn p">Založiť portál</button></form><div id="lerr" class="small" style="color:var(--bad)"></div>`);
  $('#sf').onsubmit = async e => {
    e.preventDefault();
    try { const r = await lapi('/api/setup', { company: $('#sc').value.trim(), name: $('#sn').value.trim(), email: $('#se').value.trim(), password: $('#sp').value }); enter(r.user); }
    catch (x) { $('#lerr').textContent = x.message; }
  };
}
function localLogout() { lapi('/api/logout', {}).finally(() => location.reload()); }

/* ---- Karty v Nastaveniach ---- */
let LADMIN = null;
function localLoadAdmin() { lapi('/api/admin/info').then(r => { LADMIN = r; render(); }, () => { }); }
function localSettingsCards() {
  const pw = `<div class="card"><h2>Moje heslo</h2><button class="btn" data-a="lPw">Zmeniť heslo</button></div>`;
  const urls = (LINFO.urls || []).map(u => `<code>${esc(u)}</code>`).join('<br>') || '<code>' + esc(location.origin) + '</code>';
  const net = `<div class="card"><h2>Pripojenie kolegov</h2><p class="small">Kolegovia v tej istej sieti (Wi‑Fi alebo kábel vo firme) otvoria v prehliadači:</p><p>${urls}</p><p class="small mut">Počítač s programom musí byť zapnutý a program spustený. Pri prvom spustení Windows povoľ prístup v sieti (Súkromné siete).</p></div>`;
  if (!can.owner()) return pw + net;
  if (!LADMIN) { setTimeout(localLoadAdmin, 0); return pw + net + '<div class="card"><h2>Zálohy</h2><p class="mut">Načítavam…</p></div>'; }
  const a = LADMIN, fs = n => n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.ceil(n / 1e3) + ' kB';
  const rows = a.backups.slice(0, 30).map(b => `<tr><td>${esc(new Date(b.at).toLocaleString('sk-SK'))}</td><td class="small mut">${esc(b.name)}</td><td>${fs(b.size)}</td><td><button class="btn s" data-a="lRestore" data-id="${esc(b.name)}">Obnoviť</button></td></tr>`).join('');
  const users = L('users').sort((x, y) => (x.name || '').localeCompare(y.name || ''));
  return pw + net + `<div class="card"><h2>Kde sú dáta a zálohy</h2>
  <p class="small">Dáta: <code>${esc(a.dataDir)}</code><br>Zálohy: <code>${esc(a.backupDir)}</code></p>
  <p class="small mut">Záloha sa robí automaticky každú hodinu (ak sa niečo zmenilo), pri spustení a pri vypnutí programu. Ponechá sa všetko z posledných 2 dní, potom 1 záloha za deň na 60 dní a 1 za mesiac na 2 roky.</p>
  <div class="f" style="max-width:560px"><label>Druhý priečinok na zálohy (napr. USB disk alebo iný disk)<input id="lbd" value="${esc(a.backupDir2)}" placeholder="napr. E:\\Zalohy portalu"></label>
  <div class="row"><button class="btn" data-a="lBdSave">Uložiť priečinok</button><button class="btn p" data-a="lBackup">Zálohovať teraz</button><a class="btn" href="/api/admin/download">⬇ Stiahnuť úplnú zálohu</a></div></div></div>
  <div class="card"><h2>Obnovenie zo zálohy</h2><p class="small mut">Pred obnovením sa automaticky uloží aktuálny stav, takže sa dá vrátiť späť.</p>${rows ? `<div class="tw"><table><tr><th>Čas</th><th>Súbor</th><th>Veľkosť</th><th></th></tr>${rows}</table></div>` : '<div class="empty">Zatiaľ žiadne zálohy.</div>'}</div>
  <div class="card"><h2>Zabudnuté heslo kolegu</h2><p class="small mut">Vytvorí nové dočasné heslo, ktoré kolegovi odovzdáš. Zmení si ho v Nastaveniach.</p><div class="row"><select class="inp" id="lru">${users.filter(u => u.id !== ME.id).map(u => `<option value="${esc(u.id)}">${esc(u.name)} – ${esc(u.email || '')}</option>`).join('')}</select><button class="btn" data-a="lResetPw">Nastaviť nové heslo</button></div></div>`;
}
const LACT = {
  profile: () => form('Môj profil', [{ k: 'name', l: 'Meno a priezvisko', req: 1 }, { k: 'phone', l: 'Telefón', half: 1 }, { k: 'position', l: 'Pozícia', half: 1 }], ME, o => DB.upd('users', ME.id, o), '<button type="button" class="btn" data-a="lPw">Zmeniť heslo</button>'),
  lPw: () => form('Zmeniť heslo', [{ k: 'old', l: 'Súčasné heslo', t: 'password', req: 1 }, { k: 'password', l: 'Nové heslo (min. 8 znakov)', t: 'password', req: 1 }], {}, o => lapi('/api/password', o).then(() => toast('Heslo zmenené'), e => { toast(e.message); throw e; })),
  lBackup: () => lapi('/api/admin/backup', {}).then(r => { toast('Záloha uložená'); localLoadAdmin(); }, e => toast(e.message)),
  lBdSave: () => lapi('/api/admin/backupdir', { dir: $('#lbd').value }).then(() => { toast('Uložené'); localLoadAdmin(); }, e => toast(e.message)),
  lRestore: d => modal(`<h3>Obnoviť zálohu?</h3><p>Portál sa vráti do stavu zo zálohy <b>${esc(d.id)}</b>. Aktuálny stav sa predtým uloží ako záloha „pred-obnovou“.</p><div class="row"><button class="btn p" data-a="lRestoreGo" data-id="${esc(d.id)}">Obnoviť</button><button class="btn" data-a="close">Zrušiť</button></div>`),
  lRestoreGo: d => lapi('/api/admin/restore', { name: d.id }).then(() => location.reload(), e => toast(e.message)),
  lResetPw: () => { const id = $('#lru').value; if (!id) return; lapi('/api/admin/resetpw', { uid: id }).then(r => modal(`<h3>Nové heslo pre ${esc(uname(id))}</h3><p style="font-size:22px"><code>${esc(r.password)}</code></p><p class="small mut">Odovzdaj ho osobne. Kolega si ho po prihlásení zmení v Nastaveniach.</p><div class="row"><button class="btn" data-a="close">Hotovo</button></div>`), e => toast(e.message)); },
};

async function localStart() {
  Object.assign(ACT, LACT);
  authScreen('<p class="mut">Načítavam…</p>');
  try { LINFO = await lapi('/api/me'); } catch (e) { authScreen('<p>Nedá sa spojiť s počítačom, kde beží portál. Skontroluj, či je zapnutý a program beží, a obnov stránku.</p>'); return; }
  window.FP_URL = LINFO.url;
  if (LINFO.user) return enter(LINFO.user);
  if (LINFO.setup) return localSetupForm();
  localLoginForm();
}
