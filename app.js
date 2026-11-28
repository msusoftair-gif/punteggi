/*
 * MSU Punteggi — pagina (M.S.U. MultiPurpose Softair Unit A.s.d.)
 * Classifiche pubbliche in tempo reale, inserimento dei punteggi per gli arbitri, gestione eventi per la direzione.
 * Nessuna libreria esterna. Il server è l'app web Apps Script indicata in config.js.
 */
'use strict';

const CFG = Object.assign({ api: '', aggiornaClassifica: 15000 }, window.MSU_CONFIG || {});
const C = window.Calcolo;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const VIEW = $('#view');

/* =========================== memoria locale =========================== */
const store = {
  get(k, d) { try { const v = localStorage.getItem('msu.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('msu.' + k, JSON.stringify(v)); } catch (e) { /* memoria piena o privata */ } },
  del(k) { try { localStorage.removeItem('msu.' + k); } catch (e) { /* */ } }
};

/* =========================== tema =========================== */
(function tema() {
  const t = store.get('tema', '');
  if (t) document.documentElement.dataset.theme = t;
  $('#tema').addEventListener('click', () => {
    const scuro = document.documentElement.dataset.theme
      ? document.documentElement.dataset.theme === 'dark'
      : matchMedia('(prefers-color-scheme: dark)').matches;
    const n = scuro ? 'light' : 'dark';
    document.documentElement.dataset.theme = n;
    store.set('tema', n);
  });
})();

/* =========================== sessione =========================== */
function sessione() {
  const s = store.get('sessione', null);
  if (!s || !s.token || !(s.scade > Date.now())) return null;
  return s;
}
function direzione() { const s = sessione(); return !!(s && s.utente.ruolo === 'direzione'); }
function esci(scaduta) {
  store.del('sessione');
  aggiornaTestata();
  if (scaduta) toast('Sessione scaduta: accedi di nuovo', true);
  location.hash = scaduta ? '#/accesso' : '#/';
}
function aggiornaTestata() {
  const s = sessione(), u = $('#utente');
  if (s) { u.hidden = false; u.textContent = (s.utente.ruolo === 'direzione' ? '★ ' : '') + s.utente.nome; }
  else u.hidden = true;
  const coda = store.get('coda', []);
  const b = $('#coda');
  b.hidden = !coda.length;
  b.textContent = coda.length + ' da inviare';
  $('#rete').hidden = navigator.onLine !== false;
}

/* =========================== server =========================== */
class ErroreRete extends Error {}
async function api(azione, dati = {}, opz = {}) {
  if (!CFG.api) throw new ErroreRete('Server non configurato');
  const body = Object.assign({ azione }, dati);
  const s = sessione();
  if (s && opz.auth !== false) body.token = s.token;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), opz.timeout || 25000);
  let r;
  try {
    r = await fetch(CFG.api, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body),
      signal: ctl.signal, redirect: 'follow', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer'
    });
  } catch (e) {
    throw new ErroreRete('Rete assente o server non raggiungibile');
  } finally { clearTimeout(timer); }
  if (!r.ok) throw new ErroreRete('Server non disponibile (' + r.status + ')');
  let j;
  try { j = await r.json(); } catch (e) { throw new ErroreRete('Risposta del server non valida'); }
  if (j && j.ok === false && j.errore === 'sessione' && opz.auth !== false && s) { esci(true); }
  return j;
}
function messaggio(e) { return e instanceof ErroreRete ? e.message : (e && e.messaggio) || 'Errore imprevisto'; }

/* =========================== messaggi e modale =========================== */
let toastT;
function toast(m, err) {
  const t = $('#toast');
  t.textContent = m;
  t.classList.toggle('err', !!err);
  t.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('on'), err ? 4500 : 2600);
}
function modale(html, init) {
  const m = $('#modale'), box = $('.modale-box', m);
  box.innerHTML = html;
  m.hidden = false;
  const chiudi = () => { m.hidden = true; box.innerHTML = ''; document.removeEventListener('keydown', esc_); };
  const esc_ = e => { if (e.key === 'Escape') chiudi(); };
  document.addEventListener('keydown', esc_);
  m.onclick = e => { if (e.target === m) chiudi(); };
  $$('[data-chiudi]', box).forEach(b => b.addEventListener('click', chiudi));
  if (init) init(box, chiudi);
  const f = $('[autofocus]', box) || $('button', box);
  if (f) f.focus();
  return chiudi;
}
function conferma(titolo, testo, ok = 'Conferma', pericolo = false) {
  return new Promise(res => {
    modale(`<h3>${esc(titolo)}</h3><p>${testo}</p><div class="azioni"><button class="btn" data-chiudi>Annulla</button>
      <button class="btn ${pericolo ? 'pericolo' : 'primario'}" id="m-ok">${esc(ok)}</button></div>`, (box, chiudi) => {
      $('#m-ok', box).addEventListener('click', () => { chiudi(); res(true); });
      $$('[data-chiudi]', box).forEach(b => b.addEventListener('click', () => res(false)));
    });
  });
}

/* =========================== utilità =========================== */
function dataIt(d) {
  if (!d) return '';
  const m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return d;
  const dt = new Date(+m[1], m[2] - 1, +m[3]);
  return dt.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
}
function statoBadge(s) { return `<span class="stato ${esc(s)}">${esc(C.STATI_EVENTO[s] || s)}</span>`; }
function pt(n) { n = Number(n) || 0; return (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n); }
function uid() { return (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()).replace(/-/g, '').slice(0, 24); }
function nomeNorm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim(); }
function mio(o) { const s = sessione(); return !!(s && (o.arbitri || []).some(a => nomeNorm(a) === nomeNorm(s.utente.nome))); }
function larghezze(r = VIEW) { $$('[data-w]', r).forEach(el => { el.style.width = Math.max(0, Math.min(100, Number(el.dataset.w))) + '%'; }); }
function oraBreve(q) { const m = String(q || '').match(/(\d{2}:\d{2})(:\d{2})?$/); return m ? m[1] : q; }
function errori(lista) { return `<div class="avviso err"><b>Da correggere</b><ul>${lista.map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>`; }

/* =========================== router =========================== */
let pulizia = [];
function alCambio(fn) { pulizia.push(fn); }
async function render() {
  pulizia.forEach(f => { try { f(); } catch (e) { /* */ } });
  pulizia = [];
  aggiornaTestata();
  const p = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  const r = p[0] || '';
  window.scrollTo(0, 0);
  try {
    if (r === '') return await vHome();
    if (r === 'classifica' && p[1]) return await vClassifica(p[1]);
    if (r === 'accesso') return vAccesso();
    if (!sessione()) { location.hash = '#/accesso'; return; }
    if (r === 'arbitri') return await vArbitri();
    if (r === 'obj' && p[2]) return await vObiettivo(p[1], p[2]);
    if (r === 'punteggio' && p[3]) return await vPunteggio(p[1], p[2], p[3]);
    if (!direzione()) { location.hash = '#/arbitri'; return; }
    if (r === 'direzione') return await vDirezione();
    if (r === 'evento' && p[1]) return await vEditor(p[1]);
    if (r === 'utenti') return await vUtenti();
    if (r === 'dettaglio' && p[1]) return await vDettaglio(p[1]);
    if (r === 'storico' && p[1]) return await vStorico(p[1]);
    location.hash = '#/';
  } catch (e) {
    console.error(e);
    VIEW.innerHTML = `<div class="avviso err"><b>Impossibile caricare</b><p>${esc(messaggio(e))}</p>
      <button class="btn" id="riprova">Riprova</button></div>`;
    $('#riprova').addEventListener('click', render);
  }
}
window.addEventListener('hashchange', render);
window.addEventListener('online', () => { aggiornaTestata(); inviaCoda(); });
window.addEventListener('offline', aggiornaTestata);

/* =========================== pagina iniziale =========================== */
async function vHome() {
  VIEW.innerHTML = `
    <section class="hero">
      <img src="logo.png" alt="Logo M.S.U. MultiPurpose Softair Unit" width="168" height="168">
      <h1><b>MSU</b> Punteggi</h1>
      <p>MultiPurpose Softair Unit A.s.d.</p>
      <p class="motto">Usque ad finem</p>
    </section>
    <h2>Classifiche</h2>
    <div id="ev-pub" class="griglia"><div class="vuoto">Caricamento eventi…</div></div>
    <h2>Organizzazione</h2>
    <div class="griglia">
      <a class="card" href="${sessione() ? '#/arbitri' : '#/accesso'}">
        <span class="card-t">Area arbitri e direzione</span>
        <span class="card-s">${sessione() ? 'Connesso come ' + esc(sessione().utente.nome) : 'Accesso con nome e PIN'}</span>
      </a>
    </div>`;
  let l;
  try { l = await api('eventi_pubblici', {}, { auth: false }); }
  catch (e) { $('#ev-pub').innerHTML = `<div class="vuoto">${esc(messaggio(e))}</div>`; return; }
  const ev = (l && l.eventi) || [];
  $('#ev-pub').innerHTML = ev.length ? ev.map(e => `
    <a class="card" href="#/classifica/${encodeURIComponent(e.id)}">
      ${statoBadge(e.stato)}
      <span class="card-t">${esc(e.nome)}</span>
      <span class="card-s">${esc(dataIt(e.data))}${e.luogo ? ' · ' + esc(e.luogo) : ''}</span>
    </a>`).join('') : '<div class="vuoto">Nessuna classifica pubblica in questo momento.</div>';
}

