/* ===== Formats, séances de pointage par format, anomalies, réimport (fonctions pures, testées) =====
   Trois notions distinctes :
   - l'identité du lot : ses numéros (colonne principale + 2e numéro) ;
   - le format d'origine : la valeur du fichier importé, jamais modifiée ;
   - le format opérationnel : le format d'origine, ou le format corrigé pendant le pointage.          */
const Formats = (function () {
  // « Album », « ALBUM », « albums », « Single-lots » : même format
  function normFmt(s) {
    const t = String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/[_\-./]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!t) return '';
    return t.split(' ').map(w => (w.length > 3 && /s$/.test(w) && !/ss$/.test(w)) ? w.slice(0, -1) : w).join(' ');
  }

  // Quantité : simple information (un scan suffit), totalisée en unités. Invalide -> 1 et signalée à l'import.
  function qtyOf(v) { const n = Number(String(v ?? '').replace(',', '.').trim()); return Number.isFinite(n) && n > 0 ? n : 1; }
  function qtyValid(v) { const s = String(v ?? '').trim(); const n = Number(s.replace(',', '.')); return s !== '' && Number.isFinite(n) && n > 0; }

  /* Modèle d'une vente : m = {
       n, orig(r) -> format d'origine (texte), corr {r: libellé corrigé}, status(r) -> 0/1, qty(r), pending Set(r) } */
  function opLabel(m, r) { return m.corr[r] != null ? m.corr[r] : m.orig(r); }
  function opKey(m, r) { return normFmt(opLabel(m, r)) || '(vide)'; }

  // Libellé affiché d'un format : l'écriture la plus fréquente dans le fichier
  function labels(m) {
    const seen = new Map();
    const add = (k, raw) => { if (!seen.has(k)) seen.set(k, new Map()); const c = seen.get(k); c.set(raw, (c.get(raw) || 0) + 1); };
    for (let r = 0; r < m.n; r++) { const raw = String(m.orig(r) ?? '').trim() || '(vide)'; add(normFmt(raw) || '(vide)', raw); }
    for (const r in m.corr) { const raw = String(m.corr[r]).trim(); add(normFmt(raw) || '(vide)', raw); }
    const out = new Map();
    for (const [k, c] of seen) out.set(k, [...c.entries()].sort((a, b) => b[1] - a[1])[0][0]);
    return out;
  }

  // Tableau de bord par format (calculé à partir des données, jamais stocké)
  function stats(m, anomalies) {
    const lab = labels(m), by = new Map();
    const get = k => { if (!by.has(k)) by.set(k, { key: k, label: lab.get(k) || k, lots: 0, units: 0, done: 0, unitsDone: 0, pending: 0, corrIn: 0, corrOut: 0, anomalies: 0 }); return by.get(k); };
    for (let r = 0; r < m.n; r++) {
      const s = get(opKey(m, r)), q = m.qty(r);
      s.lots++; s.units += q;
      if (m.status(r)) { s.done++; s.unitsDone += q; }
      if (m.pending.has(r)) s.pending++;
      if (m.corr[r] != null) { s.corrIn++; const o = get(normFmt(m.orig(r)) || '(vide)'); o.corrOut++; }
    }
    for (const a of anomalies || []) {
      if (!isOpen(a)) continue;
      const k = a.fk || (a.row != null && a.row < m.n ? opKey(m, a.row) : null);
      if (k && by.has(k)) by.get(k).anomalies++;
    }
    const list = [...by.values()].filter(s => s.lots || s.corrOut);
    list.forEach(s => { s.left = s.lots - s.done; s.pct = s.lots ? Math.round(s.done / s.lots * 1000) / 10 : 0; });
    return list.sort((a, b) => b.lots - a.lots || a.label.localeCompare(b.label, 'fr', { numeric: true }));
  }
  function totals(m, anomalies) {
    let lots = m.n, units = 0, done = 0, unitsDone = 0, corrections = 0;
    for (let r = 0; r < m.n; r++) { const q = m.qty(r); units += q; if (m.status(r)) { done++; unitsDone += q; } if (m.corr[r] != null) corrections++; }
    const open = (anomalies || []).filter(isOpen).length;
    return { lots, units, done, unitsDone, left: lots - done, corrections, open, pct: lots ? Math.round(done / lots * 1000) / 10 : 0 };
  }

  /* Anomalies : st = ouverte | attente | corrigee | conservee | resolue | annulee (absent = ancienne note, « info ») */
  const OPEN = new Set(['ouverte', 'attente']);
  const isOpen = a => !!a && OPEN.has(a.st);
  const ST_LABEL = { ouverte: 'Ouverte', attente: 'En attente', corrigee: 'Corrigée', conservee: 'Format d\'origine conservé', resolue: 'Résolue', annulee: 'Annulée', signalee: 'Signalé (informatif)' };
  const TYPE_LABEL = { format: 'Format différent du listing', inconnu: 'Lot inconnu', conflit: 'Identifiants contradictoires', doublon: 'Lot déjà pointé', 'absent-listing': 'Absent du nouveau listing', ambigu: 'Numéro ambigu', 'autre-vente': 'Lot d\'une autre vente', ordre: 'Lot hors ordre' };

  /* Classement d'un scan. ids = numéros lus ; lookup(text) -> { found: [{part, rows}] } (index de la vente active).
     Retour : kind = unknown | conflict | ambiguous | already | mismatch | ok, avec les lignes et les formats. */
  function classify(text, ctx) {
    const t = String(text || '').trim();
    const nums = t.match(/\d+/g) || [];
    let row = null, verified = 1, via = null;
    if (nums.length === 2 && /^\d+\D+\d+$/.test(t)) {
      // deux identifiants lus : ils doivent désigner le même lot
      const a = ctx.lookup(nums[0]).found, b = ctx.lookup(nums[1]).found;
      if (!a.length && !b.length) return { kind: 'unknown', ids: nums };
      if (!a.length || !b.length) return { kind: 'conflict', ids: nums, reason: `le numéro ${!a.length ? nums[0] : nums[1]} est introuvable alors que l'autre existe`, rows: (a.length ? a : b)[0].rows };
      const ra = new Set(a.flatMap(f => f.rows)), rb = b.flatMap(f => f.rows), common = rb.filter(r => ra.has(r));
      if (!common.length) return { kind: 'conflict', ids: nums, reason: 'les deux numéros appartiennent à deux lots différents', rows: [a[0].rows[0], b[0].rows[0]] };
      if (common.length > 1) return { kind: 'ambiguous', ids: nums, rows: common };
      row = common[0]; verified = 2;
    } else {
      const f = ctx.lookup(t).found;
      if (!f.length) return { kind: 'unknown', ids: [t] };
      if (f.length > 1) return { kind: 'ambiguous', ids: [t], found: f };
      if (f[0].rows.length > 1) return { kind: 'ambiguous', ids: [t], rows: f[0].rows, dup: true };
      row = f[0].rows[0]; via = f[0].part;
    }
    const m = ctx.model;
    const out = { row, verified, via, fmtListing: m.orig(row), fmtOp: opLabel(m, row), keyOp: opKey(m, row), corrected: m.corr[row] != null };
    if (m.status(row)) return Object.assign(out, { kind: 'already' });
    if (ctx.session && out.keyOp !== ctx.session) return Object.assign(out, { kind: 'mismatch' });
    return Object.assign(out, { kind: 'ok' });
  }

  /* Réimport d'un listing dans une vente existante : rapprochement par numéro, sans jamais toucher
     aux pointages ni aux corrections (les lignes existantes gardent leur position). */
  function diffListing(old, neu) {
    // old/neu : { lots: [id], alt: [id|''], rows: [[...]] } avec les mêmes colonnes
    const pos = new Map();
    old.lots.forEach((l, i) => { const k = String(l).trim(); if (k && !pos.has(k)) pos.set(k, i); });
    old.alt.forEach((l, i) => { const k = 'a:' + String(l || '').trim(); if (l && !pos.has(k)) pos.set(k, i); });
    const seen = new Set(), added = [], changed = [], same = [];
    neu.lots.forEach((l, j) => {
      const k = String(l).trim(), ka = 'a:' + String(neu.alt[j] || '').trim();
      const i = pos.has(k) ? pos.get(k) : (neu.alt[j] && pos.has(ka) ? pos.get(ka) : -1);
      if (i < 0 || seen.has(i)) { added.push(j); return; }
      seen.add(i);
      const a = old.rows[i].map(v => String(v ?? '').trim()), b = neu.rows[j].map(v => String(v ?? '').trim());
      const cols = []; for (let c = 0; c < Math.max(a.length, b.length); c++) if ((a[c] || '') !== (b[c] || '')) cols.push(c);
      (cols.length ? changed : same).push({ i, j, cols });
    });
    const removed = old.lots.map((_, i) => i).filter(i => !seen.has(i));
    return { added, changed, same, removed };
  }

  // Contrôles à l'import : rapport ligne par ligne, sans bloquer l'import
  function importReport(rows, c) {
    // c : { lot, alt, fmt, qty } indices de colonnes (-1 = absente)
    const issues = [];
    const val = (r, i) => i >= 0 ? String(r[i] ?? '').trim() : '';
    const seen = new Map(), seenAlt = new Map();
    rows.forEach((r, n) => {
      const line = n + 1, l = val(r, c.lot), a = val(r, c.alt);
      if (!l && !a) { if (r.some(v => String(v ?? '').trim())) issues.push({ line, type: 'Identifiant manquant', detail: 'ligne ignorée' }); return; }
      if (!l) issues.push({ line, type: 'Numéro principal manquant', detail: 'le 2e numéro ' + a + ' est utilisé' });
      if (l && !/^\d+$/.test(l)) issues.push({ line, type: 'Numéro non numérique', detail: l });
      if (c.alt >= 0 && !a) issues.push({ line, type: '2e numéro manquant', detail: l });
      if (a && !/^\d+$/.test(a)) issues.push({ line, type: '2e numéro non numérique', detail: a });
      if (l) { if (seen.has(l)) issues.push({ line, type: 'Doublon', detail: `${l} déjà ligne ${seen.get(l)}` }); else seen.set(l, line); }
      if (a) { if (seenAlt.has(a)) issues.push({ line, type: 'Doublon (2e numéro)', detail: `${a} déjà ligne ${seenAlt.get(a)}` }); else seenAlt.set(a, line); }
      if (c.fmt >= 0 && !val(r, c.fmt)) issues.push({ line, type: 'Format manquant', detail: l || a });
      if (c.qty >= 0 && !qtyValid(val(r, c.qty))) issues.push({ line, type: 'Quantité manquante ou invalide', detail: (l || a) + ' : « ' + val(r, c.qty) + ' » (compté 1)' });
    });
    const byType = {}; issues.forEach(x => byType[x.type] = (byType[x.type] || 0) + 1);
    return { issues, byType };
  }

  /* ===== Étiquettes physiques =====
     L'étiquette d'un lot porte le format du listing, ou celui de la nouvelle étiquette posée (lbl.f).
     Elle est à remplacer tant qu'elle ne correspond pas au format opérationnel confirmé :
     corriger le format ne vaut jamais remplacement de l'étiquette.                                    */
  function labelState(origF, opF, lbl, pending) {
    const onLabel = lbl && lbl.f != null ? lbl.f : origF;
    if (normFmt(onLabel) !== normFmt(opF)) return 'remplacer';
    if (pending) return 'verifier';
    if (lbl) return 'remplacee';
    return '';
  }
  const LABEL_ST = { remplacer: 'À remplacer', verifier: 'Format à confirmer', remplacee: 'Étiquette remplacée' };

  /* ===== Séances de scannage =====
     Une séance = une entrée « session » du journal (son id) jusqu'à la séance suivante ou « sessend » du même appareil.
     Les opérations récentes portent leur séance (sid, '' = hors séance) ; les plus anciennes sont rattachées
     par appareil, dans l'ordre du journal. Rien n'est stocké en plus : tout se recalcule.            */
  const isScanEvent = h => !!h && !!h.sc && !h.undone && !h.sc.dec;
  function sessionIndex(hist) {
    const sessions = new Map(), sidOf = new Map(), cur = {};
    for (const h of hist) {
      const dev = h.dev || '';
      if (h.kind === 'session') {
        const label = h.ss || String(h.label || '').replace(/^Séance de pointage : /, '').replace(/ \(reprise\)$/, '');
        const s = { id: h.id, key: h.sk || normFmt(label) || '(vide)', label, start: h.t, end: h.t, dev, closed: false, events: [] };
        sessions.set(h.id, s); cur[dev] = s; sidOf.set(h.id, h.id); continue;
      }
      if (h.kind === 'sessend') {
        const s = sessions.get(h.sid) || cur[dev];
        if (s) { s.end = Math.max(s.end, h.t); s.closed = true; }
        if (!h.sid || (cur[dev] && cur[dev].id === h.sid)) cur[dev] = null;
        sidOf.set(h.id, s ? s.id : ''); continue;
      }
      const sid = h.sid !== undefined && h.sid !== null ? h.sid : (cur[dev] ? cur[dev].id : '');
      sidOf.set(h.id, sid);
      const s = sessions.get(sid);
      if (s && isScanEvent(h)) { s.events.push(h); s.end = Math.max(s.end, h.t); }
    }
    return { sessions, sidOf: id => sidOf.get(id) || '' };
  }
  // un scan est « hors catégorie » si le format du listing, ou le format confirmé au moment du scan, diffère de la séance
  function outOfCategory(h, key) {
    if (!key) return false;
    const fo = normFmt(h.sc.fo) || '(vide)';
    return fo !== key || (!!h.sc.ko && h.sc.ko !== key);
  }
  /* Bilan d'une séance. info(r) -> { corrected, pending, label } (état actuel du lot).
     Chaque scan compte dans « scans », mais un lot ne compte qu'une fois comme lot unique. */
  function sessionSummary(events, key, info) {
    const rows = new Map(); let total = 0;
    for (const h of events) {
      total++;
      const r = h.sc.r; if (r == null) continue;
      const x = rows.get(r) || { r, first: h.t, last: h.t, n: 0, out: false, firstOut: null };
      x.n++; x.last = h.t;
      if (outOfCategory(h, key)) { x.out = true; if (x.firstOut == null) x.firstOut = h.t; }
      rows.set(r, x);
    }
    const list = [...rows.values()], out = list.filter(x => x.out);
    const st = out.map(x => Object.assign(x, info(x.r)));
    return {
      total, unique: list.length, conform: list.length - out.length, out: out.length,
      confirmed: st.filter(x => x.corrected).length, verify: st.filter(x => x.pending).length,
      labels: st.filter(x => x.label === 'remplacer').length, rows: out
    };
  }

  /* ===== Reconnaissance croisée entre ventes =====
     Index de tous les listings enregistrés : numéro écrit tel quel (zéros initiaux compris) -> lots,
     et valeur du numéro -> lots (utilisée seulement si aucune écriture exacte n'existe).
     sales : [{ id, lots: [texte], alts: [texte] }]                                                      */
  function crossBuild(sales) {
    const exact = new Map(), num = new Map();
    const add = (m, k, v) => { const a = m.get(k); if (a) a.push(v); else m.set(k, [v]); };
    for (const s of sales) {
      const cols = [s.lots || [], s.alts || []];
      cols.forEach((arr, part) => arr.forEach((raw, r) => {
        const t = String(raw ?? '').trim(); if (!t) return;
        const hit = { inv: s.id, r, part };
        add(exact, t, hit);
        if (/^\d+$/.test(t)) add(num, Number(t), hit);
      }));
    }
    return { exact, num };
  }
  /* Recherche d'un numéro scanné dans les autres ventes (exclude = vente en cours).
     Écriture exacte d'abord ; sinon même valeur (ex. « 001254 » / « 1254 »), signalée byValue.
     Un même lot trouvé par ses deux numéros n'apparaît qu'une fois ; chaque vente est listée à part. */
  function crossFind(ix, text, exclude) {
    const t = String(text ?? '').trim();
    let hits = (ix.exact.get(t) || []).filter(h => h.inv !== exclude), byValue = false;
    if (!hits.length && /^\d+$/.test(t)) { hits = (ix.num.get(Number(t)) || []).filter(h => h.inv !== exclude); byValue = hits.length > 0; }
    const bySale = new Map();
    for (const h of hits) {
      if (!bySale.has(h.inv)) bySale.set(h.inv, new Map());
      const rows = bySale.get(h.inv); if (!rows.has(h.r)) rows.set(h.r, h.part);
    }
    return { text: t, byValue, sales: [...bySale].map(([inv, rows]) => ({ inv, rows: [...rows].map(([r, part]) => ({ r, part })) })) };
  }
  // Vente antérieure / à venir / du jour, par rapport à la date du jour (AAAA-MM-JJ)
  function saleWhen(date, today) {
    const d = String(date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return 'sans-date';
    return d < today ? 'anterieure' : d > today ? 'a-venir' : 'du-jour';
  }
  const WHEN_LABEL = { anterieure: 'Vente antérieure', 'a-venir': 'Vente à venir', 'du-jour': 'Vente du jour', 'sans-date': 'Date non renseignée' };
  // catégorie de l'anomalie : plusieurs ventes, sinon selon la date de la vente trouvée
  function crossCat(whens) { return whens.length > 1 ? 'multiple' : whens[0] === 'anterieure' ? 'anterieure' : whens[0] === 'a-venir' ? 'a-venir' : 'autre'; }
  const CROSS_KIND = { anterieure: 'Lot d\'une vente antérieure', 'a-venir': 'Lot d\'une vente à venir', multiple: 'Lot présent dans plusieurs ventes', autre: 'Lot d\'une autre vente' };

  return { normFmt, qtyOf, qtyValid, opLabel, opKey, labels, stats, totals, isOpen, ST_LABEL, TYPE_LABEL, classify, diffListing, importReport,
    labelState, LABEL_ST, isScanEvent, sessionIndex, outOfCategory, sessionSummary,
    crossBuild, crossFind, saleWhen, WHEN_LABEL, crossCat, CROSS_KIND };
})();
if (typeof module !== 'undefined') module.exports = { Formats };
