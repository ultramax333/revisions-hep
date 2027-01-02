// Révisions HEP : aujourd'hui, un examen ou un bloc, une série, un bilan, et « Aide et sauvegarde ». Une seule page.
// Stockage : mêmes clé et format que la page des cartes (cartes.js). Champs ajoutés, ignorés par elle :
//  - réponse d'une série : `m: 'sc'` (QCM posé sans les choix), `g: 1` (« J'ai deviné ») ;
// La série en cours a sa propre clé : la page des cartes garde la sienne. Une série commencée avant est reprise.
// Le réglage « Avec les questions ouvertes » a sa clé à part ; il ne touche à aucune réponse enregistrée.
// Les progressions QCM / Sans les choix sont lues par memoire.js, jamais modifiées ici.
// Icônes : Octicons, Copyright (c) GitHub Inc., licence MIT (texte complet en tête de app.css).
(function () {
  'use strict';
  const S = window.HEPStore, M = window.HEPMemoire;
  const STATE_KEY = M.CARTES;
  const SESSION_KEY = 'hep-revisions-serie-session-v1', ANCIENNE_SESSION = 'hep-revisions-cartes-session-v1';
  const OUVERTES_KEY = 'hep-revisions-sans-ouvertes-v1';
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
  let index = null, matieres = [], session = null, ui = null, origine = '', feuille = null;
  // Une ligne par examen : ce qu'il demande, et la place des QCM dans une série (« Validation » des fiches MODULE.md).
  //  - DEV : 15 points de QCM (UF1) et 10 points de réponses ouvertes (UF2) → une série qui mélange les deux prend une
  //    moitié de QCM de l'UF1 ; dans l'autre moitié, comme dans une série de l'UF2 seule, un quart de QCM (`parts`, `qcm`) ;
  //  - SHS, CLA, FRA : réponses rédigées → un tiers ou un quart de QCM, repris « sans les choix » une fois réussis.
  // FRA : la date n'est dans aucune fiche. `plan` sert au rythme seulement et n'est jamais affiché comme une date d'examen.
  const EPREUVES = {
    shs: { court: 'SHS', forme: 'Réponses écrites sur le document. Une feuille A4 manuscrite autorisée.', qcm: 1 / 3, ecrit: true },
    dev: { court: 'DEV', forme: '15 QCM (UF1) et 3 questions ouvertes (UF2). Sans document.', qcm: 1 / 2, parts: { uf1: 1 / 2, uf2: 1 / 8 }, ecrit: false },
    cla: { court: 'CLA', forme: 'Analyse d’un cas en 2 h. La liste des apports et des lectures est fournie.', qcm: 1 / 4, ecrit: true },
    fra: { court: 'Français', forme: 'Écrit de 2 h : oral, lecture, écriture. Une feuille A4 manuscrite et un dictionnaire autorisés.', qcm: 1 / 3, ecrit: true },
  };
  const paquets = new Map(), banques = new Map(), quiz = new Map();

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
  const CLA_HORS_FEUILLE = { attentes: ['CL27', 'CL30', 'CL32', 'CL70', 'CL72'], cartes: ['e4', 't6', 'cb1', 'cb5'] };
  // Rangés sous Cas ET sous Auteurs : les schémas n2 et ca3 à ca7, les cartes cb3 et cb6, et les QCM où un apport de la feuille est dans la question ou dans la
  // bonne réponse. Par savoir quand tous ses QCM s'y prêtent, sinon un par un. Ils comptent une fois dans l'examen.
  const CLA_DEUX_BLOCS = {
    attentes: ['CL18', 'CL21', 'CL38', 'CL47', 'CL64', 'CL65', 'CL67', 'CL68'],
    qcm: ['CLA-S-F07#Q4', 'CLA-A-F04#Q1', 'CLA-A-F04#Q3', 'CLA-A-F07#Q1', 'CLA-S-F30#Q3', 'CLA-C-F193#Q1', 'CLA-C-F194#Q2', 'CLA-C-F196#Q1', 'CLA-C-F197#Q1', 'CLA-S-F10#Q2', 'CLA-C-F210#Q1', 'CLA-C-F211#Q1'],
    cartes: ['n2', 'ca3', 'ca4', 'ca5', 'ca6', 'ca7', 'cb3', 'cb6'],
  };
  // QCM « auteur ↔ idée » (F301 et suivantes, F401 et suivantes ; règle CLA 10) : ils ne se lancent que par leur partie
  // au choix du bloc Auteurs, un sens par série (le mélange des deux est un choix explicite), pour que le corrigé de l'un ne livre pas la clé de l'autre. Ils n'entrent
  // dans aucune autre série ni dans ses comptes ; leurs erreurs reviennent en premier dans leur partie.
  const SENS = { 'idee-auteur': ['De l’idée à l’auteur', /^CLA-C-F3\d\d$/], 'auteur-idee': ['De l’auteur à l’idée', /^CLA-C-F4\d\d$/] };
  const sensDe = x => x.t === 'q' ? Object.keys(SENS).find(k => SENS[k][1].test(x.e)) : undefined;
  // Les mises en scène ajoutées (F343 à F399, F443 à F499). Un choix de série est un sens, « tous » pour les deux, avec « -scenes » en plus pour elles seules.
  const SCENE = /^CLA-C-F(?:34[3-9]|3[5-9]\d|44[3-9]|4[5-9]\d)$/;
  function deSens(liste, choix) {
    const scenes = choix.endsWith('-scenes'), sens = scenes ? choix.slice(0, -7) : choix;
    return liste.filter(x => x.sens && (sens === 'tous' || x.sens === sens) && (!scenes || SCENE.test(x.e)));
  }
  // SHS : les mises en situation (familles F101 et suivantes). Le choix « Mises en situation seulement » d'un bloc les
  // prend toutes, quel que soit leur niveau ; les autres séries les traitent comme les autres QCM.
  const CAS = /^SHS-(?:HIS|GEO|ECR)-F1\d\d$/;
  const estCas = x => x.t === 'q' && CAS.test(x.e);
  function blocsCla(x) {
    if (sensDe(x)) return ['auteurs'];
    if (x.t === 'q' ? CLA_HORS_FEUILLE.attentes.includes(x.attente) : CLA_HORS_FEUILLE.cartes.includes(x.i)) return ['auteurs'];
    const deux = x.t === 'q' ? CLA_DEUX_BLOCS.attentes.includes(x.attente) || CLA_DEUX_BLOCS.qcm.includes(x.e + '#' + x.s)
      : x.type === 'auteur' || /^au\d+$/.test(x.i) || CLA_DEUX_BLOCS.cartes.includes(x.i);
    return deux ? ['cas', 'auteurs'] : ['cas'];
  }

  // ---------- Matières : une par examen, découpée comme les synthèses de bloc (« parties ») ----------
  // Les identifiants de paquets et de banques ne changent pas : ce sont les clés de la progression.
  const MATIERES = [
    { id: 'shs', titre: 'Sciences humaines et sociales', parties: [
      { id: 'histoire', titre: 'Histoire', paquet: 'shs-histoire', banque: 'shs-qcm-s1', bloc: 'histoire', quiz: 'shs-quiz-histoire' },
      { id: 'geographie', titre: 'Géographie', paquet: 'shs-geographie', banque: 'shs-qcm-s1', bloc: 'geographie', quiz: 'shs-quiz-geographie' },
      { id: 'ecr', titre: 'Éthique et cultures religieuses', court: 'ECR', paquet: 'shs-ecr', banque: 'shs-qcm-s1', bloc: 'ecr', quiz: 'shs-quiz-ecr' }],
      liens: [['qcm-shs.html', 'Tous les QCM, par cours']] },
    { id: 'dev', titre: 'Développement', parties: [
      // UF1 est examinée en QCM : ses séries en gardent trois quarts, son contenu compte pour un seul groupe dans l’alternance (`dose`).
      { id: 'uf1', titre: 'UF1 · QCM et schémas', court: 'UF1', liens: ['qcm-dev.html'], paquet: 'dev-uf1', banque: 'dev-qcm-uf1', qcm: 3 / 4, dose: 3 },
      { id: 'uf2', titre: 'UF2 · concepts', court: 'UF2', liens: ['qcm-dev-uf2.html'], paquet: 'dev-uf2', banque: 'dev-qcm-uf2', qcm: 1 / 4, ecrit: true }],
      liens: [['qcm-dev.html', 'Tous les QCM de l’UF1, par cours'], ['qcm-dev-uf2.html', 'Tous les QCM de l’UF2, par cours']] },
    { id: 'cla', titre: 'Organisation de la classe', blocsDe: blocsCla, parties: [
      { id: 'cas', titre: 'Analyser un cas', court: 'Cas', paquet: 'cla', banque: 'cla-qcm-s1' },
      { id: 'auteurs', titre: 'Auteurs et apports', court: 'Auteurs', consignes: 'cla', note: 'Les cartes qui font retrouver un auteur et les QCM sur les apports de la feuille sont aussi dans « Cas » : une réponse donnée ici compte dans les deux.' }],
      liens: [['qcm-cla.html', 'Tous les QCM, par cours']] },
    { id: 'fra', titre: 'Français', parties: [
      { id: 'oral', titre: 'Oral', liens: ['qcm-oral.html', 'oral.html'], paquet: 'fra-oral', banque: 'fra-qcm-oral' },
      { id: 'lecture', titre: 'Lecture', liens: ['qcm-lecture.html'], paquet: 'fra-lecture', banque: 'fra-lecture-pilote' },
      { id: 'ecriture', titre: 'Écriture', liens: ['qcm-ecriture.html'], paquet: 'fra-ecriture', banque: 'fra-qcm-ecriture' }],
      liens: [['qcm-oral.html', 'Tous les QCM de l’oral, par cours'], ['qcm-lecture.html', 'QCM de lecture (essai)', 'En cours de relecture : ils peuvent encore changer'], ['qcm-ecriture.html', 'Tous les QCM de l’écriture, par cours'], ['oral.html', 'Exercices rédigés de l’oral']] },
  ];
  // config.js, COLLECTIONS_VISIBLES : une collection retirée de la liste disparaît aussi des séries.
  const VISIBLE = { 'shs-qcm-s1': 'shs', 'dev-qcm-uf1': 'dev', 'cla-qcm-s1': 'cla', 'fra-qcm-oral': 'fra-oral', 'fra-lecture-pilote': 'lecture', 'dev-qcm-uf2': 'dev-uf2', 'fra-qcm-ecriture': 'ecriture' };
  const visibles = window.CONFIG?.COLLECTIONS_VISIBLES;
  if (Array.isArray(visibles)) {
    for (const m of MATIERES) {
      for (const p of m.parties) if (p.banque && !visibles.includes(VISIBLE[p.banque])) delete p.banque;
      m.liens = m.liens.filter(([href]) => { const x = /^qcm-([a-z0-9-]+)\.html$/.exec(href); return !x || visibles.includes(x[1] === 'oral' ? 'fra-oral' : x[1]); });
    }
  }
  const BANQUES = { 'shs-qcm-s1': ['data/qcm-shs.json', 'qcm-shs.html'], 'dev-qcm-uf1': ['data/qcm-dev.json', 'qcm-dev.html'], 'cla-qcm-s1': ['data/qcm-cla.json', 'qcm-cla.html'], 'fra-qcm-oral': ['data/qcm-oral.json', 'qcm-oral.html'], 'fra-lecture-pilote': ['data/qcm-lecture.json', 'qcm-lecture.html'], 'dev-qcm-uf2': ['data/qcm-dev-uf2.json', 'qcm-dev-uf2.html'], 'fra-qcm-ecriture': ['data/qcm-ecriture.json', 'qcm-ecriture.html'] };
  // v71 : le français avait trois entrées ; les adresses et la série en cours sont reprises.
  const ANCIENS = { 'fra-oral': ['fra', 'fra-qcm-oral'], 'fra-lecture': ['fra', 'fra-lecture-pilote'], 'fra-ecriture': ['fra', 'fra-qcm-ecriture'] };
  const ANCIENNE_BANQUE = { shs: 'shs-qcm-s1', dev: 'dev-qcm-uf1', cla: 'cla-qcm-s1' };
  const matiere = id => matieres.find(m => m.id === id);
  const nomCourt = m => EPREUVES[m.id].court;
  const nomBloc = p => p.court || p.titre;
  // Une série limitée à un bloc a un mode « partie:<bloc> » (suivi, au besoin, de « :revoir », « :type:… »).
  const blocDuMode = mode => /^partie:/.test(mode || '') ? mode.split(':')[1] : '';
  const blocDe = s => matiere(s.m)?.parties.find(p => p.id === blocDuMode(s.mode));
  const modeQuiz = mode => /:quiz:\d+$/.test(mode || '');
  const nomSerie = s => blocDe(s) ? (modeQuiz(s.mode) ? 'Quiz ' : '') + nomBloc(blocDe(s)) : nomCourt(matiere(s.m));
  const duBloc = (m, p) => questions(m).filter(x => !x.sens && (!p || x.blocs.includes(p.id)));

  // ---------- Avec ou sans les questions ouvertes ----------
  // « Ouvertes » : tout ce à quoi on répond avec ses mots. Les autres : les QCM, les schémas et les cases à écrire
  // (cartes « liste »), que la page corrige elle-même.
  // Un choix fait seulement de questions ouvertes les garde : l'interrupteur ne vide jamais un bloc.
  // Coupé au départ (décision de Maxim, 23.12.2026) : seul un « 0 » enregistré les ajoute.
  let sansOuvertes = (() => { try { return localStorage.getItem(OUVERTES_KEY) !== '0'; } catch (_) { return true; } })();
  const aToucher = x => x.t === 'q' || x.type === 'schema' || x.type === 'liste';
  const selonReglage = list => sansOuvertes && list.some(aToucher) ? list.filter(aToucher) : list;
  const visiblesDe = (m, p) => selonReglage(duBloc(m, p));
  function basculerOuvertes() {
    sansOuvertes = !sansOuvertes;
    try { localStorage.setItem(OUVERTES_KEY, sansOuvertes ? '1' : '0'); } catch (_) { toast('Ce réglage ne peut pas être gardé sur cet appareil.'); }
  }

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
  async function chargerQuiz(id) {
    if (!quiz.has(id)) {
      const d = await loadJSON('data/quiz/' + id + '.json');
      if (d.format !== 'hep-quiz/1' || !Array.isArray(d.questions)) throw new Error('Quiz incompatible : ' + id);
      quiz.set(id, { ...d, byId: new Map(d.questions.map(q => [q.id, q])) });
    }
    return quiz.get(id);
  }
  const chargerSerie = s => Promise.all([...new Set(s.items.map(x => x.t === 'c' ? 'c' + x.d : x.t === 'z' ? 'z' + x.d : 'q' + x.b))].map(k => ({ c: chargerPaquet, z: chargerQuiz, q: chargerBanque })[k[0]](k.slice(1))));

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
      out.push({ ...x, blocs, partie: blocs[0], sens: sensDe(x), ...e, avant });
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
  const compte = x => x.base || x.etat === 'revoir';
  function bilan(list) {
    const n = { acquis: 0, encours: 0, revoir: 0, nouveau: 0, total: 0 };
    for (const x of list) if (compte(x)) { n[x.etat]++; n.total++; }
    return n;
  }
  // But du jour : chaque question doit être réussie deux jours différents avant l'examen ; le travail restant est réparti sur les jours restants.
  function jour(m) {
    const list = visiblesDe(m), PASSAGES = { nouveau: 2, revoir: 2, encours: 1, acquis: 0 };
    const reste = list.reduce((s, x) => s + (x.base || x.avant === 'revoir' ? PASSAGES[x.avant] : 0), 0);
    const jours = Math.max(1, (m.jours ?? m.joursPlan ?? 21) - 1);
    const fait = list.filter(x => x.vuAujourdhui).length;
    return { but: m.passe ? 0 : Math.min(60, Math.ceil(reste / jours)), fait };
  }
  // Matière proposée, comme en v80 : là où il manque le plus de questions aujourd'hui, ce manque augmenté d'un quart par
  // jour sans séance (7 jours au plus), pour qu'une matière ne soit pas oubliée quand on ne fait qu'une série par jour.
  // En plus : la veille et le jour d'un examen (jusqu'à midi), cet examen passe d'abord ; le jour même, à partir de midi,
  // il n'est plus proposé.
  function conseil() {
    const midi = new Date().getHours() >= 12, aujourdhui = M.jourDe(Date.now());
    const actives = matieres.filter(m => !m.passe && !(m.jours === 0 && midi));
    const proche = actives.find(m => m.jours !== null && m.jours <= 1);
    if (proche) { const j = jour(proche); return { m: proche, fini: j.but > 0 && j.fait >= j.but }; }
    const rangs = actives.map(m => {
      const j = jour(m), dernier = questions(m).reduce((d, x) => x.dernier > d ? x.dernier : d, '');
      const sans = dernier ? Math.min(7, Math.max(0, M.ecart(M.jourDe(dernier), aujourdhui))) : 7;
      return { m, manque: Math.max(0, j.but - j.fait) * (1 + sans / 4) };
    });
    const mieux = rangs.reduce((a, b) => !a || b.manque > a.manque ? b : a, null);
    return mieux?.manque ? { m: mieux.m, fini: false } : { m: actives[0] || matieres.find(m => m.passe) || matieres[0], fini: true };
  }

  // ---------- Composition d'une série ----------
  const parDate = (a, b) => a.dernier.localeCompare(b.dernier);
  // Alterne les parties et les types, pour ne pas enchaîner cinq schémas ou une seule discipline.
  // Un bloc `dose` (examen en QCM) compte pour un seul groupe : n QCM, puis un schéma ; `etale` répartit ensuite sur la liste.
  function doser(list, n) {
    const q = list.filter(x => x.t === 'q'), autres = list.filter(x => x.t !== 'q'), out = [];
    while (q.length || autres.length) { out.push(...q.splice(0, n)); if (autres.length) out.push(autres.shift()); }
    return out;
  }
  function varie(list, parties = []) {
    const groupes = new Map(), dose = id => parties.find(p => p.id === id)?.dose;
    for (const x of list) { const k = dose(x.partie) ? x.partie : x.partie + '|' + (x.t === 'q' ? 'qcm' : x.type); if (!groupes.has(k)) groupes.set(k, []); groupes.get(k).push(x); }
    const out = [], files = shuffled([...groupes].map(([k, l]) => dose(k) ? doser(l, dose(k)) : l));
    while (files.some(f => f.length)) for (const f of files) if (f.length) out.push(f.shift());
    return etale(out);
  }
  // Un QCM d'abord, puis schémas et cartes répartis régulièrement sur toute la liste (demande de Maxim, 27.12.2026).
  // L'ordre des QCM entre eux, et des autres entre eux, ne change pas.
  function etale(list) {
    const q = list.filter(x => x.t === 'q'), autres = list.filter(x => x.t !== 'q');
    return [...q.map((x, i) => [i / q.length, x]), ...autres.map((x, i) => [(i + .5) / autres.length, x])].sort((a, b) => a[0] - b[0]).map(p => p[1]);
  }
  // « De l'auteur à l'idée » sans choix : une seule carte par auteur, portée par celle de ses deux questions qui presse le plus.
  function unParAuteur(list) {
    const rang = x => x.etat === 'revoir' ? 0 : x.etat === 'encours' && x.du ? 1 : x.etat === 'nouveau' ? 2 : x.etat === 'encours' ? 3 : 4, pris = new Map();
    for (const x of [...list].sort((a, b) => rang(a) - rang(b))) if (!pris.has(x.e)) pris.set(x.e, x);
    return [...pris.values()];
  }
  function composer(m, mode, taille) {
    const epreuve = EPREUVES[m.id], bloc = blocDuMode(mode), [genre = 'serie', valeur, libre] = mode.split(':').slice(bloc ? 2 : 0);
    let list = genre === 'sens' ? deSens(questions(m), valeur) : visiblesDe(m, bloc && { id: bloc });
    if (libre && genre === 'sens') list = [...list.filter(x => x.sens !== 'auteur-idee'), ...unParAuteur(list.filter(x => x.sens === 'auteur-idee'))];
    if (genre === 'type') list = list.filter(x => x.type === valeur);
    if (genre === 'anciens') list = list.filter(x => x.ancien);
    if (genre === 'cas') list = list.filter(estCas);
    const base = genre === 'anciens' ? list : list.filter(x => x.base);
    const revoir = list.filter(x => x.etat === 'revoir').sort(parDate), rappel = base.filter(x => x.etat === 'encours' && x.du).sort(parDate);
    if (genre === 'revoir') return etale(revoir.slice(0, taille));
    // « Tout faire » et les choix précis d'un examen ou d'un bloc : tout, d'un coup. L'ordre fait la reprise : erreurs et
    // rappels d'abord, puis ce qui n'a pas encore été vu, puis ce qui est déjà réussi.
    if (genre === 'tout' || genre === 'complet' || genre === 'sens' || genre === 'cas' || taille === Infinity) {
      const tout = genre === 'complet' || genre === 'anciens' || genre === 'sens' || genre === 'cas' ? list : list.filter(compte);
      const nouveaux = shuffled(tout.filter(x => x.etat === 'nouveau')).sort((a, b) => (a.t === 'q' ? a.poids : 1) - (b.t === 'q' ? b.poids : 1));
      return [...etale(revoir), ...etale(tout.filter(x => x.etat === 'encours' && x.du).sort(parDate)), ...varie(nouveaux.filter(x => x.base), m.parties), ...varie(nouveaux.filter(x => !x.base), m.parties),
        ...etale(tout.filter(x => x.etat === 'encours' && !x.du).sort(parDate)), ...etale(tout.filter(x => x.etat === 'acquis').sort(parDate))];
    }
    const neuf = [...shuffled(base.filter(x => x.etat === 'nouveau'))].sort((a, b) => (a.t === 'q' ? a.poids : 1) - (b.t === 'q' ? b.poids : 1));
    const neufs = { q: varie(neuf.filter(x => x.t === 'q')), c: varie(neuf.filter(x => x.t === 'c')) };
    const pris = [], prend = (source, n) => { while (n-- > 0 && source.length && pris.length < taille) pris.push(source.shift()); };
    const dus = [...revoir, ...rappel];
    // Deux tiers au plus de reprises tant qu'il reste du nouveau : les erreurs ne bloquent pas la découverte.
    prend(dus, neuf.length ? Math.ceil(taille * 2 / 3) : taille);
    // Place des nouveaux QCM : la part du bloc, sinon celle de l'examen ; un examen qui mélange des blocs a une part par bloc.
    const quota = (part, liste) => Math.max(0, Math.round(taille * part) - liste.filter(x => x.t === 'q').length);
    const p = m.parties.find(x => x.id === bloc);
    if (!bloc && epreuve.parts) {
      for (const y of m.parties) {
        const siens = neufs.q.filter(x => x.partie === y.id).slice(0, quota(epreuve.parts[y.id], pris.filter(x => x.partie === y.id)));
        neufs.q = neufs.q.filter(x => !siens.includes(x)); prend(siens, taille);
      }
    } else prend(neufs.q, quota(sansOuvertes ? Math.max(p?.qcm ?? epreuve.qcm, 2 / 3) : p?.qcm ?? epreuve.qcm, pris)); // sans les questions ouvertes : surtout des QCM, plus rapides que les schémas
    // Examen entier : les schémas d'un bloc `dose` ne prennent pas la place des cartes de l'autre bloc.
    if (!bloc) prend(neufs.c.filter(x => !m.parties.find(y => y.id === x.partie)?.dose), taille);
    prend(neufs.c.filter(x => !pris.includes(x)), taille); prend(neufs.q, taille); prend(dus, taille);
    if (pris.length < taille) prend([...base.filter(x => x.etat === 'encours' && !x.du && !x.vuAujourdhui).sort(parDate), ...base.filter(x => x.etat === 'acquis' && !x.vuAujourdhui).sort(parDate)], taille);
    // Rien d'autre à proposer dans un choix précis (par exemple les schémas) : on refait ce qui a été vu aujourd'hui.
    if (!pris.length) prend([...base].sort(parDate), taille);
    return varie(shuffled(pris), m.parties);
  }
  async function start(id, mode, taille = SERIE) {
    const m = matiere(id); if (!m) return;
    fermerFeuille();
    oublier();
    const list = composer(m, mode, taille);
    if (!list.length) { toast(mode.endsWith('revoir') ? 'Rien à revoir pour l’instant.' : 'Aucune question pour ce choix.'); return; }
    const ecrit = x => m.parties.find(p => p.id === x.partie)?.ecrit ?? EPREUVES[m.id].ecrit;
    const sansChoix = x => !sansOuvertes && ecrit(x) && x.sansChoix && (x.etat === 'encours' || x.etat === 'acquis' || x.confirmer);
    const items = list.map(x => x.t === 'c' ? { t: 'c', d: x.d, i: x.i, n: motif(x) } : { t: 'q', b: x.b, e: x.e, s: x.s, n: motif(x), ...(mode.endsWith(':libre') ? { sc: 1, lib: 1 } : sansChoix(x) ? { sc: 1 } : {}) });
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
  const ICONES = {
    juste: 'M13.78 4.22a.75.75 0 0 1 0 1.06l-7.25 7.25a.75.75 0 0 1-1.06 0L2.22 9.28a.751.751 0 0 1 .018-1.042.751.751 0 0 1 1.042-.018L6 10.94l6.72-6.72a.75.75 0 0 1 1.06 0Z',
    faux: 'M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.749.749 0 0 1 1.275.326.749.749 0 0 1-.215.734L9.06 8l3.22 3.22a.749.749 0 0 1-.326 1.275.749.749 0 0 1-.734-.215L8 9.06l-3.22 3.22a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z',
    droite: 'M6.22 3.22a.75.75 0 0 1 1.06 0l4.25 4.25a.75.75 0 0 1 0 1.06l-4.25 4.25a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042L9.94 8 6.22 4.28a.75.75 0 0 1 0-1.06Z',
    gauche: 'M9.78 12.78a.75.75 0 0 1-1.06 0L4.47 8.53a.75.75 0 0 1 0-1.06l4.25-4.25a.751.751 0 0 1 1.042.018.751.751 0 0 1 .018 1.042L6.06 8l3.72 3.72a.75.75 0 0 1 0 1.06Z',
    suite: 'M8.22 2.97a.75.75 0 0 1 1.06 0l4.25 4.25a.75.75 0 0 1 0 1.06l-4.25 4.25a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042l2.97-2.97H3.75a.75.75 0 0 1 0-1.5h7.44L8.22 4.03a.75.75 0 0 1 0-1.06Z',
    revoir: 'm.427 1.927 1.215 1.215a8.002 8.002 0 1 1-1.6 5.685.75.75 0 1 1 1.493-.154 6.5 6.5 0 1 0 1.18-4.458l1.358 1.358A.25.25 0 0 1 3.896 6H.25A.25.25 0 0 1 0 5.75V2.104a.25.25 0 0 1 .427-.177ZM7.75 4a.75.75 0 0 1 .75.75v2.992l2.028.812a.75.75 0 0 1-.557 1.392l-2.5-1A.751.751 0 0 1 7 8.25v-3.5A.75.75 0 0 1 7.75 4Z',
    bon: 'M8 16A8 8 0 1 1 8 0a8 8 0 0 1 0 16Zm3.78-9.72a.751.751 0 0 0-.018-1.042.751.751 0 0 0-1.042-.018L6.75 9.19 5.28 7.72a.751.751 0 0 0-1.042.018.751.751 0 0 0-.018 1.042l2 2a.75.75 0 0 0 1.06 0Z',
    pas: 'M2.343 13.657A8 8 0 1 1 13.658 2.343 8 8 0 0 1 2.343 13.657ZM6.03 4.97a.751.751 0 0 0-1.042.018.751.751 0 0 0-.018 1.042L6.94 8 4.97 9.97a.749.749 0 0 0 .326 1.275.749.749 0 0 0 .734-.215L8 9.06l1.97 1.97a.749.749 0 0 0 1.275-.326.749.749 0 0 0-.215-.734L9.06 8l1.97-1.97a.749.749 0 0 0-.326-1.275.749.749 0 0 0-.734.215L8 6.94Z',
  };
  const ic = n => `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${ICONES[n]}"/></svg>`;
  const bt = (texte, attrs, classes = '') => `<button type="button" class="bt${classes ? ' ' + classes : ''}" ${attrs}>${texte}</button>`;
  const duo = (...b) => `<div class="duo">${b.join('')}</div>`;
  const boite = (contenu, classes = '') => `<div class="boite${classes ? ' ' + classes : ''}">${contenu}</div>`;
  // Une ligne qui mène ailleurs : bouton (action) ou lien (page).
  function ligne({ t, s = '', fin = '', attrs = '', href = '', fleche = true }) {
    const corps = `<span>${t}${s ? `<small>${s}</small>` : ''}</span><span class="fin">${fin}${fleche ? ic('droite') : ''}</span>`;
    return href ? `<a class="ligne" href="${esc(href)}" ${attrs}>${corps}</a>` : `<button type="button" class="ligne" ${attrs}>${corps}</button>`;
  }
  const liste = l => `<ul>${l.filter(Boolean).map(x => `<li>${x}</li>`).join('')}</ul>`;
  const plis = new Set();
  const pli = (cle, titre, contenu, { classes = '', attrs = '', s = '' } = {}) => `<details class="pli${classes ? ' ' + classes : ''}" data-pli="${esc(cle)}"${plis.has(cle) ? ' open' : ''} ${attrs}><summary>${ic('droite')}<span>${titre}${s ? `<small>${s}</small>` : ''}</span></summary><div class="pli-corps">${contenu}</div></details>`;
  const texte = c => Array.isArray(c) ? `<ul class="puces">${c.map(x => `<li>${md(x)}</li>`).join('')}</ul>` : String(c ?? '').split(/\n+/).map(x => `<p>${md(x)}</p>`).join('');
  const partie = (titre, corps, { menu = false, marque } = {}) => `<section class="partie"><h3${menu ? ' class="menu"' : ''}>${titre}${marque === undefined ? '' : marque ? `<span class="marque oui">${ic('juste')}Je l’avais</span>` : `<span class="marque non">${ic('faux')}Pas complet</span>`}</h3>${corps}</section>`;
  const NOMS = { acquis: 'acquis', encours: 'en cours', revoir: 'à revoir', nouveau: 'nouveau' };
  const jauge = n => `<span class="jauge" aria-hidden="true">${Object.keys(NOMS).map(k => n[k] ? `<i class="${k}" style="flex-grow:${n[k]}"></i>` : '').join('') || '<i class="nouveau"></i>'}</span>`;
  const texteBilan = n => `${n.acquis} acquis, ${n.encours} en cours, ${n.revoir} à revoir, ${n.nouveau} ${n.nouveau > 1 ? 'nouveaux' : 'nouveau'}`;
  const jjmm = iso => iso.slice(8) + '.' + iso.slice(5, 7);
  const dateDe = m => m.exam ? 'Examen le ' + jjmm(m.exam.iso) + ' · ' + (m.jours === 0 ? 'aujourd’hui' : m.jours === 1 ? 'demain' : 'dans ' + m.jours + ' jours') : m.passe ? 'Examen passé' : '';
  const enCours = () => session && matiere(session.m) && session.pos < session.items.length ? session : null;
  const barre = (contenu, classes = '') => `<div class="barre${classes ? ' ' + classes : ''}">${contenu}</div>`;

  // L'interrupteur, une ligne. Un mot de plus seulement quand on se tromperait sans lui.
  function ligneOuvertes(m, p, enTrain) {
    const list = duBloc(m, p).filter(compte), tout = list.length, toucher = list.filter(aToucher).length;
    const rien = !toucher, que = toucher === tout, oui = rien || !que && !sansOuvertes;
    const mot = rien ? 'Ce bloc n’a que des questions ouvertes.' : que ? 'Ce bloc n’a pas de questions ouvertes.' : enTrain ? 'Pour la prochaine série' : !oui && toucher < SERIE ? `Il ne reste que ${pl(toucher, 'question')}.` : '';
    return `<button type="button" class="ouvertes" role="switch" aria-checked="${oui}" data-a="ouvertes"${rien || que ? ' disabled' : ''}><span>Avec les questions ouvertes${mot ? `<small>${mot}</small>` : ''}</span><span class="piste" aria-hidden="true"><i></i></span></button>`;
  }
  // Barre du bas : l'interrupteur et les deux boutons, à la même place à l'accueil, sur un examen et sur un bloc.
  // `propose` (accueil) : la matière du jour, et toute série en cours peut y être reprise.
  function barreSerie(m, p, propose) {
    const s = enCours(), ici = !!s && (propose || s.m === m.id && (!p || blocDe(s) === p));
    // Sur l'accueil, série en cours : « Nouvelle série » et « Reprendre » parlent de la même matière.
    if (propose && s) m = matiere(s.m);
    // Sur un examen ou un bloc : « Tout faire » (décision de Maxim, 23.12.2026). La série courte reste sur l'accueil.
    if (!propose) {
      const mode = p ? 'partie:' + p.id + ':tout' : 'tout', n = composer(m, mode, Infinity).length;
      const tout = bt(`Tout faire · ${n}`, `data-start="${m.id}|${mode}|0"${n ? '' : ' disabled'}`, ici ? 'court' : 'plein large');
      return barre(ligneOuvertes(m, p, ici) + (ici ? duo(tout, bt('Reprendre', 'data-a="resume"', 'plein')) : tout) + '<p class="petit doux legende">Tout faire : l’essentiel et les questions à revoir.</p>', 'sans-trait');
    }
    const mode = p ? 'partie:' + p.id : 'serie', nom = p ? nomBloc(p) : nomCourt(m), n = composer(m, mode, SERIE).length;
    const principal = ici ? bt(`Reprendre · ${esc(nomSerie(s).split(' · ')[0])}`, 'data-a="resume"', 'plein') : bt(`${esc(nom)} · ${n}`, `data-start="${m.id}|${mode}|${SERIE}"${n ? '' : ' disabled'}`, 'plein');
    const court = ici ? bt('Nouvelle série', `data-start="${m.id}|${mode}|${SERIE}"${n ? '' : ' disabled'}`, 'court')
      : bt(`Juste ${COURTE}`, `data-start="${m.id}|${mode}|${COURTE}"${n <= COURTE ? ' disabled' : ''}`, 'court');
    return barre(ligneOuvertes(m, p, ici) + duo(court, principal), '');
  }

  // ---------- Sauvegarde : une seule pour tout ----------
  function quand() {
    const d = Sauvegarde.derniere();
    if (!d) return 'Aucune copie : tes réponses ne sont que sur cet appareil.';
    const n = M.ecart(M.jourDe(+d), M.jourDe(Date.now()));
    return 'Dernière copie : ' + (n <= 0 ? 'aujourd’hui' : n === 1 ? 'hier' : 'il y a ' + n + ' jours') + '.';
  }
  // Un message de sauvegarde qui n'est ni une réussite ni une attente est un échec : il se voit dès l'accueil.
  const driveEnEchec = () => { const t = Sauvegarde.message(); return !!t && !/^(Synchronis|Sauvegarde sur)/.test(t); };
  const remarques = () => S.feedbackThreads(repo.state).filter(x => !x.deleted && x.comment.trim());
  async function copierRemarques() {
    const texteCopie = window.HEPFeedback.report('Remarques sur des cartes', remarques()), cible = document.querySelector('[data-remarques]');
    try { await navigator.clipboard.writeText(texteCopie); cible.textContent = 'Copié. Colle-le dans un message à Maxim.'; }
    catch (_) { cible.innerHTML = '<p class="petit doux">Copie impossible ici. Sélectionne le texte :</p><textarea rows="8" readonly aria-label="Remarques à copier"></textarea>'; cible.querySelector('textarea').value = texteCopie; }
  }
  // Parcours laissé sur une page de QCM (noté par qcm.js) : une ligne pour y revenir.
  function repriseQcm() {
    const d = readJSON('hep-revisions-last-v1', null);
    return d && typeof d.href === 'string' && /^qcm-[a-z0-9-]+\.html(#[^\s"<>]*)?$/.test(d.href) && typeof d.label === 'string' ? ligne({ t: 'Reprendre les QCM', s: esc(d.label), href: d.href, attrs: 'data-reprise' }) : '';
  }
  function pagePlus() {
    const drive = Sauvegarde.connecte(), etat = Sauvegarde.message(), n = remarques().length;
    app.innerHTML = `<header class="haut">${bt(ic('gauche') + 'Aujourd’hui', 'data-a="accueil"', 'nu')}<span></span><span></span></header>
      <div class="corps"><h1 class="titre" tabindex="-1">Aide et sauvegarde</h1>
      <section class="boite etat-copie"><div class="partie"><h2 data-quand>${esc(quand())}</h2>${drive ? bt('Synchroniser maintenant', 'data-a="sync"', 'plein large') : bt('Sauvegarder dans Google Drive', 'data-a="drive"', 'plein large')}<p class="petit ${driveEnEchec() ? 'alerte' : 'doux'}" data-drive role="status">${esc(etat)}</p></div>
        ${pli('fichier', 'Avec un fichier', `<p class="petit doux">Un fichier contient tout : séries, cartes, QCM, « Difficile », exercices rédigés et signalements. Le reprendre ajoute, sans rien effacer.</p>${duo(bt('Télécharger', 'data-a="backup"'), bt('Reprendre', 'data-a="import"'))}`)}
        ${Sauvegarde.essaiPresent() ? ligne({ t: 'Reprendre ce que j’ai fait dans la version d’essai', attrs: 'data-a="essai"', fleche: false }) : ''}</section>
      ${boite(liste([repriseQcm(), ligne({ t: 'Aide', href: 'aide.html' })]))}
      <button type="button" class="ouvertes" role="switch" aria-checked="${!!window.Theme?.clair}" data-a="theme"><span>Thème clair</span><span class="piste" aria-hidden="true"><i></i></span></button>
      ${boite(pli('remarques', 'Mes avis et remarques', `${window.HEPFeedback.fields(true)}${n ? bt(`Copier mes remarques sur les cartes · ${n}`, 'data-a="remarques"', 'large') + '<div data-remarques role="status"></div>' : '<p class="petit doux">Aucune remarque sur les cartes pour le moment.</p>'}`, n ? { s: pl(n, 'remarque') + ' sur les cartes' } : {}))}
      ${boite(pli('anciennes', 'Anciennes pages', ligne({ t: 'Cartes à réponse cachée', href: 'cartes.html' }) + ligne({ t: 'Anciens essais', href: 'archives.html' })))}
      <p class="version">Version ${esc(window.CONFIG?.APP_VERSION)}</p></div>`;
    window.HEPFeedback.bind();
    window.scrollTo(0, 0);
  }
  // Après une copie ou une reprise : la mémoire des séries est relue, puis l'écran (hors série).
  function relire() {
    try { const brut = localStorage.getItem(STATE_KEY); if (brut) repo.ingest(JSON.parse(brut)); } catch (_) { toast(repo.warning || 'Sauvegarde illisible.'); }
    oublier(); if (location.hash !== '#s' && !feuille) route();
  }
  Sauvegarde.ecouter(message => {
    const n = document.querySelector('[data-drive]');
    if (n) { n.textContent = message; n.className = 'petit ' + (driveEnEchec() ? 'alerte' : 'doux'); }
    const slot = document.querySelector('[data-etat-jour]');
    if (slot && index) slot.innerHTML = etatDuJour(conseil());
  }, relire);
  // Le champ « fichier » reste hors des écrans : il survit à un redessin pendant le choix du fichier.
  const fichier = Object.assign(document.createElement('input'), { type: 'file', id: 'backup-file', accept: '.json,application/json', hidden: true });
  document.body.appendChild(fichier);
  fichier.addEventListener('change', async () => {
    const file = fichier.files[0]; if (!file) return;
    try {
      if (file.size > 25 * 1024 * 1024) throw new Error('Ce fichier est trop volumineux.');
      const n = Sauvegarde.importer(JSON.parse(await file.text()));
      relire(); toast('Sauvegarde réunie avec tes données (' + pl(n, 'partie') + ').');
    } catch (error) { toast(error.message); }
    finally { fichier.value = ''; }
  });

  // ---------- Feuille du bas : un choix, des options ----------
  function fermerFeuille() { if (!feuille) return; const d = feuille; feuille = null; d.close(); d.remove(); }
  function ouvrirFeuille(titre, corps, bas = '') {
    fermerFeuille();
    const d = document.createElement('dialog');
    d.className = 'feuille'; d.setAttribute('aria-label', titre);
    d.innerHTML = `<div class="feuille-dedans"><header><h2 tabindex="-1">${titre}</h2>${bt(ic('faux') + 'Fermer', 'data-a="fermer"', 'nu')}</header><div class="feuille-corps">${corps}</div>${bas ? `<div class="feuille-bas">${bas}</div>` : ''}</div>`;
    // Un toucher sur le fond assombri ferme la feuille.
    d.addEventListener('click', event => { if (event.target === d) return fermerFeuille(); clic(event); });
    d.addEventListener('cancel', event => { event.preventDefault(); fermerFeuille(); });
    document.body.appendChild(d); d.showModal(); d.querySelector('h2').focus(); feuille = d;
    return d;
  }

  // ---------- Écran 1 : aujourd'hui ----------
  // À droite du titre, une seule chose, la plus utile : une sauvegarde en échec, l'aide à la première visite,
  // sinon où l'on en est. La veille et le jour d'un examen, le nombre décourage plus qu'il n'aide : il est caché.
  function etatDuJour(c) {
    if (driveEnEchec()) return bt('Sauvegarde en échec', 'data-a="plus"', 'nu echec');
    if (matieres.every(m => questions(m).every(x => !x.dernier))) return '<a class="bt nu" href="aide.html">Aide</a>';
    if (c.fini) return `<p class="fait">${ic('juste')}Programme du jour terminé</p>`;
    if (matieres.some(m => !m.passe && m.jours !== null && m.jours <= 1)) return '';
    const total = matieres.map(jour).reduce((a, j) => ({ but: a.but + j.but, fait: a.fait + Math.min(j.fait, j.but) }), { but: 0, fait: 0 });
    return `<p class="chiffres">${total.fait ? `${pl(total.fait, 'question')} sur ${total.but}` : `${total.but} questions prévues`}</p>`;
  }
  function accueil() {
    const c = conseil();
    const dans = m => m.exam ? (m.jours === 0 ? 'aujourd’hui' : m.jours === 1 ? 'demain' : 'dans ' + m.jours + ' j') : m.passe ? 'passé' : 'en janvier';
    const examens = matieres.map(m => {
      const blocs = m.parties.map(p => [p, duBloc(m, p)]).filter(([, l]) => l.length);
      const lignes = blocs.map(([p, l]) => { const n = bilan(selonReglage(l)); return `<li><a class="bloc" href="#${m.id}-${p.id}"><span class="nom">${esc(nomBloc(p))}</span>${jauge(n)}<span class="vh">${texteBilan(n)}</span></a></li>`; }).join('');
      return `<section class="examen${m.passe ? ' passe' : ''}"><a class="examen-nom" href="#${m.id}"><h2>${esc(nomCourt(m))}${ic('droite')}</h2><span${m.jours !== null && m.jours <= 1 ? ' class="pres"' : ''}>${esc(dans(m))}</span></a><ul>${lignes}</ul></section>`;
    }).join('');
    app.innerHTML = `<div class="corps accueil"><header class="tete"><h1 tabindex="-1">Aujourd’hui</h1><div data-etat-jour>${etatDuJour(c)}</div></header>
      ${boite(examens, 'examens')}
      ${boite(ligne({ t: 'Aide et sauvegarde', attrs: 'data-a="plus"' }), 'seule')}
      <p class="petit doux">Le site compte anonymement les visites et le nombre de réponses, avec un numéro tiré au hasard, sans nom ni contenu.</p></div>${barreSerie(c.m, undefined, true)}`;
    window.scrollTo(0, 0);
  }

  // ---------- Écran 2 : un examen, un bloc ----------
  const TYPES = { situation: 'Situations', auteur: 'Retrouver le nom', notion: 'Notions', liste: 'À écrire', definition: 'Définitions', paire: 'Notions voisines', exercice: 'Exercices', copie: 'Copies à corriger', guidee: 'Réponses complètes', geste: 'À la main', schema: 'Schémas', qcm: 'QCM' };
  const enumere = l => l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' et ' + l.at(-1);
  function etatComplet(n) {
    return `<div class="etat-complet">${jauge(n)}<dl>${Object.entries(NOMS).map(([k, nom]) => `<div><i class="${k}"></i><dt>${k === 'nouveau' && n[k] > 1 ? 'nouveaux' : nom}${k === 'acquis' ? '<small>réussi deux jours différents</small>' : ''}</dt><dd class="chiffres">${n[k]}</dd></div>`).join('')}</dl></div>`;
  }
  function pageMatiere(m, p) {
    const date = [p ? nomCourt(m) : '', dateDe(m)].filter(Boolean).join(' · ');
    const blocs = p ? '' : m.parties.filter(q => duBloc(m, q).length).map(nomBloc);
    const schemas = duBloc(m, p).filter(x => x.type === 'schema').length;
    app.innerHTML = `<header class="haut">${bt(ic('gauche') + 'Aujourd’hui', 'data-a="accueil"', 'nu')}<span></span><span></span></header>
      <div class="corps page"><h1 class="titre" tabindex="-1">${esc(p ? p.titre : m.titre)}</h1><p class="petit ${m.jours !== null && m.jours <= 1 || m.passe ? 'pres' : 'doux'}">${esc(date)}</p>
      ${p ? '' : `<p class="petit doux">${esc(enumere(blocs))}, mélangés.</p>`}
      ${boite(etatComplet(bilan(visiblesDe(m, p))), 'progres')}
      ${boite(liste([schemas ? ligne({ t: 'Schémas seulement', fin: `<span class="chiffres">${schemas}</span>`, attrs: `data-start="${m.id}|${p ? 'partie:' + p.id + ':' : ''}type:schema|0"` }) : '', ligne({ t: 'Choisir une partie', attrs: `data-a="choisir" data-cible="${m.id}${p ? '-' + p.id : ''}"` }),
        p?.quiz && index.quiz?.[p.quiz]?.length ? ligne({ t: 'Quiz du cours', fin: `<span class="chiffres">${index.quiz[p.quiz].length}</span>`, attrs: `data-a="quiz" data-cible="${m.id}-${p.id}"` }) : '']), 'choisir')}</div>${barreSerie(m, p)}`;
    window.scrollTo(0, 0);
  }
  // « cla » ou « cla-auteurs » : l'examen et, s'il y a lieu, le bloc.
  function cibleDe(nom) {
    const [id, ...reste] = nom.split('-'), m = matiere(id);
    const p = m && reste.length ? m.parties.find(x => x.id === reste.join('-')) : undefined;
    return m && (!reste.length || p) ? { m, p } : null;
  }
  // « Choisir une partie » : un bloc, ou une partie des questions.
  function choisir(cible) {
    const { m, p } = cibleDe(cible), list = visiblesDe(m, p);
    const mode = suite => (p ? 'partie:' + p.id + ':' : '') + suite;
    const revoir = list.filter(x => x.etat === 'revoir').length, anciens = list.filter(x => x.ancien).length;
    const serie = (t, cle, fin) => ligne({ t, fin: `<span class="chiffres${cle === 'revoir' ? ' revoir' : ''}">${fin}</span>`, attrs: `data-start="${m.id}|${mode(cle)}|0"`, fleche: false });
    const blocs = p ? [] : m.parties.map(q => [q, visiblesDe(m, q).filter(compte).length]).filter(([, n]) => n);
    const essentiel = list.filter(compte).length;
    const types = Object.keys(TYPES).map(t => [t, list.filter(x => x.type === t && compte(x)).length]).filter(([, n]) => n);
    const liens = !p ? m.liens : m.liens.filter(([href]) => p.liens ? p.liens.includes(href) : p.banque || p.consignes);
    const cas = p && m.id === 'shs' ? list.filter(estCas).length : 0;
    const haut = [cas ? serie('Mises en situation seulement', 'cas', cas) : '', list.length > essentiel ? serie('Tout, avec l’approfondissement', 'complet', list.length) : '', revoir ? serie('Mes erreurs', 'revoir', revoir) : '', anciens ? serie('Anciens examens', 'anciens', anciens) : '',
      ...liens.map(([href, titre, aide]) => ligne({ t: esc(titre), s: aide ? esc(aide) : '', href }))].filter(Boolean);
    // Chaque sens, entier ou ses seules mises en scène, puis les deux sens mélangés.
    const sens = m.id === 'cla' && p?.id === 'auteurs' ? [...Object.entries(SENS).flatMap(([k, [t]]) => [[k, t], [k + '-scenes', t + ' · mises en scène']]), ['tous', 'Les deux sens, mélangés'], ['tous-scenes', 'Les deux sens · mises en scène']]
      .map(([k, t]) => [k, t, deSens(questions(m), k).length]).filter(([, , n]) => n) : [];
    ouvrirFeuille('Choisir une partie', `${sens.length ? boite(`<h3 class="entete">Idée et auteur, avec des choix</h3>${liste(sens.map(([k, t, n]) => serie(t, 'sens:' + k, n)))}`)
      + boite(`<h3 class="entete">Idée et auteur, je trouve la réponse</h3>${liste(sens.map(([k, t]) => serie(t, 'sens:' + k + ':libre', composer(m, 'partie:auteurs:sens:' + k + ':libre', 0).length)))}`) : ''}${blocs.length ? boite(`<h3 class="entete">Un bloc</h3>${liste(blocs.map(([q, n]) => ligne({ t: esc(nomBloc(q)), fin: `<span class="chiffres">${n}</span>`, attrs: `data-start="${m.id}|partie:${q.id}:tout|0"`, fleche: false })))}`) : ''}${haut.length ? boite(liste(haut)) : ''}
      ${types.length ? boite(`<h3 class="entete">Un type de question</h3>${liste(types.map(([t, n]) => serie(TYPES[t], 'type:' + t, n)))}`) : ''}
      ${boite(pli('consignes-' + cible, 'Consignes et sources', '<p class="petit doux" role="status">Chargement…</p>', { attrs: `data-consignes="${cible}"` }))}`);
    feuille.querySelectorAll('details[data-consignes][open]').forEach(chargerConsignes);
  }
  async function chargerConsignes(d) {
    if (d.dataset.lu) return;
    d.dataset.lu = '1';
    const corps = d.querySelector('.pli-corps');
    try {
      const { m, p } = cibleDe(d.dataset.consignes);
      const decks = await Promise.all([...new Set((p ? [p] : m.parties).map(q => q.paquet || q.consignes).filter(Boolean))].map(chargerPaquet));
      const lignes = decks.map(k => ({ titre: k.titre, textes: [...(k.intro || []), ...(k.pied || [])] }));
      // La mention « corrigé proposé, pas officiel » est dite une fois pour tout le bloc.
      const dite = lignes.some(k => k.textes.some(x => /officiel/i.test(x)));
      const tete = p ? p.note || '' : EPREUVES[m.id].forme;
      corps.innerHTML = (tete ? `<p>${md(tete)}</p>` : '')
        + (lignes.map(k => `<h3>${esc(k.titre)}</h3>${k.textes.map(x => `<p>${md(x)}</p>`).join('')}`).join('') || '<p class="petit doux">Les consignes sont sur la page des QCM.</p>')
        + `<p class="petit doux">Questions d’entraînement, non officielles${dite ? '' : ' : un corrigé « proposé » n’est pas un corrigé officiel'}. En cas de doute, ton bloc de révision fait foi.</p>`;
    } catch (_) { d.dataset.lu = ''; corps.textContent = 'Indisponible hors ligne.'; }
  }
  document.addEventListener('toggle', event => {
    const d = event.target; if (!d.dataset?.pli) return;
    if (d.open) plis.add(d.dataset.pli); else plis.delete(d.dataset.pli);
    if (d.open && d.dataset.consignes) chargerConsignes(d);
  }, true);

  // ---------- Écran 3 : la série ----------
  function current() {
    const m = matiere(session.m), item = session.items[session.pos];
    if (!item) return null;
    if (item.t === 'z') {
      const qz = quiz.get(item.d), q = qz?.byId.get(item.i), rang = index.quiz?.[item.d]?.find(x => x[0] === item.i);
      return q && rang ? { m, item, qz, q, key: item.d + '/' + q.id, rev: rang[1] } : null;
    }
    if (item.t === 'c') {
      const deck = paquets.get(item.d), card = deck?.cards.get(item.i), ligneIndex = index.paquets[item.d]?.find(x => x[0] === item.i);
      return card && ligneIndex ? { m, item, deck, card, key: item.d + '/' + card.id, rev: ligneIndex[2] } : null;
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
  const bloc = ([title, body], marque) => partie(md(title), texte(body), { marque });
  const blocs = l => l.map(x => bloc(x)).join('');
  const relireCoche = card => Array.isArray(card.coche) ? `<section class="partie"><h3>Relis ta réponse</h3>${card.coche.map(x => `<label class="case"><input type="checkbox"><span>${md(x)}</span></label>`).join('')}<p class="petit doux">Un repère pour te relire, pas les critères de l’examen.</p></section>` : '';
  const retenir = card => card.retenir ? partie('À retenir', `<p><strong>${md(card.retenir)}</strong></p>`, { menu: true }) : '';
  const boiteSi = contenu => contenu ? boite(contenu) : '';
  // D'où vient la question : en petit, sous tout le reste, une fois la réponse ouverte.
  function source(c) {
    const lignes = [];
    if (c.item.t === 'z') lignes.push([partieDe(c), lieuDe(c)].join(' · '), 'Source : quiz Moodle du cours, repris tel quel.');
    else if (c.item.t === 'c') {
      const { card, deck } = c;
      const origine = [card.origine, card.type === 'guidee' && !/propos/i.test(card.origine || '') ? 'Réponse proposée pour l’entraînement : ce n’est pas un barème.' : ''].filter(Boolean).join(' ');
      lignes.push([partieDe(c), deck.types[card.type].nom].filter(Boolean).join(' · '), 'Source : ' + (card.source || 'non indiquée') + (card.bloc ? ' · bloc : ' + card.bloc : ''), origine);
    } else lignes.push([partieDe(c), c.item.sc ? 'Sans les choix' : c.e.step.ancienExamen ? 'Ancien examen' : 'QCM', c.b.groups.get(c.e.q.courseGroupKey)].filter(Boolean).join(' · '));
    return `<div class="petit doux provenance">${lignes.filter(Boolean).map(x => `<p>${esc(x)}</p>`).join('')}</div>`;
  }
  const finCarte = c => boiteSi(relireCoche(c.card) + retenir(c.card)) + source(c);
  const savais = conseille => `<div class="duo" role="group" aria-label="Est-ce que tu savais ?">${bt(ic('faux') + 'À revoir', 'data-a="non"', 'non' + (conseille === false ? ' conseil' : ''))}${bt(ic('juste') + 'Je savais', 'data-a="oui"', 'oui' + (conseille === true ? ' conseil' : ''))}</div>`;
  const uneAction = (action, label) => barre(bt(label, `data-a="${action}"`, 'plein large'));
  // Un trait par question : plein si su, contour si à revoir. Doublé du compteur pour les lecteurs d'écran.
  const fil = () => `<span class="fil${session.items.length > 40 ? ' long' : ''}" aria-hidden="true">${session.items.map((_, i) => `<i class="${session.res[i] === true ? 'ok' : session.res[i] === false ? 'ko' : ''}${i === session.pos ? ' ici' : ''}"></i>`).join('')}</span>`;
  const repondu = () => session.res[session.pos] !== undefined && session.res[session.pos] !== null;
  // La réponse est-elle ouverte à l'écran ? Alors « Préc. » laisse la place à la suite.
  const ouverte = c => c.item.t === 'z' ? !!c.item.v : c.item.t === 'q' ? (c.item.sc ? ui.revealed : c.item.c !== undefined) : c.card.liste ? !!ui.verifie : c.card.schema ? !!ui.ok || schemaDone(c) : ui.revealed || !!ui.guide && (ui.open || ui.step > 0);
  const entete = c => `<header class="haut">${bt(ic('faux') + 'Arrêter', 'data-a="quit"', 'nu')}<span class="ou chiffres">${session.pos + 1} sur ${session.items.length}</span>${session.pos > 0 && (ui.deja || !ouverte(c)) ? bt(ic('gauche') + 'Préc.', 'data-a="prev"', 'nu discret') : '<span></span>'}${fil()}</header>`;
  // Le bloc de la question : celui de la série, sinon celui où elle est rangée.
  const partieDe = c => {
    if (c.item.t === 'z') return blocDe(session)?.titre || '';
    const rangee = questions(c.m).find(x => x.cle === c.key)?.blocs || [];
    const p = c.m.parties.find(x => x.id === (rangee.includes(blocDuMode(session.mode)) ? blocDuMode(session.mode) : rangee[0]));
    return p ? p.titre : '';
  };
  // Au-dessus de la question, comme en v80 : pourquoi elle est là, son bloc, puis son cours ou son type (REGLES §4).
  const lieuDe = c => c.item.t === 'z' ? `Quiz du cours ${c.q.cours} · question ${c.q.num}` : c.item.t === 'c' ? c.deck.types[c.card.type].nom
    : [c.item.sc ? 'Sans les choix' : c.e.step.ancienExamen ? 'Ancien examen' : 'QCM', c.b.groups.get(c.e.q.courseGroupKey)].filter(Boolean).join(' · ');
  function meta(c) {
    const n = c.item.n, marque = n && n !== 'Nouveau' ? `<span class="${n === 'Rappel' ? 'rappel' : 'revoir'}">${n === 'Rappel' ? '' : ic('revoir')}${esc(n)}</span>` : '';
    return `<p class="meta">${marque}<span>${esc([partieDe(c).replace(/ · les QCM$/, ''), lieuDe(c)].filter(Boolean).join(' · '))}</span></p>`;
  }

  function newUI(c) {
    const fait = repondu();
    const u = { pos: session.pos, deja: fait || c.item.t === 'q' && c.item.c !== undefined, revealed: fait && c.item.t === 'c' || fait && !!c.item.sc, ecrire: !!c.item.txt };
    if (c.item.t !== 'c') return u;
    if (c.card.liste) u.verifie = fait;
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
    app.innerHTML = `${entete(c)}<article class="corps carte">${meta(c)}${vue(c)}</article>${bas(c)}`;
    if (c.card?.schema) drawSchema(c);
    brancherAvis(c);
    const node = focus && app.querySelector(focus);
    if (node) { node.focus({ preventScroll: true }); montrer(node); } else { window.scrollTo(0, 0); if (c.card?.schema) decouvrirCase(); }
  }
  // À l'ouverture d'un schéma, on reste en haut pour lire la question, sauf si la case à remplir est cachée sous les mots.
  function decouvrirCase() {
    const box = app.querySelector(`#schema-paper [data-box="${ui.active}"]`), mots = app.querySelector('.barre.mots');
    if (box && mots && box.getBoundingClientRect().top > mots.getBoundingClientRect().top - 24) montrerCase();
  }
  const reponseCarte = card => [...(card.etapes || []), ...(card.reponse || []), ...(card.liste?.elements.map(e => [e.t, e.d]) || [])].map(([t, b]) => t + ' : ' + (Array.isArray(b) ? b.join(' ; ') : b)).concat(card.schema ? card.schema.boites.map(boxFull) : []).join('\n').replace(/\*/g, '').slice(0, 8000);
  // Amène un élément sous l'en-tête, sans dépasser : la question reste visible si tout tient à l'écran.
  function montrer(node) {
    const haut = app.querySelector('.haut')?.getBoundingClientRect().height || 0, barreH = app.querySelector('.barre')?.getBoundingClientRect().height || 0;
    const r = node.getBoundingClientRect(), bas = innerHeight - barreH - 12;
    if (r.bottom <= bas && r.top >= haut) return;
    window.scrollBy({ top: r.height > bas - haut ? r.top - haut - 8 : Math.min(r.top - haut - 8, r.bottom - bas), behavior: 'instant' });
  }
  const vue = c => c.item.t === 'z' ? quizView(c) : c.item.t === 'q' ? c.item.sc ? qcmSansChoix(c) : qcmView(c) : cardView(c);
  const barreSavais = conseille => barre(savais(conseille));
  function bas(c) {
    if (c.item.t === 'z') return quizBar(c);
    if (c.item.t === 'q') {
      if (c.item.sc) return ui.revealed ? barreSavais() : uneAction('reveal', 'Voir la réponse');
      if (c.item.c === undefined) return '';
      const juste = c.item.c === c.e.step.correctId, dernier = session.pos + 1 >= session.items.length;
      const devine = bt(c.item.g ? ic('juste') + 'À revoir' : 'J’ai deviné', `data-a="devine" aria-pressed="${!!c.item.g}"`, 'court');
      const apres = bt((dernier ? 'Voir le bilan' : 'Suivante') + ic('suite'), 'data-a="next"', 'plein');
      return barre(duo(...(juste ? [devine, apres] : [apres])));
    }
    if (c.card.schema) return schemaBar(c);
    if (c.card.liste) return listeBar(c);
    if (ui.guide) {
      const g = guidage(c.card), n = g.steps.length;
      if (ui.step >= n) return barreSavais(ui.marks.every(Boolean));
      if (!ui.open) return barre(`<p class="consigne" aria-hidden="true">Partie ${ui.step + 1} sur ${n} : ${md(g.steps[ui.step][0])}</p>${bt('Voir cette partie', 'data-a="step-open"', 'plein large')}`);
      return barre(`<div class="duo" role="group" aria-label="Cette partie">${bt(ic('faux') + 'Pas complet', 'data-a="step-ko"', 'non')}${bt(ic('juste') + 'Je l’avais', 'data-a="step-ok"', 'oui')}</div>`);
    }
    return ui.revealed ? barreSavais() : uneAction('reveal', 'Voir la réponse');
  }
  // Répondre de tête par défaut ; écrire reste à un toucher.
  const champReponse = (id, valeur, nom, lignes) => `<label class="champ"><span class="vh">${esc(nom)}</span><textarea id="${id}" rows="${lignes}" maxlength="${id === 'carte-etape' ? 2000 : 4000}" placeholder="Ma réponse">${esc(valeur)}</textarea></label>`;
  const lienEcrire = () => `<div class="liens">${bt('Écrire ma réponse', 'data-a="ecrire"', 'nu')}</div>`;
  const saisie = c => ui.ecrire ? champReponse('carte-reponse', c.item.txt || '', 'Ma réponse', 4) + (c.card && !steps(c.card) && parParties(c.card) ? `<div class="liens">${bt('Répondre partie par partie', 'data-a="parties"', 'nu')}</div>` : '') : lienEcrire();
  const dejaFait = () => repondu() ? `<p class="petit doux">Déjà répondu : ${session.res[session.pos] ? '« Je savais »' : '« À revoir »'}. Un nouveau choix compte à sa place.</p>` : '';
  const maReponse = c => c.item.txt ? boite(partie('Ta réponse', texte(c.item.txt), { menu: true }), 'ma-reponse') : '';
  // Un texte de plusieurs lignes numérotées (transcription) garde ses numéros alignés.
  const situation = t => !t ? '' : `<div class="situation">${String(t).split('\n').length > 3 ? `<div class="lignes">${String(t).split('\n').map(x => { const n = /^(\d+) (.*)$/.exec(x); return n ? `<p class="num"><span>${n[1]}</span> ${md(n[2])}</p>` : `<p>${md(x)}</p>`; }).join('')}</div>` : texte(t)}</div>`;
  // Un énoncé à plusieurs lignes : la consigne finale en gras ; les deux affirmations chacune dans son encadré.
  function enonce(t, petit) {
    const l = String(t).split(/\n+/).filter(Boolean);
    if (l.length > 1) return `<div class="question longue${/^Affirmation 1/m.test(t) ? ' deux' : ''}" role="heading" aria-level="2" tabindex="-1">${l.map((x, k) => { const a = /^(Affirmation \d)\s*:\s*(.*)$/.exec(x); return a ? `<div class="affirmation"><b>${a[1]}</b><p>${md(a[2])}</p></div>` : `<p${k === l.length - 1 ? ' class="demande"' : ''}>${md(x)}</p>`; }).join('')}</div>`;
    return `<h2 class="question${t.length > 220 ? ' longue une' : petit ? ' petite' : ''}" tabindex="-1">${md(t)}</h2>`;
  }
  function cardView(c) {
    const { card } = c;
    const haut = `${situation(card.situation)}${enonce(card.question, !!card.schema)}${card.copie ? `<p class="petit doux"><strong>La copie</strong> (inventée, avec une erreur ou un manque) :</p><blockquote class="copie">${texte(card.copie)}</blockquote>` : ''}`;
    if (card.schema) return haut + schemaView(c);
    if (card.liste) return haut + listeView(c);
    if (ui.guide) return haut + guideView(c);
    if (!ui.revealed) return haut + saisie(c);
    return `${haut}${dejaFait()}${maReponse(c)}<section class="boite reponse" tabindex="-1" aria-label="Réponse">${blocs([...(card.etapes || []), ...(card.reponse || [])])}</section>${Avis.zone()}${finCarte(c)}`;
  }
  // ---------- Cases à écrire (cartes « liste ») : une case par élément, corrigées par la page (listes.js) ----------
  const corrige = c => window.HEPListes.corriger(c.card.liste, c.card.liste.elements.map((_, i) => c.item.cases?.[i] || ''));
  const ETATS_CASE = { juste: 'Juste', faux: 'Faux', vide: 'Vide', double: 'Déjà écrit plus haut', place: 'Pas à cette place' };
  const element = (e, n) => `<div class="info-ligne"><span><strong>${n ? n + '. ' : ''}${md(e.t)}</strong><small>${md(e.d)}</small></span></div>`;
  function listeView(c) {
    const { ordre, elements } = c.card.liste, n = elements.length;
    // autocorrect, autocapitalize et spellcheck coupés : c’est son orthographe qui est comparée.
    if (!ui.verifie) return `<p class="petit doux consigne-cases">${ordre ? 'Une case par élément, dans l’ordre.' : 'Une case par élément. L’ordre ne compte pas.'}</p><ol class="boite cases">${elements.map((_, i) => `<li><label><span class="lettre" aria-hidden="true">${i + 1}</span><input class="text-input" type="text" data-case="${i}" aria-label="Élément ${i + 1} sur ${n}" value="${esc(c.item.cases?.[i] || '')}" maxlength="120" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="${i + 1 < n ? 'next' : 'done'}"></label></li>`).join('')}</ol>`;
    const r = corrige(c), bon = r.juste || !!c.item.av;
    const verdict = `<p class="verdict ${bon ? 'bon' : 'pas'}" role="status" tabindex="-1">${ic(bon ? 'bon' : 'pas')}${r.juste ? 'Réussi' : c.item.av ? 'Compté comme su' : 'À revoir'} · ${r.justes} sur ${n}</p>`;
    const lignes = r.cases.map((x, i) => `<li><div class="choix ${x.etat === 'juste' ? 'bonne' : 'ratee'}"><span class="lettre">${ic(x.etat === 'juste' ? 'juste' : 'faux')}</span><span><b class="quoi">${i + 1}. ${ETATS_CASE[x.etat]}</b>${x.saisie ? `<span class="texte">${esc(x.saisie)}</span>` : ''}${x.ecart ? `<small class="orthographe">Dans le cours : <strong>${md(x.terme)}</strong></small>` : ''}</span></div></li>`).join('');
    const reste = r.juste ? '' : ordre ? boite(`<h3 class="entete">La liste, dans l’ordre</h3>${liste(elements.map((e, i) => element(e, i + 1)))}`)
      : boite(`<h3 class="entete">Il manquait</h3>${liste(r.manquants.map(i => element(elements[i])))}`);
    return `${boite(verdict + `<ol>${lignes}</ol>`, 'correction')}${reste}${Avis.zone()}${boiteSi(retenir(c.card))}${source(c)}`;
  }
  function listeBar(c) {
    if (!ui.verifie) return uneAction('verifier', 'Vérifier');
    const apres = bt((session.pos + 1 >= session.items.length ? 'Voir le bilan' : 'Suivante') + ic('suite'), 'data-a="next"', 'plein');
    // « Je l’avais » : la réponse était juste, dite autrement. Un second toucher l’annule.
    return barre(corrige(c).juste ? duo(apres) : duo(bt(c.item.av ? ic('juste') + 'Je l’avais' : 'Je l’avais', `data-a="avais" aria-pressed="${!!c.item.av}"`, 'court'), apres));
  }
  // La case active reste visible entre l’en-tête et le bouton, clavier du téléphone ouvert.
  const caseActive = () => { const a = document.activeElement; if (a?.dataset?.case !== undefined) montrer(a); };
  app.addEventListener('focusin', event => { if (event.target.dataset?.case !== undefined) setTimeout(caseActive, 250); });
  window.visualViewport?.addEventListener('resize', caseActive);

  // Une réponse guidée, une partie à la fois.
  function guideView(c) {
    const g = guidage(c.card), n = g.steps.length;
    const faites = g.steps.slice(0, ui.step).map((s, i) => bloc(s, ui.marks[i])).join('');
    if (ui.step >= n) {
      const bien = ui.marks.filter(Boolean).length;
      return `<p class="phrase-etat carte-reponse" tabindex="-1" role="status">${pl(bien, 'partie')} sur ${n}.</p>${dejaFait()}${boite(faites)}${g.extras.length ? boite(blocs(g.extras)) : ''}${Avis.zone()}${finCarte(c)}`;
    }
    const [titre, corps] = g.steps[ui.step], ecrit = c.item.steps?.[ui.step] || '';
    const contenu = ui.open ? `${ecrit.trim() ? `<div class="cite"><b class="petit">Ta réponse</b>${texte(ecrit)}</div>` : ''}<div class="revele">${texte(corps)}</div>` : ui.ecrire || ecrit ? champReponse('carte-etape', ecrit, titre, 3) : lienEcrire();
    return `${ui.step ? boite(pli('faites-' + c.card.id, ui.step > 1 ? `Les ${ui.step} parties faites` : 'La partie faite', faites, { classes: 'autres' })) : ''}<section class="boite courante guide-step" tabindex="-1"><div class="entete">Partie ${ui.step + 1} sur ${n}</div><div class="partie"><h3>${md(titre)}</h3>${contenu}</div></section>`;
  }

  // ---------- QCM dans la série ----------
  const contexte = (q, step) => step.requiresContext && q.context ? situation(q.context) : '';
  // « appui » (quand la question le porte) : l'auteur·e et le concept, montrés seulement après la réponse.
  function apprendre(c) {
    const a = c.b.attentes.get(c.e.step.attenteId), s = a?.savoir?.trim() ? a.savoir : '', appui = c.e.step.appui?.trim() || '';
    return (appui ? partie('Auteur·e et concept', texte(appui), { menu: true }) : '') + (s ? partie('À retenir', `<p><strong>${md(a.label)}</strong></p><p>${md(s)}</p>`, { menu: true }) : '');
  }
  // « Deux affirmations » : toujours les mêmes quatre choix, dans l'ordre de l'examen, sur deux lignes.
  const COURTS = ['1 seulement', '2 seulement', 'Les deux', 'Aucune'];
  const enCourt = (t, k) => `<span aria-hidden="true">${COURTS[k]}</span><span class="vh">${md(t)}</span>`;
  function qcmView(c) {
    const { e, item } = c, { q, step } = e, chosen = item.c, answered = chosen !== undefined, fixe = !!S.fixedOrder?.(step);
    const order = S.fixedOrder?.(step) || (item.o || step.choices.map(x => x.id)).filter(id => step.choices.some(x => x.id === id));
    const l = order.map(id => step.choices.find(x => x.id === id));
    const haut = contexte(q, step) + enonce(step.prompt);
    if (!answered) {
      const choix = l.map((x, k) => `<li><button type="button" class="choix" data-choice="${esc(x.id)}"><span class="lettre">${'ABCDEF'[k]}</span><span>${fixe ? enCourt(x.text, k) : md(x.text)}</span></button></li>`).join('');
      return haut + boite(`<ul>${choix}</ul>`, 'choix-liste' + (fixe ? ' grille' : ''));
    }
    const juste = chosen === step.correctId, etat = x => x.id === step.correctId ? 'bonne' : x.id === chosen ? 'ratee' : 'passee', dit = x => x.id === step.correctId ? 'Bonne réponse' : 'Ton choix';
    const verdict = `<p class="verdict ${juste ? 'bon' : 'pas'}" role="status" tabindex="-1">${ic(juste ? 'bon' : 'pas')}${juste ? 'Juste' : 'Pas encore'}</p>`;
    const marque = (x, k) => etat(x) === 'bonne' ? ic('juste') : etat(x) === 'ratee' ? ic('faux') : 'ABCDEF'[k];
    const reste = l.filter(x => etat(x) === 'passee');
    const replie = corps => reste.length ? pli('autres-' + session.pos, 'Les autres choix', corps, { classes: 'autres' }) : '';
    let corps;
    if (fixe) {
      const note = x => `<div class="note-fixe ${etat(x)}"><p><b class="quoi">${etat(x) === 'passee' ? md(x.text) : `${dit(x)} : ${md(x.text)}`}</b></p>${texte(x.explanation)}</div>`;
      const cases = l.map((x, k) => `<li><div class="choix ${etat(x)}" data-etat="${etat(x)}"><span class="lettre">${marque(x, k)}</span><span>${etat(x) === 'passee' ? '' : `<b class="quoi">${dit(x)}</b>`}<span class="texte">${enCourt(x.text, k)}</span></span></div></li>`).join('');
      const picked = l.find(x => x.id === chosen);
      corps = `${verdict}<div class="grille"><ul>${cases}</ul></div>${note(l.find(x => x.id === step.correctId))}${juste || !picked ? '' : note(picked)}${replie(reste.map(note).join(''))}`;
    } else {
      const li = x => { const k = l.indexOf(x), et = etat(x); return `<li><div class="choix ${et}" data-etat="${et}"><span class="lettre">${marque(x, k)}</span><span>${et === 'passee' ? '' : `<b class="quoi">${dit(x)}</b>`}<span class="texte">${md(x.text)}</span></span></div><div class="note-choix">${texte(x.explanation)}</div></li>`; };
      corps = `${verdict}<ul>${l.filter(x => etat(x) !== 'passee').map(li).join('')}</ul>${replie(`<ul>${reste.map(li).join('')}</ul>`)}`;
    }
    return `${haut}${boite(corps, 'correction')}${Avis.zone()}${boiteSi(apprendre(c))}${source(c)}`;
  }
  // « De l'auteur à l'idée » sans choix. L'énoncé d'un QCM ne tient pas sans ses propositions : on demande l'idée, et la réponse
  // reprend l'idée principale puis les deux questions de cet auteur. Deux cartes Gaudreau : leur ligne de la feuille les distingue.
  function carteAuteur(item, q) {
    if (!item.lib || !SENS['auteur-idee'][1].test(q.id)) return null;
    const appui = q.steps[0].appui || '', auteur = /\*\*(.+?)\*\*/.exec(appui)?.[1];
    if (!auteur) return null;
    const ligneFeuille = /^Gaudreau/.test(auteur) ? /ligne (\d+\.\d+)/i.exec(appui)?.[1] : '';
    const idee = (q.hints || []).map(h => /^Idée principale à relier à ce nom : (.+)$/.exec(h)?.[1]).find(Boolean) || '';
    return { question: auteur + (ligneFeuille ? ', ligne ' + ligneFeuille : '') + ' : quelle est ' + (/ et |et al\./.test(auteur) ? 'leur' : 'son') + ' idée ?',
      idee: idee && idee[0].toUpperCase() + idee.slice(1),
      details: q.steps.map(s => [sansPropositions(s.prompt), s.choices.find(x => x.id === s.correctId).text]) };
  }
  const sansPropositions = t => t.replace(/\b(lequel|laquelle) de ces (\p{L}+?)s\b/giu, (_, mot, nom) => (/laquelle/i.test(mot) ? 'quelle ' : 'quel ') + nom);
  const reponseAuteur = a => (a.idee ? `<p><strong>${md(a.idee)}</strong></p>` : '') + a.details.map(([q, r]) => `<p class="petit doux">${md(q)}</p><p>${md(r)}</p>`).join('');
  // Réussi une fois avec les choix : la question revient sans eux, comme à un examen rédigé.
  function qcmSansChoix(c) {
    const { q, step } = c.e, correct = step.choices.find(x => x.id === step.correctId);
    const a = carteAuteur(c.item, q);
    const haut = contexte(q, step) + enonce(a ? a.question : step.prompt);
    if (!ui.revealed) return haut + saisie(c);
    return `${haut}${dejaFait()}${maReponse(c)}<section class="boite reponse" tabindex="-1" aria-label="Réponse">${partie('Réponse attendue', a ? reponseAuteur(a) : `<p><strong>${md(correct.text)}</strong></p>${texte(correct.explanation)}${c.item.lib && c.item.sens !== 'auteur-idee' ? '<p class="petit doux">Un autre auteur peut convenir si tu sais le justifier.</p>' : ''}`, { menu: true })}</section>${Avis.zone()}${boiteSi(apprendre(c))}${source(c)}`;
  }

  // ---------- Quiz du cours : les quiz Moodle des enseignant·es, tels quels (data/quiz/) ----------
  // À part : absents de index.paquets, ils n'entrent ni dans les séries, ni dans « Tout faire », ni dans les compteurs.
  const LETTRES = 'ABCDEFGHIJ';
  const AIDE_QUIZ = { plusieurs: 'Coche toutes les réponses justes.', associer: 'Choisis une réponse pour chaque ligne.', ordre: 'Touche les étapes dans le bon ordre.' };
  async function feuilleQuiz(cible) {
    const { p } = cibleDe(cible);
    try { await chargerQuiz(p.quiz); } catch (_) { return toast('Contenu indisponible : reconnecte-toi, puis réessaie.'); }
    const lignes = index.quiz[p.quiz], cours = quiz.get(p.quiz).cours;
    const serie = (t, n, c, s = '') => ligne({ t, s, fin: `<span class="chiffres">${n}</span>`, attrs: `data-quiz="${cible}|${c}"`, fleche: false });
    ouvrirFeuille('Quiz du cours', boite(liste([serie('Tout', lignes.length, 0), ...cours.map(c => serie('Cours ' + c.n, lignes.filter(x => x[2] === c.n).length, c.n, esc(c.note || '')))]))
      + '<p class="petit doux">Les quiz Moodle de tes enseignant·es, tels quels, dans leur ordre. Ils ne comptent ni dans les séries ni dans la progression du bloc.</p>');
  }
  async function startQuiz(cible, cours) {
    const { m, p } = cibleDe(cible);
    fermerFeuille();
    try { await chargerQuiz(p.quiz); } catch (_) { return toast('Contenu indisponible : reconnecte-toi, puis réessaie.'); }
    const items = quiz.get(p.quiz).questions.filter(q => !cours || q.cours === cours).map(q => ({ t: 'z', d: p.quiz, i: q.id }));
    session = { v: 1, m: m.id, mode: `partie:${p.id}:quiz:${cours}`, items, pos: 0, res: [] }; ui = null; saveSession(); go('s');
  }
  const pret = c => { const sel = c.item.sel || []; return c.q.type === 'associer' ? c.q.lignes.every((_, k) => Number.isInteger(sel[k])) : c.q.type === 'ordre' ? sel.length === c.q.choix.length : sel.length > 0; };
  const toutJuste = (q, sel) => q.type === 'associer' ? q.lignes.every(([, o], k) => sel[k] === o) : q.type === 'ordre' ? q.juste.every((k, i) => sel[i] === k) : sel.length === q.juste.length && q.juste.every(k => sel.includes(k));
  const enonceQuiz = t => { const l = t.split(/\n+/).filter(Boolean); return l.length > 1 ? `<div class="question longue" role="heading" aria-level="2" tabindex="-1">${l.map(x => `<p>${md(x)}</p>`).join('')}</div>` : enonce(t); };
  function saisieQuiz(c) {
    const { q, item } = c, sel = item.sel || [], aide = AIDE_QUIZ[q.type] ? `<p class="petit doux consigne-cases">${AIDE_QUIZ[q.type]}</p>` : '';
    if (q.type === 'associer') return aide + `<ol class="boite paires">${q.lignes.map(([t], k) => `<li><label><span>${md(t)}</span><select class="text-input" data-ligne="${k}"><option value="">Choisir…</option>${q.options.map((o, j) => `<option value="${j}"${sel[k] === j ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></label><p class="petit choisi">${longue(q.options[sel[k]])}</p></li>`).join('')}</ol>`;
    const attrs = n => q.type === 'plusieurs' ? ` role="checkbox" aria-checked="${n >= 0}"` : q.type === 'ordre' ? ` aria-pressed="${n >= 0}"` : '';
    const choix = q.choix.map((t, k) => { const n = sel.indexOf(k); return `<li><button type="button" class="choix ${q.type}${n >= 0 ? ' coche' : ''}" data-qz="${k}"${attrs(n)}><span class="lettre">${q.type === 'ordre' ? n >= 0 ? n + 1 : '' : LETTRES[k]}</span><span>${md(t)}</span></button></li>`; }).join('');
    return aide + boite(`<ul>${choix}</ul>`, 'choix-liste');
  }
  // La liste déroulante fermée coupe un long libellé : il est redit dessous en entier.
  const longue = t => t && t.length > 28 ? esc(t) : '';
  function correctionQuiz(c) {
    const { q, item } = c, sel = item.sel || [], ok = toutJuste(q, sel);
    const rang = (etat, marque, corps) => `<li><div class="choix ${etat}" data-etat="${etat}"><span class="lettre">${marque}</span><span>${corps}</span></div></li>`;
    let lignes, compte = '', ordre = '';
    if (q.type === 'associer') {
      compte = ` · ${q.lignes.filter(([, o], k) => sel[k] === o).length} sur ${q.lignes.length}`;
      lignes = q.lignes.map(([t, o], k) => { const bon = sel[k] === o; return rang(bon ? 'bonne' : 'ratee', ic(bon ? 'juste' : 'faux'), `<span>${md(t)}</span><small>Ta réponse : <strong>${esc(q.options[sel[k]] ?? '')}</strong></small>${bon ? '' : `<small>Bonne réponse : <strong>${esc(q.options[o])}</strong></small>`}`); });
    } else if (q.type === 'ordre') {
      compte = ` · ${q.juste.filter((k, i) => sel[i] === k).length} sur ${q.juste.length}`;
      lignes = sel.map((k, i) => { const bon = q.juste[i] === k; return rang(bon ? 'bonne' : 'ratee', ic(bon ? 'juste' : 'faux'), `<b class="quoi">${bon ? 'Bonne place' : 'Pas à cette place'} : ${i + 1}</b><span class="texte">${md(q.choix[k])}</span>`); });
      if (!ok) ordre = boite(`<h3 class="entete">Le bon ordre</h3>${liste(q.juste.map((k, i) => `<div class="info-ligne"><span>${i + 1}. ${md(q.choix[k])}</span></div>`))}`);
    } else {
      const plusieurs = q.type === 'plusieurs';
      lignes = q.choix.map((t, k) => {
        const juste = q.juste.includes(k), pris = sel.includes(k), etat = juste ? pris || !plusieurs ? 'bonne' : 'manquee' : pris ? 'ratee' : 'passee';
        const dit = { bonne: plusieurs ? 'Bonne réponse, cochée' : 'Bonne réponse', manquee: 'Bonne réponse, non cochée', ratee: plusieurs ? 'Cochée à tort' : 'Ton choix', passee: '' }[etat];
        return rang(etat, LETTRES[k], `${dit ? `<b class="quoi">${dit}</b>` : ''}<span class="texte">${md(t)}</span>`);
      });
    }
    const verdict = `<p class="verdict ${ok ? 'bon' : 'pas'}" role="status" tabindex="-1">${ic(ok ? 'bon' : 'pas')}${ok ? 'Juste' : 'Pas encore'}${compte}</p>`;
    const retour = q.retour ? boite(`<h3 class="entete">Retour du corrigé Moodle</h3><div class="partie retour">${q.retour.map(x => `<p>${md(x)}</p>`).join('')}</div>`) : '';
    return boite(`${verdict}<ul>${lignes.join('')}</ul>`, 'correction') + ordre + retour;
  }
  const quizView = c => enonceQuiz(c.q.q) + (c.q.note ? `<p class="petit doux note-quiz">${esc(c.q.note)}</p>` : '')
    + (c.item.v ? correctionQuiz(c) + Avis.zone() + source(c) : saisieQuiz(c));
  function quizBar(c) {
    if (c.item.v) return barre(bt((session.pos + 1 >= session.items.length ? 'Voir le bilan' : 'Suivante') + ic('suite'), 'data-a="next"', 'plein large'));
    return c.q.type === 'un' ? '' : barre(bt('Vérifier', 'data-a="quiz-verifier"' + (pret(c) ? '' : ' disabled'), 'plein large'));
  }
  function verifierQuiz(c) {
    if (c.item.v) return;
    const ok = toutJuste(c.q, c.item.sel || []);
    c.item.v = 1; record(c.key, c.rev, ok); session.res[session.pos] = ok; saveSession(); window.HEPUsage?.reponse();
    serie({ focus: '.verdict' });
    montrer(app.querySelector('.correction'));
  }
  // Cocher ou numéroter sans redessiner l'écran : la page ne remonte pas.
  function toucherQuiz(c, k) {
    if (c.item.v) return;
    const sel = c.item.sel || [];
    if (c.q.type === 'un') { c.item.sel = [k]; return verifierQuiz(c); }
    c.item.sel = sel.includes(k) ? sel.filter(x => x !== k) : [...sel, k];
    saveSession();
    app.querySelectorAll('[data-qz]').forEach(b => {
      const n = c.item.sel.indexOf(+b.dataset.qz);
      b.classList.toggle('coche', n >= 0);
      b.setAttribute(c.q.type === 'ordre' ? 'aria-pressed' : 'aria-checked', String(n >= 0));
      if (c.q.type === 'ordre') b.querySelector('.lettre').textContent = n >= 0 ? n + 1 : '';
    });
    app.querySelector('[data-a="quiz-verifier"]').disabled = !pret(c);
  }
  app.addEventListener('change', event => {
    const k = event.target.dataset?.ligne; if (k === undefined || !session) return;
    const c = current(); if (c?.item.t !== 'z' || c.item.v) return;
    const sel = [...(c.item.sel || [])], v = event.target.value;
    sel[+k] = v === '' ? null : +v; c.item.sel = sel; saveSession();
    event.target.closest('li').querySelector('.choisi').innerHTML = longue(c.q.options[sel[+k]]);
    app.querySelector('[data-a="quiz-verifier"]').disabled = !pret(c);
  });
  const donneesQuiz = c => {
    const { q, item, qz } = c;
    const reponse = q.type === 'associer' ? q.lignes.map(([t, o]) => t + ' : ' + q.options[o]) : q.type === 'ordre' ? q.juste.map((k, i) => (i + 1) + '. ' + q.choix[k]) : q.juste.map(k => LETTRES[k] + '. ' + q.choix[k]);
    const propose = q.type === 'associer' ? [...q.lignes.map(([t]) => '- ' + t), 'Réponses au choix : ' + q.options.join(' | ')] : q.choix.map((t, k) => LETTRES[k] + '. ' + t);
    return { repo, paquet: item.d, carte: q.id, revision: c.rev, source: `${qz.titre} · cours ${q.cours}, question ${q.num}`, situation: '', question: q.q + '\n\n' + propose.join('\n'), copie: '', reponse: reponse.join('\n').slice(0, 8000) };
  };

  // ---------- Avis : le bloc ouvert sous la réponse (deux pouces et un message) ----------
  const donneesQcm = c => {
    const { item } = c, { q, step } = c.e;
    // L'avis recopie ce qui est à l'écran, pas l'énoncé du QCM.
    const a = carteAuteur(item, q), vu = !a ? step : { ...step, prompt: a.question, choices: step.choices.map(x => x.id === step.correctId ? { ...x, text: a.idee, explanation: a.details.map(d => d.join('\n')).join('\n\n') } : x) };
    return { banque: item.b, q, step: vu, sc: !!item.sc, revele: !!ui?.revealed || item.c !== undefined, reponse: item.txt || '', choisi: item.c,
      ordre: S.fixedOrder?.(step) || (item.o || step.choices.map(x => x.id)).filter(id => step.choices.some(x => x.id === id)) };
  };
  const donneesCarte = c => ({ repo, paquet: c.item.d, carte: c.card.id, revision: c.rev, source: c.card.source || '', situation: c.card.situation || '', question: c.card.question, copie: c.card.copie || '', reponse: reponseCarte(c.card) });
  // À rappeler après chaque dessin de l'écran : le bloc n'est là que si la réponse est ouverte.
  function brancherAvis(c) {
    const node = app.querySelector('.avis'); if (!node) return;
    if (c.item.t === 'z') Avis.brancherCarte(node, () => donneesQuiz(c));
    else if (c.item.t === 'q') Avis.brancherQcm(node, () => donneesQcm(c));
    else Avis.brancherCarte(node, () => donneesCarte(c));
  }

  // ---------- Écran 4 : le bilan ----------
  function fin() {
    const m = matiere(session.m), rep = session.res.filter(x => x === true || x === false), ok = rep.filter(Boolean).length, ko = rep.length - ok;
    // Une notion ratée deux fois n'est écrite qu'une fois, avec tous les endroits où la relire.
    const rates = new Map();
    session.items.forEach((item, i) => {
      if (session.res[i] !== false) return;
      let titre = '', ou = '';
      if (item.t === 'z') { const q = quiz.get(item.d)?.byId.get(item.i); if (q) { const t = q.q.split('\n')[0]; titre = `Cours ${q.cours} · question ${q.num}`; ou = esc(t.length > 110 ? t.slice(0, 109).trimEnd() + '…' : t); } }
      else if (item.t === 'c') { const d = paquets.get(item.d), c = d?.cards.get(item.i); if (c) { titre = md(c.notion); ou = esc(c.bloc || d.titre); } }
      else { const b = banques.get(item.b), e = b?.byId.get(item.e + '|' + item.s), a = b?.attentes.get(e?.step.attenteId); if (e) { titre = a?.label ? esc(a.label) : md(e.step.prompt); ou = 'QCM · ' + esc(b.groups.get(e.q.courseGroupKey) || ''); } }
      if (titre) rates.set(titre, (rates.get(titre) || new Set()).add(ou));
    });
    const j = jour(m), suite = conseil(), duQuiz = modeQuiz(session.mode), plein = !duQuiz && (suite.fini || !m.passe && j.fait >= j.but);
    const p = blocDe(session), taille = session.items.length <= COURTE ? COURTE : SERIE;
    const bouton = duQuiz ? bt('Terminer', 'data-a="quit"', 'plein large') : suite.fini || /(^|:)(tout|complet|cas|type:(schema|liste)|sens:[a-z-]+(:libre)?)$/.test(session.mode) ? bt('Terminer', 'data-a="accueil"', 'plein large')
      : plein ? bt(`${esc(nomCourt(suite.m))} · ${composer(suite.m, 'serie', SERIE).length}`, `data-start="${suite.m.id}|serie|${SERIE}"`, 'plein large')
        : bt('Encore une série', `data-start="${m.id}|${p ? 'partie:' + p.id : 'serie'}|${taille}"`, 'plein large');
    app.innerHTML = `<header class="haut">${bt(ic('gauche') + 'Aujourd’hui', 'data-a="accueil"', 'nu')}<span></span><span></span></header>
      <div class="corps"><section class="score" tabindex="-1"><h1 class="chiffres">${ok} sur ${rep.length}</h1>${plein ? `<p class="fait">${ic('juste')}Programme ${suite.fini ? 'du jour' : 'de ' + esc(nomCourt(m))} terminé</p>` : ''}<p>${duQuiz ? ko ? `${pl(ko, 'question')} à revoir : tu peux refaire ce quiz quand tu veux.` : 'Tout juste.' : ko ? `${pl(ko, 'question')} à revoir : ${ko > 1 ? 'elles reviennent' : 'elle revient'} ${/:sens:/.test(session.mode) ? 'en premier quand tu relances cette partie' : 'dès la prochaine série'}.` : 'Tout était su. Ces questions reviendront une fois, un autre jour, pour confirmer.'}</p></section>
      ${rates.size ? boite(`<h2 class="entete">${duQuiz ? 'Questions ratées' : 'À relire dans ton bloc'}</h2>${liste([...rates].map(([t, o]) => `<div class="info-ligne"><span>${t}<small>${[...o].join(' ; ')}</small></span></div>`))}`) : ''}</div>
      ${barre(bouton)}`;
    window.scrollTo(0, 0);
    app.querySelector('.score').focus({ preventScroll: true });
  }
  function answer(ok) {
    const c = current(); if (!c) return;
    // Une carte « de l'auteur à l'idée » porte les deux questions de l'auteur : la réponse compte pour les deux.
    const cles = c.item.lib && carteAuteur(c.item, c.e.q) ? c.e.q.steps.map(s => 'qcm/' + c.item.b + '/' + c.item.e + '/' + s.id) : [c.key];
    for (const cle of cles) record(cle, c.rev, ok, c.item.sc ? { m: 'sc' } : undefined);
    if (!repondu()) window.HEPUsage?.reponse();
    session.res[session.pos] = ok; session.pos++; ui = null; saveSession();
    serie();
  }
  // ---------- Schémas (SVG redessiné à partir des données) ----------
  const FONT = '-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif';
  const canvas = document.createElement('canvas').getContext('2d');
  const width = (text, size, bold) => { canvas.font = `${bold ? 700 : 400} ${size}px ${FONT}`; return canvas.measureText(text).width; };
  function boxLabel(box) {
    const titles = box.l.filter(l => l[0] === '#').map(l => l.slice(1));
    return (titles.length ? titles : box.l).join(' ').replace(/\s+/g, ' ').trim();
  }
  const givenBoxes = boites => new Set(boites.map((b, i) => b.donne ? i : -1).filter(i => i >= 0));
  const boxFull = box => (box.lien ? box.lien + ' : ' : '') + box.l.map(l => l.replace(/^#/, '')).join(' ').replace(/\s+/g, ' ').trim();
  function wrap(text, max, size, bold = true) {
    const lines = []; let line = '';
    for (const word of text.split(/\s+/)) {
      const next = line ? line + ' ' + word : word;
      if (line && width(next, size, bold) > max) { lines.push(line); line = word; } else line = next;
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
    return lines.map(l => { y += size(l) * 1.18 * k; return `<text${l.toi ? ' class="toi"' : ''} x="${cx}" y="${(y - size(l) * 0.28 * k).toFixed(1)}" font-size="${(size(l) * k).toFixed(1)}" font-weight="${l.bold ? 700 : 400}" text-anchor="middle">${esc(l.t)}</text>`; }).join('');
  }
  // Le mot d'une flèche (`lien` : « Expert → Médiation ») se place comme une case ; il est posé sur le trait, en italique.
  function lienText(box, label) {
    let size = 12, lines;
    do { size -= 0.5; lines = wrap(label, box.w - 6, size, false); } while (size > 9 && (lines.length * size * 1.16 > box.h - 4 || lines.some(l => width(l.t, size) > box.w - 5)));
    const y = box.y + box.h / 2 - lines.length * size * 1.16 / 2;
    return lines.map((l, i) => `<text x="${box.x + box.w / 2}" y="${(y + (i + 0.8) * size * 1.16).toFixed(1)}" font-size="${size}" font-style="italic" text-anchor="middle">${esc(l.t)}</text>`).join('');
  }
  function svg(schema) {
    let out = `<svg viewBox="0 0 360 ${+schema.h}" role="group" aria-label="${esc(schema.nom)}" style="font-family:${FONT.replace(/"/g, '&quot;')}"><defs><marker id="fl" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="#59636e"/></marker></defs>`;
    for (const f of schema.fleches || []) {
      out += `<path d="${esc(f.d)}" fill="none" stroke="#59636e" stroke-width="1.6"${f.p ? ' stroke-dasharray="5 4"' : ''}${f.c ? ` style="stroke:${esc(f.c)}"` : ''}${f.sans ? '' : ' marker-end="url(#fl)"'}/>`;
      (f.t || []).forEach((t, i) => { out += `<text x="${+f.x}" y="${+f.y + i * 14}" font-size="13" font-style="italic" text-anchor="${esc(f.a || 'middle')}">${esc(t)}</text>`; });
    }
    for (const t of schema.textes || []) out += `<text x="${+t.x}" y="${+t.y}" font-size="${+(t.s || 13)}" font-weight="${t.b ? 700 : 400}" text-anchor="${esc(t.a || 'middle')}">${esc(t.t)}</text>`;
    schema.boites.forEach((box, i) => {
      const shown = ui.shown.has(i), placed = ui.placed[i], ok = ui.ok?.[i], active = ui.mode === 'place' && ui.active === i && !shown;
      const stroke = ok === true ? '#1a7f37' : ok === false ? '#cf222e' : active || placed !== undefined && !shown ? '#0969da' : '#59636e';
      const fill = shown ? box.c || 'none' : active ? '#ddf4ff' : '#ffffff';
      let inner;
      // Case fausse : la réponse attendue, et dessous ce qu'on avait mis (demande de Maxim, 23.12.2026).
      const rate = ok === false && placed !== undefined;
      if (box.lien && (shown || placed !== undefined)) inner = lienText(box, shown ? boxLabel(box) : placed);
      else if (shown) inner = boxText(box, [...box.l.map(l => l[0] === '#' ? { t: l.slice(1), bold: true } : { t: l, bold: false }),
        ...(rate ? wrap('Toi : ' + placed, box.w - 12, 13.5).map(l => ({ t: l.t, bold: false, toi: true })) : [])]);
      else if (placed !== undefined) inner = boxText(box, wrap(placed, box.w - 12, 14.5));
      else inner = `<text x="${box.x + box.w / 2}" y="${box.y + box.h / 2 + (box.lien ? 6 : 8)}" font-size="${box.lien ? 17 : 22}" font-weight="700" text-anchor="middle">${i + 1}</text>`;
      const label = nomCase(box) + ' ' + (i + 1) + (box.lien && !shown ? ', ' + box.lien : '') + (shown ? ' : ' + boxFull(box) + (rate ? ', tu avais mis ' + placed : '') : placed !== undefined ? ' : tu as placé ' + placed : ', vide') + (active ? ', choisie' : '') + (ok === true ? ', juste' : ok === false ? ', fausse' : '');
      // Le rectangle transparent élargit un peu la zone qui se touche.
      out += box.donne ? `<g class="boite-s fixe${box.lien ? ' lien' : ''}" aria-label="${esc(nomCase(box) + ' donnée : ' + boxFull(box))}">` : `<g class="boite-s${box.lien ? ' lien' : ''}${shown ? '' : active ? ' creuse choisie' : ' creuse'}" data-box="${i}" tabindex="0" role="button" aria-label="${esc(label)}"><rect x="${box.x - 3}" y="${box.y - 3}" width="${box.w + 6}" height="${box.h + 6}" fill="#fff" fill-opacity="0"/>`;
      if (box.lien && shown) out += `<rect class="fond" x="${+box.x}" y="${+box.y}" width="${+box.w}" height="${+box.h}" rx="6"/>`;
      out += `<rect class="cadre-case" x="${+box.x}" y="${+box.y}" width="${+box.w}" height="${+box.h}" rx="${+(box.r || 6)}" fill="${esc(fill)}" stroke="${box.lien && shown && ok === undefined ? 'none' : stroke}" stroke-width="${active || ok !== undefined ? 3 : 1.4}"${shown || active || placed !== undefined ? '' : ' stroke-dasharray="5 4"'}/>${inner}`;
      if (ok !== undefined && box.lien) out += `<circle cx="${Math.min(352, box.x + box.w - 2)}" cy="${box.y + 1}" r="7" fill="${stroke}"/><path transform="translate(${Math.min(352, box.x + box.w - 2) - 4.5} ${box.y - 3.5}) scale(.5625)" style="fill:#fff" d="${ICONES[ok ? 'juste' : 'faux']}"/>`;
      else if (ok !== undefined) out += `<circle cx="${box.x + box.w - 5}" cy="${box.y + 5}" r="10" fill="${stroke}"/><path transform="translate(${box.x + box.w - 11.5} ${box.y - 1.5}) scale(.8125)" style="fill:#fff" d="${ICONES[ok ? 'juste' : 'faux']}"/>`;
      out += '</g>';
    });
    return out + '</svg>';
  }
  const nomCase = box => box.lien ? 'Flèche' : 'Case';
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
      const faux = Object.keys(ui.placed).some(i => !ui.ok[i]);
      return `${good} sur ${n} bien placé${good > 1 ? 's' : ''}.${faux ? c.card.schema.boites[0].lien ? ' Tes erreurs sont sous le schéma.' : ' « Toi » : ce que tu avais mis.' : ''}`;
    }
    if (schemaDone(c)) return 'Schéma complet.';
    if (ui.mode === 'place') return ui.active === null ? `Tout est placé. Touche une ${c.card.schema.boites[0].lien ? 'flèche' : 'case'} pour la changer.` : `${nomCase(c.card.schema.boites[ui.active])} ${ui.active + 1} : touche le bon mot.`;
    return `Dis-le de tête, puis touche la ${nomCase(c.card.schema.boites[0]).toLowerCase()}. ${ui.shown.size - given} sur ${n}`;
  }
  // Un seul bouton à côté de la consigne : agrandir, sans les mots, recommencer et le texte sont dans « Options ».
  function schemaView(c) {
    const fini = schemaDone(c);
    return `<div class="boite schema"><div class="etat-schema"><p role="status" id="schema-status" tabindex="-1">${schemaStatus(c)}</p>${ui.zoom ? bt('Vue entière', 'data-a="zoom"', 'nu') : bt('Options', 'data-a="options"', 'nu')}</div><div class="papier${ui.zoom ? ' zoom' : ''}" id="schema-paper"></div></div>
      ${fini ? `${dejaFait()}<section class="carte-reponse" tabindex="-1" aria-label="Correction">${liensRates(c)}${boiteSi(blocs(c.card.reponse || []))}${Avis.zone()}${boiteSi(retenir(c.card))}</section>${source(c)}` : ''}`;
  }
  // Flèches fausses : la place manque sur le trait pour « Toi : », la réponse et ce qu'on avait mis sont dits dessous.
  function liensRates(c) {
    const l = c.card.schema.boites.map((b, i) => b.lien && ui.ok?.[i] === false && ui.placed[i] !== undefined ? `${esc(b.lien)} : <strong>${esc(boxLabel(b))}</strong><small>Toi : ${esc(ui.placed[i])}</small>` : '').filter(Boolean);
    return l.length ? boite(`<h3 class="entete">À corriger</h3>${liste(l.map(x => `<div class="info-ligne"><span>${x}</span></div>`))}`) : '';
  }
  const touchesSchema = c => Object.keys(ui.placed).length > 0 || ui.shown.size > givenBoxes(c.card.schema.boites).size;
  function options() {
    const c = current(); if (!c?.card?.schema) return;
    const fini = schemaDone(c), choix = (t, a) => ligne({ t, attrs: `data-a="${a}"`, fleche: false });
    const actions = [choix('Agrandir le schéma', 'zoom'), fini || Object.keys(ui.placed).length ? '' : choix(ui.mode === 'place' ? 'Répondre sans les mots' : 'Répondre avec les mots', 'mode'), touchesSchema(c) ? choix('Recommencer', 'hide-all') : ''];
    ouvrirFeuille('Options', boite(liste(actions)) + (fini ? boite(pli('texte-' + c.card.id, 'Le schéma en texte', `<ol class="nombres">${c.card.schema.boites.map(b => `<li>${esc(boxFull(b))}</li>`).join('')}</ol>`)) : ''));
  }
  // Les mots restent sous le pouce : la case choisie est en bleu, on touche seulement le mot.
  function schemaBar(c) {
    if (schemaDone(c)) return barreSavais(ui.ok ? Object.values(ui.ok).every(Boolean) : undefined);
    if (ui.mode !== 'place') return barre(duo(bt('Voir la réponse', 'data-a="show-all"', 'court'), bt(`${nomCase(c.card.schema.boites[0])} suivante`, 'data-a="show-next"', 'plein')));
    const left = [...ui.pool];
    for (const label of Object.values(ui.placed)) { const at = left.indexOf(label); if (at >= 0) left.splice(at, 1); }
    const long = left.some(l => l.length > 24), but = left.length && ui.active !== null && c.card.schema.boites[ui.active];
    // Une flèche se suit mal du doigt sur un grand schéma : au-dessus des mots, d'où elle part et où elle arrive.
    return barre((but && but.lien ? `<p class="consigne" aria-hidden="true">Flèche ${ui.active + 1} : <strong>${esc(but.lien)}</strong></p>` : '') + (left.length ? `<div class="banque${long ? ' longs' : ''}" role="group" aria-label="Mots à placer">${left.map(label => bt(esc(label), `data-pick="${esc(label)}"`, 'mot')).join('')}</div>${bt('Voir la réponse', 'data-a="check"', 'nu large')}` : bt('Vérifier', 'data-a="check"', 'plein large')), 'mots');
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
  // Quand les mots ne tiennent pas tous sous le pouce, ils passent sur deux rangées qui glissent sur le côté : le doigt
  // fait glisser depuis un mot, et le tirer vers le haut le porte toujours jusqu'à une case.
  function ajusterBanque() {
    const b = app.querySelector('.banque'); if (!b) return;
    b.classList.remove('rangee'); app.querySelector('.glisser')?.remove();
    if (b.scrollHeight <= b.clientHeight + 1) return;
    b.classList.add('rangee');
    if (b.scrollWidth > b.clientWidth + 1) b.insertAdjacentHTML('beforebegin', '<p class="glisser petit doux">Fais glisser les mots sur le côté.</p>');
  }
  window.addEventListener('resize', ajusterBanque);
  // La case choisie reste visible entre l'en-tête et les mots.
  function montrerCase() {
    ajusterBanque();
    if (ui.mode !== 'place' || ui.active === null || ui.active === undefined) return;
    const box = document.querySelector(`#schema-paper [data-box="${ui.active}"]`); if (!box) return;
    if (ui.zoom) box.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'instant' });
    const haut = app.querySelector('.haut').getBoundingClientRect().height + 8, bas = innerHeight - app.querySelector('.barre').getBoundingClientRect().height - 12, r = box.getBoundingClientRect();
    if (r.top < haut) window.scrollBy({ top: r.top - haut, behavior: 'instant' }); else if (r.bottom > bas) window.scrollBy({ top: r.bottom - bas, behavior: 'instant' });
  }
  // Redessine sans remonter en haut de page ; garde le défilement du schéma agrandi.
  function refreshSchema(focusBox) {
    const paper = document.getElementById('schema-paper'), left = paper?.scrollLeft || 0, top = paper?.scrollTop || 0, y = window.scrollY, cote = app.querySelector('.banque')?.scrollLeft || 0;
    const c = current();
    app.querySelector('.haut').outerHTML = entete(c);
    app.querySelector('.carte').innerHTML = meta(c) + cardView(c);
    app.querySelector('.barre').outerHTML = schemaBar(c);
    document.getElementById('schema-paper').innerHTML = svg(c.card.schema);
    brancherAvis(c);
    const next = document.getElementById('schema-paper'); next.scrollLeft = left; next.scrollTop = top; window.scrollTo(0, y);
    montrerCase();
    const banque = app.querySelector('.banque'); if (banque) banque.scrollLeft = cote;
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
      if (!ghost) { ghost = document.createElement('div'); ghost.className = 'glisse'; ghost.textContent = label; document.body.appendChild(ghost); }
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
  // Un seul endroit pour les touchers, sur l'écran comme dans la feuille.
  function clic(event) {
    const boxNode = event.target.closest?.('[data-box]');
    if (boxNode) return touchBox(+boxNode.dataset.box);
    const button = event.target.closest('button'); if (!button || button.disabled) return;
    const d = button.dataset;
    if (d.start) { const [id, mode, taille] = d.start.split('|'); return start(id, mode, +taille || Infinity); }
    const c = location.hash === '#s' && session && session.pos < session.items.length ? current() : null;
    if (d.pick !== undefined) {
      if (Date.now() - dragged < 400) return;
      placeWord(ui.active, d.pick);
      return void app.querySelector('[data-pick], .barre .bt')?.focus({ preventScroll: true });
    }
    if (d.quiz !== undefined) { const [cible, cours] = d.quiz.split('|'); return startQuiz(cible, +cours); }
    if (d.qz !== undefined && c?.item.t === 'z') return toucherQuiz(c, +d.qz);
    if (d.choice !== undefined && c?.item.t === 'q') {
      if (c.item.c !== undefined) return;
      c.item.c = d.choice;
      const ok = d.choice === c.e.step.correctId;
      record(c.key, c.rev, ok); session.res[session.pos] = ok; saveSession(); window.HEPUsage?.reponse();
      serie({ focus: '.verdict' });
      return montrer(app.querySelector('.correction'));
    }
    switch (d.a) {
      case 'fermer': return fermerFeuille();
      case 'accueil': return go('');
      case 'plus': return go('plus');
      case 'theme': {
        if (!window.Theme.basculer()) toast('Ce réglage ne peut pas être gardé sur cet appareil.');
        button.setAttribute('aria-checked', String(window.Theme.clair));
        return;
      }
      case 'ouvertes': {
        basculerOuvertes();
        const y = window.scrollY; route().then(() => { window.scrollTo(0, y); app.querySelector('[data-a="ouvertes"]')?.focus({ preventScroll: true }); });
        return;
      }
      case 'choisir': return choisir(d.cible);
      case 'quiz': return feuilleQuiz(d.cible);
      case 'quiz-verifier': return verifierQuiz(c);
      case 'resume': return go('s');
      case 'quit': return go(origine);
      case 'prev': session.pos = Math.max(0, session.pos - 1); ui = null; saveSession(); return serie();
      case 'next': session.pos++; ui = null; saveSession(); return serie();
      case 'devine': {
        // Juste par chance : la dernière tentative devient « à revoir » et l'on passe à la suite. À la dernière question,
        // on reste. Un second toucher (ici, ou en revenant avec « Préc. ») rétablit la réussite.
        const devine = !c.item.g; c.item.g = devine;
        record(c.key, c.rev, !devine, { g: 1 }); session.res[session.pos] = !devine;
        const avance = devine && session.pos + 1 < session.items.length;
        if (avance) { session.pos++; ui = null; }
        saveSession();
        const y = window.scrollY; serie();
        if (!avance) { window.scrollTo(0, y); app.querySelector('[data-a="devine"]')?.focus({ preventScroll: true }); }
        return toast(devine ? 'Notée à revoir : elle reviendra.' : 'De nouveau comptée comme sue.');
      }
      case 'verifier': {
        if (ui.verifie) return;
        const r = corrige(c);
        if (!repondu()) window.HEPUsage?.reponse();
        ui.verifie = true; c.item.av = false; record(c.key, c.rev, r.juste); session.res[session.pos] = r.juste; saveSession();
        serie();
        return app.querySelector('.verdict')?.focus({ preventScroll: true });
      }
      case 'avais': {
        // La dernière réponse est remplacée (memoire.js), pas ajoutée : le même jour, elle ne reste pas « à confirmer ».
        const av = !c.item.av; c.item.av = av;
        record(c.key, c.rev, av, { av: 1 }); session.res[session.pos] = av; saveSession();
        const y = window.scrollY; serie(); window.scrollTo(0, y); app.querySelector('[data-a="avais"]')?.focus({ preventScroll: true });
        return toast(av ? 'Comptée comme sue.' : 'De nouveau notée à revoir.');
      }
      case 'oui': return answer(true);
      case 'non': return answer(false);
      case 'ecrire': ui.ecrire = true; serie(); return (document.getElementById('carte-reponse') || document.getElementById('carte-etape'))?.focus();
      case 'reveal': ui.revealed = true; return serie({ focus: '.reponse' });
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
      case 'options': return options();
      case 'mode': {
        fermerFeuille();
        const boites = c.card.schema.boites; Object.assign(ui, { mode: ui.mode === 'place' ? 'reveal' : 'place', ok: null, shown: givenBoxes(boites), placed: {} }); ui.active = suivante(c, -1); return refreshSchema();
      }
      case 'hide-all': fermerFeuille(); Object.assign(ui, { shown: givenBoxes(c.card.schema.boites), placed: {}, ok: null }); ui.active = suivante(c, -1); return refreshSchema();
      case 'check':
        ui.ok = Object.fromEntries(c.card.schema.boites.map((box, i) => [i, box.donne ? undefined : ui.placed[i] === boxLabel(box)]).filter(([, v]) => v !== undefined));
        c.card.schema.boites.forEach((_, i) => ui.shown.add(i));
        refreshSchema();
        return montrer(app.querySelector('.schema'));
      case 'zoom': fermerFeuille(); ui.zoom = !ui.zoom; refreshSchema(); if (ui.zoom) montrer(app.querySelector('.schema')); return;
      case 'backup': {
        download('HEP-revisions-sauvegarde-' + M.jourDe(Date.now()) + '.json', Sauvegarde.exporter(window.CONFIG?.APP_VERSION));
        Sauvegarde.noter(); app.querySelector('[data-quand]').textContent = quand();
        return;
      }
      case 'import': return fichier.click();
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
  }
  app.addEventListener('click', clic);
  app.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.dataset?.case !== undefined) {
      // Entrée : case suivante ; à la dernière, le clavier se ferme et « Vérifier » est là.
      event.preventDefault();
      const suite = app.querySelector(`[data-case="${+event.target.dataset.case + 1}"]`);
      return suite ? suite.focus() : event.target.blur();
    }
    const box = event.target.closest?.('[data-box]');
    if (box && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); touchBox(+box.dataset.box); }
  });
  app.addEventListener('input', event => {
    if (!session) return;
    const item = session.items[session.pos]; if (!item) return;
    if (event.target.id === 'carte-reponse') { item.txt = event.target.value; saveSession(); }
    if (event.target.id === 'carte-etape') { item.steps = { ...item.steps, [ui.step]: event.target.value }; saveSession(); }
    if (event.target.dataset?.case !== undefined) { item.cases = { ...item.cases, [event.target.dataset.case]: event.target.value }; saveSession(); }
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
    fermerFeuille(); ui = null; oublier(); calculerMatieres();
    if (hash === 's') {
      session = session || reprendreSession(lireSession());
      if (!session) return go('');
      try { await chargerSerie(session); } catch (error) { toast(error.message); return go(session.m); }
      return serie();
    }
    session = reprendreSession(lireSession());
    if (hash === 'plus') { origine = hash; return pagePlus(); }
    const cible = cibleDe(hash); origine = cible ? hash : '';
    if (cible) pageMatiere(cible.m, cible.p); else accueil();
  }
  window.addEventListener('hashchange', () => { if (index) route(); });
  // Au retour dans l'application (autre jour, autre onglet), les états se relisent. Une feuille ouverte reste en place.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && index && location.hash !== '#s' && !feuille) route(); });
  window.addEventListener('storage', event => {
    if (!index || !event.newValue || !(event.key === STATE_KEY || Object.values(M.QCM).includes(event.key))) return;
    if (event.key === STATE_KEY) { try { repo.ingest(JSON.parse(event.newValue)); } catch (_) { return toast('La sauvegarde d’un autre onglet est illisible.'); } }
    oublier(); if (location.hash !== '#s' && !feuille) route();
  });
  (async () => {
    try {
      index = await loadJSON('data/revision-index.json');
      if (index.format !== 'hep-revision-index/1') throw new Error('Index incompatible.');
      await route();
      setTimeout(() => Avis.relancer([...Object.keys(BANQUES), 'hep-cartes']), 1500);
    } catch (error) {
      app.innerHTML = `<section class="empty-state"><h1>Les révisions n’ont pas pu s’ouvrir.</h1><p>${esc(error.message)}</p><p>Tes réponses restent dans ce navigateur.</p><p><a href="index.html">Réessayer</a></p></section>`;
    }
  })();
}());