/* =========================== classifica =========================== */
async function vClassifica(id) {
  VIEW.innerHTML = '<div class="caricamento">Caricamento classifica…</div>';
  let ultimo = null, timer = null, vivo = true;
  alCambio(() => { vivo = false; clearTimeout(timer); });
  const disegna = d => {
    const objs = d.obiettivi;
    const giocati = objs.filter(o => !o.soloDirezione).length;
    VIEW.innerHTML = `
      <a class="indietro" href="${sessione() ? '#/arbitri' : '#/'}">← ${sessione() ? 'Area arbitri' : 'Eventi'}</a>
      <div class="titolo"><div>${statoBadge(d.evento.stato)}<h1>${esc(d.evento.nome)}</h1>
        <p>${esc(dataIt(d.evento.data))}${d.evento.luogo ? ' · ' + esc(d.evento.luogo) : ''}</p></div>
        ${direzione() ? `<a class="btn piccolo" href="#/dettaglio/${encodeURIComponent(d.evento.id)}">Dettaglio</a>` : ''}</div>
      ${d.righe.length ? `<div class="tabella-wrap"><table class="cl">
        <thead><tr><th class="sticky1">Pos.</th><th class="pat">Pattuglia</th><th>Totale</th>
          ${objs.map(o => `<th title="${esc(o.nome)}">${o.soloDirezione ? 'Pen.' : 'OBJ ' + esc(o.numero)}</th>`).join('')}
          <th>Fatti</th></tr></thead>
        <tbody>${d.righe.map(r => `<tr class="${r.posizione === 1 && r.totale > 0 ? 'p1' : ''}">
          <td class="pos sticky1">${r.posizione}</td><td class="pat">${esc(r.nome)}</td>
          <td class="tot">${r.totale}</td>
          ${objs.map(o => { const v = r.punti[o.id]; return v == null ? '<td class="nd">–</td>' : `<td class="${v < 0 ? 'neg' : ''}">${v}</td>`; }).join('')}
          <td class="fatti">${r.completati}/${giocati}</td></tr>`).join('')}</tbody></table></div>`
        : '<div class="vuoto">Nessuna pattuglia iscritta.</div>'}
      <div class="legenda">${objs.filter(o => !o.soloDirezione).map(o => `<span><b>OBJ ${esc(o.numero)}</b> ${esc(o.nome)}</span>`).join('')}</div>
      <div class="agg" id="agg"><span class="punto"></span><span id="agg-t"></span></div>`;
    aggiornaOra(true);
  };
  const aggiornaOra = ok => {
    const a = $('#agg'), t = $('#agg-t');
    if (!a) return;
    a.classList.toggle('ko', !ok);
    const ora = new Date().toLocaleTimeString('it-IT');
    t.textContent = ok ? `Aggiornata alle ${ora} · si aggiorna da sola ogni ${Math.round(CFG.aggiornaClassifica / 1000)} s`
      : `Connessione assente: dati delle ${ultimo ? ultimo : '—'}, nuovo tentativo tra poco`;
  };
  const giro = async () => {
    if (!vivo) return;
    try {
      const d = await api('classifica', { evento: id });
      if (!vivo) return;
      if (!d.ok) { VIEW.innerHTML = `<a class="indietro" href="#/">← Eventi</a><div class="vuoto">${esc(d.messaggio)}</div>`; return; }
      const firma = JSON.stringify(d.righe) + d.evento.stato + d.evento.nome;
      if (firma !== ultimo || !$('#agg')) { disegna(d); ultimo = firma; } else aggiornaOra(true);
      ultimo = firma;
    } catch (e) {
      if (!$('#agg')) VIEW.innerHTML = `<div class="avviso err">${esc(messaggio(e))}</div><div class="agg ko" id="agg"><span class="punto"></span><span id="agg-t"></span></div>`;
      aggiornaOra(false);
    }
    if (vivo) timer = setTimeout(giro, document.hidden ? CFG.aggiornaClassifica * 3 : CFG.aggiornaClassifica);
  };
  const vis = () => { if (!document.hidden && vivo) { clearTimeout(timer); giro(); } };
  document.addEventListener('visibilitychange', vis);
  alCambio(() => document.removeEventListener('visibilitychange', vis));
  await giro();
}

/* =========================== accesso =========================== */
function vAccesso() {
  if (sessione()) { location.hash = '#/arbitri'; return; }
  VIEW.innerHTML = `
    <a class="indietro" href="#/">← Eventi</a>
    <form class="form-login pannello" id="f-login" autocomplete="on">
      <h1>Area arbitri e direzione</h1>
      <p class="muted">Accesso riservato alla direzione evento M.S.U. Le squadre vedono la classifica dalla pagina iniziale.</p>
      <label class="campo"><span>Nome</span><input class="in" name="nome" autocomplete="username" required autocapitalize="words" maxlength="40"></label>
      <label class="campo"><span>PIN</span><input class="in pin" name="pin" type="password" inputmode="numeric" autocomplete="current-password" required maxlength="12"></label>
      <div id="login-err"></div>
      <button class="btn primario largo" type="submit">Entra</button>
    </form>`;
  const f = $('#f-login');
  f.nome.value = store.get('ultimoNome', '');
  (f.nome.value ? f.pin : f.nome).focus();
  f.addEventListener('submit', async ev => {
    ev.preventDefault();
    const b = $('button', f);
    b.disabled = true; b.textContent = 'Verifica…';
    $('#login-err').innerHTML = '';
    try {
      const r = await api('login', { nome: f.nome.value.trim(), pin: f.pin.value.trim() }, { auth: false });
      if (!r.ok) { $('#login-err').innerHTML = `<div class="avviso err">${esc(r.messaggio)}</div>`; f.pin.value = ''; f.pin.focus(); return; }
      store.set('sessione', { token: r.token, scade: r.scade, utente: r.utente });
      store.set('ultimoNome', r.utente.nome);
      toast('Ciao ' + r.utente.nome);
      location.hash = '#/arbitri';
    } catch (e) {
      $('#login-err').innerHTML = `<div class="avviso err">${esc(messaggio(e))}</div>`;
    } finally { b.disabled = false; b.textContent = 'Entra'; }
  });
}

/* =========================== area arbitri =========================== */
async function caricaEventi() {
  const r = await api('eventi');
  if (!r.ok) throw r;
  store.set('cache.eventi', r.eventi);
  return r.eventi;
}
function eventoScelto(lista) {
  const scelto = store.get('evento', '');
  if (lista.some(e => e.id === scelto)) return scelto;
  const att = lista.find(e => e.stato === 'attivo') || lista[0];
  return att ? att.id : '';
}

async function vArbitri() {
  const s = sessione();
  VIEW.innerHTML = '<div class="caricamento">Caricamento…</div>';
  let lista;
  try { lista = await caricaEventi(); }
  catch (e) { if (e instanceof ErroreRete && store.get('cache.eventi', null)) { lista = store.get('cache.eventi'); toast('Offline: dati salvati sul telefono', true); } else throw e; }
  const id = eventoScelto(lista);
  VIEW.innerHTML = `
    <div class="titolo"><div><h1>Ciao ${esc(s.utente.nome)}</h1>
      <p>${s.utente.ruolo === 'direzione' ? 'Direzione evento' : 'Arbitro'} · scegli l'evento e l'obiettivo che stai arbitrando</p></div>
      <div class="riga">${direzione() ? '<a class="btn oro" href="#/direzione">Gestione eventi</a>' : ''}
      <button class="btn fantasma piccolo" id="esci">Esci</button></div></div>
    ${lista.length ? `<label class="campo"><span>Evento</span>
      <select class="in" id="sel-ev">${lista.map(e => `<option value="${esc(e.id)}" ${e.id === id ? 'selected' : ''}>${esc(e.nome)} — ${esc(dataIt(e.data))} (${esc(C.STATI_EVENTO[e.stato])})</option>`).join('')}</select></label>
      <div id="ev-corpo"></div>` : `<div class="vuoto">Nessun evento disponibile.${direzione() ? ' <a href="#/evento/nuovo">Crea il primo evento</a>.' : ' La direzione deve aprire un evento.'}</div>`}`;
  $('#esci').addEventListener('click', async () => {
    if (store.get('coda', []).length && !(await conferma('Uscire?', 'Ci sono punteggi non ancora inviati: restano sul telefono e partono al prossimo accesso.', 'Esci'))) return;
    esci(false);
  });
  if (!lista.length) return;
  const sel = $('#sel-ev');
  sel.addEventListener('change', () => { store.set('evento', sel.value); corpoEvento(sel.value); });
  store.set('evento', id);
  await corpoEvento(id);
}

async function corpoEvento(id) {
  const box = $('#ev-corpo');
  box.innerHTML = '<div class="caricamento">Caricamento obiettivi…</div>';
  let ev, cl;
  try {
    const [a, b] = await Promise.all([api('evento', { id }), api('classifica', { evento: id })]);
    if (!a.ok) throw a;
    ev = a.evento; cl = b.ok ? b : null;
    store.set('cache.evento.' + id, ev);
  } catch (e) {
    ev = store.get('cache.evento.' + id, null);
    if (!ev) { box.innerHTML = `<div class="avviso err">${esc(messaggio(e))}</div>`; return; }
  }
  const fatti = {};
  if (cl) cl.righe.forEach(r => Object.keys(r.punti).forEach(o => { if (r.punti[o] != null) fatti[o] = (fatti[o] || 0) + 1; }));
  const objs = ev.obiettivi.filter(o => !o.soloDirezione || direzione());
  const np = ev.pattuglie.length;
  const ordinati = objs.slice().sort((a, b) => (mio(b) - mio(a)));
  box.innerHTML = `
    <div class="riga">
      ${statoBadge(ev.stato)}<span class="muted small">${np} pattuglie · ${objs.length} obiettivi${ev.pubblico ? ' · classifica pubblica' : ''}</span>
      <span class="spazio"></span><a class="btn piccolo" href="#/classifica/${encodeURIComponent(id)}">Classifica</a></div>
    ${ev.stato !== 'attivo' ? `<p class="avviso">${ev.stato === 'bozza' ? 'Evento in bozza: lo vede solo la direzione.' : ev.stato === 'concluso' ? 'Evento concluso: i punteggi sono chiusi agli arbitri.' : 'Evento archiviato.'}</p>` : ''}
    ${sezioniObiettivi(ordinati, o => {
      const n = fatti[o.id] || 0;
      return `<a class="card ${mio(o) ? 'mio' : ''}" href="#/obj/${encodeURIComponent(id)}/${encodeURIComponent(o.id)}">
        <span class="obj-num">${o.soloDirezione ? 'Direzione' : 'OBJ ' + esc(o.numero)}</span>
        <span class="card-t">${esc(o.nome)}</span>
        <span class="card-s">${[o.tipologia, o.finestra ? o.finestra + ' min' : '', (o.arbitri || []).join(', ')].filter(Boolean).map(esc).join(' · ')}</span>
        ${cl ? `<span class="card-s">${n}/${np} pattuglie</span><span class="barra"><i data-w="${np ? n / np * 100 : 0}"></i></span>` : ''}
      </a>`;
    })}`;
  larghezze(box);
}

