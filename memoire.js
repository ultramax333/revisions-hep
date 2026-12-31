// Mémoire commune : réunit, en LECTURE, tout ce qui est déjà enregistré sur l'appareil pour une même question.
//  - QCM : essais (`qcm2::`, `qcm::`), nouvelles tentatives (`qcm-practice::`), dates (`attempts`) ;
//  - Sans les choix : première autoévaluation (`sc-first::`, à défaut `sc-meta::`) et suites (`sc-practice::`) ;
//  - « Difficile » (`difficile::`) : compte comme une erreur à la date de la marque ;
//  - séries (cartes et QCM) : `carte::` dans hep-revisions-cartes-state-v1.
// Rien n'est converti ni réécrit : les anciens formats restent tels quels, l'ancienne version du site les relit.
(function () {
  'use strict';
  const S = window.HEPStore;
  const CARTES = 'hep-revisions-cartes-state-v1';
  const QCM = { 'shs-qcm-s1': 'hep-revisions-qcm-shs-state-v1', 'dev-qcm-uf1': 'hep-revisions-qcm-dev-state-v1', 'cla-qcm-s1': 'hep-revisions-qcm-cla-state-v1', 'fra-qcm-oral': 'hep-revisions-qcm-oral-state-v1', 'fra-lecture-pilote': 'hep-revisions-qcm-lecture-state-v1', 'dev-qcm-uf2': 'hep-revisions-qcm-dev-uf2-state-v1', 'fra-qcm-ecriture': 'hep-revisions-qcm-ecriture-state-v1' };
  const parse = text => { try { return JSON.parse(text); } catch (_) { return null; } };
  const date = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) && Date.parse(value) > 0 ? value : null;

  // Réponses données dans une série, par clé : [{ at, ok, rev }]. Lignes illisibles ignorées.
  function evenements(drafts) {
    const index = new Map();
    for (const [key, draft] of Object.entries(drafts || {})) {
      if (!key.startsWith('carte::')) continue;
      const v = parse(draft?.text);
      if (v?.v !== 1 || typeof v.c !== 'string' || typeof v.rev !== 'string' || typeof v.ok !== 'boolean' || !date(v.at)) continue;
      if (!index.has(v.c)) index.set(v.c, []);
      index.get(v.c).push(v);
    }
    // « J’ai deviné » touché puis retiré : la paire s’annule, il reste la réponse juste d’origine.
    // « Je l’avais » (cases à écrire, `av`) remplace la réponse qui le précède.
    index.forEach((list, cle) => index.set(cle, list.sort((a, b) => a.at.localeCompare(b.at)).reduce((out, v) => { const d = out[out.length - 1]; if (v.av && d?.rev === v.rev) out[out.length - 1] = v; else if (v.g && v.ok && d?.g && !d.ok) out.pop(); else out.push(v); return out; }, [])));
    return index;
  }

  // Une banque QCM : renvoie (question, étape) → suite chronologique des tentatives.
  function lireBanque(id) {
    const state = parse(localStorage.getItem(QCM[id]) || 'null') || {}, drafts = state.drafts || {};
    const essais = new Map(), suites = new Map();
    for (const a of Object.values(state.attempts || {})) { if (!a?.questionId) continue; if (!essais.has(a.questionId)) essais.set(a.questionId, []); essais.get(a.questionId).push(a); }
    for (const [key, draft] of Object.entries(drafts)) {
      if (!key.startsWith('qcm-practice::') && !key.startsWith('sc-practice::')) continue;
      const v = parse(draft?.text); if (v?.v !== 1 || !date(v.at)) continue;
      const base = key.slice(0, key.lastIndexOf('::')); if (!suites.has(base)) suites.set(base, []); suites.get(base).push(v);
    }
    const metas = new Map();
    for (const [key, draft] of Object.entries(drafts)) {
      if (!key.startsWith('sc-meta::')) continue;
      const v = parse(draft?.text); if (v?.v !== 1 || v.conflict || !['known', 'review'].includes(v.selfEvaluation)) continue;
      const base = key.slice(9, key.lastIndexOf('::')), old = metas.get(base);
      if (!old || v.generation > old.generation) metas.set(base, { generation: v.generation, ok: v.selfEvaluation === 'known', at: date(draft.updatedAt) });
    }
    const montre = (run, etape) => run?.revealed?.[etape] === true || (!run?.revealed && run?.checked === true && run?.answers?.[etape] !== undefined);
    return function (q, etape, bonne, revs) {
      const out = [];
      const runs = revs.map(rev => parse((drafts['qcm2::' + q + '::' + rev] || drafts['qcm::' + q + '::' + rev])?.text)).filter(run => run && typeof run === 'object');
      const courant = runs[0], premier = runs.find(run => montre(run, etape) && run.answers?.[etape] !== undefined && (!courant?.restartOf || run.id === courant.id));
      if (premier) {
        const ids = new Set(runs.map(run => run.id));
        const quand = (essais.get(q + '::' + etape) || []).filter(a => revs.includes(a.contentRevision) && ids.has(a.sessionId)).map(a => date(a.updatedAt)).filter(Boolean).sort()[0] || null;
        out.push({ at: quand, ok: premier.answers[etape] === bonne });
        for (const rev of revs) for (const p of suites.get('qcm-practice::' + q + '::' + rev + '::' + etape) || []) if (ids.has(p.runId)) out.push({ at: p.at, ok: p.choice === bonne });
      }
      for (const rev of revs) {
        const base = q + '::' + etape + '::' + rev, fige = parse(drafts['sc-first::' + base]?.text), meta = metas.get(base);
        const sc = fige?.v === 1 && ['known', 'review'].includes(fige.selfEvaluation) ? { at: date(fige.at), ok: fige.selfEvaluation === 'known' } : meta ? { at: meta.at, ok: meta.ok } : null;
        if (sc) out.push(sc);
        for (const p of suites.get('sc-practice::' + q + '::' + rev + '::' + etape) || []) if (['known', 'review'].includes(p.selfEvaluation)) out.push({ at: p.at, ok: p.selfEvaluation === 'known' });
      }
      const dur = drafts['difficile::' + q + '::' + etape];
      if (dur?.text === 'true') out.push({ at: date(dur.updatedAt), ok: false, difficile: true });
      return out;
    };
  }

  const jourDe = S.localDay;
  const ecart = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);
  // État d'une question. « Acquis » = réussie deux jours différents depuis la dernière erreur
  // (prolonge la règle du 02.12.2026 : une réussite le jour de l'erreur ne suffit pas).
  //   nouveau | revoir (ratée, ou à confirmer) | encours (réussie un jour) | acquis ; du = à reposer aujourd'hui.
  function etat(tentatives, { aujourdhui = jourDe(Date.now()), delai = 3 } = {}) {
    const list = [...tentatives].sort((a, b) => (a.at || '').localeCompare(b.at || ''));
    if (!list.length) return { etat: 'nouveau', du: false, dernier: '', vuAujourdhui: false };
    const dernier = list[list.length - 1], vuAujourdhui = !!dernier.at && jourDe(dernier.at) === aujourdhui;
    const r = S.errorReview(list, aujourdhui), base = { dernier: dernier.at || '', vuAujourdhui };
    if (r.wrong) return { ...base, etat: 'revoir', du: true, confirmer: r.confirm };
    if (r.restToday) return { ...base, etat: 'encours', du: false };
    let i = list.length - 1; while (i >= 0 && list[i].ok) i--;
    const erreur = i >= 0 && list[i].at ? jourDe(list[i].at) : null;
    const jours = [...new Set(list.slice(i + 1).map(t => t.at ? jourDe(t.at) : 'inconnu'))].filter(j => j !== erreur);
    if (jours.length >= 2) return { ...base, etat: 'acquis', du: false };
    const vu = jours[0];
    return { ...base, etat: 'encours', du: vu === 'inconnu' || !vu || ecart(vu, aujourdhui) >= delai };
  }
  window.HEPMemoire = { CARTES, QCM, evenements, lireBanque, etat, jourDe, ecart };
}());
