// Cartes à réponse cachée (format hep-cartes/1, voir FORMAT_CARTES.md), mélangées aux QCM essentiels.
// Stockage propre (préfixe hep-revisions-cartes-) : la progression des QCM n'est ni lue ni modifiée.
// Aucun envoi au service des retours : ses collections ne comprennent pas les cartes.
(function () {
  'use strict';
  const S = window.HEPStore;
  const STATE_KEY = 'hep-revisions-cartes-state-v1', SCOPE = 'hep-cartes';
  const SESSION_KEY = 'hep-revisions-cartes-session-v1', PREFS_KEY = 'hep-revisions-cartes-prefs-v1', LAST_KEY = 'hep-revisions-last-v1';
  const SERIE = 12;
  const app = document.getElementById('app');
  const repo = new S.Repository({ getItem: () => localStorage.getItem(STATE_KEY), setItem: (_, value) => localStorage.setItem(STATE_KEY, value) });
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const md = value => esc(value).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\n]+?)\*/g, '$1<em>$2</em>');
  const plural = (n, mot, mots = mot + 's') => n + ' ' + (n > 1 ? mots : mot);
  const readJSON = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; } catch (_) { return fallback; } };
  const writeJSON = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (_) { toast('Enregistrement local indisponible : télécharge une sauvegarde.'); return false; } };
  let catalogue = [], session = null, ui = null;
  const banks = new Map();
  let prefs = { qcm: true, guide: false, ...readJSON(PREFS_KEY, {}) };

  function toast(message) {
    const node = document.getElementById('toast'); node.textContent = message; node.hidden = false;
    clearTimeout(toast.timer); toast.timer = setTimeout(() => { node.hidden = true; }, 4000);
  }
  function shuffled(list) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
    return out;
  }

  // ---------- Historique : un événement par réponse, jamais réécrit ----------
  let index = null, indexSource = null;
  function events() {
    if (index && indexSource === repo.state.drafts) return index;
    index = new Map(); indexSource = repo.state.drafts;
    for (const [key, draft] of Object.entries(repo.state.drafts)) {
      if (!key.startsWith('carte::')) continue;
      let v; try { v = JSON.parse(draft.text); } catch (_) { continue; }
      if (v?.v !== 1 || typeof v.c !== 'string' || typeof v.rev !== 'string' || typeof v.ok !== 'boolean' || !Number.isFinite(Date.parse(v.at))) continue;
      if (!index.has(v.c)) index.set(v.c, []);
      index.get(v.c).push(v);
    }
    index.forEach(list => list.sort((a, b) => a.at.localeCompare(b.at)));
    return index;
  }
  function record(cardKey, rev, ok) {
    const at = new Date().toISOString();
    repo.state.drafts['carte::' + S.uuid()] = { text: JSON.stringify({ v: 1, c: cardKey, rev, at, ok }), updatedAt: at };
    index = null;
    if (!repo.save()) toast(repo.warning);
  }
  // Même reprise espacée que « Mes erreurs et difficiles » (store.js, errorReview).
  function status(cardKey, revs) {
    const list = (events().get(cardKey) || []).filter(e => !revs || revs.includes(e.rev));
    const review = S.errorReview(list.map(e => ({ at: e.at, ok: e.ok })));
    return { seen: list.length > 0, wrong: review.wrong, last: list.length ? list[list.length - 1].at : '' };
  }

  // ---------- Contenus ----------
  async function loadJSON(path) {
    const response = await fetch(path, { cache: 'no-cache' });
    if (!response.ok) throw new Error('Contenu indisponible : ' + path);
    return response.json();
  }
  async function loadCatalogue() {
    const config = await loadJSON('data/cartes/index.json');
    if (config.format !== 'hep-cartes-index/1') throw new Error('Format des cartes incompatible.');
    catalogue = await Promise.all(config.matieres.map(async m => {
      const decks = await Promise.all(m.paquets.map(async key => {
        const d = await loadJSON('data/cartes/' + key + '.json');
        if (d.format !== 'hep-cartes/1' || !Array.isArray(d.cartes)) throw new Error('Paquet de cartes incompatible : ' + key);
        const cards = new Map(d.cartes.map(c => [c.id, c]));
        const revs = new Map(d.cartes.map(c => [c.id, S.fingerprint({ q: c.question, s: c.situation || '', r: c.reponse || null, h: c.schema || null, e: c.etapes || null, t: c.retenir || '', k: c.copie || null, o: c.coche || null, ...(c.liste ? { l: c.liste } : {}) })]));
        return { ...d, key, cards, revs };
      }));
      // Cette ancienne page mélange une seule banque par matière : la première quand l'index en donne plusieurs.
      return { ...m, qcm: Array.isArray(m.qcm) ? m.qcm[0] : m.qcm, decks, exam: window.HEPExamen(m.id) };
    }));
    catalogue.sort((a, b) => (a.exam?.jours ?? 999) - (b.exam?.jours ?? 999));
  }
  const matiere = id => catalogue.find(m => m.id === id);
  const deckOf = (m, key) => m.decks.find(d => d.key === key);
  async function loadBank(m) {
    if (!m.qcm) return null;
    if (!banks.has(m.id)) {
      const bank = await loadJSON(m.qcm.banque);
      const entries = bank.exercises.flatMap(q => q.steps.map(step => ({ q, step })));
      const leveled = entries.some(e => e.step.level);
      banks.set(m.id, {
        bank, entries: entries.filter(e => !leveled || e.step.level === 'essentiel'),
        byId: new Map(entries.map(e => [e.q.id + '|' + e.step.id, e])),
        attentes: new Map((bank.attentes || []).map(a => [a.id, a])),
        groups: new Map((bank.courseGroups || []).map(g => [g.key, g.label])),
      });
    }
    return banks.get(m.id);
  }
  const cardKey = (deck, card) => deck.key + '/' + card.id;
  const qcmKey = (m, e) => 'qcm/' + m.qcm.id + '/' + e.q.id + '/' + e.step.id;
  const qcmRevs = e => [e.q.qcmRevision, ...(Array.isArray(e.step.compatibleRevisions) ? e.step.compatibleRevisions : [])];
  const allCards = m => m.decks.flatMap(deck => deck.cartes.map(card => ({ deck, card, status: status(cardKey(deck, card), [deck.revs.get(card.id)]) })));
  const cardItem = x => ({ t: 'c', d: x.deck.key, i: x.card.id });
  const qcmItem = e => ({ t: 'q', e: e.q.id, s: e.step.id, o: S.fixedOrder?.(e.step) || shuffled(e.step.choices.map(c => c.id)) });
  // « À revoir » de l'accueil : cartes (révision courante) et QCM ratés dans les séries, sans charger les banques.
  function dueCount(m) {
    let n = allCards(m).filter(x => x.status.wrong).length;
    if (m.qcm) for (const key of events().keys()) if (key.startsWith('qcm/' + m.qcm.id + '/') && status(key).wrong) n++;
    return n;
  }

  // ---------- Composition d'une série ----------
  // Répartit les types : on évite cinq schémas d'affilée.
  function varied(list) {
    const groups = new Map();
    for (const x of shuffled(list)) { if (!groups.has(x.card.type)) groups.set(x.card.type, []); groups.get(x.card.type).push(x); }
    const out = [], queues = shuffled([...groups.values()]);
    while (queues.some(q => q.length)) for (const q of queues) if (q.length) out.push(q.shift());
    return out;
  }
  function interleave(cards, qcms) {
    if (!cards.length) return qcms;
    const out = [], gap = qcms.length ? Math.max(1, Math.ceil(cards.length / qcms.length)) : 0;
    let q = 0;
    cards.forEach((c, i) => { out.push(c); if (gap && (i + 1) % gap === 0 && q < qcms.length) out.push(qcms[q++]); });
    return out.concat(qcms.slice(q));
  }
  async function compose(m, mode) {
    const cards = allCards(m);
    const wantsQcm = m.qcm && prefs.qcm && ['serie', 'tout', 'revoir'].includes(mode);
    let pool = [];
    if (wantsQcm) {
      try { const b = await loadBank(m); pool = b.entries.map(e => ({ e, status: status(qcmKey(m, e), qcmRevs(e)) })); }
      catch (_) { toast('Les QCM sont indisponibles hors ligne ; série avec les cartes seules.'); }
    }
    const due = x => x.status.wrong, fresh = x => !x.status.seen;
    const oldest = list => [...list].sort((a, b) => a.status.last.localeCompare(b.status.last));
    if (mode === 'revoir') return interleave(varied(cards.filter(due)).map(cardItem), shuffled(pool.filter(due)).map(x => qcmItem(x.e)));
    if (mode === 'tout') {
      const extra = [...shuffled(pool.filter(due)), ...shuffled(pool.filter(fresh)), ...shuffled(pool.filter(x => !due(x) && !fresh(x)))].slice(0, Math.ceil(cards.length / 3));
      return interleave(varied(cards).map(cardItem), extra.map(x => qcmItem(x.e)));
    }
    if (mode !== 'serie') return shuffled(cards.filter(x => x.card.type === mode)).map(cardItem);
    // Les deux tiers de la série restent des cartes : une fois toutes vues, les plus anciennes reviennent.
    const first = [...shuffled(cards.filter(due)), ...varied(cards.filter(fresh)), ...oldest(cards.filter(x => !due(x) && !fresh(x)))];
    const qFirst = [...shuffled(pool.filter(due)), ...shuffled(pool.filter(fresh))];
    const picked = first.slice(0, SERIE - Math.min(Math.floor(SERIE / 3), qFirst.length));
    const qPicked = qFirst.slice(0, SERIE - picked.length);
    return interleave(shuffled(picked).map(cardItem), qPicked.map(x => qcmItem(x.e)));
  }
  async function start(id, mode) {
    const m = matiere(id); if (!m) return;
    const items = await compose(m, mode);
    if (!items.length) { toast(mode === 'revoir' ? 'Rien à revoir pour l’instant.' : 'Aucune carte pour ce choix.'); return; }
    session = { v: 1, m: id, mode, items, pos: 0, res: [] }; ui = null;
    writeJSON(SESSION_KEY, session);
    go('s');
  }
  const saveSession = () => writeJSON(SESSION_KEY, session);

  // ---------- Accueil des cartes ----------
  const TYPE_SHORT = { situation: 'Situations', auteur: 'Idée → nom', notion: 'Notions', definition: 'Définitions', paire: 'Notions voisines', guidee: 'Réponses complètes', liste: 'À écrire', copie: 'Copies à corriger', schema: 'Schémas', exercice: 'Exercices', geste: 'À la main' };
  function typesOf(m) {
    const out = new Map();
    for (const deck of m.decks) for (const c of deck.cartes) {
      if (!out.has(c.type)) out.set(c.type, { label: TYPE_SHORT[c.type] || deck.types[c.type].menu, n: 0 });
      out.get(c.type).n++;
    }
    const order = ['situation', 'auteur', 'notion', 'liste', 'definition', 'paire', 'exercice', 'copie', 'guidee', 'geste', 'schema'];
    return [...out].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
  }
  function resumeBlock() {
    const m = session && matiere(session.m);
    if (!m || session.pos >= session.items.length) return '';
    return `<button class="btn primary btn-large resume" data-a="resume"><span aria-hidden="true">▶</span> Reprendre · ${esc(m.titre)} ${session.pos + 1}/${session.items.length}</button>`;
  }
  const switchRow = (key, title, help) => `<button type="button" class="switch-row" role="switch" aria-checked="${!!prefs[key]}" data-pref="${key}"><span class="switch-text"><span class="switch-title">${title}</span><span class="switch-help">${help}</span></span><span class="switch-track" aria-hidden="true"><span class="switch-knob"></span></span></button>`;
  function hub(focusId) {
    const cards = catalogue.map(m => {
      const list = allCards(m), seen = list.filter(x => x.status.seen).length, due = dueCount(m);
      return `<article class="course-card carte-matiere" id="m-${esc(m.id)}" tabindex="-1">
        <h2>${esc(m.titre)}</h2>${m.exam ? `<p class="exam-line">${esc(m.exam.texte)}</p>` : ''}
        <p class="help-text">${seen} carte${seen > 1 ? 's' : ''} vue${seen > 1 ? 's' : ''} sur ${list.length}${due ? ' · <strong>' + due + ' à revoir</strong>' : ''}</p>
        <span class="course-progress" aria-hidden="true"><span style="width:${list.length ? Math.round(100 * seen / list.length) : 0}%"></span></span>
        <button class="btn primary btn-large" data-start="${esc(m.id)}:serie"><span aria-hidden="true">▶</span> Série de ${SERIE}</button>
        <p class="help-text">Les « à revoir » d’abord, puis du nouveau${m.qcm && prefs.qcm ? ', avec quelques ' + esc(m.qcm.nom || 'QCM') : ''}.</p>
        <div class="chips carte-chips" role="group" aria-label="Choisir quoi réviser en ${esc(m.titre)}">
          <button class="chip" data-start="${esc(m.id)}:tout">Tout (${list.length})</button>
          ${typesOf(m).map(([type, t]) => `<button class="chip" data-start="${esc(m.id)}:${esc(type)}">${esc(t.label)} (${t.n})</button>`).join('')}
          <button class="chip chip-revoir" data-start="${esc(m.id)}:revoir" ${due ? '' : 'disabled'}>À revoir (${due})</button>
        </div></article>`;
    }).join('');
    const notes = catalogue.map(m => m.decks.map(d => `<h3>${esc(d.titre.replace(/^Essai\s*:\s*/, ''))}</h3>${[...(d.intro || []), ...(d.pied || [])].map(p => `<p>${md(p)}</p>`).join('')}`).join('')).join('');
    app.innerHTML = `<div class="page cartes-page">
      <header class="site-header cartes-top"><a class="btn ghost focus-back" href="index.html"><span aria-hidden="true">‹</span> Matières</a></header>
      <h1 class="hero-title" tabindex="-1">Cartes à réponse cachée</h1>
      <p class="help-text">Réponds avec tes mots, ouvre la réponse, puis dis si tu savais.</p>
      ${resumeBlock()}
      <div class="exercise-grid">${cards}</div>
      <section class="qcm-settings carte-reglages" aria-label="Réglages">
        ${switchRow('qcm', 'Mélanger des QCM', 'Ajoute des QCM essentiels du site aux séries')}
        ${switchRow('guide', 'Réponse guidée', 'Situations : une partie à la fois, avec ✓ ou ✗')}
      </section>
      <p class="notice">Cartes d’entraînement, non officielles. Si tu doutes, ton bloc de révision fait foi.</p>
      <details class="carte-consignes"><summary>Consignes d’examen et sources</summary>${notes}</details>
      <section class="settings-card"><h2>Sauvegarde des cartes</h2><p class="help-text">Tes réponses aux cartes restent sur cet appareil, à part des QCM.</p><div class="actions"><button class="btn secondary" data-a="backup">Télécharger</button><button class="btn secondary" data-a="import">Importer</button><input type="file" id="backup-file" accept=".json,application/json" hidden></div></section>
    </div>`;
    const target = focusId && document.getElementById('m-' + focusId);
    if (target) { target.scrollIntoView({ block: 'start' }); target.focus({ preventScroll: true }); }
    else window.scrollTo(0, 0);
  }

  // ---------- Série ----------
  function current() {
    const m = matiere(session.m), item = session.items[session.pos];
    if (!item) return null;
    if (item.t === 'c') {
      const deck = deckOf(m, item.d), card = deck?.cards.get(item.i);
      return card ? { m, item, deck, card, key: cardKey(deck, card), rev: deck.revs.get(card.id) } : null;
    }
    const b = banks.get(m.id), e = b?.byId.get(item.e + '|' + item.s);
    return e ? { m, item, b, e, key: qcmKey(m, e), rev: e.q.qcmRevision } : null;
  }
  const steps = card => {
    if (Array.isArray(card.etapes) && card.etapes.length > 1) return { steps: card.etapes, extras: card.reponse || [] };
    if (card.type !== 'situation' || !card.reponse) return null;
    const extra = ([title]) => /^(Se défend|Autre réponse|Le piège)/i.test(title);
    const list = card.reponse.filter(x => !extra(x));
    return list.length > 1 ? { steps: list, extras: card.reponse.filter(extra) } : null;
  };
  const promptOf = title => String(title).split(/\s*:/)[0];
  const block = ([title, body], mark) => `<h3>${esc(title)}${mark === undefined ? '' : mark ? ' <span class="mark ok">✓ Je l’avais</span>' : ' <span class="mark ko">✗ Pas complet</span>'}</h3>${Array.isArray(body) ? '<ul>' + body.map(x => '<li>' + md(x) + '</li>').join('') + '</ul>' : '<p>' + md(body) + '</p>'}`;
  const checklist = card => Array.isArray(card.coche) ? `<h3>Relis ta réponse</h3><div class="coche">${card.coche.map(x => `<label><input type="checkbox"><span>${md(x)}</span></label>`).join('')}</div><p class="help-text">Un repère pour te relire, pas les critères de l’examen.</p>` : '';
  const retain = card => card.retenir ? `<aside class="retain-box"><p class="retain-kicker">À retenir</p><p class="retain-text">${md(card.retenir)}</p></aside>` : '';
  const source = card => `<p class="help-text carte-source">Source : ${esc(card.source || 'non indiquée')}${card.bloc ? ' · bloc : ' + esc(card.bloc) : ''}</p>`;
  const selfBar = (suggest) => `<div class="carte-bar" role="group" aria-label="Est-ce que tu savais ?"><button type="button" class="btn non${suggest === false ? ' suggere' : ''}" data-a="non"><span aria-hidden="true">✗</span> À revoir</button><button type="button" class="btn oui${suggest === true ? ' suggere' : ''}" data-a="oui"><span aria-hidden="true">✓</span> Je savais</button></div>`;
  const oneBar = (action, label, extra = '') => `<div class="carte-bar">${extra}<button type="button" class="btn primary" data-a="${action}">${label}</button></div>`;
  function topBar(m, counter) {
    const n = session.items.length;
    return `<header class="qcm-focus-header"><button class="btn ghost focus-back" data-a="quit"><span aria-hidden="true">‹</span> Arrêter</button><span class="question-counter">${esc(m.titre)} · ${counter}</span>${session.pos > 0 ? '<button class="btn secondary" data-a="prev" aria-label="Carte précédente">‹ Préc.</button>' : ''}<span class="focus-progress" aria-hidden="true"><span style="width:${Math.round(100 * Math.min(session.pos + 1, n) / n)}%"></span></span></header>`;
  }
  function newUI(c) {
    const answered = session.res[session.pos] !== undefined;
    const u = { pos: session.pos, revealed: answered && c.item.t === 'c', guide: false };
    if (c.item.t !== 'c') return u;
    u.guide = !c.card.schema && !answered && !!steps(c.card) && (prefs.guide || Array.isArray(c.card.etapes));
    if (u.guide) { u.step = 0; u.open = false; u.marks = []; }
    if (c.card.schema) {
      const boites = c.card.schema.boites;
      Object.assign(u, { mode: 'place', pick: null, shown: answered ? new Set(boites.keys()) : givenBoxes(boites), placed: {}, ok: null, zoom: false, pool: shuffled(boites.filter(b => !b.donne).map(boxLabel)) });
    }
    return u;
  }
  function renderSession({ focus } = {}) {
    if (!session) { go(''); return; }
    if (session.pos >= session.items.length) { renderEnd(); return; }
    const c = current();
    if (!c) { session.items.splice(session.pos, 1); session.res.splice(session.pos, 1); saveSession(); return renderSession(); }
    if (!ui || ui.pos !== session.pos) ui = newUI(c);
    writeJSON(LAST_KEY, { href: 'cartes.html#s', label: 'Cartes · ' + c.m.titre + ' · ' + (session.pos + 1) + '/' + session.items.length });
    app.innerHTML = `<div class="page qcm-focus cartes-page">${topBar(c.m, (session.pos + 1) + ' / ' + session.items.length)}<article class="carte">${c.item.t === 'q' ? qcmView(c) : cardView(c)}</article>${c.item.t === 'q' ? qcmBar() : cardBar(c)}</div>`;
    if (c.card?.schema) drawSchema(c);
    if (focus) {
      const node = document.querySelector(focus);
      if (node) { node.focus({ preventScroll: true }); node.scrollIntoView({ block: focus === '.qcm-verdict' ? 'nearest' : 'start' }); }
    } else window.scrollTo(0, 0);
  }
  // Une réponse guidée dit dès le début que sa réponse est proposée, avec ou sans situation.
  const origineOf = card => [card.origine, card.type === 'guidee' && !/propos/i.test(card.origine || '') ? 'Réponse proposée pour l’entraînement : ce n’est pas un barème.' : ''].filter(Boolean).join(' ');
  function cardView(c) {
    const { card, deck } = c, type = deck.types[card.type], origine = origineOf(card);
    const head = `<p class="carte-type">${esc(type.nom)}</p>${card.situation ? `<div class="exercise-context carte-situation">${md(card.situation)}</div>` : ''}${origine ? `<p class="help-text carte-origine">${esc(origine)}</p>` : ''}<h2 class="carte-question${card.schema ? ' de-schema' : ''}">${md(card.question)}</h2>${card.copie ? `<p class="help-text carte-origine"><strong>La copie</strong> (inventée, avec une erreur ou un manque) :</p><blockquote class="carte-copie">${md(card.copie)}</blockquote>` : ''}`;
    if (card.schema) return head + schemaView(c);
    if (ui.guide) return head + guideView(c);
    const answered = session.res[session.pos];
    return head + (ui.revealed
      ? `${c.item.txt ? `<p class="help-text">Ta réponse : ${esc(c.item.txt)}</p>` : ''}<section class="carte-reponse" tabindex="-1" aria-label="Réponse">${[...(card.etapes || []), ...(card.reponse || []), ...(card.liste ? [['Réponse', card.liste.elements.map(e => '**' + e.t + '** : ' + e.d)]] : [])].map(x => block(x)).join('')}${checklist(card)}${retain(card)}${source(card)}${answered === undefined ? '' : `<p class="help-text">Déjà répondu : ${answered ? '« Je savais »' : '« À revoir »'}. Un nouveau choix le remplace.</p>`}</section>`
      : `<label class="help-text" for="carte-reponse">Réponds à voix haute, sur papier ou ici :</label><textarea class="feedback-textarea" id="carte-reponse" rows="3" maxlength="4000">${esc(c.item.txt || '')}</textarea>`);
  }
  function guideView(c) {
    const g = steps(c.card), n = g.steps.length;
    const done = g.steps.slice(0, ui.step).map((s, i) => block(s, ui.marks[i])).join('');
    if (ui.step >= n) return `<section class="carte-reponse" tabindex="-1" aria-label="Réponse">${done}${g.extras.map(x => block(x)).join('')}${checklist(c.card)}${retain(c.card)}${source(c.card)}<p role="status"><strong>${ui.marks.filter(Boolean).length} partie${ui.marks.filter(Boolean).length > 1 ? 's' : ''} sur ${n}.</strong></p></section>`;
    const step = g.steps[ui.step], title = Array.isArray(c.card.etapes) ? step[0] : promptOf(step[0]) + ' ?';
    return `${done ? `<section class="carte-reponse">${done}</section>` : ''}<section class="guide-step" tabindex="-1"><p class="guide-count">Partie ${ui.step + 1} sur ${n}</p>${ui.open ? `<div class="carte-reponse">${block(step)}</div>` : `<label class="guide-prompt" for="carte-etape">${esc(title)}</label><textarea class="feedback-textarea" id="carte-etape" rows="2" maxlength="2000">${esc(c.item.steps?.[ui.step] || '')}</textarea>`}</section>`;
  }
  function cardBar(c) {
    if (c.card.schema) return schemaBar(c);
    if (ui.guide) {
      const n = steps(c.card).steps.length;
      if (ui.step >= n) return selfBar(ui.marks.every(Boolean));
      if (!ui.open) return oneBar('step-open', 'Voir cette partie');
      return `<div class="carte-bar" role="group" aria-label="Cette partie"><button type="button" class="btn non" data-a="step-ko"><span aria-hidden="true">✗</span> Pas complet</button><button type="button" class="btn oui" data-a="step-ok"><span aria-hidden="true">✓</span> Je l’avais</button></div>`;
    }
    return ui.revealed ? selfBar() : oneBar('reveal', 'Voir la réponse');
  }

  // ---------- QCM dans la série ----------
  function qcmView(c) {
    const { e, b, item } = c, { q, step } = e, chosen = item.c;
    const answered = chosen !== undefined;
    const correct = step.choices.find(x => x.id === step.correctId), picked = step.choices.find(x => x.id === chosen);
    const course = b.groups.get(q.courseGroupKey);
    const order = S.fixedOrder?.(step) || item.o.filter(id => step.choices.some(x => x.id === id));
    const attente = b.attentes.get(step.attenteId);
    return `<p class="carte-type">QCM${course ? ' · ' + esc(course) : ''}</p>${step.requiresContext && q.context ? `<div class="exercise-context carte-situation exercise-text">${md(q.context)}</div>` : ''}<h2 class="carte-question">${md(step.prompt)}</h2>
      <div class="qcm-choices">${order.map((id, i) => { const x = step.choices.find(y => y.id === id), letter = String.fromCharCode(65 + i); const good = answered && id === step.correctId, bad = answered && id === chosen && !good; return `<button type="button" class="qcm-choice${good ? ' qcm-correct' : bad ? ' qcm-incorrect' : ''}" data-choice="${esc(id)}" ${answered ? 'disabled' : ''} aria-label="${good ? 'Bonne réponse : ' : bad ? 'Ton choix, faux : ' : ''}${letter}. ${esc(x.text.replace(/\*\*/g, ''))}"><span class="choice-letter" aria-hidden="true">${letter}</span><span class="choice-body">${good ? `<span class="choice-tag good"><span aria-hidden="true">✓</span> ${chosen === id ? 'Ta réponse · Juste' : 'Bonne réponse'}</span>` : bad ? '<span class="choice-tag bad"><span aria-hidden="true">✗</span> Ta réponse · Fausse</span>' : ''}<span class="choice-text">${md(x.text)}</span></span></button>`; }).join('')}</div>
      ${answered ? `<div class="qcm-verdict ${picked?.id === step.correctId ? 'is-good' : 'is-bad'}" role="status" tabindex="-1"><strong class="verdict-title"><span class="verdict-icon" aria-hidden="true">${picked?.id === step.correctId ? '✓' : '✗'}</span> ${picked?.id === step.correctId ? 'Bonne réponse.' : 'À reprendre.'}</strong><p class="exercise-text">${md(correct.explanation)}</p>${picked && picked.id !== step.correctId ? `<p class="exercise-text"><strong>Ton choix :</strong> ${md(picked.explanation)}</p>` : ''}</div>${attente?.savoir || step.appui ? `<aside class="retain-box">${step.appui ? `<p class="retain-kicker">Auteur·e et concept</p><p class="retain-text retain-appui">${md(step.appui)}</p>` : ''}${attente?.savoir ? `<p class="retain-kicker">Savoir visé</p><p class="retain-label">${esc(attente.label)}</p><p class="retain-kicker">À retenir</p><p class="retain-text">${md(attente.savoir)}</p>` : ''}</aside>` : ''}<p class="carte-lien"><a href="${esc(c.m.qcm.page)}#${encodeURIComponent(q.id + '~' + step.id)}">Ouvrir dans les QCM pour donner un avis ou signaler un problème</a></p>` : ''}`;
  }
  function qcmBar() {
    return session.items[session.pos].c === undefined ? '' : oneBar('next', session.pos + 1 < session.items.length ? 'Suivante →' : 'Voir le bilan →');
  }

  // ---------- Fin ----------
  function renderEnd() {
    const m = matiere(session.m);
    const answered = session.res.filter(x => x !== undefined && x !== null), ok = answered.filter(Boolean).length;
    const missed = session.items.map((item, i) => ({ item, ok: session.res[i] })).filter(x => x.ok === false).map(({ item }) => {
      if (item.t === 'c') { const d = deckOf(m, item.d), c = d?.cards.get(item.i); return c ? `<li>${esc(c.notion)} <span class="help-text">(${esc(c.bloc || d.titre)})</span></li>` : ''; }
      const e = banks.get(m.id)?.byId.get(item.e + '|' + item.s);
      return e ? `<li>QCM : ${md(e.step.prompt)}</li>` : '';
    }).join('');
    try { if (readJSON(LAST_KEY, {}).href === 'cartes.html#s') localStorage.removeItem(LAST_KEY); } catch (_) { /* sans effet */ }
    app.innerHTML = `<div class="page qcm-focus cartes-page"><header class="qcm-focus-header"><button class="btn ghost focus-back" data-a="quit"><span aria-hidden="true">‹</span> Cartes</button><span class="question-counter">${esc(m.titre)}</span></header>
      <section class="review-summary" tabindex="-1"><h1>Série terminée</h1><span class="summary-score">${ok} / ${answered.length}</span><p>${ok === answered.length ? 'Tout était su.' : plural(answered.length - ok, 'élément') + ' à revoir. Ils reviendront en tête de la prochaine série.'}</p></section>
      ${missed ? `<section class="settings-card"><h2>À revoir dans ton bloc</h2><ul>${missed}</ul></section>` : ''}
      <div class="actions carte-fin">${missed ? '<button class="btn secondary" data-a="redo">Refaire ces éléments</button>' : ''}<button class="btn primary" data-start="${esc(m.id)}:serie">Encore une série</button></div></div>`;
    window.scrollTo(0, 0);
    document.querySelector('.review-summary').focus({ preventScroll: true });
  }
  function answer(ok) {
    const c = current(); if (!c) return;
    record(c.key, c.rev, ok);
    if (session.res[session.pos] == null) window.HEPUsage?.reponse();
    session.res[session.pos] = ok; session.pos++; ui = null; saveSession();
    renderSession();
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
    return lines.map(l => { y += size(l) * 1.18 * k; return `<text x="${cx}" y="${(y - size(l) * 0.28 * k).toFixed(1)}" font-size="${(size(l) * k).toFixed(1)}" font-weight="${l.bold ? 700 : 400}" text-anchor="middle">${esc(l.t)}</text>`; }).join('');
  }
  // Le mot d'une flèche (`lien` : « Expert → Médiation ») se place comme une case ; il est posé sur le trait, en italique.
  function lienText(box, label) {
    let size = 12, lines;
    do { size -= 0.5; lines = wrap(label, box.w - 6, size, false); } while (size > 9 && (lines.length * size * 1.16 > box.h - 4 || lines.some(l => width(l.t, size) > box.w - 5)));
    const y = box.y + box.h / 2 - lines.length * size * 1.16 / 2;
    return lines.map((l, i) => `<text x="${box.x + box.w / 2}" y="${(y + (i + 0.8) * size * 1.16).toFixed(1)}" font-size="${size}" font-style="italic" text-anchor="middle">${esc(l.t)}</text>`).join('');
  }
  function svg(schema) {
    let out = `<svg viewBox="0 0 360 ${+schema.h}" role="group" aria-label="${esc(schema.nom)}" style="font-family:${FONT.replace(/"/g, '&quot;')}"><defs><marker id="fl" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="#3a4454"/></marker></defs>`;
    for (const f of schema.fleches || []) {
      out += `<path d="${esc(f.d)}" fill="none" stroke="${esc(f.c || '#3a4454')}" stroke-width="1.6"${f.p ? ' stroke-dasharray="5 4"' : ''}${f.sans ? '' : ' marker-end="url(#fl)"'}/>`;
      (f.t || []).forEach((t, i) => { out += `<text x="${+f.x}" y="${+f.y + i * 14}" font-size="13" font-style="italic" text-anchor="${esc(f.a || 'middle')}">${esc(t)}</text>`; });
    }
    for (const t of schema.textes || []) out += `<text x="${+t.x}" y="${+t.y}" font-size="${+(t.s || 13)}" font-weight="${t.b ? 700 : 400}" text-anchor="${esc(t.a || 'middle')}">${esc(t.t)}</text>`;
    schema.boites.forEach((box, i) => {
      const shown = ui.shown.has(i), placed = ui.placed[i], ok = ui.ok?.[i];
      const stroke = ok === true ? '#15803d' : ok === false ? '#c62828' : placed !== undefined && !shown ? '#1f55d6' : '#3a4454';
      const fill = shown ? box.c || '#ffffff' : '#ffffff';
      let inner;
      if (box.lien && (shown || placed !== undefined)) inner = lienText(box, shown ? boxLabel(box) : placed);
      else if (shown) inner = boxText(box, box.l.map(l => l[0] === '#' ? { t: l.slice(1), bold: true } : { t: l, bold: false }));
      else if (placed !== undefined) inner = boxText(box, wrap(placed, box.w - 12, 14.5));
      else inner = `<text x="${box.x + box.w / 2}" y="${box.y + box.h / 2 + 8}" font-size="22" font-weight="700" text-anchor="middle">${i + 1}</text>`;
      const label = (box.lien ? 'Flèche ' : 'Case ') + (i + 1) + (box.lien && !shown ? ', ' + box.lien : '') + (shown ? ' : ' + boxFull(box) : placed !== undefined ? ' : tu as placé ' + placed : ', cachée') + (ok === true ? ', juste' : ok === false ? ', fausse' : '');
      out += box.donne ? `<g class="boite fixe" aria-label="${esc((box.lien ? 'Flèche donnée : ' : 'Case donnée : ') + boxFull(box))}">` : `<g class="boite" data-box="${i}" tabindex="0" role="button" aria-label="${esc(label)}">`;
      out += `<rect x="${+box.x}" y="${+box.y}" width="${+box.w}" height="${+box.h}" rx="${+(box.r || 9)}" fill="${esc(fill)}" stroke="${box.lien && shown && ok === undefined ? 'none' : stroke}" stroke-width="${ok === undefined ? 1.4 : 3}"${shown || placed !== undefined ? '' : ' stroke-dasharray="5 4"'}/>${inner}`;
      if (ok !== undefined) out += `<circle cx="${box.x + box.w - 4}" cy="${box.y + 4}" r="9" fill="${stroke}"/><text x="${box.x + box.w - 4}" y="${box.y + 8.5}" font-size="13" font-weight="700" text-anchor="middle" style="fill:#fff">${ok ? '✓' : '✗'}</text>`;
      out += '</g>';
    });
    return out + '</svg>';
  }
  const schemaDone = c => ui.shown.size >= c.card.schema.boites.length;
  function schemaStatus(c) {
    const given = givenBoxes(c.card.schema.boites).size, n = c.card.schema.boites.length - given;
    if (ui.ok) {
      const good = Object.values(ui.ok).filter(Boolean).length;
      const wrong = Object.entries(ui.placed).filter(([i]) => !ui.ok[i]).map(([i, label]) => `« ${esc(label)} » en case ${+i + 1}`);
      return `${good} case${good > 1 ? 's' : ''} bien placée${good > 1 ? 's' : ''} sur ${n}.${good < n ? ' Chaque case montre maintenant la bonne réponse.' : ''}${wrong.length ? ' Tu avais mis : ' + wrong.join(' ; ') + '.' : ''}`;
    }
    if (schemaDone(c)) return 'Schéma complet.';
    if (ui.mode === 'place') return `${ui.pick ? `« ${esc(ui.pick)} » choisi : touche sa case.` : 'Touche un mot puis sa case, ou fais-le glisser.'} ${Object.keys(ui.placed).length} / ${n} placés.`;
    return `Dis-le d’abord de tête, puis touche une case. ${ui.shown.size - given} / ${n}`;
  }
  function schemaView(c) {
    const mode = (value, title) => `<button type="button" class="segment" data-mode="${value}" aria-pressed="${ui.mode === value}">${title}</button>`;
    return `${schemaDone(c) && !ui.ok ? '' : `<div class="segmented schema-modes" role="group" aria-label="Façon de reconstruire">${mode('place', 'Placer les mots')}${mode('reveal', 'Révéler')}</div>`}
      <p class="schema-status" id="schema-status" role="status">${schemaStatus(c)}</p>
      <div class="schema-paper${ui.zoom ? ' zoom' : ''}" id="schema-paper"></div>
      ${wordBank(c)}
      <div class="schema-tools"><button type="button" class="btn secondary" data-a="zoom" aria-pressed="${ui.zoom}">${ui.zoom ? 'Vue entière' : 'Agrandir'}</button>${ui.shown.size > givenBoxes(c.card.schema.boites).size ? '<button type="button" class="btn secondary" data-a="hide-all">Recommencer vide</button>' : ''}</div>
      ${schemaDone(c) ? `<section class="carte-reponse" tabindex="-1" aria-label="Correction">${retain(c.card)}<details class="schema-texte"><summary>Le schéma en texte</summary><ol>${c.card.schema.boites.map(b => `<li>${esc(boxFull(b))}</li>`).join('')}</ol></details>${source(c.card)}</section>` : ''}`;
  }
  // Mots pas encore placés, sous le schéma ; on en touche un puis sa case, ou on le fait glisser.
  function wordBank(c) {
    if (ui.mode !== 'place' || schemaDone(c)) return '';
    const left = [...ui.pool];
    for (const label of Object.values(ui.placed)) { const at = left.indexOf(label); if (at >= 0) left.splice(at, 1); }
    return left.length ? `<div class="mots-banque" role="group" aria-label="Mots à placer">${left.map(label => `<button type="button" class="btn secondary" data-pick="${esc(label)}" aria-pressed="${ui.pick === label}">${esc(label)}</button>`).join('')}</div>` : '';
  }
  // Petit écran : dès qu'on prend un mot, le schéma monte en haut de la page.
  function showPaper() {
    const paper = document.getElementById('schema-paper');
    const head = document.querySelector('.qcm-focus-header');
    const delta = paper && head ? paper.getBoundingClientRect().top - head.getBoundingClientRect().height : 0;
    if (delta > innerHeight * 0.15) window.scrollBy({ top: delta, behavior: 'instant' });
  }
  function placeWord(box, label) {
    const c = current(); if (!c?.card?.schema || c.card.schema.boites[box].donne) return;
    // Un mot n'est qu'à un endroit à la fois : s'il en reste un exemplaire dans la réserve, on ne déplace rien.
    const count = list => list.filter(x => x === label).length;
    const others = Object.entries(ui.placed).filter(([i, x]) => x === label && +i !== box);
    if (count(others.map(([, x]) => x)) >= count(ui.pool)) delete ui.placed[others[0][0]];
    ui.placed[box] = label; ui.pick = null; refreshSchema(box);
  }
  function drawSchema(c) {
    const paper = document.getElementById('schema-paper');
    paper.innerHTML = svg(c.card.schema);
  }
  function schemaBar(c) {
    if (schemaDone(c)) return selfBar(ui.ok ? Object.values(ui.ok).every(Boolean) : undefined);
    if (ui.mode === 'place') return `<div class="carte-bar"><button type="button" class="btn secondary" data-a="show-all">Tout montrer</button><button type="button" class="btn primary" data-a="check" ${Object.keys(ui.placed).length ? '' : 'disabled'}>Vérifier</button></div>`;
    return `<div class="carte-bar"><button type="button" class="btn secondary" data-a="show-all">Tout montrer</button><button type="button" class="btn primary" data-a="show-next">Case suivante</button></div>`;
  }
  // Redessine sans remonter en haut de page ; garde le défilement du schéma agrandi.
  function refreshSchema(focusBox) {
    const paper = document.getElementById('schema-paper'), left = paper?.scrollLeft || 0, top = paper?.scrollTop || 0, y = window.scrollY;
    const c = current();
    app.querySelector('.carte').innerHTML = cardView(c);
    app.querySelector('.carte-bar').outerHTML = schemaBar(c);
    drawSchema(c);
    const next = document.getElementById('schema-paper'); next.scrollLeft = left; next.scrollTop = top; window.scrollTo(0, y);
    if (focusBox !== undefined) next.querySelector(`[data-box="${focusBox}"]`)?.focus({ preventScroll: true });
  }
  function touchBox(i) {
    const c = current(); if (!c?.card?.schema) return;
    if (ui.mode === 'place' && !schemaDone(c)) {
      if (c.card.schema.boites[i].donne) return;
      if (ui.pick) return placeWord(i, ui.pick);
      if (ui.placed[i] === undefined) return;
      delete ui.placed[i]; return refreshSchema(i);
    }
    if (ui.ok) return;
    if (ui.shown.has(i)) ui.shown.delete(i); else ui.shown.add(i);
    refreshSchema(i);
  }
  let dragged = 0;
  app.addEventListener('pointerdown', event => {
    const chip = event.target.closest?.('[data-pick]');
    if (!chip || !event.isPrimary || event.button > 0) return;
    const label = chip.dataset.pick, x = event.clientX, y = event.clientY;
    let ghost = null;
    chip.setPointerCapture(event.pointerId);
    const move = e => {
      if (!ghost && Math.hypot(e.clientX - x, e.clientY - y) < 8) return;
      if (!ghost) { ghost = document.createElement('div'); ghost.className = 'mot-glisse'; ghost.textContent = label; document.body.appendChild(ghost); showPaper(); }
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
  app.addEventListener('click', async event => {
    const boxNode = event.target.closest?.('[data-box]');
    if (boxNode) return touchBox(+boxNode.dataset.box);
    const button = event.target.closest('button'); if (!button || button.disabled) return;
    const d = button.dataset;
    if (d.start) { const [id, mode] = d.start.split(':'); return start(id, mode); }
    if (d.pref) { prefs[d.pref] = !prefs[d.pref]; writeJSON(PREFS_KEY, prefs); const y = window.scrollY; hub(); window.scrollTo(0, y); document.querySelector(`[data-pref="${d.pref}"]`)?.focus({ preventScroll: true }); return; }
    if (d.pick !== undefined) {
      if (Date.now() - dragged < 400) return;
      ui.pick = ui.pick === d.pick ? null : d.pick;
      refreshSchema();
      if (ui.pick) showPaper();
      return void [...app.querySelectorAll('[data-pick]')].find(b => b.dataset.pick === d.pick)?.focus({ preventScroll: true });
    }
    if (d.mode) { ui.mode = d.mode; ui.pick = null; ui.ok = null; ui.shown = givenBoxes(current().card.schema.boites); ui.placed = {}; return refreshSchema(); }
    const c = session && session.pos < session.items.length ? current() : null;
    if (d.choice !== undefined && c?.item.t === 'q') {
      if (c.item.c !== undefined) return;
      c.item.c = d.choice;
      const ok = d.choice === c.e.step.correctId;
      record(c.key, c.rev, ok); session.res[session.pos] = ok; saveSession(); window.HEPUsage?.reponse();
      return renderSession({ focus: '.qcm-verdict' });
    }
    switch (d.a) {
      case 'resume': return go('s');
      case 'quit': return go('');
      case 'prev': session.pos = Math.max(0, session.pos - 1); ui = null; saveSession(); return renderSession();
      case 'next': session.pos++; ui = null; saveSession(); return renderSession();
      case 'oui': return answer(true);
      case 'non': return answer(false);
      case 'reveal': ui.revealed = true; return renderSession({ focus: '.carte-reponse' });
      case 'step-open': ui.open = true; return renderSession({ focus: '.guide-step' });
      case 'step-ok': case 'step-ko':
        ui.marks[ui.step] = d.a === 'step-ok'; ui.step++; ui.open = false;
        return renderSession({ focus: ui.step >= steps(c.card).steps.length ? '.carte-reponse' : '.guide-step' });
      case 'show-next': {
        const i = c.card.schema.boites.findIndex((_, n) => !ui.shown.has(n));
        if (i < 0) return;
        ui.shown.add(i); refreshSchema();
        document.querySelector(`#schema-paper [data-box="${i}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        return;
      }
      case 'show-all': ui.pick = null; c.card.schema.boites.forEach((_, i) => ui.shown.add(i)); return refreshSchema();
      case 'hide-all': ui.shown = givenBoxes(c.card.schema.boites); ui.pick = null; ui.placed = {}; ui.ok = null; return refreshSchema();
      case 'check': {
        ui.ok = Object.fromEntries(c.card.schema.boites.map((box, i) => [i, box.donne ? undefined : ui.placed[i] === boxLabel(box)]).filter(([, v]) => v !== undefined));
        c.card.schema.boites.forEach((_, i) => ui.shown.add(i));
        return refreshSchema();
      }
      case 'zoom': ui.zoom = !ui.zoom; return refreshSchema();
      case 'close-dialog': return button.closest('dialog')?.close();
      case 'redo': {
        const again = session.items.filter((_, i) => session.res[i] === false).map(item => { const copy = { ...item }; delete copy.c; delete copy.txt; delete copy.steps; return copy; });
        session = { ...session, items: shuffled(again), pos: 0, res: [] }; ui = null; saveSession(); return renderSession();
      }
      case 'backup': return download('HEP-cartes-sauvegarde.json', { ...repo.state, scope: SCOPE });
      case 'import': return document.getElementById('backup-file').click();
    }
  });
  app.addEventListener('keydown', event => {
    const box = event.target.closest?.('[data-box]');
    if (box && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); touchBox(+box.dataset.box); }
  });
  app.addEventListener('input', event => {
    if (!session) return;
    const item = session.items[session.pos];
    if (event.target.id === 'carte-reponse') { item.txt = event.target.value; saveSession(); }
    if (event.target.id === 'carte-etape') { item.steps = { ...item.steps, [ui.step]: event.target.value }; saveSession(); }
  });
  app.addEventListener('change', async event => {
    if (event.target.id !== 'backup-file') return;
    const file = event.target.files[0]; if (!file) return;
    try {
      if (file.size > 25 * 1024 * 1024) throw new Error('Ce fichier est trop volumineux.');
      const raw = JSON.parse(await file.text());
      if (raw.scope !== SCOPE) throw new Error('Choisis une sauvegarde des cartes (pas celle d’une collection de QCM).');
      repo.import(raw); index = null; hub(); toast('Sauvegarde des cartes réunie avec tes données.');
    } catch (error) { toast(error.message); }
  });

  // ---------- Navigation ----------
  function go(hash) { if (location.hash.slice(1) === hash) route(); else location.hash = hash; }
  async function route() {
    const hash = location.hash.slice(1);
    if (hash === 's') {
      session = session || readJSON(SESSION_KEY, null);
      if (!session || session.v !== 1 || !matiere(session.m) || !Array.isArray(session.items)) { session = null; return go(''); }
      if (session.items.some(x => x.t === 'q')) {
        try { await loadBank(matiere(session.m)); } catch (error) { toast(error.message); return go(''); }
      }
      ui = null; return renderSession();
    }
    session = readJSON(SESSION_KEY, null);
    if (session && (session.v !== 1 || !Array.isArray(session.items))) session = null;
    hub(hash);
  }
  window.addEventListener('hashchange', () => { if (catalogue.length) route(); });
  window.addEventListener('storage', event => {
    if (event.key !== STATE_KEY || !event.newValue) return;
    try { repo.ingest(JSON.parse(event.newValue)); index = null; if (location.hash !== '#s') hub(); } catch (_) { toast('La sauvegarde d’un autre onglet est illisible.'); }
  });
  (async () => {
    try {
      await loadCatalogue();
      await route();
      if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
    } catch (error) {
      app.innerHTML = `<section class="empty-state"><h1>Les cartes n’ont pas pu s’ouvrir.</h1><p>${esc(error.message)}</p><a href="index.html">Retour aux matières</a></section>`;
    }
  })();
}());