function sezioniObiettivi(objs, card) {
  const u = sessione().utente;
  const miei = objs.filter(o => !C.permesso(o, u, null)), altri = objs.filter(o => C.permesso(o, u, null));
  return (miei.length ? `<h2>I tuoi obiettivi</h2><div class="griglia">${miei.map(card).join('')}</div>`
    : '<p class="avviso">Non sei assegnato a nessun obiettivo di questo evento: chiedi alla direzione.</p>')
    + (altri.length ? `<h2>Altri obiettivi <span class="muted small">(solo consultazione)</span></h2><div class="griglia">${altri.map(card).join('')}</div>` : '');
}

/* =========================== obiettivo: elenco pattuglie =========================== */
async function caricaObiettivo(ev, obj) {
  const k = 'cache.obj.' + ev + '.' + obj;
  try {
    const r = await api('obiettivo', { evento: ev, obiettivo: obj });
    if (!r.ok) throw r;
    store.set(k, r);
    return { d: r, offline: false };
  } catch (e) {
    const c = store.get(k, null);
    if (e instanceof ErroreRete && c) return { d: c, offline: true };
    throw e;
  }
}

async function vObiettivo(ev, obj) {
  VIEW.innerHTML = '<div class="caricamento">Caricamento…</div>';
  const { d, offline } = await caricaObiettivo(ev, obj);
  const o = d.obiettivo;
  const rec = {}; d.punteggi.forEach(r => { if (r.stato !== 'annullato') rec[r.pattuglia] = r; });
  const coda = {}; store.get('coda', []).forEach(q => { if (q.evento === ev && q.obiettivo === obj) coda[q.pattuglia] = q; });
  const fatti = d.pattuglie.filter(p => rec[p.id]).length;
  VIEW.innerHTML = `
    <a class="indietro" href="#/arbitri">← Obiettivi</a>
    <div class="titolo"><div><span class="obj-num">${o.soloDirezione ? 'Direzione' : 'OBJ ' + esc(o.numero)}</span><h1>${esc(o.nome)}</h1>
      <p>${[o.tipologia, o.finestra ? 'finestra ' + o.finestra + ' min' : '', (o.arbitri || []).length ? 'arbitri: ' + o.arbitri.join(', ') : ''].filter(Boolean).map(esc).join(' · ')}</p></div>
      <span class="badge ${fatti === d.pattuglie.length ? 'ok' : 'da'}">${fatti}/${d.pattuglie.length} fatte</span></div>
    ${offline ? '<p class="avviso">Offline: elenco salvato sul telefono, può non essere aggiornato.</p>' : ''}
    ${C.permesso(o, sessione().utente, null) ? `<p class="avviso err">${esc(C.permesso(o, sessione().utente, null))}.</p>` : ''}
    ${o.note ? `<p class="avviso">${esc(o.note)}</p>` : ''}
    <div class="lista">${d.pattuglie.map(p => {
      const r = rec[p.id], q = coda[p.id];
      const blocco = !C.permesso(o, sessione().utente, null) && C.permesso(o, sessione().utente, r || null, p.id);
      const altrui = r && !q && blocco;
      const cls = q ? 'attesa' : r ? 'fatto' : 'dafare';
      return `<a class="voce-pat ${cls}" href="#/punteggio/${encodeURIComponent(ev)}/${encodeURIComponent(obj)}/${encodeURIComponent(p.id)}">
        <div><div class="nome">${esc(p.nome)}</div>
        <div class="det">${q ? 'In attesa di invio (' + esc(oraBreve(q.quando)) + ')' : r ? 'Confermato da ' + esc(r.arbitro) + ' alle ' + esc(oraBreve(r.quando)) + (r.versione > 1 ? ' · corretto' : '') + (altrui ? ' · solo lui può correggerla' : '') : blocco ? 'Turno di un altro arbitro' : 'Da arbitrare'}</div></div>
        <span class="pt">${q ? pt(q.totale) : r ? pt(r.totale) : '<span class="badge da">da fare</span>'}</span></a>`;
    }).join('') || '<div class="vuoto">Nessuna pattuglia nell\'evento.</div>'}</div>`;
}

