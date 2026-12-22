// Révisions HEP : aujourd'hui, une matière, une série, un bilan. Une seule page, quatre écrans.
// Stockage : mêmes clé et format que la page des cartes (cartes.js). Champs ajoutés, ignorés par elle :
//  - réponse d'une série : `m: 'sc'` (QCM posé sans les choix), `g: 1` (« J'ai deviné ») ;
// La série en cours a sa propre clé : la page des cartes garde la sienne. Une série commencée avant est reprise.
// Les progressions QCM / Sans les choix sont lues par memoire.js, jamais modifiées ici.
(function () {
  'use strict';
  const S = window.HEPStore, M = window.HEPMemoire;
  const STATE_KEY = M.CARTES;
  const SESSION_KEY = 'hep-revisions-serie-session-v1', ANCIENNE_SESSION = 'hep-revisions-cartes-session-v1';
  const Sauvegarde = window.HEPSauvegarde, Avis = window.HEPAvis;
  const SERIE = 12, COURTE = 5;
  const app = document.getElementById('app');
  const repo = new S.Repository({ getItem: () => localStorage.getItem(STATE_KEY), setItem: (_, value) => localStorage.setItem(STATE_KEY, value) });
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Ponctuation haute française : l'espace devant « ? ! : ; » ne passe jamais seule à la ligne.
  const colle = text => text.replace(/ ([?!:;»])/g, '\u00a0$1').replace(/« /g, '«\u00a0');
  const md = value => colle(esc(value)).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\n]+?)\*/g, '$1<em>$2</em>');
  const pl = (n, mot, mots = mot + 's') => n + ' ' + (n > 1 ? mots : mot);
  const readJSON = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; } catch (_) { return fallback; } };
  const writeJSON = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (_) { toast('Enregistrement local indisponible : télécharge une sauvegarde.'); return false; } };
  let index = null, matieres = [], session = null, ui = null, origine = '';
  // Une ligne par épreuve : ce qu'elle demande, et la place des QCM dans une série (« Validation » des fiches MODULE.md).
  //  - DEV : 15 points de QCM (UF1) et 10 points de réponses ouvertes (UF2) → la moitié de QCM ;
  //  - SHS, CLA, FRA : réponses rédigées → un tiers ou un quart de QCM, repris « sans les choix » une fois réussis.
  // FRA : la date n'est dans aucune fiche. `plan` sert au rythme seulement et n'est jamais affiché comme une date d'examen.
  const EPREUVES = {
    shs: { court: 'SHS', forme: 'Réponses écrites sur le document. Une feuille A4 manuscrite autorisée.', qcm: 1 / 3, ecrit: true },
    dev: { court: 'DEV', forme: '15 QCM (UF1) et 3 questions ouvertes (UF2). Sans document.', qcm: 1 / 2, ecrit: false },
    cla: { court: 'CLA', forme: 'Analyse d’un cas en 2 h. La liste des apports et des lectures est fournie.', qcm: 1 / 4, ecrit: true },
    fra: { court: 'Français', forme: 'Écrit de 2 h : oral, lecture, écriture. Une feuille A4 manuscrite et un dictionnaire autorisés.', qcm: 1 / 3, ecrit: true, sansDate: 'En janvier · date à compléter', plan: '2027-01-18' },
  };
  const paquets = new Map(), banques = new Map();

  function toast(message) {
    const node = document.getElementById('toast'); node.textContent = message; node.hidden = false;
    clearTimeout(toast.timer); toast.timer = setTimeout(() => { node.hidden = true; }, 4000);
  }
  function shuffled(list) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
    return out;
  }
  const fixeOuMele = step => S.fixedOrder?.(step) || shuffled(step.choices.map(c => c.id));

  // CLA : la banque et le paquet servent les deux blocs. Auteurs = apports hors feuille (attentes « Auteurs » de la
  // grille des savoirs) et cartes qui font retrouver un auteur, comptées aussi dans Cas ; tout le reste est dans Cas.
  const CLA_HORS_FEUILLE = { attentes: ['CL27', 'CL30', 'CL32', 'CL70'], cartes: ['e4', 't6'] };
  function blocsCla(x) {
    if (x.t === 'q' ? CLA_HORS_FEUILLE.attentes.includes(x.attente) : CLA_HORS_FEUILLE.cartes.includes(x.i)) return ['auteurs'];
    return x.t === 'c' && (x.type === 'auteur' || /^au\d+$/.test(x.i)) ? ['cas', 'auteurs'] : ['cas'];
  }

  // ---------- Matières : une par épreuve, découpée comme les synthèses de bloc (« parties ») ----------
  // Les identifiants de paquets et de banques ne changent pas : ce sont les clés de la progression.
  const MATIERES = [
    { id: 'shs', titre: 'Sciences humaines et sociales', parties: [
      { id: 'histoire', titre: 'Histoire', paquet: 'shs-histoire', banque: 'shs-qcm-s1', bloc: 'histoire' },
      { id: 'geographie', titre: 'Géographie', paquet: 'shs-geographie', banque: 'shs-qcm-s1', bloc: 'geographie' },
      { id: 'ecr', titre: 'Éthique et cultures religieuses', court: 'ECR', paquet: 'shs-ecr', banque: 'shs-qcm-s1', bloc: 'ecr' }],
      liens: [['qcm-shs.html', 'Tous les QCM, par cours', 'Choisir un cours et un niveau, chercher une notion']] },
    { id: 'dev', titre: 'Développement', parties: [
      { id: 'uf1', titre: 'UF1 · les QCM', court: 'UF1', banque: 'dev-qcm-uf1' },
      { id: 'uf2', titre: 'UF2 · questions ouvertes', court: 'UF2', paquet: 'dev-uf2' }],
      liens: [['qcm-dev.html', 'Tous les QCM de l’UF1, par cours', 'Choisir un cours et un niveau, chercher une notion']] },
    { id: 'cla', titre: 'Organisation de la classe', blocsDe: blocsCla, parties: [
      { id: 'cas', titre: 'Analyser un cas', court: 'Cas', paquet: 'cla', banque: 'cla-qcm-s1' },
      { id: 'auteurs', titre: 'Auteurs et apports', court: 'Auteurs', consignes: 'cla', note: 'Les cartes qui font retrouver un auteur viennent des lignes de la feuille : elles sont aussi dans « Cas ».' }],
      liens: [['qcm-cla.html', 'Tous les QCM, par cours', 'Choisir un cours et un niveau, chercher une notion']] },
    { id: 'fra', titre: 'Français', parties: [
      { id: 'oral', titre: 'Oral', liens: ['qcm-oral.html', 'oral.html'], paquet: 'fra-oral', banque: 'fra-qcm-oral' },
      { id: 'lecture', titre: 'Lecture', liens: ['qcm-lecture.html'], paquet: 'fra-lecture', banque: 'fra-lecture-pilote' },
      { id: 'ecriture', titre: 'Écriture', liens: [], paquet: 'fra-ecriture' }],
      liens: [['qcm-oral.html', 'Tous les QCM de l’oral, par cours', 'Choisir un cours et un niveau, chercher une notion'], ['qcm-lecture.html', 'QCM de lecture (essai)', 'En cours de relecture : ils peuvent encore changer'], ['oral.html', 'Exercices rédigés de l’oral', 'Situation, réponse complète, corrigé']] },
  ];
  // config.js, COLLECTIONS_VISIBLES : une collection retirée de la liste disparaît aussi des séries.
  const VISIBLE = { 'shs-qcm-s1': 'shs', 'dev-qcm-uf1': 'dev', 'cla-qcm-s1': 'cla', 'fra-qcm-oral': 'fra-oral', 'fra-lecture-pilote': 'lecture' };
  const visibles = window.CONFIG?.COLLECTIONS_VISIBLES;
  if (Array.isArray(visibles)) {
    for (const m of MATIERES) {
      for (const p of m.parties) if (p.banque && !visibles.includes(VISIBLE[p.banque])) delete p.banque;
      m.liens = m.liens.filter(([href]) => { const x = /^qcm-([a-z]+)\.html$/.exec(href); return !x || visibles.includes(x[1] === 'oral' ? 'fra-oral' : x[1]); });
    }
  }
  const BANQUES = { 'shs-qcm-s1': ['data/qcm-shs.json', 'qcm-shs.html'], 'dev-qcm-uf1': ['data/qcm-dev.json', 'qcm-dev.html'], 'cla-qcm-s1': ['data/qcm-cla.json', 'qcm-cla.html'], 'fra-qcm-oral': ['data/qcm-oral.json', 'qcm-oral.html'], 'fra-lecture-pilote': ['data/qcm-lecture.json', 'qcm-lecture.html'] };
  // v71 : le français avait trois entrées ; les adresses et la série en cours sont reprises.
  const ANCIENS = { 'fra-oral': ['fra', 'fra-qcm-oral'], 'fra-lecture': ['fra', 'fra-lecture-pilote'], 'fra-ecriture': ['fra', null] };
  const ANCIENNE_BANQUE = { shs: 'shs-qcm-s1', dev: 'dev-qcm-uf1', cla: 'cla-qcm-s1' };
  const matiere = id => matieres.find(m => m.id === id);
  const nomCourt = m => EPREUVES[m.id].court;
  const nomBloc = p => p.court || p.titre;
  // Une série limitée à un bloc a un mode « partie:<bloc> » (suivi, au besoin, de « :revoir », « :type:… »).
  const blocDuMode = mode => /^partie:/.test(mode || '') ? mode.split(':')[1] : '';
  const blocDe = s => matiere(s.m)?.parties.find(p => p.id === blocDuMode(s.mode));
  const nomSerie = s => blocDe(s) ? nomBloc(blocDe(s)) : nomCourt(matiere(s.m));
  const duBloc = (m, p) => p ? questions(m).filter(x => x.blocs.includes(p.id)) : questions(m);

  const lireSession = () => readJSON(SESSION_KEY, null) || readJSON(ANCIENNE_SESSION, null);
  function reprendreSession(raw) {
    if (!raw || raw.v !== 1 || !Array.isArray(raw.items) || !Array.isArray(raw.res) || !Number.isInteger(raw.pos)) return null;
    const ancien = ANCIENS[raw.m], m = ancien ? ancien[0] : raw.m, banque = ancien ? ancien[1] : ANCIENNE_BANQUE[raw.m];
    if (!matiere(m)) return null;
    return { ...raw, m, items: raw.items.map(x => x.t === 'q' && !x.b ? { ...x, b: banque } : x) };
  }

  // ---------- Contenus ----------
  async function loadJSON(path) {
    const response = await fetch(path, { cache: 'no-cache' });
    if (!response.ok) throw new Error('Contenu indisponible : ' + path);
    return response.json();
  }
  async function chargerPaquet(key) {
    if (!paquets.has(key)) {
      const d = await loadJSON('data/cartes/' + key + '.json');
      if (d.format !== 'hep-cartes/1' || !Array.isArray(d.cartes)) throw new Error('Paquet de cartes incompatible : ' + key);
      paquets.set(key, { ...d, key, cards: new Map(d.cartes.map(c => [c.id, c])) });
    }
    return paquets.get(key);
  }
  async function chargerBanque(id) {
    if (!banques.has(id)) {
      const bank = await loadJSON(BANQUES[id][0]);
      banques.set(id, { page: BANQUES[id][1], byId: new Map(bank.exercises.flatMap(q => q.steps.map(step => [q.id + '|' + step.id, { q, step }]))), attentes: new Map((bank.attentes || []).map(a => [a.id, a])), groups: new Map((bank.courseGroups || []).map(g => [g.key, g.label])) });
    }
    return banques.get(id);
  }
  const chargerSerie = s => Promise.all([...new Set(s.items.map(x => x.t === 'c' ? 'c' + x.d : 'q' + x.b))].map(k => k[0] === 'c' ? chargerPaquet(k.slice(1)) : chargerBanque(k.slice(1))));

  // ---------- Toutes les questions d'une matière, avec leur état ----------
  const parMatiere = new Map();
  let jourLu = '';
  function oublier() { parMatiere.clear(); lecteurs.clear(); evts = null; }
  const lecteurs = new Map(); let evts = null;
  function questions(m) {
    const jour = M.jourDe(Date.now());
    if (jour !== jourLu) { oublier(); jourLu = jour; }
    if (parMatiere.has(m.id)) return parMatiere.get(m.id);
    evts = evts || M.evenements(repo.state.drafts);
    const delai = m.jours !== null && m.jours <= 4 ? 1 : 3, out = [];
    const minuit = new Date(); minuit.setHours(0, 0, 0, 0);
    const ajoute = (x, tentatives) => {
      const e = M.etat(tentatives, { delai });
      // État au réveil : sert au but du jour, qui ne bouge plus dans la journée.
      const avant = e.vuAujourdhui ? M.etat(tentatives.filter(t => !t.at || Date.parse(t.at) < +minuit), { delai }).etat : e.etat;
      const blocs = m.blocsDe ? m.blocsDe(x) : [x.partie];
      out.push({ ...x, blocs, partie: blocs[0], ...e, avant });
    };
    for (const p of m.parties) {
      for (const [id, type, rev] of (p.paquet && index.paquets[p.paquet]) || []) {
        const cle = p.paquet + '/' + id;
        ajoute({ t: 'c', partie: p.id, d: p.paquet, i: id, type, cle, rev, base: true }, (evts.get(cle) || []).filter(v => v.rev === rev));
      }
      if (!p.banque) continue;
      if (!lecteurs.has(p.banque)) lecteurs.set(p.banque, M.lireBanque(p.banque));
      for (const [q, rev, bloc, etapes] of index.banques[p.banque].q) {
        if (p.bloc && bloc !== p.bloc) continue;
        for (const [s, bonne, niveau, poids, ancien, sansChoix, compat, attente] of etapes) {
          const revs = [rev, ...compat], cle = 'qcm/' + p.banque + '/' + q + '/' + s;
          ajoute({ t: 'q', partie: p.id, b: p.banque, e: q, s, type: 'qcm', cle, rev, base: niveau === 1, poids: poids || 2, ancien: !!ancien, sansChoix: !!sansChoix, attente },
            [...lecteurs.get(p.banque)(q, s, bonne, revs), ...(evts.get(cle) || []).filter(v => revs.includes(v.rev))]);
        }
      }
    }
    parMatiere.set(m.id, out);
    return out;
  }
  // Le compte porte sur la base : toutes les cartes et les QCM « Essentiel ». Une erreur compte toujours, quel que soit son niveau.
  function bilan(list) {
    const n = { acquis: 0, encours: 0, revoir: 0, nouveau: 0, total: 0 };
    for (const x of list) if (x.base || x.etat === 'revoir') { n[x.etat]++; n.total++; }
    return n;
  }
  // But du jour : chaque question doit être réussie deux jours différents avant l'épreuve ; le travail restant est réparti sur les jours restants.
  function jour(m) {
    const list = questions(m), PASSAGES = { nouveau: 2, revoir: 2, encours: 1, acquis: 0 };
    const reste = list.reduce((s, x) => s + (x.base || x.avant === 'revoir' ? PASSAGES[x.avant] : 0), 0);
    const jours = Math.max(1, (m.jours ?? m.joursPlan ?? 21) - 1);
    const fait = list.filter(x => x.vuAujourdhui).length;
    return { but: m.passe ? 0 : Math.min(60, Math.ceil(reste / jours)), fait };
  }
  // Matière proposée : ce qui manque aujourd'hui, augmenté d'un quart par jour sans séance (7 jours au plus), pour
  // qu'une matière ne soit pas oubliée quand on ne fait qu'une série par jour. À égalité, l'épreuve la plus proche.
  function conseil() {
    const actives = matieres.filter(m => !m.passe), aujourdhui = M.jourDe(Date.now());
    const rangs = actives.map(m => {
      const j = jour(m), dernier = questions(m).reduce((d, x) => x.dernier > d ? x.dernier : d, '');
      const sans = dernier ? Math.min(7, Math.max(0, M.ecart(M.jourDe(dernier), aujourdhui))) : 7;
      return { m, manque: Math.max(0, j.but - j.fait) * (1 + sans / 4) };
    });
    const mieux = rangs.reduce((a, b) => !a || b.manque > a.manque ? b : a, null);
    return mieux?.manque ? { m: mieux.m, fini: false } : { m: actives[0] || matieres[0], fini: true };
  }

  // ---------- Composition d'une série ----------
  const parDate = (a, b) => a.dernier.localeCompare(b.dernier);
  // Alterne les parties et les types, pour ne pas enchaîner cinq schémas ou une seule discipline.
  function varie(list) {
    const groupes = new Map();
    for (const x of list) { const k = x.partie + '|' + (x.t === 'q' ? 'qcm' : x.type); if (!groupes.has(k)) groupes.set(k, []); groupes.get(k).push(x); }
    const out = [], files = shuffled([...groupes.values()]);
    while (files.some(f => f.length)) for (const f of files) if (f.length) out.push(f.shift());
    return out;
  }
  function composer(m, mode, taille) {
    const epreuve = EPREUVES[m.id], bloc = blocDuMode(mode), [genre = 'serie', valeur] = mode.split(':').slice(bloc ? 2 : 0);
    let list = duBloc(m, bloc && { id: bloc });
    if (genre === 'type') list = list.filter(x => x.type === valeur);
    if (genre === 'anciens') list = list.filter(x => x.ancien);
    const base = genre === 'anciens' ? list : list.filter(x => x.base);
    const revoir = list.filter(x => x.etat === 'revoir').sort(parDate), rappel = base.filter(x => x.etat === 'encours' && x.du).sort(parDate);
    if (genre === 'revoir') return revoir.slice(0, taille);
    const neuf = [...shuffled(base.filter(x => x.etat === 'nouveau'))].sort((a, b) => (a.t === 'q' ? a.poids : 1) - (b.t === 'q' ? b.poids : 1));
    const neufs = { q: varie(neuf.filter(x => x.t === 'q')), c: varie(neuf.filter(x => x.t === 'c')) };
    const pris = [], prend = (source, n) => { while (n-- > 0 && source.length && pris.length < taille) pris.push(source.shift()); };
    const dus = [...revoir, ...rappel];
    // Deux tiers au plus de reprises tant qu'il reste du nouveau : les erreurs ne bloquent pas la découverte.
    prend(dus, neuf.length ? Math.ceil(taille * 2 / 3) : taille);
    const place = taille - pris.length, qcm = Math.max(0, Math.round(taille * epreuve.qcm) - pris.filter(x => x.t === 'q').length);
    prend(neufs.q, Math.min(place, qcm)); prend(neufs.c, taille); prend(neufs.q, taille); prend(dus, taille);
    if (pris.length < taille) prend([...base.filter(x => x.etat === 'encours' && !x.du && !x.vuAujourdhui).sort(parDate), ...base.filter(x => x.etat === 'acquis' && !x.vuAujourdhui).sort(parDate)], taille);
    // Rien d'autre à proposer dans un choix précis (par exemple les schémas) : on refait ce qui a été vu aujourd'hui.
    if (!pris.length) prend([...base].sort(parDate), taille);
    return varie(shuffled(pris));
  }
  async function start(id, mode, taille = SERIE) {
    const m = matiere(id); if (!m) return;
    oublier();
    const list = composer(m, mode, taille);
    if (!list.length) { toast(mode.endsWith('revoir') ? 'Rien à revoir pour l’instant.' : 'Aucune question pour ce choix.'); return; }
    const items = list.map(x => x.t === 'c' ? { t: 'c', d: x.d, i: x.i, n: motif(x) } : { t: 'q', b: x.b, e: x.e, s: x.s, n: motif(x), ...(EPREUVES[m.id].ecrit && x.sansChoix && (x.etat === 'encours' || x.etat === 'acquis' || x.confirmer) ? { sc: 1 } : {}) });
    const suite = { v: 1, m: id, mode, items, pos: 0, res: [] };
    try { await chargerSerie(suite); } catch (_) { toast('Contenu indisponible : reconnecte-toi, puis réessaie.'); return; }
    for (const x of suite.items) if (x.t === 'q') x.o = fixeOuMele(banques.get(x.b).byId.get(x.e + '|' + x.s).step);
    session = suite; ui = null; saveSession(); go('s');
  }
  const motif = x => x.confirmer ? 'À confirmer' : x.etat === 'revoir' ? 'À revoir' : x.etat === 'nouveau' ? 'Nouveau' : 'Rappel';
  const saveSession = () => writeJSON(SESSION_KEY, session);
  function record(cle, rev, ok, plus) {
    const at = new Date().toISOString();
    repo.state.drafts['carte::' + S.uuid()] = { text: JSON.stringify({ v: 1, c: cle, rev, at, ok, ...plus }), updatedAt: at };
    if (!repo.save()) toast(repo.warning);
    Sauvegarde.planifier();
    oublier();
  }

  // ---------- Éléments communs ----------
  const NOMS = { acquis: 'acquis', encours: 'en cours', revoir: 'à revoir', nouveau: 'nouveau' };
  const jauge = n => `<span class="jauge" aria-hidden="true">${['acquis', 'encours', 'revoir'].map(k => n[k] ? `<i class="j-${k}" style="flex-grow:${n[k]}"></i>` : '').join('')}<i class="j-nouveau" style="flex-grow:${n.nouveau || (n.total ? 0 : 1)}"></i></span>`;
  const texteBilan = n => `${n.acquis} acquis, ${n.encours} en cours, ${n.revoir} à revoir, ${n.nouveau} ${n.nouveau > 1 ? 'nouveaux' : 'nouveau'}`;
  const dateDe = m => m.exam ? 'Examen le ' + m.exam.iso.slice(8) + '.' + m.exam.iso.slice(5, 7) + ' · ' + (m.jours === 0 ? 'aujourd’hui' : m.jours === 1 ? 'demain' : 'dans ' + m.jours + ' jours') : m.passe ? 'Épreuve passée' : EPREUVES[m.id].sansDate || '';
  const enCours = () => session && matiere(session.m) && session.pos < session.items.length ? session : null;
  // Barre du bas : toujours l'action principale, sous le pouce.
  const barre = (dessus, boutons) => `<div class="barre"><p class="barre-info">${dessus}</p><div class="barre-boutons">${boutons}</div></div>`;
  function barreMatiere(m, p) {
    const s = enCours(), mode = p ? 'partie:' + p.id : 'serie', nom = p ? nomBloc(p) : nomCourt(m);
    if (s && s.m === m.id && (!p || blocDe(s) === p)) return barre(`Série en cours · ${esc(nomSerie(s))} · question ${s.pos + 1} sur ${s.items.length}`, `<button class="btn secondary court" data-start="${m.id}|${mode}|${SERIE}">Nouvelle série</button><button class="btn primary" data-a="resume"><span aria-hidden="true">▶</span> Reprendre</button>`);
    const dus = duBloc(m, p).filter(x => x.etat === 'revoir').length;
    return barre(`<strong>${esc(nom)}</strong> · ${dus ? pl(dus, 'erreur') + ' à revoir d’abord, puis du nouveau' : 'du nouveau et des rappels'}`, `<button class="btn secondary court" data-start="${m.id}|${mode}|${COURTE}">Juste ${COURTE}</button><button class="btn primary" data-start="${m.id}|${mode}|${SERIE}"><span aria-hidden="true">▶</span> Commencer · ${SERIE}</button>`);
  }

  // ---------- Sauvegarde : une seule pour tout ----------
  let sauvegardeOuverte = false;
  function quand() {
    const d = Sauvegarde.derniere();
    if (!d) return 'Aucune copie faite depuis cet appareil';
    const n = M.ecart(M.jourDe(d), M.jourDe(Date.now()));
    return 'Dernière copie : ' + (n <= 0 ? 'aujourd’hui' : n === 1 ? 'hier' : 'il y a ' + n + ' jours');
  }
  const remarques = () => S.feedbackThreads(repo.state).filter(x => !x.deleted && x.comment.trim());
  async function copierRemarques() {
    const texte = window.HEPFeedback.report('Remarques sur des cartes', remarques()), cible = document.querySelector('[data-remarques]');
    try { await navigator.clipboard.writeText(texte); cible.textContent = 'Copié. Colle-le dans un message à Maxim.'; }
    catch (_) { cible.innerHTML = '<p class="help-text">Copie impossible ici. Sélectionne le texte :</p><textarea class="feedback-textarea" rows="8" readonly></textarea>'; cible.querySelector('textarea').value = texte; }
  }
  function blocSauvegarde() {
    const drive = Sauvegarde.connecte();
    return `<details class="pli" data-sauvegarde${sauvegardeOuverte ? ' open' : ''}><summary>Sauvegarde de tout<span class="quand" data-quand>${esc(quand())}</span></summary><div class="pli-corps"><p class="help-text">Tes réponses restent sur cet appareil. Une copie contient tout : séries, cartes, QCM, « Difficile », exercices rédigés et signalements. La reprendre ajoute, sans rien effacer.</p>
      <div class="actions">${drive ? '<button class="btn primary" data-a="sync">Synchroniser maintenant</button>' : '<button class="btn primary" data-a="drive">Connecter Google Drive</button>'}</div><p class="save-status" data-drive role="status">${esc(Sauvegarde.message())}</p>
      <div class="actions"><button class="btn secondary" data-a="backup">Télécharger un fichier</button><button class="btn secondary" data-a="import">Reprendre un fichier</button><input type="file" id="backup-file" accept=".json,application/json" hidden></div>
      ${Sauvegarde.essaiPresent() ? '<div class="actions"><button class="btn secondary" data-a="essai">Reprendre ce que j’ai fait dans la version d’essai</button></div>' : ''}
      ${remarques().length ? `<div class="actions"><button class="btn secondary" data-a="remarques">Copier mes remarques sur les cartes · ${remarques().length}</button></div><div data-remarques role="status"></div>` : ''}
      <p><a href="archives.html">Anciens essais</a> · <a href="cartes.html">Ancienne page des cartes</a></p></div></details>`;
  }
  app.addEventListener('toggle', event => { if (event.target.dataset && 'sauvegarde' in event.target.dataset) sauvegardeOuverte = event.target.open; }, true);
  // Après une copie ou une reprise : la mémoire des séries est relue, puis l'écran (hors série).
  function relire() {
    try { const brut = localStorage.getItem(STATE_KEY); if (brut) repo.ingest(JSON.parse(brut)); } catch (_) { toast(repo.warning || 'Sauvegarde illisible.'); }
    oublier(); if (location.hash !== '#s') route();
  }
  Sauvegarde.ecouter(texte => { const n = document.querySelector('[data-drive]'); if (n) n.textContent = texte; }, relire);

  // ---------- Écran 1 : aujourd'hui ----------
  // Parcours laissé sur une page de QCM (noté par qcm.js) : un lien pour y revenir.
  function repriseQcm() {
    const d = readJSON('hep-revisions-last-v1', null);
    return d && typeof d.href === 'string' && /^qcm-[a-z]+\.html(#[^\s"<>]*)?$/.test(d.href) && typeof d.label === 'string' ? `<a class="btn secondary reprendre-qcm" href="${esc(d.href)}">Reprendre · ${esc(d.label)}</a>` : '';
  }
  function accueil() {
    const c = conseil(), s = enCours(), cible = s ? matiere(s.m) : c.m;
    const dateCourte = m => m.exam ? m.exam.iso.slice(8) + '.' + m.exam.iso.slice(5, 7) + ' · ' + (m.jours === 0 ? 'aujourd’hui' : m.jours === 1 ? 'demain' : 'dans ' + m.jours + ' j') : m.passe ? 'passée' : 'en janvier';
    const epreuves = matieres.map(m => {
      const blocs = m.parties.map(p => [p, duBloc(m, p)]).filter(([, l]) => l.length);
      const tuiles = blocs.map(([p, l]) => {
        const n = bilan(l);
        return `<a class="bloc" href="#${m.id}-${p.id}"><span class="bloc-titre">${esc(nomBloc(p))}</span>${jauge(n)}<span class="bloc-etat${n.revoir ? ' a-revoir' : ''}" aria-hidden="true">${n.revoir ? n.revoir + ' à revoir' : n.acquis + n.encours + ' / ' + n.total}</span><span class="visually-hidden">${texteBilan(n)}</span></a>`;
      }).join('');
      return `<section class="epreuve${m === cible ? ' choisie' : ''}"><a class="epreuve-tete" href="#${m.id}"><h2 class="epreuve-titre">${esc(nomCourt(m))}</h2><span class="epreuve-date">${esc(dateCourte(m))}</span><span class="epreuve-tout">Mélanger ›</span></a><div class="blocs blocs-${blocs.length}">${tuiles}</div></section>`;
    }).join('');
    const total = matieres.map(jour).reduce((a, j) => ({ but: a.but + j.but, fait: a.fait + Math.min(j.fait, j.but) }), { but: 0, fait: 0 });
    app.innerHTML = `<div class="page v3 accueil"><header class="haut"><div><h1 tabindex="-1">Aujourd’hui</h1><p class="sous-titre">${c.fini ? 'Programme du jour terminé ✓' : total.fait ? `${pl(total.fait, 'question')} sur ${total.but}` : `${total.but} questions prévues`}</p></div><a class="btn secondary aide" href="aide.html"><span aria-hidden="true">?</span> Aide</a></header>
      <div class="epreuves">${epreuves}</div>
      ${repriseQcm()}
      <p class="legende"><span><i class="j-acquis"></i>acquis</span><span><i class="j-encours"></i>en cours</span><span><i class="j-revoir"></i>à revoir</span><span><i class="j-nouveau"></i>nouveau</span></p>
      <p class="help-text note">Acquis : réussi deux jours différents. Le nombre du jour répartit ce qui reste jusqu’à l’examen ; c’est un repère.</p>
      ${blocSauvegarde()}
      <p class="version">Version ${esc(window.CONFIG?.APP_VERSION)}</p></div>${barreMatiere(cible)}`;
    window.scrollTo(0, 0);
  }

  // ---------- Écran 2 : une matière ----------
  const TYPES = { situation: 'Situations', auteur: 'Retrouver le nom', notion: 'Notions', definition: 'Définitions', paire: 'Notions voisines', exercice: 'Exercices', copie: 'Copies à corriger', guidee: 'Réponses complètes', geste: 'À la main', schema: 'Schémas', qcm: 'QCM' };
  function pageMatiere(m, p) {
    const list = duBloc(m, p), n = bilan(list), revoir = list.filter(x => x.etat === 'revoir').length, anciens = list.filter(x => x.ancien);
    const mode = suite => (p ? 'partie:' + p.id + ':' : '') + suite;
    const blocs = p ? '' : m.parties.map(q => [q, duBloc(m, q)]).filter(([, l]) => l.length).map(([q, l]) => { const b = bilan(l); return `<li><a class="partie" href="#${m.id}-${q.id}"><span class="partie-titre">${esc(q.titre)}</span><span class="partie-nombre">${b.acquis + b.encours} / ${b.total}</span>${jauge(b)}<span class="visually-hidden">${texteBilan(b)}</span></a></li>`; }).join('');
    const types = Object.keys(TYPES).map(t => [t, list.filter(x => x.type === t && x.base)]).filter(([, l]) => l.length);
    const liens = !p ? m.liens : m.liens.filter(([href]) => p.liens ? p.liens.includes(href) : p.banque || p.consignes);
    app.innerHTML = `<div class="page v3"><header class="haut-nav"><a class="btn ghost focus-back" href="#"><span aria-hidden="true">‹</span> Aujourd’hui</a></header>
      <h1 tabindex="-1">${esc(p ? p.titre : m.titre)}</h1><p class="matiere-date">${p ? esc(nomCourt(m)) + ' · ' : ''}${esc(dateDe(m))}</p>${p ? p.note ? `<p class="help-text">${esc(p.note)}</p>` : '' : `<p class="help-text">${esc(EPREUVES[m.id].forme)}</p>`}
      <section class="etat" aria-label="Où j’en suis">${jauge(n)}<dl>${['acquis', 'encours', 'revoir', 'nouveau'].map(k => `<div><dd>${n[k]}</dd><dt><i class="j-${k}"></i>${NOMS[k]}</dt></div>`).join('')}</dl></section>
      ${revoir ? `<button class="btn erreurs" data-start="${m.id}|${mode('revoir')}|${SERIE}"><span>Revoir mes erreurs</span><strong>${revoir}</strong></button>` : ''}
      ${blocs ? `<h2 class="section">Un seul bloc</h2><ul class="liste">${blocs}</ul>` : ''}
      <h2 class="section">Un type de question</h2><div class="chips">${anciens.length ? `<button class="chip fort" data-start="${m.id}|${mode('anciens')}|${SERIE}">Anciens examens · ${anciens.length}</button>` : ''}${types.map(([t, l]) => `<button class="chip" data-start="${m.id}|${mode('type:' + t)}|${SERIE}">${TYPES[t]} · ${l.length}</button>`).join('')}</div>
      ${liens.length ? `<h2 class="section">Les QCM un par un</h2><ul class="liste">${liens.map(([href, titre, aide]) => `<li><a class="partie" href="${href}"><span class="partie-titre">${esc(titre)}</span><span class="chevron" aria-hidden="true">›</span><span class="partie-aide">${esc(aide)}</span></a></li>`).join('')}</ul>` : ''}
      <details class="pli" data-consignes="${m.id}${p ? '-' + p.id : ''}"><summary>Consignes et sources</summary><div class="pli-corps"><p class="help-text">Chargement…</p></div></details>
      <p class="help-text note">Questions d’entraînement, non officielles. En cas de doute, ton bloc de révision fait foi.</p></div>${barreMatiere(m, p)}`;
    window.scrollTo(0, 0);
  }
  // « cla » ou « cla-auteurs » : l'examen et, s'il y a lieu, le bloc.
  function cibleDe(nom) {
    const [id, ...reste] = nom.split('-'), m = matiere(id);
    const p = m && reste.length ? m.parties.find(x => x.id === reste.join('-')) : undefined;
    return m && (!reste.length || p) ? { m, p } : null;
  }
  app.addEventListener('toggle', async event => {
    const d = event.target; if (!d.open || !d.dataset?.consignes || d.dataset.lu) return;
    d.dataset.lu = '1';
    try {
      const { m, p } = cibleDe(d.dataset.consignes);
      const decks = await Promise.all([...new Set((p ? [p] : m.parties).map(q => q.paquet || q.consignes).filter(Boolean))].map(chargerPaquet));
      d.querySelector('.pli-corps').innerHTML = decks.map(k => `<h3>${esc(k.titre)}</h3>${[...(k.intro || []), ...(k.pied || [])].map(x => `<p>${md(x)}</p>`).join('')}`).join('') || '<p class="help-text">Les consignes sont sur la page des QCM.</p>';
    } catch (_) { d.dataset.lu = ''; d.querySelector('.pli-corps').textContent = 'Indisponible hors ligne.'; }
  }, true);

  // ---------- Écran 3 : la série ----------
  function current() {
    const m = matiere(session.m), item = session.items[session.pos];
    if (!item) return null;
    if (item.t === 'c') {
      const deck = paquets.get(item.d), card = deck?.cards.get(item.i), ligne = index.paquets[item.d]?.find(x => x[0] === item.i);
      return card && ligne ? { m, item, deck, card, key: item.d + '/' + card.id, rev: ligne[2] } : null;
    }
    const b = banques.get(item.b), e = b?.byId.get(item.e + '|' + item.s);
    return e ? { m, item, b, e, key: 'qcm/' + item.b + '/' + item.e + '/' + item.s, rev: e.q.qcmRevision } : null;
  }
  const steps = card => {
    if (Array.isArray(card.etapes) && card.etapes.length > 1) return { steps: card.etapes, extras: card.reponse || [] };
    return null;
  };
  // Une situation en plusieurs parties peut aussi se répondre une partie à la fois, si on le demande.
  const parParties = card => {
    if (card.type !== 'situation' || !card.reponse) return null;
    const extra = ([title]) => /^(Se défend|Autre réponse|Le piège)/i.test(title);
    const list = card.reponse.filter(x => !extra(x));
    return list.length > 1 ? { steps: list, extras: card.reponse.filter(extra) } : null;
  };
  const guidage = card => steps(card) || parParties(card);
  const block = ([title, body], mark) => `<h3>${md(title)}${mark === undefined ? '' : mark ? ' <span class="mark ok">✓ Je l’avais</span>' : ' <span class="mark ko">✗ Pas complet</span>'}</h3>${Array.isArray(body) ? '<ul>' + body.map(x => '<li>' + md(x) + '</li>').join('') + '</ul>' : '<p>' + md(body) + '</p>'}`;
  const checklist = card => Array.isArray(card.coche) ? `<h3>Relis ta réponse</h3><div class="coche">${card.coche.map(x => `<label><input type="checkbox"><span>${md(x)}</span></label>`).join('')}</div><p class="help-text">Un repère pour te relire, pas les critères de l’examen.</p>` : '';
  const retain = card => card.retenir ? `<aside class="retain-box"><p class="retain-kicker">À retenir</p><p class="retain-text">${md(card.retenir)}</p></aside>` : '';
  const source = card => `<p class="help-text carte-source">Source : ${esc(card.source || 'non indiquée')}${card.bloc ? ' · bloc : ' + esc(card.bloc) : ''}</p>`;
  const selfBar = suggest => `<div class="barre"><div class="barre-boutons" role="group" aria-label="Est-ce que tu savais ?"><button type="button" class="btn non${suggest === false ? ' suggere' : ''}" data-a="non"><span aria-hidden="true">✗</span> À revoir</button><button type="button" class="btn oui${suggest === true ? ' suggere' : ''}" data-a="oui"><span aria-hidden="true">✓</span> Je savais</button></div></div>`;
  const oneBar = (action, label) => `<div class="barre"><div class="barre-boutons"><button type="button" class="btn primary" data-a="${action}">${label}</button></div></div>`;
  // Un trait par question : vert su, rouge à revoir. Doublé d'un texte pour les lecteurs d'écran.
  const fil = () => `<span class="fil" aria-hidden="true">${session.items.map((_, i) => `<i class="${session.res[i] === true ? 'ok' : session.res[i] === false ? 'ko' : ''}${i === session.pos ? ' ici' : ''}"></i>`).join('')}</span>`;
  const entete = m => `<header class="serie-haut"><button class="btn ghost focus-back" data-a="quit"><span aria-hidden="true">‹</span> Arrêter</button><span class="question-counter">${esc(nomSerie(session))} · ${session.pos + 1} sur ${session.items.length}</span>${session.pos > 0 ? '<button class="btn ghost" data-a="prev">‹ Préc.</button>' : '<span class="vide"></span>'}${fil()}</header>`;
  // Le bloc affiché au-dessus de la question : celui de la série, sinon celui où elle est rangée.
  const partieDe = c => {
    const blocs = questions(c.m).find(x => x.cle === c.key)?.blocs || [];
    const p = c.m.parties.find(x => x.id === (blocs.includes(blocDuMode(session.mode)) ? blocDuMode(session.mode) : blocs[0]));
    return p ? p.titre : '';
  };
  const etiquette = (c, texte) => `<p class="etiquettes">${c.item.n && c.item.n !== 'Nouveau' ? `<span class="motif${c.item.n === 'Rappel' ? '' : ' fort'}">${esc(c.item.n)}</span>` : ''}<span>${esc([partieDe(c), texte].filter(Boolean).join(' · '))}</span></p>`;

  function newUI(c) {
    const fait = session.res[session.pos] !== undefined && session.res[session.pos] !== null;
    const u = { pos: session.pos, revealed: fait && c.item.t === 'c' || fait && !!c.item.sc, ecrire: !!c.item.txt };
    if (c.item.t !== 'c') return u;
    u.guide = !fait && !!steps(c.card);
    if (u.guide) Object.assign(u, { step: 0, open: false, marks: [] });
    if (c.card.schema) {
      const boites = c.card.schema.boites;
      Object.assign(u, { mode: 'place', shown: fait ? new Set(boites.keys()) : givenBoxes(boites), placed: {}, ok: null, zoom: false, pool: shuffled(boites.filter(b => !b.donne).map(boxLabel)) });
      u.active = suivante(c, -1, u);
    }
    return u;
  }
  function serie({ focus } = {}) {
    if (!session) { go(''); return; }
    if (session.pos >= session.items.length) return fin();
    const c = current();
    if (!c) { session.items.splice(session.pos, 1); session.res.splice(session.pos, 1); saveSession(); return serie(); }
    if (!ui || ui.pos !== session.pos) ui = newUI(c);
    app.innerHTML = `<div class="page v3 serie">${entete(c.m)}<article class="carte">${vue(c)}${zoneAvis(c)}</article></div>${bas(c)}`;
    if (c.card?.schema) drawSchema(c);
    brancherAvis(c);
    const node = focus && document.querySelector(focus);
    if (node) { node.focus({ preventScroll: true }); montrer(node); } else window.scrollTo(0, 0);
  }
  const reponseCarte = card => [...(card.etapes || []), ...(card.reponse || [])].map(([t, b]) => t + ' : ' + (Array.isArray(b) ? b.join(' ; ') : b)).concat(card.schema ? card.schema.boites.map(boxFull) : []).join('\n').replace(/\*/g, '').slice(0, 8000);
  const avisVisible = c => c.item.t === 'q' ? (c.item.sc ? ui.revealed : c.item.c !== undefined) : c.card.schema ? schemaDone(c) : ui.guide ? ui.step >= guidage(c.card).steps.length : ui.revealed;
  const zoneAvis = c => !avisVisible(c) ? '' : c.item.t === 'c' ? Avis.zoneCarte() : Avis.zoneQcm(c.b.page, c.e.q.id + '~' + c.e.step.id, c.item.sc);
  function brancherAvis(c) {
    const node = app.querySelector('.carte'); if (!node || !node.querySelector('[data-avis]')) return;
    if (c.item.t === 'c') return Avis.brancherCarte(node, () => ({ repo, paquet: c.item.d, carte: c.card.id, revision: c.rev, source: c.card.source || '', question: c.card.question, reponse: reponseCarte(c.card) }));
    const item = c.item, q = c.e.q, step = c.e.step;
    Avis.brancherQcm(node, () => ({ banque: item.b, q, step, sc: !!item.sc, revele: !!ui?.revealed || item.c !== undefined, reponse: item.txt || '', choisi: item.c,
      ordre: S.fixedOrder?.(step) || (item.o || step.choices.map(x => x.id)).filter(id => step.choices.some(x => x.id === id)) }));
  }
  // Amène un élément sous l'en-tête, sans dépasser : la question reste visible si tout tient à l'écran.
  function montrer(node) {
    const haut = document.querySelector('.serie-haut')?.getBoundingClientRect().height || 0, barreH = document.querySelector('.barre')?.getBoundingClientRect().height || 0;
    const r = node.getBoundingClientRect(), bas = innerHeight - barreH - 12;
    if (r.bottom <= bas && r.top >= haut) return;
    window.scrollBy({ top: r.height > bas - haut ? r.top - haut - 8 : Math.min(r.top - haut - 8, r.bottom - bas), behavior: 'instant' });
  }
  const vue = c => c.item.t === 'q' ? c.item.sc ? qcmSansChoix(c) : qcmView(c) : cardView(c);
  function bas(c) {
    if (c.item.t === 'q') {
      if (c.item.sc) return ui.revealed ? selfBar() : oneBar('reveal', 'Voir la réponse');
      if (c.item.c === undefined) return '';
      const juste = c.item.c === c.e.step.correctId, dernier = session.pos + 1 >= session.items.length;
      const suite = `<button type="button" class="btn primary" data-a="next">${dernier ? 'Voir le bilan' : 'Suivante'} →</button>`;
      return `<div class="barre"><div class="barre-boutons">${juste ? `<button type="button" class="btn secondary court" data-a="devine" aria-pressed="${!!c.item.g}">${c.item.g ? '✓ À revoir' : 'J’ai deviné'}</button>` : ''}${suite}</div></div>`;
    }
    if (c.card.schema) return schemaBar(c);
    if (ui.guide) {
      const n = guidage(c.card).steps.length;
      if (ui.step >= n) return selfBar(ui.marks.every(Boolean));
      if (!ui.open) return oneBar('step-open', 'Voir cette partie');
      return `<div class="barre"><div class="barre-boutons" role="group" aria-label="Cette partie"><button type="button" class="btn non" data-a="step-ko"><span aria-hidden="true">✗</span> Pas complet</button><button type="button" class="btn oui" data-a="step-ok"><span aria-hidden="true">✓</span> Je l’avais</button></div></div>`;
    }
    return ui.revealed ? selfBar() : oneBar('reveal', 'Voir la réponse');
  }
  // Répondre de tête par défaut ; écrire reste à un toucher.
  const saisie = c => ui.ecrire ? `<label class="visually-hidden" for="carte-reponse">Ma réponse</label><textarea class="feedback-textarea" id="carte-reponse" rows="4" maxlength="4000" placeholder="Ma réponse">${esc(c.item.txt || '')}</textarea>` : `<p class="consigne">Réponds de tête, puis vérifie.</p><button type="button" class="btn ghost ecrire" data-a="ecrire">Écrire ma réponse</button>`;
  const dejaFait = () => session.res[session.pos] === undefined || session.res[session.pos] === null ? '' : `<p class="help-text">Déjà répondu : ${session.res[session.pos] ? '« Je savais »' : '« À revoir »'}. Un nouveau choix s’ajoute et compte à sa place.</p>`;
  const maReponse = c => c.item.txt ? `<p class="ma-reponse"><strong>Ta réponse</strong> ${esc(c.item.txt)}</p>` : '';
  // Comme la page des cartes : une réponse guidée dit dès le début que sa réponse est proposée.
  const origineDe = card => [card.origine, card.type === 'guidee' && !/propos/i.test(card.origine || '') ? 'Réponse proposée pour l’entraînement : ce n’est pas un barème.' : ''].filter(Boolean).join(' ');
  function cardView(c) {
    const { card, deck } = c;
    const head = `${etiquette(c, deck.types[card.type].nom)}${card.situation ? `<div class="exercise-context carte-situation">${md(card.situation)}</div>` : ''}<h2 class="carte-question${card.schema ? ' de-schema' : ''}" tabindex="-1">${md(card.question)}</h2>${card.copie ? `<p class="help-text carte-origine"><strong>La copie</strong> (inventée, avec une erreur ou un manque) :</p><blockquote class="carte-copie">${md(card.copie)}</blockquote>` : ''}`;
    if (card.schema) return head + schemaView(c);
    const texte = origineDe(card), origine = texte ? `<p class="help-text carte-source">${esc(texte)}</p>` : '';
    if (ui.guide) return head + origine + guideView(c);
    return head + (ui.revealed
      ? `${maReponse(c)}<section class="carte-reponse" tabindex="-1" aria-label="Réponse">${[...(card.etapes || []), ...(card.reponse || [])].map(x => block(x)).join('')}${checklist(card)}${retain(card)}${source(card)}${origine}${dejaFait()}</section>`
      : saisie(c) + (parParties(card) && !steps(card) ? '<button type="button" class="btn ghost ecrire" data-a="parties">Répondre partie par partie</button>' : '') + origine);
  }
  function guideView(c) {
    const g = guidage(c.card), n = g.steps.length;
    const done = g.steps.slice(0, ui.step).map((s, i) => block(s, ui.marks[i])).join('');
    if (ui.step >= n) { const bien = ui.marks.filter(Boolean).length; return `<section class="carte-reponse" tabindex="-1" aria-label="Réponse">${done}${g.extras.map(x => block(x)).join('')}${checklist(c.card)}${retain(c.card)}${source(c.card)}<p role="status"><strong>${pl(bien, 'partie')} sur ${n}.</strong></p></section>`; }
    const step = g.steps[ui.step];
    return `${done ? `<section class="carte-reponse">${done}</section>` : ''}<section class="guide-step" tabindex="-1"><p class="guide-count">Partie ${ui.step + 1} sur ${n}</p>${ui.open ? `<div class="carte-reponse">${block(step)}</div>` : `<label class="guide-prompt" for="carte-etape">${esc(step[0])}</label><textarea class="feedback-textarea" id="carte-etape" rows="2" maxlength="2000" placeholder="De tête ou ici">${esc(c.item.steps?.[ui.step] || '')}</textarea>`}</section>`;
  }

  // ---------- QCM dans la série ----------
  const contexte = (q, step) => step.requiresContext && q.context ? `<div class="exercise-context carte-situation exercise-text">${md(q.context)}</div>` : '';
  // « appui » (quand la question le porte) : l'auteur·e et le concept, montrés seulement après la réponse.
  const savoir = c => {
    const a = c.b.attentes.get(c.e.step.attenteId), s = a?.savoir?.trim() ? a.savoir : '', appui = c.e.step.appui?.trim() || '';
    if (!s && !appui) return '';
    return `<aside class="retain-box">${appui ? `<p class="retain-kicker">Auteur·e et concept</p><p class="retain-text retain-appui">${md(appui)}</p>` : ''}${s ? `<p class="retain-kicker">À retenir</p><p class="retain-label">${esc(a.label)}</p><p class="retain-text">${md(s)}</p>` : ''}</aside>`;
  };
  const cours = c => [c.e.step.ancienExamen ? 'Ancien examen' : 'QCM', c.b.groups.get(c.e.q.courseGroupKey)].filter(Boolean).join(' · ');
  function qcmView(c) {
    const { e, item } = c, { q, step } = e, chosen = item.c, answered = chosen !== undefined;
    const correct = step.choices.find(x => x.id === step.correctId), picked = step.choices.find(x => x.id === chosen), juste = answered && chosen === step.correctId;
    const order = S.fixedOrder?.(step) || (item.o || step.choices.map(x => x.id)).filter(id => step.choices.some(x => x.id === id));
    const utile = id => id === step.correctId || id === chosen;
    const bouton = ([id, i]) => { const x = step.choices.find(y => y.id === id), letter = String.fromCharCode(65 + i); const good = answered && id === step.correctId, bad = answered && id === chosen && !good; return `<button type="button" class="qcm-choice${good ? ' qcm-correct' : bad ? ' qcm-incorrect' : answered ? ' eteint' : ''}" data-choice="${esc(id)}" ${answered ? 'disabled' : ''} aria-label="${good ? 'Bonne réponse : ' : bad ? 'Ton choix, faux : ' : ''}${letter}. ${esc(x.text.replace(/\*\*/g, ''))}"><span class="choice-letter" aria-hidden="true">${good ? '✓' : bad ? '✗' : letter}</span><span class="choice-body"><span class="choice-text">${md(x.text)}</span></span></button>`; };
    const autres = answered ? order.map((id, i) => [id, i]).filter(([id]) => !utile(id)) : [];
    return `${etiquette(c, cours(c))}${contexte(q, step)}<h2 class="carte-question" tabindex="-1">${md(step.prompt)}</h2>
      <div class="qcm-choices">${order.map((id, i) => [id, i]).filter(([id]) => !answered || utile(id)).map(bouton).join('')}</div>
      ${answered ? `<div class="verdict ${juste ? 'bon' : 'faux'}" role="status" tabindex="-1"><p class="verdict-titre">${juste ? '✓ Juste' : '✗ Pas encore'}</p>${!juste && picked ? `<p><strong>Ton choix.</strong> ${md(picked.explanation)}</p><p><strong>La bonne réponse.</strong> ${md(correct.explanation)}</p>` : `<p>${md(correct.explanation)}</p>`}</div>${savoir(c)}${autres.length ? `<details class="pli"><summary>Les autres choix (${autres.length})</summary><div class="pli-corps qcm-choices">${autres.map(bouton).join('')}</div></details>` : ''}` : ''}`;
  }
  // Réussi une fois avec les choix : la question revient sans eux, comme à une épreuve rédigée.
  function qcmSansChoix(c) {
    const { q, step } = c.e, correct = step.choices.find(x => x.id === step.correctId);
    return `${etiquette(c, 'Sans les choix · ' + (c.b.groups.get(q.courseGroupKey) || ''))}${contexte(q, step)}<h2 class="carte-question" tabindex="-1">${md(step.prompt)}</h2>
      ${ui.revealed ? `${maReponse(c)}<section class="carte-reponse" tabindex="-1" aria-label="Réponse"><h3>Réponse attendue</h3><p><strong>${md(correct.text)}</strong></p><p>${md(correct.explanation)}</p>${savoir(c)}${dejaFait()}</section>` : saisie(c)}`;
  }

  // ---------- Écran 4 : le bilan ----------
  function fin() {
    const m = matiere(session.m), rep = session.res.filter(x => x === true || x === false), ok = rep.filter(Boolean).length;
    const rates = session.items.map((item, i) => ({ item, ok: session.res[i] })).filter(x => x.ok === false).map(({ item }) => {
      if (item.t === 'c') { const d = paquets.get(item.d), c = d?.cards.get(item.i); return c ? `<li>${esc(c.notion)} <span class="help-text">${esc(c.bloc || d.titre)}</span></li>` : ''; }
      const b = banques.get(item.b), e = b?.byId.get(item.e + '|' + item.s), a = b?.attentes.get(e?.step.attenteId);
      return e ? `<li>${a?.label ? esc(a.label) : md(e.step.prompt)} <span class="help-text">QCM · ${esc(b.groups.get(e.q.courseGroupKey) || '')}</span></li>` : '';
    });
    const p = blocDe(session), j = jour(m), n = bilan(duBloc(m, p)), suite = conseil();
    const meme = p && suite.m === m, mode = meme ? 'partie:' + p.id : 'serie', nom = meme ? nomBloc(p) : nomCourt(suite.m);
    app.innerHTML = `<div class="page v3"><header class="haut-nav"><a class="btn ghost focus-back" href="#"><span aria-hidden="true">‹</span> Aujourd’hui</a></header>
      <section class="score" tabindex="-1"><h1>${ok} sur ${rep.length}</h1>${fil()}<p>${ok === rep.length ? 'Tout était su. Ces questions reviendront une fois, un autre jour, pour confirmer.' : `${pl(rep.length - ok, 'question')} à revoir : ${rep.length - ok > 1 ? 'elles reviennent' : 'elle revient'} dès la prochaine série.`}</p></section>
      ${rates.length ? `<h2 class="section">À relire dans ton bloc</h2><ul class="liste texte">${rates.join('')}</ul><button class="btn secondary large" data-a="redo">Refaire ${rates.length > 1 ? 'ces ' + rates.length + ' questions' : 'cette question'}</button>` : ''}
      <h2 class="section">${esc(p ? nomCourt(m) + ' · ' + p.titre : m.titre)}</h2><section class="etat">${jauge(n)}<p>${texteBilan(n)}.</p><p>${j.fait >= j.but ? `<span class="fait">✓ Programme du jour terminé</span> (${pl(j.fait, 'question')}).` : `Aujourd’hui : ${j.fait} questions sur ${j.but}.`}</p></section></div>
      ${barre(suite.fini ? 'Programme du jour terminé. Tu peux t’arrêter là.' : suite.m === m ? 'La suite : encore ' + esc(nom) : 'La suite : ' + esc(suite.m.titre), suite.fini ? `<button class="btn secondary court" data-start="${suite.m.id}|${mode}|${SERIE}">Encore ${SERIE}</button><a class="btn primary" href="#">C’est bon pour aujourd’hui</a>` : `<button class="btn secondary court" data-start="${suite.m.id}|${mode}|${COURTE}">Juste ${COURTE}</button><button class="btn primary" data-start="${suite.m.id}|${mode}|${SERIE}"><span aria-hidden="true">▶</span> ${esc(nom)} · ${SERIE}</button>`)}`;
    window.scrollTo(0, 0);
    document.querySelector('.score').focus({ preventScroll: true });
  }
  function answer(ok) {
    const c = current(); if (!c) return;
    record(c.key, c.rev, ok, c.item.sc ? { m: 'sc' } : undefined);
    session.res[session.pos] = ok; session.pos++; ui = null; saveSession();
    serie();
  }
  // ---------- Schémas (SVG redessiné à partir des données) ----------
  const FONT = 'system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif';
  const canvas = document.createElement('canvas').getContext('2d');
  const width = (text, size, bold) => { canvas.font = `${bold ? 700 : 400} ${size}px ${FONT}`; return canvas.measureText(text).width; };
  function boxLabel(box) {
    const titles = box.l.filter(l => l[0] === '#').map(l => l.slice(1));
    return (titles.length ? titles : box.l).join(' ').replace(/\s+/g, ' ').trim();
  }
  const givenBoxes = boites => new Set(boites.map((b, i) => b.donne ? i : -1).filter(i => i >= 0));
  const boxFull = box => box.l.map(l => l.replace(/^#/, '')).join(' ').replace(/\s+/g, ' ').trim();
  function wrap(text, max, size) {
    const lines = []; let line = '';
    for (const word of text.split(/\s+/)) {
      const next = line ? line + ' ' + word : word;
      if (line && width(next, size, true) > max) { lines.push(line); line = word; } else line = next;
    }
    if (line) lines.push(line);
    return lines.map(t => ({ t, bold: true }));
  }
  // Texte d'une case, agrandi quand la case le permet, réduit seulement s'il déborde.
  function boxText(box, lines) {
    const size = l => l.bold ? 14.5 : 13.5;
    const total = lines.reduce((h, l) => h + size(l) * 1.18, 0);
    const widest = Math.max(1, ...lines.map(l => width(l.t, size(l), l.bold)));
    const k = Math.max(0.6, Math.min(1.2, (box.w - 9) / widest, (box.h - 6) / total));
    const cx = box.x + box.w / 2;
    let y = box.y + box.h / 2 - total * k / 2;
    return lines.map(l => { y += size(l) * 1.18 * k; return `<text x="${cx}" y="${(y - size(l) * 0.28 * k).toFixed(1)}" font-size="${(size(l) * k).toFixed(1)}" font-weight="${l.bold ? 700 : 400}" text-anchor="middle">${esc(l.t)}</text>`; }).join('');
  }
  function svg(schema) {
    let out = `<svg viewBox="0 0 360 ${+schema.h}" role="group" aria-label="${esc(schema.nom)}" style="font-family:${FONT.replace(/"/g, '&quot;')}"><defs><marker id="fl" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="#3a4454"/></marker></defs>`;
    for (const f of schema.fleches || []) {
      out += `<path d="${esc(f.d)}" fill="none" stroke="#3a4454" stroke-width="1.6"${f.sans ? '' : ' marker-end="url(#fl)"'}/>`;
      (f.t || []).forEach((t, i) => { out += `<text x="${+f.x}" y="${+f.y + i * 14}" font-size="13" font-style="italic" text-anchor="${esc(f.a || 'middle')}">${esc(t)}</text>`; });
    }
    for (const t of schema.textes || []) out += `<text x="${+t.x}" y="${+t.y}" font-size="${+(t.s || 13)}" font-weight="${t.b ? 700 : 400}" text-anchor="${esc(t.a || 'middle')}">${esc(t.t)}</text>`;
    schema.boites.forEach((box, i) => {
      const shown = ui.shown.has(i), placed = ui.placed[i], ok = ui.ok?.[i], active = ui.mode === 'place' && ui.active === i && !shown;
      const stroke = ok === true ? '#15803d' : ok === false ? '#c62828' : active || placed !== undefined && !shown ? '#1f55d6' : '#3a4454';
      const fill = shown ? box.c : active ? '#e6edfc' : '#ffffff';
      let inner;
      if (shown) inner = boxText(box, box.l.map(l => l[0] === '#' ? { t: l.slice(1), bold: true } : { t: l, bold: false }));
      else if (placed !== undefined) inner = boxText(box, wrap(placed, box.w - 12, 14.5));
      else inner = `<text x="${box.x + box.w / 2}" y="${box.y + box.h / 2 + 8}" font-size="22" font-weight="700" text-anchor="middle">${i + 1}</text>`;
      const label = 'Case ' + (i + 1) + (shown ? ' : ' + boxFull(box) : placed !== undefined ? ' : tu as placé ' + placed : ', vide') + (active ? ', choisie' : '') + (ok === true ? ', juste' : ok === false ? ', fausse' : '');
      out += box.donne ? `<g class="boite fixe" aria-label="${esc('Case donnée : ' + boxFull(box))}">` : `<g class="boite" data-box="${i}" tabindex="0" role="button" aria-label="${esc(label)}">`;
      out += `<rect x="${+box.x}" y="${+box.y}" width="${+box.w}" height="${+box.h}" rx="${+(box.r || 9)}" fill="${esc(fill)}" stroke="${stroke}" stroke-width="${active ? 3 : ok === undefined ? 1.4 : 3}"${shown || active || placed !== undefined ? '' : ' stroke-dasharray="5 4"'}/>${inner}`;
      if (ok !== undefined) out += `<circle cx="${box.x + box.w - 4}" cy="${box.y + 4}" r="9" fill="${stroke}"/><text x="${box.x + box.w - 4}" y="${box.y + 8.5}" font-size="13" font-weight="700" text-anchor="middle" style="fill:#fff">${ok ? '✓' : '✗'}</text>`;
      out += '</g>';
    });
    return out + '</svg>';
  }
  const schemaDone = c => ui.shown.size >= c.card.schema.boites.length;
  const aPlacer = c => c.card.schema.boites.length - givenBoxes(c.card.schema.boites).size;
  // Case vide suivante, en partant de celle qu'on vient de remplir.
  function suivante(c, depuis, u = ui) {
    const n = c.card.schema.boites.length;
    for (let k = 1; k <= n; k++) { const i = (depuis + k + n) % n; if (!c.card.schema.boites[i].donne && u.placed[i] === undefined) return i; }
    return null;
  }
  function schemaStatus(c) {
    const n = aPlacer(c), given = givenBoxes(c.card.schema.boites).size;
    if (ui.ok) {
      const good = Object.values(ui.ok).filter(Boolean).length;
      const wrong = Object.entries(ui.placed).filter(([i]) => !ui.ok[i]).map(([i, label]) => `«\u00a0${esc(label)}\u00a0» en case ${+i + 1}`);
      return `${good} sur ${n} bien placé${good > 1 ? 's' : ''}.${wrong.length && wrong.length < 3 ? ' Tu avais mis ' + wrong.join(' ; ') + '.' : ''}`;
    }
    if (schemaDone(c)) return 'Schéma complet.';
    if (ui.mode === 'place') return ui.active === null ? 'Tout est placé. Touche une case pour la changer.' : `Case ${ui.active + 1} : touche le bon mot.`;
    return `Dis-le de tête, puis touche la case. ${ui.shown.size - given} sur ${n}`;
  }
  function schemaView(c) {
    const fini = schemaDone(c);
    return `<div class="schema-ligne"><p class="schema-status" id="schema-status" role="status">${schemaStatus(c)}</p>${fini || Object.keys(ui.placed).length ? '' : `<button type="button" class="btn ghost" data-mode="${ui.mode === 'place' ? 'reveal' : 'place'}">${ui.mode === 'place' ? 'Sans les mots' : 'Avec les mots'}</button>`}</div>
      <div class="schema-paper${ui.zoom ? ' zoom' : ''}" id="schema-paper"></div>
      <div class="schema-tools"><button type="button" class="btn ghost" data-a="zoom" aria-pressed="${ui.zoom}">${ui.zoom ? 'Vue entière' : 'Agrandir'}</button>${ui.shown.size > givenBoxes(c.card.schema.boites).size || Object.keys(ui.placed).length ? '<button type="button" class="btn ghost" data-a="hide-all">Recommencer</button>' : ''}</div>
      ${fini ? `<section class="carte-reponse" tabindex="-1" aria-label="Correction">${retain(c.card)}${ui.ok && Object.values(ui.ok).filter(x => !x).length > 2 && Object.keys(ui.placed).length ? `<details class="pli"><summary>Mes réponses</summary><div class="pli-corps"><ul>${Object.entries(ui.placed).map(([i, l]) => `<li>Case ${+i + 1} : ${esc(l)} ${ui.ok[i] ? '✓' : '✗'}</li>`).join('')}</ul></div></details>` : ''}<details class="pli"><summary>Le schéma en texte</summary><div class="pli-corps"><ol>${c.card.schema.boites.map(b => `<li>${esc(boxFull(b))}</li>`).join('')}</ol></div></details>${source(c.card)}</section>` : ''}`;
  }
  // Les mots restent sous le pouce : la case choisie est en bleu, on touche seulement le mot.
  function schemaBar(c) {
    if (schemaDone(c)) return selfBar(ui.ok ? Object.values(ui.ok).every(Boolean) : undefined);
    if (ui.mode !== 'place') return `<div class="barre"><div class="barre-boutons"><button type="button" class="btn secondary court" data-a="show-all">Tout montrer</button><button type="button" class="btn primary" data-a="show-next">Case suivante</button></div></div>`;
    const left = [...ui.pool];
    for (const label of Object.values(ui.placed)) { const at = left.indexOf(label); if (at >= 0) left.splice(at, 1); }
    const long = left.some(l => l.length > 24);
    return `<div class="barre mots">${left.length ? `<div class="mots-banque${long ? ' longs' : ''}" role="group" aria-label="Mots à placer">${left.map(label => `<button type="button" class="btn" data-pick="${esc(label)}">${esc(label)}</button>`).join('')}</div>` : ''}<div class="barre-boutons">${left.length ? '<button type="button" class="btn ghost" data-a="check">Je ne sais plus : voir la réponse</button>' : '<button type="button" class="btn primary" data-a="check">Vérifier</button>'}</div></div>`;
  }
  function placeWord(box, label) {
    const c = current(); if (!c?.card?.schema || box === null || c.card.schema.boites[box].donne) return;
    // Un mot n'est qu'à un endroit à la fois : s'il en reste un exemplaire dans la réserve, on ne déplace rien.
    const count = list => list.filter(x => x === label).length;
    const others = Object.entries(ui.placed).filter(([i, x]) => x === label && +i !== box);
    if (count(others.map(([, x]) => x)) >= count(ui.pool)) delete ui.placed[others[0][0]];
    ui.placed[box] = label; ui.active = suivante(c, box); refreshSchema();
  }
  function drawSchema(c) { document.getElementById('schema-paper').innerHTML = svg(c.card.schema); montrerCase(); }
  // La case choisie reste visible entre l'en-tête et les mots.
  function montrerCase() {
    if (ui.mode !== 'place' || ui.active === null || ui.active === undefined) return;
    const box = document.querySelector(`#schema-paper [data-box="${ui.active}"]`); if (!box) return;
    if (ui.zoom) box.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'instant' });
    const haut = document.querySelector('.serie-haut').getBoundingClientRect().height + 8, bas = innerHeight - document.querySelector('.barre').getBoundingClientRect().height - 12, r = box.getBoundingClientRect();
    if (r.top < haut) window.scrollBy({ top: r.top - haut, behavior: 'instant' }); else if (r.bottom > bas) window.scrollBy({ top: r.bottom - bas, behavior: 'instant' });
  }
  // Redessine sans remonter en haut de page ; garde le défilement du schéma agrandi.
  function refreshSchema(focusBox) {
    const paper = document.getElementById('schema-paper'), left = paper?.scrollLeft || 0, top = paper?.scrollTop || 0, y = window.scrollY;
    const c = current();
    app.querySelector('.carte').innerHTML = cardView(c) + zoneAvis(c);
    brancherAvis(c);
    app.querySelector('.barre').outerHTML = schemaBar(c);
    document.getElementById('schema-paper').innerHTML = svg(c.card.schema);
    const next = document.getElementById('schema-paper'); next.scrollLeft = left; next.scrollTop = top; window.scrollTo(0, y);
    montrerCase();
    if (focusBox !== undefined) next.querySelector(`[data-box="${focusBox}"]`)?.focus({ preventScroll: true });
  }
  function touchBox(i) {
    const c = current(); if (!c?.card?.schema || ui.ok || c.card.schema.boites[i].donne) return;
    if (ui.mode === 'place' && !schemaDone(c)) { delete ui.placed[i]; ui.active = i; return refreshSchema(i); }
    if (ui.shown.has(i)) ui.shown.delete(i); else ui.shown.add(i);
    refreshSchema(i);
  }
  // Glisser reste possible : le mot suit le doigt jusqu'à la case visée.
  let dragged = 0;
  app.addEventListener('pointerdown', event => {
    const chip = event.target.closest?.('[data-pick]');
    if (!chip || !event.isPrimary || event.button > 0) return;
    const label = chip.dataset.pick, x = event.clientX, y = event.clientY;
    let ghost = null;
    chip.setPointerCapture(event.pointerId);
    const move = e => {
      if (!ghost && Math.hypot(e.clientX - x, e.clientY - y) < 10) return;
      if (!ghost) { ghost = document.createElement('div'); ghost.className = 'mot-glisse'; ghost.textContent = label; document.body.appendChild(ghost); }
      ghost.style.left = e.clientX + 'px'; ghost.style.top = e.clientY + 'px';
    };
    const end = e => {
      chip.removeEventListener('pointermove', move); chip.removeEventListener('pointerup', end); chip.removeEventListener('pointercancel', end);
      if (!ghost) return;
      ghost.remove(); dragged = Date.now();
      const box = e.type === 'pointerup' && document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-box]');
      if (box) placeWord(+box.dataset.box, label);
    };
    chip.addEventListener('pointermove', move); chip.addEventListener('pointerup', end); chip.addEventListener('pointercancel', end);
  });

  // ---------- Actions ----------
  function download(name, value) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  app.addEventListener('click', event => {
    const boxNode = event.target.closest?.('[data-box]');
    if (boxNode) return touchBox(+boxNode.dataset.box);
    const button = event.target.closest('button'); if (!button || button.disabled) return;
    const d = button.dataset;
    if (d.start) { const [id, mode, taille] = d.start.split('|'); return start(id, mode, +taille); }
    const c = location.hash === '#s' && session && session.pos < session.items.length ? current() : null;
    if (d.pick !== undefined) {
      if (Date.now() - dragged < 400) return;
      const cible = ui.active;
      placeWord(cible, d.pick);
      return void document.querySelector('[data-pick], .barre .btn')?.focus({ preventScroll: true });
    }
    if (d.mode) { const boites = c.card.schema.boites; Object.assign(ui, { mode: d.mode, ok: null, shown: givenBoxes(boites), placed: {} }); ui.active = suivante(c, -1); return refreshSchema(); }
    if (d.choice !== undefined && c?.item.t === 'q') {
      if (c.item.c !== undefined) return;
      c.item.c = d.choice;
      const ok = d.choice === c.e.step.correctId;
      record(c.key, c.rev, ok); session.res[session.pos] = ok; saveSession();
      serie({ focus: '.verdict' });
      return montrer(document.querySelector('.qcm-choices'));
    }
    switch (d.a) {
      case 'resume': return go('s');
      case 'quit': return go(origine);
      case 'prev': session.pos = Math.max(0, session.pos - 1); ui = null; saveSession(); return serie();
      case 'next': session.pos++; ui = null; saveSession(); return serie();
      case 'devine': {
        // Juste par chance : la dernière tentative devient « à revoir ». Un second toucher rétablit la réussite.
        c.item.g = !c.item.g; record(c.key, c.rev, !c.item.g, { g: 1 }); session.res[session.pos] = !c.item.g; saveSession();
        const y = window.scrollY; serie(); window.scrollTo(0, y);
        toast(c.item.g ? 'Notée à revoir : elle reviendra.' : 'De nouveau comptée comme sue.');
        return void document.querySelector('[data-a="devine"]')?.focus({ preventScroll: true });
      }
      case 'oui': return answer(true);
      case 'non': return answer(false);
      case 'ecrire': ui.ecrire = true; serie(); return document.getElementById('carte-reponse').focus();
      case 'reveal': ui.revealed = true; return serie({ focus: '.carte-reponse' });
      case 'parties': Object.assign(ui, { guide: true, step: 0, open: false, marks: [] }); return serie({ focus: '.guide-step' });
      case 'step-open': ui.open = true; return serie({ focus: '.guide-step' });
      case 'step-ok': case 'step-ko':
        ui.marks[ui.step] = d.a === 'step-ok'; ui.step++; ui.open = false;
        return serie({ focus: ui.step >= guidage(c.card).steps.length ? '.carte-reponse' : '.guide-step' });
      case 'show-next': {
        const i = c.card.schema.boites.findIndex((_, n) => !ui.shown.has(n));
        if (i < 0) return;
        ui.shown.add(i); refreshSchema();
        return void document.querySelector(`#schema-paper [data-box="${i}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
      case 'show-all': c.card.schema.boites.forEach((_, i) => ui.shown.add(i)); return refreshSchema();
      case 'hide-all': Object.assign(ui, { shown: givenBoxes(c.card.schema.boites), placed: {}, ok: null }); ui.active = suivante(c, -1); return refreshSchema();
      case 'check':
        ui.ok = Object.fromEntries(c.card.schema.boites.map((box, i) => [i, box.donne ? undefined : ui.placed[i] === boxLabel(box)]).filter(([, v]) => v !== undefined));
        c.card.schema.boites.forEach((_, i) => ui.shown.add(i));
        refreshSchema();
        return montrer(document.querySelector('.schema-ligne'));
      case 'zoom': ui.zoom = !ui.zoom; return refreshSchema();
      case 'redo': {
        const again = session.items.filter((_, i) => session.res[i] === false).map(item => { const copy = { ...item }; for (const k of ['c', 'g', 'txt', 'steps']) delete copy[k]; return { ...copy, n: 'À revoir' }; });
        session = { ...session, items: shuffled(again), pos: 0, res: [] }; ui = null; saveSession(); return serie();
      }
      case 'backup': {
        download('HEP-revisions-sauvegarde-' + M.jourDe(Date.now()) + '.json', Sauvegarde.exporter(window.CONFIG?.APP_VERSION));
        Sauvegarde.noter(); document.querySelector('[data-quand]').textContent = quand();
        return;
      }
      case 'import': return document.getElementById('backup-file').click();
      case 'remarques': return void copierRemarques();
      case 'drive': case 'sync': {
        button.disabled = true;
        const fait = d.a === 'drive' ? Sauvegarde.connecter() : Sauvegarde.synchroniser();
        return void fait.catch(error => toast(error.message)).finally(() => { button.disabled = false; if (location.hash !== '#s') route(); });
      }
      case 'essai':
        try { Sauvegarde.reprendreEssai(); relire(); toast('Ce que tu avais fait dans l’essai est repris.'); } catch (error) { toast(error.message); }
        return;
    }
  });
  app.addEventListener('keydown', event => {
    const box = event.target.closest?.('[data-box]');
    if (box && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); touchBox(+box.dataset.box); }
  });
  app.addEventListener('input', event => {
    if (!session) return;
    const item = session.items[session.pos]; if (!item) return;
    if (event.target.id === 'carte-reponse') { item.txt = event.target.value; saveSession(); }
    if (event.target.id === 'carte-etape') { item.steps = { ...item.steps, [ui.step]: event.target.value }; saveSession(); }
  });
  app.addEventListener('change', async event => {
    if (event.target.id !== 'backup-file') return;
    const file = event.target.files[0]; if (!file) return;
    try {
      if (file.size > 25 * 1024 * 1024) throw new Error('Ce fichier est trop volumineux.');
      const n = Sauvegarde.importer(JSON.parse(await file.text()));
      relire(); toast('Sauvegarde réunie avec tes données (' + pl(n, 'partie') + ').');
    } catch (error) { toast(error.message); }
  });

  // ---------- Navigation ----------
  function calculerMatieres() {
    const minuit = new Date(); minuit.setHours(0, 0, 0, 0);
    const ecart = iso => { const [y, m, d] = iso.split('-').map(Number); return Math.round((new Date(y, m - 1, d) - minuit) / 86400000); };
    matieres = MATIERES.map(m => {
      const iso = window.HEP_EXAMENS[m.id], plan = EPREUVES[m.id].plan, reste = iso ? ecart(iso) : null;
      return { ...m, exam: reste !== null && reste >= 0 ? { iso } : null, jours: reste !== null && reste >= 0 ? reste : null, joursPlan: plan ? Math.max(2, ecart(plan)) : null, passe: reste !== null && reste < 0 };
    }).sort((a, b) => (a.passe - b.passe) || (a.jours ?? 999) - (b.jours ?? 999));
  }
  function go(hash) { if (location.hash.slice(1) === hash) route(); else location.hash = hash; }
  async function route() {
    let hash = location.hash.slice(1).replace(/^m-/, '');
    ui = null; oublier(); calculerMatieres();
    if (hash === 's') {
      session = session || reprendreSession(lireSession());
      if (!session) return go('');
      try { await chargerSerie(session); } catch (error) { toast(error.message); return go(session.m); }
      return serie();
    }
    session = reprendreSession(lireSession());
    const vue = cibleDe(hash); origine = vue ? hash : '';
    if (vue) pageMatiere(vue.m, vue.p); else accueil();
  }
  window.addEventListener('hashchange', () => { if (index) route(); });
  // Au retour dans l'application (autre jour, autre onglet), les états se relisent.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && index && location.hash !== '#s') route(); });
  window.addEventListener('storage', event => {
    if (!index || !event.newValue || !(event.key === STATE_KEY || Object.values(M.QCM).includes(event.key))) return;
    if (event.key === STATE_KEY) { try { repo.ingest(JSON.parse(event.newValue)); } catch (_) { return toast('La sauvegarde d’un autre onglet est illisible.'); } }
    oublier(); if (location.hash !== '#s') route();
  });
  (async () => {
    try {
      index = await loadJSON('data/revision-index.json');
      if (index.format !== 'hep-revision-index/1') throw new Error('Index incompatible.');
      await route();
      setTimeout(() => Avis.relancer(Object.keys(BANQUES)), 1500);
    } catch (error) {
      app.innerHTML = `<section class="empty-state"><h1>Les révisions n’ont pas pu s’ouvrir.</h1><p>${esc(error.message)}</p><p>Tes réponses restent dans ce navigateur.</p><p><a href="index.html">Réessayer</a></p></section>`;
    }
  })();
}());
