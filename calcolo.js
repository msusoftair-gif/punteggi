/*
 * MSU Punteggi — regole di calcolo condivise.
 * Lo stesso file gira nella pagina (web/calcolo.js) e nel server (Apps Script, file «Calcolo»):
 * il server ricalcola sempre il totale, la pagina lo mostra in anteprima.
 * Scritto in JavaScript semplice (niente moduli) perché valga in entrambi gli ambienti.
 */
var Calcolo = (function () {
  'use strict';

  // Tipi di voce di un obiettivo
  var TIPI = {
    si_no: 'Prova (convalida / nega)',
    conteggio: 'Conteggio (punti × quantità)',
    numero: 'Punti liberi (numero)',
    bonus_tempo: 'Bonus tempo (minuti risparmiati)',
    annulla: 'Evento che annulla voci (es. VIP colpito)',
    fuori_finestra: 'Attacco fuori finestra'
  };
  var STATI_EVENTO = { bozza: 'Bozza', attivo: 'In corso', concluso: 'Concluso', archiviato: 'Archiviato' };

  function num(v, d) { var n = Number(v); return isFinite(n) ? n : d; }
  function intero(v, d) { var n = Math.round(Number(v)); return isFinite(n) ? n : d; }
  function testo(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max || 200); }

  function slug(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'x';
  }

  /* ---------- valori di partenza di una scheda ---------- */
  function valoriVuoti(obj) {
    var v = {};
    (obj.voci || []).forEach(function (x) {
      if (x.tipo === 'si_no') v[x.id] = null;
      else if (x.tipo === 'annulla' || x.tipo === 'fuori_finestra') v[x.id] = false;
      else if (x.tipo === 'bonus_tempo') v[x.id] = null;
      else v[x.id] = 0;
    });
    return v;
  }

  /* ---------- punti previsti (massimo positivo, bonus escluso) ---------- */
  function previsti(obj) {
    var t = 0;
    (obj.voci || []).forEach(function (x) {
      if (x.tipo === 'si_no' && num(x.punti, 0) > 0 && !x.esclusaSe) t += num(x.punti, 0);
      else if (x.tipo === 'conteggio' && num(x.punti, 0) > 0) t += num(x.punti, 0) * Math.max(0, intero(x.max, 0));
      else if (x.tipo === 'numero' && num(x.max, 0) > 0) t += num(x.max, 0);
    });
    return t;
  }
  // punti della sola fase E (prove convalida/nega e punti liberi), utili per il controllo 50–600 della PCR
  function previstiE(obj) {
    var t = 0;
    (obj.voci || []).forEach(function (x) {
      if (x.tipo === 'si_no' && num(x.punti, 0) > 0 && !x.esclusaSe) t += num(x.punti, 0);
      else if (x.tipo === 'numero' && num(x.max, 0) > 0) t += num(x.max, 0);
    });
    return t;
  }

  /* ---------- secondi da "mm:ss" ---------- */
  function secondi(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return isFinite(v) && v >= 0 ? Math.round(v) : null;
    var m = String(v).trim().match(/^(\d{1,3})(?:[:.,'](\d{1,2}))?$/);
    if (!m) return null;
    var s = Number(m[1]) * 60 + Number(m[2] || 0);
    return m[2] != null && Number(m[2]) > 59 ? null : s;
  }
  function mmss(s) {
    if (s == null || !isFinite(s)) return '';
    s = Math.max(0, Math.round(s));
    var m = Math.floor(s / 60), r = s % 60;
    return m + ':' + (r < 10 ? '0' : '') + r;
  }

  /* ---------- controllo dei valori inseriti dall'arbitro ---------- */
  function valida(obj, valori) {
    var err = [];
    valori = valori || {};
    var annullate = vociAnnullate(obj, valori);
    var fuori = (obj.voci || []).some(function (x) { return x.tipo === 'fuori_finestra' && valori[x.id] === true; });
    (obj.voci || []).forEach(function (x) {
      var v = valori[x.id];
      var nome = (x.codice ? x.codice + ' ' : '') + (x.testo || '');
      if (x.tipo === 'si_no') {
        var alt = x.esclusaSe && valori[x.esclusaSe] === true;
        if (v !== true && v !== false && !annullate[x.id] && !fuori && !alt) err.push('Da decidere: ' + nome);
      } else if (x.tipo === 'conteggio') {
        var n = Number(v);
        if (v == null || v === '' || !isFinite(n) || n !== Math.round(n) || n < 0) err.push('Numero non valido: ' + nome);
        else if (x.max != null && x.max !== '' && n > intero(x.max, 0)) err.push('Massimo ' + intero(x.max, 0) + ': ' + nome);
      } else if (x.tipo === 'numero') {
        var p = Number(v);
        if (v == null || v === '' || !isFinite(p)) err.push('Punti non validi: ' + nome);
        else {
          if (x.min != null && x.min !== '' && p < num(x.min, 0)) err.push('Minimo ' + num(x.min, 0) + ': ' + nome);
          if (x.max != null && x.max !== '' && p > num(x.max, 0)) err.push('Massimo ' + num(x.max, 0) + ': ' + nome);
        }
      } else if (x.tipo === 'bonus_tempo') {
        if (v != null && v !== '' && secondi(v) == null) err.push('Tempo non valido (mm:ss): ' + nome);
      } else if (x.tipo === 'annulla' || x.tipo === 'fuori_finestra') {
        if (v !== true && v !== false && v != null) err.push('Valore non valido: ' + nome);
      }
    });
    return err;
  }

  function vociAnnullate(obj, valori) {
    var a = {};
    (obj.voci || []).forEach(function (x) {
      if (x.tipo === 'annulla' && valori[x.id] === true) (x.annulla || []).forEach(function (id) { a[id] = true; });
    });
    return a;
  }

  /* ---------- calcolo del totale di un obiettivo per una pattuglia ---------- */
  function calcola(obj, valori) {
    valori = valori || {};
    var voci = obj.voci || [];
    var annullate = vociAnnullate(obj, valori);
    var righe = {}, totale = 0;
    var fuori = null;
    voci.forEach(function (x) { if (x.tipo === 'fuori_finestra' && valori[x.id] === true) fuori = x; });

    // obiettivo al 100%: tutte le prove necessarie convalidate e nessuna annullata
    var prove = voci.filter(function (x) { return x.tipo === 'si_no' && x.necessaria !== false; });
    var completo = prove.length > 0 && prove.every(function (x) { return valori[x.id] === true && !annullate[x.id]; });

    if (fuori) {
      var pen = num(fuori.punti, 0) > 0 ? num(fuori.punti, 0) : previsti(obj);
      voci.forEach(function (x) { righe[x.id] = 0; });
      righe[fuori.id] = -pen;
      return { totale: -pen, righe: righe, completo: false, fuoriFinestra: true, annullate: annullate, minutiRisparmiati: 0 };
    }

    var minuti = 0;
    voci.forEach(function (x) {
      var v = valori[x.id], p = 0;
      if (annullate[x.id]) { righe[x.id] = 0; return; }
      if (x.tipo === 'si_no') p = v === true && !(x.esclusaSe && valori[x.esclusaSe] === true) ? num(x.punti, 0) : 0;
      else if (x.tipo === 'conteggio') p = Math.max(0, intero(v, 0)) * num(x.punti, 0);
      else if (x.tipo === 'numero') p = num(v, 0);
      else if (x.tipo === 'bonus_tempo') {
        var s = secondi(v), fin = num(obj.finestra, 0) * 60;
        if (s != null && fin > 0 && (completo || x.soloAl100 === false)) {
          var m = Math.max(0, Math.floor((fin - s) / 60));
          if (x.max != null && x.max !== '') m = Math.min(m, Math.max(0, intero(x.max, 0)));
          minuti = m;
          p = m * num(x.punti, 0);
        }
      }
      righe[x.id] = p;
      totale += p;
    });
    return { totale: totale, righe: righe, completo: completo, fuoriFinestra: false, annullate: annullate, minutiRisparmiati: minuti };
  }

  /* ---------- controllo e pulizia della configurazione di un evento ---------- */
  function normalizzaEvento(cfg) {
    var err = [];
    cfg = cfg && typeof cfg === 'object' ? cfg : {};
    var ev = {
      id: testo(cfg.id, 60),
      nome: testo(cfg.nome, 120),
      data: testo(cfg.data, 10),
      luogo: testo(cfg.luogo, 120),
      tipo: testo(cfg.tipo, 30),
      stato: STATI_EVENTO[cfg.stato] ? cfg.stato : 'bozza',
      pubblico: cfg.pubblico === true,
      note: testo(cfg.note, 1000),
      pattuglie: [],
      obiettivi: []
    };
    if (!ev.nome) err.push('Manca il nome dell\'evento');
    if (ev.data && !/^\d{4}-\d{2}-\d{2}$/.test(ev.data)) err.push('Data non valida (AAAA-MM-GG)');

    var idP = {};
    (Array.isArray(cfg.pattuglie) ? cfg.pattuglie : []).forEach(function (p, i) {
      var nome = testo(p && p.nome, 60);
      if (!nome) return;
      var id = testo(p.id, 40) || slug(nome);
      while (idP[id]) id = id + '-' + (i + 1);
      idP[id] = 1;
      ev.pattuglie.push({ id: id, nome: nome });
    });
    if (ev.pattuglie.length > 200) err.push('Troppe pattuglie (max 200)');

    var idO = {};
    (Array.isArray(cfg.obiettivi) ? cfg.obiettivi : []).forEach(function (o, i) {
      if (!o || typeof o !== 'object') return;
      var nome = testo(o.nome, 100), numero = testo(o.numero, 10);
      var id = testo(o.id, 40) || slug('obj-' + (numero || i + 1));
      while (idO[id]) id = id + '-' + (i + 1);
      idO[id] = 1;
      var ob = {
        id: id, numero: numero || String(i + 1), nome: nome || ('Obiettivo ' + (numero || i + 1)),
        tipologia: testo(o.tipologia, 20), finestra: Math.max(0, Math.min(600, num(o.finestra, 0))),
        arbitri: (Array.isArray(o.arbitri) ? o.arbitri : String(o.arbitri || '').split(','))
          .map(function (a) { return testo(a, 40); }).filter(Boolean).slice(0, 10),
        soloDirezione: o.soloDirezione === true,
        note: testo(o.note, 500),
        arbitriPattuglie: {},
        voci: []
      };
      if (o.arbitriPattuglie && typeof o.arbitriPattuglie === 'object') Object.keys(o.arbitriPattuglie).slice(0, 100).forEach(function (k) {
        var l = o.arbitriPattuglie[k];
        l = (Array.isArray(l) ? l : String(l || '').split(',')).map(function (a) { return testo(a, 40); }).filter(Boolean).slice(0, 10);
        if (l.length) ob.arbitriPattuglie[testo(k, 40)] = l;
      });
      var idV = {};
      (Array.isArray(o.voci) ? o.voci : []).forEach(function (x, j) {
        if (!x || !TIPI[x.tipo]) { err.push(ob.nome + ': voce ' + (j + 1) + ' con tipo non valido'); return; }
        var vid = testo(x.id, 40) || slug(x.codice || x.testo || ('v' + (j + 1)));
        while (idV[vid]) vid = vid + '-' + (j + 1);
        idV[vid] = 1;
        var v = { id: vid, codice: testo(x.codice, 12), testo: testo(x.testo, 160), tipo: x.tipo };
        if (!v.testo) v.testo = TIPI[x.tipo];
        if (x.tipo === 'si_no') {
          v.punti = num(x.punti, 0);
          if (x.necessaria === false) v.necessaria = false;
          if (x.esclusaSe) v.esclusaSe = testo(x.esclusaSe, 40);
        }
        if (x.tipo === 'conteggio') { v.punti = num(x.punti, 0); v.max = Math.max(0, Math.min(999, intero(x.max, 0))); }
        if (x.tipo === 'numero') { v.min = num(x.min, 0); v.max = num(x.max, 0); if (v.max < v.min) err.push(ob.nome + ': ' + v.testo + ' ha massimo minore del minimo'); }
        if (x.tipo === 'bonus_tempo') {
          v.punti = num(x.punti, 0);
          if (x.max != null && x.max !== '') v.max = Math.max(0, intero(x.max, 0));
          if (x.soloAl100 === false) v.soloAl100 = false;
        }
        if (x.tipo === 'annulla') v.annulla = (Array.isArray(x.annulla) ? x.annulla : []).map(function (a) { return testo(a, 40); }).filter(Boolean);
        if (x.tipo === 'fuori_finestra') v.punti = Math.max(0, num(x.punti, 0));
        if (x.aiuto) v.aiuto = testo(x.aiuto, 300);
        ob.voci.push(v);
      });
      // le voci annullate devono esistere
      ob.voci.forEach(function (v) {
        if (v.esclusaSe && (!idV[v.esclusaSe] || v.esclusaSe === v.id)) delete v.esclusaSe;
        if (v.tipo === 'annulla') {
          v.annulla = v.annulla.filter(function (a) { return idV[a]; });
          if (!v.annulla.length) err.push(ob.nome + ': «' + v.testo + '» non annulla nessuna voce esistente');
        }
      });
      if (ob.voci.some(function (v) { return v.tipo === 'bonus_tempo'; }) && !(ob.finestra > 0)) err.push(ob.nome + ': il bonus tempo richiede la finestra d\'attacco');
      ev.obiettivi.push(ob);
    });
    if (ev.obiettivi.length > 60) err.push('Troppi obiettivi (max 60)');
    return { evento: ev, errori: err };
  }

  /* ---------- avvisi (non bloccanti) sulla configurazione ---------- */
  function avvisi(ev) {
    var a = [];
    if (!ev.pattuglie.length) a.push('Nessuna pattuglia inserita');
    if (!ev.obiettivi.length) a.push('Nessun obiettivo inserito');
    ev.obiettivi.forEach(function (o) {
      if (!o.voci.length) a.push('OBJ ' + o.numero + ': nessuna voce di punteggio');
      if (/PCR|PLR/i.test(ev.tipo || '') && !o.soloDirezione && /E/.test(o.tipologia || '')) {
        var e = previstiE(o);
        if (e && (e < 50 || e > 600)) a.push('OBJ ' + o.numero + ': fase E = ' + e + ' punti, fuori dal range 50–600 del regolamento');
      }
    });
    return a;
  }

  /* ---------- classifica ---------- */
  // record: [{obiettivo, pattuglia, totale, stato}]
  function classifica(ev, record) {
    var idx = {};
    (record || []).forEach(function (r) {
      if (r.stato === 'annullato') return;
      idx[r.pattuglia + '|' + r.obiettivo] = r;
    });
    var righe = ev.pattuglie.map(function (p) {
      var punti = {}, tot = 0, fatti = 0;
      ev.obiettivi.forEach(function (o) {
        var r = idx[p.id + '|' + o.id];
        if (r) { punti[o.id] = num(r.totale, 0); tot += num(r.totale, 0); if (!o.soloDirezione) fatti++; }
        else punti[o.id] = null;
      });
      return { pattuglia: p.id, nome: p.nome, punti: punti, totale: tot, completati: fatti };
    });
    righe.sort(function (a, b) { return b.totale - a.totale || b.completati - a.completati || a.nome.localeCompare(b.nome); });
    var pos = 0, prec = null;
    righe.forEach(function (r, i) {
      if (prec === null || r.totale !== prec) pos = i + 1;
      r.posizione = pos; prec = r.totale;
    });
    return righe;
  }

  // Chi può inserire o correggere il punteggio di una pattuglia su un obiettivo.
  // Ritorna '' se può, altrimenti il motivo. Vale anche per la direzione, tranne gli obiettivi «solo direzione».
  function nomeN(x) { return String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
  function permesso(o, utente, record, pattuglia) {
    var nome = nomeN(utente && utente.nome), dir = utente && utente.ruolo === 'direzione';
    if (o.soloDirezione) return dir ? '' : 'Obiettivo riservato alla direzione';
    var arb = (o.arbitri || []).filter(function (a) { return nomeN(a); });
    var num = 'OBJ ' + (o.numero || o.nome);
    if (!arb.length) return dir ? '' : num + ' non ha arbitri assegnati: chiedi alla direzione';
    if (!arb.some(function (a) { return nomeN(a) === nome; })) return num + ' è assegnato a ' + arb.join(', ') + ': puoi solo consultarlo';
    var turno = pattuglia && o.arbitriPattuglie && o.arbitriPattuglie[pattuglia];
    if (turno && turno.length && !turno.some(function (a) { return nomeN(a) === nome; })) {
      return 'Questa pattuglia su ' + num + ' la arbitra ' + turno.join(', ') + ' (turni): puoi solo consultarla';
    }
    if (record && record.stato !== 'annullato' && record.arbitro && nomeN(record.arbitro) !== nome) {
      return 'Pattuglia arbitrata da ' + record.arbitro + ': solo ' + record.arbitro + ' può correggerla. Per cambiare arbitro la direzione annulla il punteggio (Direzione › Dettaglio)';
    }
    return '';
  }

  return {
    TIPI: TIPI, STATI_EVENTO: STATI_EVENTO, slug: slug, valoriVuoti: valoriVuoti, previsti: previsti, previstiE: previstiE,
    secondi: secondi, mmss: mmss, valida: valida, calcola: calcola, normalizzaEvento: normalizzaEvento, avvisi: avvisi,
    classifica: classifica, permesso: permesso
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Calcolo;