/* =========================== scheda punteggio =========================== */
async function vPunteggio(ev, obj, pat) {
  VIEW.innerHTML = '<div class="caricamento">Caricamento…</div>';
  const { d, offline } = await caricaObiettivo(ev, obj);
  const o = d.obiettivo;
  const p = d.pattuglie.find(x => x.id === pat);
  if (!p) throw { messaggio: 'Pattuglia non trovata' };
  const rec = d.punteggi.find(r => r.pattuglia === pat && r.stato !== 'annullato') || null;
  const kB = 'bozza.' + ev + '.' + obj + '.' + pat, kT = 'crono.' + ev + '.' + obj + '.' + pat;
  const inCoda = store.get('coda', []).find(q => q.evento === ev && q.obiettivo === obj && q.pattuglia === pat);
  const bozza = store.get(kB, null);
  const S = {
    valori: Object.assign(C.valoriVuoti(o), rec ? rec.valori : {}, inCoda ? inCoda.valori : {}, bozza ? bozza.valori : {}),
    nota: bozza ? bozza.nota : inCoda ? inCoda.nota : rec ? rec.nota : '',
    base: rec ? rec.versione : 0
  };
  const chiusoArbitri = d.evento.stato !== 'attivo' && !direzione();
  const vieto = C.permesso(o, sessione().utente, rec, pat);
  const bonus = o.voci.find(x => x.tipo === 'bonus_tempo');

  VIEW.innerHTML = `
    <a class="indietro" href="#/obj/${encodeURIComponent(ev)}/${encodeURIComponent(obj)}">← ${o.soloDirezione ? 'Penalità' : 'OBJ ' + esc(o.numero)} · pattuglie</a>
    <div class="scheda-h"><span class="obj-num">${o.soloDirezione ? 'Direzione' : 'OBJ ' + esc(o.numero) + ' · ' + esc(o.nome)}</span></div>
    <div class="scheda-h"><span class="pat-nome">${esc(p.nome)}</span></div>
    <div class="info-obj">${[o.tipologia ? 'Tipo ' + o.tipologia : '', o.finestra ? 'Finestra ' + o.finestra + ' min' : '', 'Previsti ' + C.previsti(o) + ' pt'].filter(Boolean).map(esc).join('<span>·</span>')}</div>
    ${offline ? '<p class="avviso">Offline: puoi compilare e confermare, l\'invio parte appena torna la rete.</p>' : ''}
    ${chiusoArbitri ? '<p class="avviso err">Evento non attivo: i punteggi si possono solo consultare.</p>' : vieto ? `<p class="avviso err">${esc(vieto)}.</p>` : ''}
    ${inCoda ? `<p class="avviso">Questo punteggio è confermato sul telefono ma <b>non ancora inviato</b> (${esc(oraBreve(inCoda.quando))}). ${inCoda.errore ? '<br><b>' + esc(inCoda.errore) + '</b>' : ''}</p>` : ''}
    ${rec && !inCoda ? `<p class="avviso esistente">Già confermato da <b>${esc(rec.arbitro)}</b> alle ${esc(rec.quando)} (${pt(rec.totale)}). ${vieto ? '' : 'Se c\'è un errore puoi correggerlo e riconfermare: resta traccia nello storico.'}</p>` : ''}
    ${bozza && !inCoda ? '<p class="muted small">Bozza ripresa dal telefono. <button class="btn piccolo fantasma" id="scarta">Scarta bozza</button></p>' : ''}
    ${bonus && o.finestra ? `<div class="crono" id="crono"><div><div class="tempo" id="cr-t">0:00</div><div class="resto" id="cr-r"></div></div>
      <span class="spazio"></span><button class="btn" id="cr-avvia" type="button">▶ Avvia finestra</button>
      <button class="btn oro" id="cr-stop" type="button" hidden>■ Obiettivo completato</button>
      <button class="btn piccolo fantasma" id="cr-azzera" type="button" hidden>Azzera</button></div>` : ''}
    <div class="voci" id="voci"></div>
    <h2>Note per la direzione</h2>
    <textarea class="nota" id="nota" maxlength="500" placeholder="Facoltativo: cosa è successo, contestazioni, dettagli utili">${esc(S.nota)}</textarea>
    <div class="barra-tot"><div class="dentro">
      <div class="tot-l"><span>Totale ${esc(p.nome)}</span><b id="tot">0</b><span class="mancano" id="mancano"></span></div>
      <button class="btn primario" id="conferma" ${chiusoArbitri || vieto ? 'disabled' : ''}>${rec ? 'Riconferma' : 'Conferma punteggio'}</button>
    </div></div>`;

  const salvaBozza = () => store.set(kB, { valori: S.valori, nota: S.nota, quando: Date.now() });

  function disegnaVoci() {
    const calc = C.calcola(o, S.valori);
    const box = $('#voci');
    box.innerHTML = o.voci.map(x => {
      const v = S.valori[x.id], punti = calc.righe[x.id] || 0;
      const ann = calc.annullate[x.id] || (calc.fuoriFinestra && x.tipo !== 'fuori_finestra');
      const esclusa = x.esclusaSe && S.valori[x.esclusaSe] === true;
      const altro = x.esclusaSe ? o.voci.find(y => y.id === x.esclusaSe) : null;
      let cls = '', ctrl = '', aiuto = x.aiuto || '';
      if (x.tipo === 'si_no') {
        cls = ann || esclusa ? 'annullata' : v === true ? 'si' : v === false ? 'no' : '';
        if (esclusa) aiuto = (aiuto ? aiuto + ' · ' : '') + 'Non si somma con ' + (altro.codice || altro.testo);
        else if (altro) aiuto = (aiuto ? aiuto + ' · ' : '') + 'Solo se ' + (altro.codice || altro.testo) + ' non riuscita';
        ctrl = `<div class="sn"><button type="button" class="si" data-v="${esc(x.id)}" data-sn="1" aria-pressed="${v === true}">✔ Convalida ${pt(x.punti)}</button>
          <button type="button" class="no" data-v="${esc(x.id)}" data-sn="0" aria-pressed="${v === false}">✘ Nega</button></div>`;
      } else if (x.tipo === 'conteggio') {
        const n = Number(v) || 0;
        cls = ann ? 'annullata' : n ? (x.punti < 0 ? 'no' : 'si') : '';
        ctrl = `<div class="stepper"><button type="button" data-v="${esc(x.id)}" data-d="-1" ${n <= 0 ? 'disabled' : ''} aria-label="meno">−</button>
          <output>${n}</output><button type="button" data-v="${esc(x.id)}" data-d="1" ${n >= x.max ? 'disabled' : ''} aria-label="più">+</button></div>
          <span class="moltiplica">× ${pt(x.punti)} · max ${x.max}</span>`;
      } else if (x.tipo === 'numero') {
        cls = ann ? 'annullata' : Number(v) ? 'si' : '';
        ctrl = `<input class="campo-num" type="number" inputmode="numeric" data-v="${esc(x.id)}" data-num min="${x.min}" max="${x.max}" step="1" value="${v == null ? '' : esc(v)}">
          <span class="moltiplica">da ${x.min} a ${x.max}</span>`;
      } else if (x.tipo === 'bonus_tempo') {
        cls = punti > 0 ? 'si' : '';
        const s = C.secondi(v);
        aiuto = (aiuto ? aiuto + ' · ' : '') + (s == null ? 'Tempo impiegato dall\'apertura della finestra (mm:ss), o usa il cronometro'
          : !calc.completo && x.soloAl100 !== false ? 'Bonus solo con obiettivo al 100%' : calc.minutiRisparmiati + ' min interi risparmiati su ' + o.finestra);
        ctrl = `<div class="tempo-in"><input class="campo-num" type="text" inputmode="decimal" placeholder="mm:ss" data-v="${esc(x.id)}" data-tempo value="${s == null ? '' : C.mmss(s)}">
          <span class="moltiplica">${pt(x.punti)} al minuto${x.max ? ' · max ' + x.max + ' min' : ''}</span></div>`;
      } else if (x.tipo === 'annulla' || x.tipo === 'fuori_finestra') {
        cls = v === true ? 'flag-on' : '';
        const quali = x.tipo === 'annulla' ? 'Annulla: ' + x.annulla.map(a => { const y = o.voci.find(z => z.id === a); return y ? (y.codice || y.testo) : a; }).join(', ')
          : 'Il totale dell\'obiettivo diventa ' + pt(-(x.punti || C.previsti(o)));
        aiuto = (aiuto ? aiuto + ' · ' : '') + quali;
        ctrl = `<label class="switch"><input type="checkbox" data-v="${esc(x.id)}" data-flag ${v === true ? 'checked' : ''}><span>${v === true ? 'Sì' : 'No'}</span></label>`;
      }
      const pcls = punti < 0 ? 'neg' : punti === 0 ? 'zero' : '';
      return `<div class="voce ${cls}">
        <div class="vt">${x.codice ? `<div class="vc">${esc(x.codice)}</div>` : ''}<div class="vd">${esc(x.testo)}</div>${aiuto ? `<div class="va">${esc(aiuto)}</div>` : ''}</div>
        <div class="vp ${pcls}">${x.tipo === 'annulla' ? '' : pt(punti)}</div>
        <div class="ctrl">${ctrl}</div></div>`;
    }).join('');
    $('#tot').textContent = pt(calc.totale).replace('+', '');
    const mancano = C.valida(o, S.valori);
    $('#mancano').textContent = mancano.length ? mancano.length === 1 ? mancano[0] : mancano.length + ' voci da decidere' : calc.completo ? 'Obiettivo al 100%' : '';
  }

  const voci = $('#voci');
  voci.addEventListener('click', e => {
    if (chiusoArbitri) return;
    const b = e.target.closest('button[data-v]');
    if (!b) return;
    const id = b.dataset.v, x = o.voci.find(y => y.id === id);
    if (b.dataset.sn != null) {
      const nv = b.dataset.sn === '1';
      S.valori[id] = S.valori[id] === nv ? null : nv;
    } else if (b.dataset.d) {
      S.valori[id] = Math.max(0, Math.min(x.max, (Number(S.valori[id]) || 0) + Number(b.dataset.d)));
    }
    salvaBozza(); disegnaVoci();
    if (navigator.vibrate) try { navigator.vibrate(12); } catch (er) { /* */ }
  });
  voci.addEventListener('change', e => {
    const el = e.target;
    if (!el.dataset.v || chiusoArbitri) return;
    if (el.dataset.flag != null) S.valori[el.dataset.v] = el.checked;
    else if (el.dataset.num != null) S.valori[el.dataset.v] = el.value === '' ? null : Number(el.value);
    else if (el.dataset.tempo != null) {
      const s = C.secondi(el.value);
      if (el.value.trim() && s == null) { toast('Tempo non valido: usa mm:ss, es. 14:30', true); return; }
      S.valori[el.dataset.v] = s;
    }
    salvaBozza(); disegnaVoci();
  });
  $('#nota').addEventListener('input', e => { S.nota = e.target.value; salvaBozza(); });
  const sc = $('#scarta');
  if (sc) sc.addEventListener('click', () => { store.del(kB); render(); });
  disegnaVoci();

  // cronometro della finestra d'attacco
  if (bonus && o.finestra) {
    let tick = null;
    const T = () => store.get(kT, null);
    const fin = o.finestra * 60;
    const aggiorna = () => {
      const t = T(), box = $('#crono');
      if (!box) return;
      const el = t ? Math.floor(((t.stop || Date.now()) - t.avvio) / 1000) : 0;
      $('#cr-t').textContent = C.mmss(el);
      $('#cr-r').textContent = !t ? 'Avvia ai 2 fischi: il tempo finale va nel bonus'
        : t.stop ? 'Fermato: tempo impiegato ' + C.mmss(el) : el > fin ? 'Finestra scaduta da ' + C.mmss(el - fin) : 'Restano ' + C.mmss(fin - el);
      box.classList.toggle('scaduto', !!t && !t.stop && el > fin);
      box.classList.toggle('fermo', !!(t && t.stop));
      $('#cr-avvia').hidden = !!t;
      $('#cr-stop').hidden = !t || !!t.stop;
      $('#cr-azzera').hidden = !t;
    };
    $('#cr-avvia').addEventListener('click', () => { store.set(kT, { avvio: Date.now(), stop: null }); aggiorna(); });
    $('#cr-stop').addEventListener('click', () => {
      const t = T(); if (!t) return;
      t.stop = Date.now(); store.set(kT, t);
      S.valori[bonus.id] = Math.floor((t.stop - t.avvio) / 1000);
      salvaBozza(); disegnaVoci(); aggiorna();
      toast('Tempo impiegato ' + C.mmss(S.valori[bonus.id]));
    });
    $('#cr-azzera').addEventListener('click', async () => {
      if (!(await conferma('Azzerare il cronometro?', 'Il tempo già inserito nel bonus resta finché non lo cambi.', 'Azzera'))) return;
      store.del(kT); aggiorna();
    });
    aggiorna();
    tick = setInterval(aggiorna, 500);
    alCambio(() => clearInterval(tick));
  }

  $('#conferma').addEventListener('click', () => {
    const err = C.valida(o, S.valori);
    if (err.length) { modale(`<h3>Mancano delle decisioni</h3>${errori(err)}<div class="azioni"><button class="btn primario" data-chiudi>Ok</button></div>`); return; }
    const calc = C.calcola(o, S.valori);
    const righe = o.voci.map(x => {
      const v = S.valori[x.id];
      let det = '';
      if (x.tipo === 'si_no') det = calc.annullate[x.id] ? 'annullata' : v ? 'convalidata' : 'negata';
      else if (x.tipo === 'conteggio') det = (v || 0) + ' × ' + x.punti;
      else if (x.tipo === 'bonus_tempo') det = v == null ? 'tempo non inserito' : C.mmss(v) + ' → ' + calc.minutiRisparmiati + ' min';
      else if (x.tipo === 'annulla' || x.tipo === 'fuori_finestra') { if (!v) return ''; det = 'SÌ'; }
      else det = String(v);
      return `<tr><td><b>${esc(x.codice || '')}</b> ${esc(x.testo)}<br><span class="muted small">${esc(det)}</span></td><td>${x.tipo === 'annulla' ? '' : pt(calc.righe[x.id] || 0)}</td></tr>`;
    }).join('');
    modale(`<h3>Confermi il punteggio?</h3>
      <p class="muted">${esc(o.soloDirezione ? o.nome : 'OBJ ' + o.numero + ' · ' + o.nome)} — pattuglia <b>${esc(p.nome)}</b></p>
      <table class="riepilogo">${righe}<tr class="totale"><td>Totale</td><td>${pt(calc.totale)}</td></tr></table>
      ${S.nota ? `<p class="small muted">Nota: ${esc(S.nota)}</p>` : ''}
      <div class="azioni"><button class="btn" data-chiudi>Correggi</button><button class="btn primario" id="m-invia" autofocus>Conferma e invia</button></div>`,
    (box, chiudi) => {
      $('#m-invia', box).addEventListener('click', async () => {
        const b = $('#m-invia', box); b.disabled = true; b.textContent = 'Invio…';
        const q = { idRichiesta: uid(), evento: ev, obiettivo: obj, pattuglia: pat, valori: S.valori, nota: S.nota, versioneBase: S.base,
          totale: calc.totale, quando: new Date().toLocaleString('it-IT'), etichetta: (o.soloDirezione ? o.nome : 'OBJ ' + o.numero) + ' · ' + p.nome };
        const esito = await inviaUno(q);
        chiudi();
        if (esito === 'ok') { store.del(kB); toast('Punteggio confermato: ' + pt(calc.totale)); location.hash = '#/obj/' + encodeURIComponent(ev) + '/' + encodeURIComponent(obj); }
        else if (esito === 'coda') { store.del(kB); toast('Niente rete: salvato sul telefono, parte da solo', true); location.hash = '#/obj/' + encodeURIComponent(ev) + '/' + encodeURIComponent(obj); }
        else if (esito && esito.conflitto) {
          const a = esito.conflitto;
          const ok = await conferma('Punteggio già inserito', `${esc(esito.messaggio)}.<br>Vuoi sostituirlo con il tuo (${pt(calc.totale)})?`, 'Sostituisci', true);
          if (ok) { q.forza = true; const e2 = await inviaUno(q); if (e2 === 'ok' || e2 === 'coda') { store.del(kB); toast(e2 === 'ok' ? 'Punteggio sostituito' : 'Salvato sul telefono, parte da solo'); location.hash = '#/obj/' + encodeURIComponent(ev) + '/' + encodeURIComponent(obj); } }
          else { S.base = a.versione; render(); }
        } else if (esito && esito.messaggio) {
          modale(`<h3>Non salvato</h3><div class="avviso err">${esc(esito.messaggio)}</div><div class="azioni"><button class="btn primario" data-chiudi>Ok</button></div>`);
        }
      });
    });
  });
}

/* =========================== coda di invio (rete assente) =========================== */
async function inviaUno(q) {
  try {
    const r = await api('salva_punteggio', q);
    if (r.ok) { togliDaCoda(q); aggiornaCacheObj(q, r.record); return 'ok'; }
    if (r.errore === 'conflitto') { togliDaCoda(q); return { conflitto: r.attuale, messaggio: r.messaggio }; }
    if (r.errore === 'sessione') { mettiInCoda(q, 'Accedi di nuovo per inviarlo'); return 'coda'; }
    togliDaCoda(q);
    return { messaggio: r.messaggio };
  } catch (e) {
    if (e instanceof ErroreRete) { mettiInCoda(q); return 'coda'; }
    return { messaggio: messaggio(e) };
  }
}
function chiaveQ(q) { return q.evento + '|' + q.obiettivo + '|' + q.pattuglia; }
function mettiInCoda(q, errore) {
  const c = store.get('coda', []).filter(x => chiaveQ(x) !== chiaveQ(q));
  c.push(Object.assign({}, q, { errore: errore || '' }));
  store.set('coda', c); aggiornaTestata();
}
function togliDaCoda(q) { store.set('coda', store.get('coda', []).filter(x => chiaveQ(x) !== chiaveQ(q))); aggiornaTestata(); }
function aggiornaCacheObj(q, record) {
  const k = 'cache.obj.' + q.evento + '.' + q.obiettivo, c = store.get(k, null);
  if (!c || !record) return;
  c.punteggi = c.punteggi.filter(r => r.pattuglia !== q.pattuglia).concat([record]);
  store.set(k, c);
}
let inviando = false;
async function inviaCoda() {
  if (inviando || !sessione()) return;
  const c = store.get('coda', []);
  if (!c.length) return;
  inviando = true;
  let inviati = 0;
  try {
    for (const q of c) {
      const e = await inviaUno(q);
      if (e === 'ok') inviati++;
      else if (e === 'coda') break;
      else if (e && (e.conflitto || e.messaggio)) {
        toast('Non inviato ' + q.etichetta + ': ' + (e.messaggio || 'conflitto'), true);
      }
    }
  } finally { inviando = false; }
  if (inviati) { toast(inviati === 1 ? 'Punteggio in attesa inviato' : inviati + ' punteggi in attesa inviati'); if (/^#\/obj\//.test(location.hash)) render(); }
}
setInterval(inviaCoda, 20000);
$('#coda').addEventListener('click', () => {
  const c = store.get('coda', []);
  modale(`<h3>Punteggi da inviare</h3><p class="muted">Confermati sul telefono quando mancava la rete. Partono da soli appena c'è connessione.</p>
    <table class="riepilogo">${c.map(q => `<tr><td>${esc(q.etichetta)}<br><span class="small muted">${esc(q.quando)}${q.errore ? ' · ' + esc(q.errore) : ''}</span></td><td>${pt(q.totale)}</td></tr>`).join('')}</table>
    <div class="azioni"><button class="btn" data-chiudi>Chiudi</button><button class="btn primario" id="m-ora">Invia ora</button></div>`,
  (box, chiudi) => $('#m-ora', box).addEventListener('click', async () => { chiudi(); await inviaCoda(); if (store.get('coda', []).length) toast('Ancora nessuna connessione', true); }));
});

/* =========================== direzione: eventi =========================== */
async function vDirezione() {
  VIEW.innerHTML = '<div class="caricamento">Caricamento…</div>';
  const lista = await caricaEventi();
  VIEW.innerHTML = `
    <a class="indietro" href="#/arbitri">← Area arbitri</a>
    <div class="titolo"><div><h1>Gestione eventi</h1><p>Crea, configura e apri gli eventi. Ogni evento ha i suoi obiettivi, punteggi e pattuglie.</p></div>
      <div class="riga"><a class="btn" href="#/utenti">Utenti e PIN</a></div></div>
    <div class="griglia">
      <a class="card nuovo" href="#/evento/nuovo">＋ Nuovo evento</a>
      ${lista.map(e => `<div class="card" data-ev="${esc(e.id)}">
        ${statoBadge(e.stato)}
        <span class="card-t">${esc(e.nome)}</span>
        <span class="card-s">${esc(dataIt(e.data))}${e.luogo ? ' · ' + esc(e.luogo) : ''}</span>
        <span class="card-s">${e.obiettivi} obiettivi · ${e.pattuglie} pattuglie · classifica ${e.pubblico ? 'pubblica' : 'riservata'}</span>
        <div class="riga">
          <a class="btn piccolo primario" href="#/evento/${encodeURIComponent(e.id)}">Modifica</a>
          <a class="btn piccolo" href="#/dettaglio/${encodeURIComponent(e.id)}">Punteggi</a>
          <a class="btn piccolo" href="#/storico/${encodeURIComponent(e.id)}">Storico</a>
          <button class="btn piccolo" data-duplica="${esc(e.id)}">Duplica</button>
        </div></div>`).join('')}
    </div>`;
  $$('[data-duplica]').forEach(b => b.addEventListener('click', async () => {
    const e = lista.find(x => x.id === b.dataset.duplica);
    modale(`<h3>Duplica «${esc(e.nome)}»</h3><p class="muted">Copia obiettivi, voci e punteggi previsti. Il nuovo evento nasce in bozza, senza punteggi.</p>
      <div class="campi"><label class="campo"><span>Nome</span><input class="in" id="d-nome" value="${esc('Copia di ' + e.nome)}"></label>
      <label class="campo"><span>Data</span><input class="in" id="d-data" type="date" value="${esc(e.data || '')}"></label></div>
      <label class="check"><input type="checkbox" id="d-pat"> Senza pattuglie (le inserisco dopo)</label>
      <div class="azioni"><button class="btn" data-chiudi>Annulla</button><button class="btn primario" id="d-ok">Duplica</button></div>`,
    (box, chiudi) => $('#d-ok', box).addEventListener('click', async () => {
      try {
        const r = await api('duplica_evento', { id: e.id, nome: $('#d-nome', box).value, data: $('#d-data', box).value, senzaPattuglie: $('#d-pat', box).checked });
        if (!r.ok) { toast(r.messaggio, true); return; }
        chiudi(); toast('Evento duplicato'); location.hash = '#/evento/' + encodeURIComponent(r.evento.id);
      } catch (er) { toast(messaggio(er), true); }
    }));
  }));
}

/* =========================== direzione: editor evento =========================== */
const MODELLI = {
  difensori: () => ({ id: 'dif', codice: 'DIF', testo: 'Difensori eliminati', tipo: 'conteggio', punti: 40, max: 4 }),
  ribelli: () => ({ id: 'rib', codice: 'RIB', testo: 'Ribelli eliminati', tipo: 'conteggio', punti: 30, max: 4 }),
  civili: () => ({ id: 'civ', codice: 'CIV', testo: 'Civili colpiti', tipo: 'conteggio', punti: -25, max: 3 }),
  bonus: () => ({ id: 'bonus', codice: 'BONUS', testo: 'Bonus tempo: minuti interi risparmiati sulla finestra (solo obj al 100%)', tipo: 'bonus_tempo', punti: 10 }),
  fuori: () => ({ id: 'fuori', codice: 'FUORI', testo: 'Attacco fuori finestra (punti negativi pari ai previsti)', tipo: 'fuori_finestra' })
};
function nuovoObiettivo(n, pcr) {
  const o = { id: 'o' + uid().slice(0, 8), numero: String(n), nome: '', tipologia: pcr ? 'A+E' : '', finestra: pcr ? 20 : 0, arbitri: [], voci: [] };
  if (pcr) o.voci = [MODELLI.difensori(), { id: 'e1', codice: 'E1', testo: '', tipo: 'si_no', punti: 100 }, MODELLI.bonus(), MODELLI.fuori()];
  else o.voci = [{ id: 'e1', codice: 'E1', testo: '', tipo: 'si_no', punti: 100 }];
  return o;
}
function eventoModello(pcr) {
  return {
    nome: '', data: '', luogo: '', tipo: pcr ? 'PCR' : '', stato: 'bozza', pubblico: false, note: '',
    pattuglie: [], obiettivi: pcr ? [nuovoObiettivo(1, true), {
      id: 'penalita', numero: 'PEN', nome: 'Penalità generali', tipologia: '', finestra: 0, soloDirezione: true, arbitri: [], voci: [
        { id: 'carto', codice: 'CARTO', testo: 'Aiuto cartografico', tipo: 'conteggio', punti: -300, max: 5 },
        { id: 'antisp', codice: 'ANTISP', testo: 'Comportamento antisportivo', tipo: 'conteggio', punti: -500, max: 5 }] }] : [nuovoObiettivo(1, false)]
  };
}

async function vEditor(id) {
  VIEW.innerHTML = '<div class="caricamento">Caricamento…</div>';
  let ED, versione = null, usati = {};
  if (id === 'nuovo') {
    const scelta = await new Promise(res => modale(`<h3>Nuovo evento</h3><p class="muted">Da dove parto?</p>
      <div class="lista"><button class="btn largo primario" data-m="pcr">Modello PCR / PLR (difensori 40, ribelli 30, civili −25, bonus 10/min, fuori finestra, penalità generali)</button>
      <button class="btn largo" data-m="vuoto">Evento vuoto</button></div><div class="azioni"><button class="btn fantasma" data-chiudi>Annulla</button></div>`,
    (box, chiudi) => { $$('[data-m]', box).forEach(b => b.addEventListener('click', () => { chiudi(); res(b.dataset.m); })); $$('[data-chiudi]', box).forEach(b => b.addEventListener('click', () => res(null))); }));
    if (!scelta) { location.hash = '#/direzione'; return; }
    ED = eventoModello(scelta === 'pcr');
  } else {
    const r = await api('dettaglio', { evento: id });
    if (!r.ok) throw r;
    ED = r.evento; versione = r.versione;
    r.punteggi.forEach(p => { if (p.stato !== 'annullato') { usati['o:' + p.obiettivo] = (usati['o:' + p.obiettivo] || 0) + 1; usati['p:' + p.pattuglia] = (usati['p:' + p.pattuglia] || 0) + 1; } });
  }
  const aperti = new Set(id === 'nuovo' ? ED.obiettivi.map(o => o.id).slice(0, 1) : []);
  let sporco = false;
  const segna = () => { sporco = true; };
  const avvisoUscita = e => { if (sporco) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', avvisoUscita);
  alCambio(() => window.removeEventListener('beforeunload', avvisoUscita));

  const opt = (v, cur, l) => `<option value="${esc(v)}" ${String(v) === String(cur) ? 'selected' : ''}>${esc(l)}</option>`;

  function vVoce(o, oi, x, vi) {
    const k = `obiettivi.${oi}.voci.${vi}`;
    const altri = o.voci.filter(y => y !== x);
    let r2 = '';
    if (x.tipo === 'si_no') r2 = `<label class="campo"><span>Punti</span><input class="in" type="number" data-k="${k}.punti" value="${esc(x.punti)}"></label>
      <label class="check"><input type="checkbox" data-k="${k}.necessaria" data-bool-inv ${x.necessaria === false ? '' : 'checked'}> Serve per il 100%</label>
      <label class="campo largo"><span>Alternativa a (non si somma con)</span><select class="in" data-k="${k}.esclusaSe">${opt('', x.esclusaSe || '', '—')}
        ${altri.filter(y => y.tipo === 'si_no').map(y => opt(y.id, x.esclusaSe || '', (y.codice || '') + ' ' + (y.testo || '').slice(0, 40))).join('')}</select></label>`;
    else if (x.tipo === 'conteggio') r2 = `<label class="campo"><span>Punti cad.</span><input class="in" type="number" data-k="${k}.punti" value="${esc(x.punti)}"></label>
      <label class="campo"><span>Massimo</span><input class="in" type="number" min="0" data-k="${k}.max" value="${esc(x.max)}"></label>`;
    else if (x.tipo === 'numero') r2 = `<label class="campo"><span>Minimo</span><input class="in" type="number" data-k="${k}.min" value="${esc(x.min == null ? 0 : x.min)}"></label>
      <label class="campo"><span>Massimo</span><input class="in" type="number" data-k="${k}.max" value="${esc(x.max == null ? 100 : x.max)}"></label>`;
    else if (x.tipo === 'bonus_tempo') r2 = `<label class="campo"><span>Punti al minuto</span><input class="in" type="number" data-k="${k}.punti" value="${esc(x.punti)}"></label>
      <label class="campo"><span>Max minuti</span><input class="in" type="number" min="0" placeholder="nessuno" data-k="${k}.max" value="${esc(x.max == null ? '' : x.max)}"></label>
      <label class="check"><input type="checkbox" data-k="${k}.soloAl100" data-bool-inv ${x.soloAl100 === false ? '' : 'checked'}> Solo con obiettivo al 100%</label>`;
    else if (x.tipo === 'annulla') r2 = `<div class="campo largo"><span>Voci annullate</span><div class="annulla-scelte">${altri.filter(y => y.tipo !== 'annulla' && y.tipo !== 'fuori_finestra').map(y =>
      `<label class="check"><input type="checkbox" data-ann="${k}" value="${esc(y.id)}" ${(x.annulla || []).includes(y.id) ? 'checked' : ''}> ${esc(y.codice || y.testo.slice(0, 20))}</label>`).join('')}</div></div>`;
    else if (x.tipo === 'fuori_finestra') r2 = `<label class="campo"><span>Penalità (0 = previsti)</span><input class="in" type="number" min="0" data-k="${k}.punti" value="${esc(x.punti || 0)}"></label>`;
    return `<div class="ed-voce">
      <div class="r1"><label class="campo"><span>Codice</span><input class="in" data-k="${k}.codice" value="${esc(x.codice)}" maxlength="12"></label>
        <label class="campo"><span>Cosa convalida l'arbitro</span><input class="in" data-k="${k}.testo" value="${esc(x.testo)}" maxlength="160"></label>
        <label class="campo tipo"><span>Tipo</span><select class="in" data-k="${k}.tipo" data-ristruttura>${Object.keys(C.TIPI).map(t => opt(t, x.tipo, C.TIPI[t])).join('')}</select></label></div>
      <div class="r2">${r2}<label class="campo largo"><span>Nota per l'arbitro (facoltativa)</span><input class="in" data-k="${k}.aiuto" value="${esc(x.aiuto || '')}" maxlength="300"></label>
        <div class="azioni"><button class="btn piccolo" data-act="su-v" data-o="${oi}" data-v="${vi}" title="Sposta su">↑</button>
        <button class="btn piccolo" data-act="giu-v" data-o="${oi}" data-v="${vi}" title="Sposta giù">↓</button>
        <button class="btn piccolo pericolo" data-act="del-v" data-o="${oi}" data-v="${vi}" title="Elimina voce">✕</button></div></div></div>`;
  }

  function vObj(o, oi) {
    const k = `obiettivi.${oi}`;
    const n = usati['o:' + o.id] || 0;
    return `<details class="ed-obj" data-oid="${esc(o.id)}" ${aperti.has(o.id) ? 'open' : ''}>
      <summary><span class="obj-num">${o.soloDirezione ? 'Direzione' : 'OBJ ' + esc(o.numero)}</span><b>${esc(o.nome || 'senza nome')}</b>
        <span class="previsti">previsti ${C.previsti(o)} pt${o.tipologia ? ' · ' + esc(o.tipologia) : ''}${n ? ' · ' + n + ' punteggi inseriti' : ''}</span></summary>
      <div class="corpo">
        <div class="campi">
          <label class="campo"><span>Numero</span><input class="in" data-k="${k}.numero" value="${esc(o.numero)}" maxlength="10"></label>
          <label class="campo"><span>Nome</span><input class="in" data-k="${k}.nome" value="${esc(o.nome)}" maxlength="100"></label>
          <label class="campo"><span>Tipologia (es. A+E)</span><input class="in" data-k="${k}.tipologia" value="${esc(o.tipologia)}" maxlength="20"></label>
          <label class="campo"><span>Finestra d'attacco (min)</span><input class="in" type="number" min="0" data-k="${k}.finestra" value="${esc(o.finestra)}"></label>
          <label class="campo"><span>Arbitri (separati da virgola)</span><input class="in" data-k="${k}.arbitri" data-lista value="${esc((o.arbitri || []).join(', '))}"></label>
        </div>
        <label class="check"><input type="checkbox" data-k="${k}.soloDirezione" data-bool ${o.soloDirezione ? 'checked' : ''}> Solo direzione (es. penalità generali: gli arbitri non lo vedono)</label>
        <label class="campo"><span>Nota per gli arbitri (facoltativa)</span><input class="in" data-k="${k}.note" value="${esc(o.note || '')}" maxlength="500"></label>
        <div>${o.voci.map((x, vi) => vVoce(o, oi, x, vi)).join('')}</div>
        <div class="riga">
          <button class="btn piccolo" data-act="add-v" data-o="${oi}">＋ Voce</button>
          <button class="btn piccolo" data-act="std" data-o="${oi}">＋ Voci standard PCR</button>
          <span class="spazio"></span>
          <button class="btn piccolo" data-act="su-o" data-o="${oi}">↑</button><button class="btn piccolo" data-act="giu-o" data-o="${oi}">↓</button>
          <button class="btn piccolo pericolo" data-act="del-o" data-o="${oi}">Elimina obiettivo</button>
        </div>
      </div></details>`;
  }

  function disegna() {
    const y = window.scrollY;
    const n = C.normalizzaEvento(ED);
    const av = C.avvisi(n.evento);
    VIEW.innerHTML = `
      <a class="indietro" href="#/direzione">← Gestione eventi</a>
      <div class="titolo"><div><h1>${id === 'nuovo' ? 'Nuovo evento' : 'Modifica evento'}</h1><p>${esc(ED.nome || '')}</p></div>
        <div class="riga"><button class="btn piccolo" id="json">JSON</button><button class="btn primario" id="salva">Salva</button></div></div>
      <div id="esito"></div>
      <div class="pannello"><div class="campi">
        <label class="campo"><span>Nome evento</span><input class="in" data-k="nome" value="${esc(ED.nome)}" maxlength="120" placeholder="es. PCR 7 febbraio 2027"></label>
        <label class="campo"><span>Data</span><input class="in" type="date" data-k="data" value="${esc(ED.data)}"></label>
        <label class="campo"><span>Luogo</span><input class="in" data-k="luogo" value="${esc(ED.luogo)}" maxlength="120"></label>
        <label class="campo"><span>Tipo (es. PCR, PLR, Domination)</span><input class="in" data-k="tipo" value="${esc(ED.tipo)}" maxlength="30"></label>
        <label class="campo"><span>Stato</span><select class="in" data-k="stato">${Object.keys(C.STATI_EVENTO).map(s => opt(s, ED.stato, C.STATI_EVENTO[s])).join('')}</select></label>
      </div>
      <label class="check"><input type="checkbox" data-k="pubblico" data-bool ${ED.pubblico ? 'checked' : ''}> Classifica pubblica (le squadre la vedono in tempo reale dalla pagina iniziale)</label>
      <label class="campo"><span>Note</span><input class="in" data-k="note" value="${esc(ED.note || '')}" maxlength="1000"></label></div>
      <h2>Pattuglie (${ED.pattuglie.length})</h2>
      <div class="pannello"><div class="ed-pat">${ED.pattuglie.map((p, i) => `<div class="riga-pat"><input class="in" data-k="pattuglie.${i}.nome" value="${esc(p.nome)}" maxlength="60" placeholder="Nome pattuglia">
        <button class="btn piccolo pericolo" data-act="del-p" data-p="${i}" title="Elimina">✕</button></div>`).join('')}</div>
        <div class="riga"><button class="btn piccolo" data-act="add-p">＋ Pattuglia</button>
        <button class="btn piccolo" data-act="incolla-p">Incolla elenco</button></div></div>
      <h2>Obiettivi (${ED.obiettivi.length})</h2>
      ${av.length ? `<div class="avviso"><b>Da verificare</b><ul>${av.map(a => `<li>${esc(a)}</li>`).join('')}</ul></div>` : ''}
      <div id="objs">${ED.obiettivi.map(vObj).join('')}</div>
      <div class="riga"><button class="btn" data-act="add-o">＋ Obiettivo</button></div>`;
    window.scrollTo(0, y);
  }

  function imposta(path, val) {
    const p = path.split('.');
    let o = ED;
    for (let i = 0; i < p.length - 1; i++) o = o[p[i]];
    o[p[p.length - 1]] = val;
  }

  const ascolta = (tipo, fn, cattura) => { VIEW.addEventListener(tipo, fn, cattura); alCambio(() => VIEW.removeEventListener(tipo, fn, cattura)); };
  ascolta('toggle', e => {
    const d = e.target.closest && e.target.closest('details[data-oid]');
    if (d) { if (d.open) aperti.add(d.dataset.oid); else aperti.delete(d.dataset.oid); }
  }, true);
  const suInput = e => {
    const el = e.target;
    if (el.dataset.ann) {
      const v = el.dataset.ann.split('.'); const x = ED.obiettivi[+v[1]].voci[+v[3]];
      x.annulla = $$(`[data-ann="${el.dataset.ann}"]`).filter(c => c.checked).map(c => c.value);
      segna(); return;
    }
    if (!el.dataset.k) return;
    let v = el.value;
    if (el.dataset.bool != null) v = el.checked;
    else if (el.dataset.boolInv != null) v = el.checked ? undefined : false;
    else if (el.dataset.lista != null) v = el.value.split(',').map(s => s.trim()).filter(Boolean);
    else if (el.type === 'number') v = el.value === '' ? null : Number(el.value);
    if (el.dataset.k.endsWith('.tipo')) {
      const p = el.dataset.k.split('.'); const x = ED.obiettivi[+p[1]].voci[+p[3]];
      const nuovo = { id: x.id, codice: x.codice, testo: x.testo, tipo: v, aiuto: x.aiuto };
      if (v === 'si_no') nuovo.punti = x.punti || 100;
      if (v === 'conteggio') { nuovo.punti = x.punti || 40; nuovo.max = x.max || 4; }
      if (v === 'numero') { nuovo.min = 0; nuovo.max = 100; }
      if (v === 'bonus_tempo') nuovo.punti = 10;
      if (v === 'annulla') nuovo.annulla = [];
      if (v === 'fuori_finestra') nuovo.punti = 0;
      ED.obiettivi[+p[1]].voci[+p[3]] = nuovo;
      segna(); disegna(); return;
    }
    imposta(el.dataset.k, v);
    segna();
  };
  ascolta('input', suInput);
  ascolta('change', e => { suInput(e); if (/^obiettivi\.\d+\.(nome|numero|tipologia|soloDirezione)$|\.(punti|max|esclusaSe)$/.test(e.target.dataset.k || '')) disegna(); });

  ascolta('click', async e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    e.preventDefault();
    const a = b.dataset.act, oi = +b.dataset.o, vi = +b.dataset.v;
    const o = ED.obiettivi[oi];
    const sposta = (arr, i, d) => { const j = i + d; if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]]; };
    if (a === 'add-p') { ED.pattuglie.push({ id: '', nome: '' }); segna(); disegna(); const ins = $$('.riga-pat input'); if (ins.length) ins[ins.length - 1].focus(); return; }
    if (a === 'del-p') {
      const p = ED.pattuglie[+b.dataset.p];
      if (p.id && usati['p:' + p.id] && !(await conferma('Eliminare la pattuglia?', `«${esc(p.nome)}» ha già ${usati['p:' + p.id]} punteggi: spariranno dalla classifica (restano nel Foglio).`, 'Elimina', true))) return;
      ED.pattuglie.splice(+b.dataset.p, 1); segna(); disegna(); return;
    }
    if (a === 'incolla-p') {
      modale(`<h3>Incolla le pattuglie</h3><p class="muted">Una per riga. Vengono aggiunte a quelle già presenti.</p><textarea class="in" id="m-p" rows="8"></textarea>
        <div class="azioni"><button class="btn" data-chiudi>Annulla</button><button class="btn primario" id="m-ok">Aggiungi</button></div>`,
      (box, chiudi) => $('#m-ok', box).addEventListener('click', () => {
        $('#m-p', box).value.split(/\n/).map(s => s.trim()).filter(Boolean).forEach(n => ED.pattuglie.push({ id: '', nome: n.slice(0, 60) }));
        chiudi(); segna(); disegna();
      }));
      return;
    }
    if (a === 'add-o') {
      const nums = ED.obiettivi.map(x => parseInt(x.numero, 10)).filter(n => !isNaN(n));
      const no = nuovoObiettivo((nums.length ? Math.max(...nums) : 0) + 1, /PCR|PLR/i.test(ED.tipo || ''));
      const iPen = ED.obiettivi.findIndex(x => x.soloDirezione);
      if (iPen >= 0) ED.obiettivi.splice(iPen, 0, no); else ED.obiettivi.push(no);
      aperti.add(no.id); segna(); disegna(); return;
    }
    if (a === 'del-o') {
      const n = usati['o:' + o.id] || 0;
      if (!(await conferma('Eliminare l\'obiettivo?', `OBJ ${esc(o.numero)} «${esc(o.nome)}»${n ? ` ha già ${n} punteggi: spariranno dalla classifica (restano nel Foglio)` : ''}.`, 'Elimina', true))) return;
      ED.obiettivi.splice(oi, 1); segna(); disegna(); return;
    }
    if (a === 'su-o' || a === 'giu-o') { sposta(ED.obiettivi, oi, a === 'su-o' ? -1 : 1); segna(); disegna(); return; }
    if (a === 'add-v') { o.voci.push({ id: 'v' + uid().slice(0, 8), codice: 'E' + (o.voci.filter(x => x.tipo === 'si_no').length + 1), testo: '', tipo: 'si_no', punti: 100 }); segna(); disegna(); return; }
    if (a === 'del-v') { const x = o.voci[vi]; o.voci.splice(vi, 1); o.voci.forEach(y => { if (y.annulla) y.annulla = y.annulla.filter(z => z !== x.id); if (y.esclusaSe === x.id) delete y.esclusaSe; }); segna(); disegna(); return; }
    if (a === 'su-v' || a === 'giu-v') { sposta(o.voci, vi, a === 'su-v' ? -1 : 1); segna(); disegna(); return; }
    if (a === 'std') {
      const ids = new Set(o.voci.map(x => x.id));
      const agg = ['difensori', 'ribelli', 'civili', 'bonus', 'fuori'].map(k => MODELLI[k]()).filter(x => !ids.has(x.id));
      if (!agg.length) { toast('Voci standard già presenti'); return; }
      const fuori = agg.filter(x => x.tipo === 'fuori_finestra'), resto = agg.filter(x => x.tipo !== 'fuori_finestra');
      o.voci = resto.filter(x => x.tipo === 'conteggio' && x.punti > 0).concat(o.voci, resto.filter(x => !(x.tipo === 'conteggio' && x.punti > 0)), fuori);
      segna(); disegna(); toast('Aggiunte: ' + agg.map(x => x.codice).join(', ') + ' — togli quelle che non servono'); return;
    }
  });

  disegna();
  ascolta('click', e => { if (e.target.id === 'salva') salva(); if (e.target.id === 'json') vJson(); });

  function vJson() {
    modale(`<h3>Configurazione JSON</h3><p class="muted">Per copiare un evento o fare modifiche in blocco. Incolla e premi «Usa» per sostituire la configurazione in modifica (poi Salva).</p>
      <textarea class="in" id="m-j" rows="14">${esc(JSON.stringify(Object.assign({}, ED, { id: undefined }), null, 1))}</textarea>
      <div class="azioni"><button class="btn" data-chiudi>Chiudi</button><button class="btn primario" id="m-ok">Usa</button></div>`,
    (box, chiudi) => $('#m-ok', box).addEventListener('click', () => {
      try {
        const j = JSON.parse($('#m-j', box).value);
        const n = C.normalizzaEvento(j);
        if (n.errori.length) { toast(n.errori[0], true); return; }
        const keepId = ED.id;
        ED = j; if (keepId) ED.id = keepId;
        ED.pattuglie = ED.pattuglie || []; ED.obiettivi = ED.obiettivi || [];
        chiudi(); segna(); disegna();
      } catch (er) { toast('JSON non valido', true); }
    }));
  }

  async function salva() {
    const n = C.normalizzaEvento(ED);
    const box = $('#esito');
    if (n.errori.length) { box.innerHTML = errori(n.errori); box.scrollIntoView({ behavior: 'smooth' }); return; }
    const b = $('#salva'); b.disabled = true; b.textContent = 'Salvataggio…';
    try {
      const r = await api('salva_evento', { evento: ED, versione });
      if (!r.ok) {
        if (r.errore === 'conflitto') {
          if (await conferma('Modificato da un altro', esc(r.messaggio) + '. Sovrascrivere con la tua versione?', 'Sovrascrivi', true)) {
            const r2 = await api('salva_evento', { evento: ED, versione, forza: true });
            if (!r2.ok) { box.innerHTML = errori(r2.errori || [r2.messaggio]); return; }
            fine(r2);
          }
          return;
        }
        box.innerHTML = errori(r.errori || [r.messaggio]); return;
      }
      fine(r);
    } catch (er) { toast(messaggio(er), true); }
    finally { const b2 = $('#salva'); if (b2) { b2.disabled = false; b2.textContent = 'Salva'; } }
  }
  function fine(r) {
    sporco = false;
    toast('Evento salvato');
    if (r.avvisi && r.avvisi.length) setTimeout(() => toast(r.avvisi.length + ' avvisi da verificare'), 2700);
    if (id === 'nuovo') { location.hash = '#/evento/' + encodeURIComponent(r.evento.id); return; }
    ED = r.evento; versione = r.versione; disegna();
  }
}

/* =========================== direzione: utenti =========================== */
async function vUtenti() {
  VIEW.innerHTML = '<div class="caricamento">Caricamento…</div>';
  const r = await api('utenti');
  if (!r.ok) throw r;
  VIEW.innerHTML = `
    <a class="indietro" href="#/direzione">← Gestione eventi</a>
    <div class="titolo"><div><h1>Utenti e PIN</h1><p>Direzione: gestisce eventi e utenti, inserisce anche le penalità generali. Arbitro: inserisce i punteggi negli eventi in corso.</p></div>
      <button class="btn primario" id="nuovo">＋ Utente</button></div>
    <div class="tabella-wrap"><table class="dett"><thead><tr><th>Nome</th><th>Ruolo</th><th>Stato</th><th>Ultimo accesso</th><th></th></tr></thead>
    <tbody>${r.utenti.map((u, i) => `<tr><td><b>${esc(u.nome)}</b>${u.note ? `<br><span class="small muted">${esc(u.note)}</span>` : ''}</td>
      <td>${u.ruolo === 'direzione' ? '★ Direzione' : 'Arbitro'}</td><td>${u.attivo ? (u.pin ? 'Attivo' : 'Senza PIN') : 'Disattivato'}</td>
      <td class="small">${esc(u.accesso || '—')}</td><td class="nowrap"><button class="btn piccolo" data-u="${i}">Modifica</button></td></tr>`).join('')}</tbody></table></div>
    <p class="muted small">I PIN si vedono solo quando li generi qui (o nel Foglio, foglio Utenti). Un nuovo PIN chiude le sessioni aperte di quella persona.</p>`;
  const form = u => modale(`<h3>${u ? 'Modifica ' + esc(u.nome) : 'Nuovo utente'}</h3>
    <div class="campi"><label class="campo"><span>Nome (per l'accesso)</span><input class="in" id="u-n" value="${esc(u ? u.nome : '')}" maxlength="40" autofocus></label>
    <label class="campo"><span>Ruolo</span><select class="in" id="u-r"><option value="arbitro">Arbitro</option><option value="direzione" ${u && u.ruolo === 'direzione' ? 'selected' : ''}>Direzione</option></select></label></div>
    <label class="campo"><span>Note</span><input class="in" id="u-note" value="${esc(u ? u.note : '')}" maxlength="200"></label>
    <label class="check"><input type="checkbox" id="u-a" ${!u || u.attivo ? 'checked' : ''}> Attivo</label>
    ${u ? '<label class="check"><input type="checkbox" id="u-p"> Genera un nuovo PIN</label>' : '<p class="muted small">Il PIN viene generato e mostrato una volta sola.</p>'}
    <div class="azioni"><button class="btn" data-chiudi>Annulla</button><button class="btn primario" id="u-ok">Salva</button></div>`,
  (box, chiudi) => $('#u-ok', box).addEventListener('click', async () => {
    try {
      const res = await api('salva_utente', { originale: u ? u.nome : '', nome: $('#u-n', box).value, ruolo: $('#u-r', box).value,
        note: $('#u-note', box).value, attivo: $('#u-a', box).checked, nuovoPin: u ? $('#u-p', box).checked : true });
      if (!res.ok) { toast(res.messaggio, true); return; }
      chiudi();
      if (res.pin) modale(`<h3>PIN di ${esc($('#u-n', box) ? $('#u-n', box).value : '')}</h3><div class="pin-grande">${esc(res.pin)}</div>
        <p class="muted">Comunicalo a voce o di persona. Lo trovi anche nel Foglio (foglio Utenti).</p><div class="azioni"><button class="btn primario" data-chiudi>Fatto</button></div>`);
      vUtenti();
    } catch (er) { toast(messaggio(er), true); }
  }));
  $('#nuovo').addEventListener('click', () => form(null));
  $$('[data-u]').forEach(b => b.addEventListener('click', () => form(r.utenti[+b.dataset.u])));
}

/* =========================== direzione: dettaglio punteggi =========================== */
async function vDettaglio(id) {
  VIEW.innerHTML = '<div class="caricamento">Caricamento…</div>';
  const r = await api('dettaglio', { evento: id });
  if (!r.ok) throw r;
  const ev = r.evento, idx = {};
  r.punteggi.forEach(p => { idx[p.obiettivo + '|' + p.pattuglia] = p; });
  const nomeP = Object.fromEntries(ev.pattuglie.map(p => [p.id, p.nome]));
  VIEW.innerHTML = `
    <a class="indietro" href="#/direzione">← Gestione eventi</a>
    <div class="titolo"><div>${statoBadge(ev.stato)}<h1>${esc(ev.nome)}</h1><p>Punteggi voce per voce, con arbitro e orario.</p></div>
      <div class="riga"><a class="btn" href="#/classifica/${encodeURIComponent(id)}">Classifica</a><button class="btn oro" id="csv">Scarica CSV</button></div></div>
    <div class="tabella-wrap"><table class="cl"><thead><tr><th>Pos.</th><th class="pat">Pattuglia</th><th>Totale</th>${ev.obiettivi.map(o => `<th>${o.soloDirezione ? 'Pen.' : 'OBJ ' + esc(o.numero)}</th>`).join('')}</tr></thead>
    <tbody>${r.classifica.map(c => `<tr><td class="pos">${c.posizione}</td><td class="pat">${esc(c.nome)}</td><td class="tot">${c.totale}</td>
      ${ev.obiettivi.map(o => c.punti[o.id] == null ? '<td class="nd">–</td>' : `<td>${c.punti[o.id]}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    ${ev.obiettivi.map(o => `<h2>${o.soloDirezione ? esc(o.nome) : 'OBJ ' + esc(o.numero) + ' · ' + esc(o.nome)}</h2>
      <div class="tabella-wrap"><table class="dett"><thead><tr><th>Pattuglia</th>${o.voci.map(x => `<th title="${esc(x.testo)}">${esc(x.codice || x.testo.slice(0, 10))}</th>`).join('')}<th>Totale</th><th>Arbitro</th><th></th></tr></thead>
      <tbody>${ev.pattuglie.map(p => {
        const q = idx[o.id + '|' + p.id];
        if (!q) return `<tr><td><b>${esc(p.nome)}</b></td>${o.voci.map(() => '<td class="muted">–</td>').join('')}<td class="muted">da fare</td><td></td><td></td></tr>`;
        const ann = q.stato === 'annullato';
        return `<tr class="${ann ? 'muted' : ''}"><td><b>${esc(p.nome)}</b>${q.nota ? `<br><span class="small muted">${esc(q.nota)}</span>` : ''}</td>
          ${o.voci.map(x => { const v = q.valori[x.id]; return `<td>${x.tipo === 'si_no' ? (v === true ? '✔' : v === false ? '✘' : '–') : x.tipo === 'annulla' || x.tipo === 'fuori_finestra' ? (v ? 'SÌ' : '') : x.tipo === 'bonus_tempo' ? esc(v == null ? '' : C.mmss(v)) : esc(v)}</td>`; }).join('')}
          <td class="n">${ann ? '<s>' + q.totale + '</s>' : q.totale}</td><td class="small">${esc(q.arbitro)}<br>${esc(q.quando)}${q.versione > 1 ? ' · v' + q.versione : ''}</td>
          <td>${ann ? 'annullato' : `<button class="btn piccolo pericolo" data-ann="${esc(o.id)}|${esc(p.id)}">Annulla</button>`}</td></tr>`;
      }).join('')}</tbody></table></div>`).join('')}`;
  $$('[data-ann]').forEach(b => b.addEventListener('click', async () => {
    const [o, p] = b.dataset.ann.split('|');
    if (!(await conferma('Annullare il punteggio?', `Il punteggio di ${esc(nomeP[p])} esce dalla classifica. L'arbitro potrà reinserirlo.`, 'Annulla punteggio', true))) return;
    const x = await api('annulla_punteggio', { evento: id, obiettivo: o, pattuglia: p });
    if (!x.ok) { toast(x.messaggio, true); return; }
    toast('Punteggio annullato'); vDettaglio(id);
  }));
  $('#csv').addEventListener('click', () => {
    const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const righe = [['Pos.', 'Pattuglia', 'Totale'].concat(ev.obiettivi.map(o => o.soloDirezione ? o.nome : 'OBJ ' + o.numero + ' ' + o.nome))];
    r.classifica.forEach(c => righe.push([c.posizione, c.nome, c.totale].concat(ev.obiettivi.map(o => c.punti[o.id] == null ? '' : c.punti[o.id]))));
    righe.push([]);
    righe.push(['Obiettivo', 'Pattuglia', 'Voce', 'Valore', 'Punti', 'Totale obiettivo', 'Arbitro', 'Quando', 'Stato', 'Nota']);
    ev.obiettivi.forEach(o => ev.pattuglie.forEach(p => {
      const x = idx[o.id + '|' + p.id]; if (!x) return;
      const calc = C.calcola(o, x.valori);
      o.voci.forEach(v => righe.push(['OBJ ' + o.numero, p.nome, (v.codice ? v.codice + ' ' : '') + v.testo,
        v.tipo === 'bonus_tempo' ? C.mmss(x.valori[v.id]) : x.valori[v.id] === true ? 'sì' : x.valori[v.id] === false ? 'no' : x.valori[v.id],
        calc.righe[v.id] || 0, x.totale, x.arbitro, x.quando, x.stato, x.nota]));
    }));
    const csv = '﻿' + righe.map(rw => rw.map(q).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'punteggi-' + ev.id + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
}

/* =========================== direzione: storico =========================== */
async function vStorico(id) {
  VIEW.innerHTML = '<div class="caricamento">Caricamento…</div>';
  const r = await api('storico', { evento: id });
  if (!r.ok) throw r;
  VIEW.innerHTML = `
    <a class="indietro" href="#/direzione">← Gestione eventi</a>
    <div class="titolo"><div><h1>Storico</h1><p>Ogni conferma, correzione e modifica, dalla più recente.</p></div></div>
    ${r.storico.length ? `<div class="tabella-wrap"><table class="dett"><thead><tr><th>Quando</th><th>Chi</th><th>Cosa</th><th>Dove</th><th>Totale</th><th>Dettagli</th></tr></thead>
    <tbody>${r.storico.map(s => `<tr><td class="small nowrap">${esc(s.quando)}</td><td>${esc(s.utente)}</td><td>${esc(s.azione)}</td>
      <td>${esc([s.obiettivo, s.pattuglia].filter(Boolean).join(' · '))}</td><td class="n">${esc(s.totale)}</td><td class="small">${esc(s.dettagli)}</td></tr>`).join('')}</tbody></table></div>`
      : '<div class="vuoto">Ancora nessuna operazione.</div>'}`;
}

/* =========================== avvio =========================== */
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => { /* facoltativo */ });
}
if (!CFG.api) console.warn('MSU_CONFIG.api non impostato');
render().then(inviaCoda);
