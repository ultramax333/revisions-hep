// Avis pendant une série : un bloc ouvert sous la réponse (deux pouces, un message), avec les mêmes modules d'envoi que
// les pages QCM : pouces = quick-feedback-store.js + quick-feedback-send.js ; message = brouillon sur l'appareil, puis
// feedback-send.js. Cartes et schémas : collection « hep-cartes » du service, identifiant « paquet/carte ».
(function () {
  'use strict';
  const S = window.HEPStore;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const depot = cle => new S.Repository({ getItem: () => localStorage.getItem(cle), setItem: (_, value) => localStorage.setItem(cle, value) });
  const collection = scope => window.HEPSauvegarde.COLLECTIONS.find(c => c.scope === scope);
  const script = src => new Promise((ok, ko) => { const n = document.createElement('script'); n.src = src; n.onload = () => { n.remove(); ok(); }; n.onerror = () => { n.remove(); ko(new Error('Avis indisponibles : reconnecte-toi, puis réessaie.')); }; document.head.appendChild(n); });

  // quick-feedback-store.js sert une collection à la fois (window.QCM_COLLECTION) : un exemplaire par collection,
  // chargés un par un pour que chaque envoyeur garde le bon magasin.
  const modules = new Map(), CARTES = 'hep-cartes';
  // actuel : remet à jour le bloc affiché quand un avis change (envoi reçu, autre onglet).
  let file = Promise.resolve(), actuel = () => {};
  function avisDe(scope) {
    if (!modules.has(scope)) {
      const charge = file.then(async () => {
        window.QCM_COLLECTION = { id: scope };
        // Le numéro de version évite qu'une ancienne copie du navigateur refuse une collection ajoutée depuis.
        const version = '?v=' + encodeURIComponent(window.CONFIG?.APP_VERSION || '');
        try {
          await script('quick-feedback-store.js' + version); const store = window.HEPQuickStore;
          store.subscribe(() => actuel());
          await script('quick-feedback-send.js' + version); return { store, send: window.HEPQuickSend };
        } finally { delete window.QCM_COLLECTION; }
      });
      file = charge.catch(() => {});
      modules.set(scope, charge);
      charge.catch(() => modules.delete(scope));
    }
    return modules.get(scope);
  }
  // Au démarrage : les avis restés sur l'appareil repartent, sans ouvrir les pages QCM.
  function relancer(scopes) { if (window.indexedDB) scopes.forEach(scope => avisDe(scope).catch(() => {})); }

  // Contenus conservés, au format des pages QCM. Rien de caché n'est recopié.
  function capture({ q, step, ordre, choisi, reponse, sc, revele }) {
    const enonce = (step.ancienExamen ? 'Ancien examen' + (step.ancienExamen?.adapte === true ? ' · adapté' : '') + '\n\n' : '') + step.prompt;
    const texte = id => step.choices.find(c => c.id === id).text;
    const correct = step.choices.find(c => c.id === step.correctId);
    const lettre = id => String.fromCharCode(65 + ordre.indexOf(id));
    if (sc) return { question: 'Sans les choix\n\n' + enonce, answer: 'Ma réponse personnelle :\n' + (reponse || 'Réponse pensée ou non écrite.') + '\n\n' + (revele ? 'Réponse attendue :\n' + correct.text + '\n\n' + correct.explanation : 'Réponse attendue non affichée.'), hint: '', module: q.module || '', course: q.course || '' };
    const vus = ordre.filter(id => id === step.correctId || id === choisi);
    return { question: enonce + '\n\n' + ordre.map(id => lettre(id) + '. ' + texte(id)).join('\n'),
      answer: 'Mon choix : ' + (choisi ? lettre(choisi) + '. ' + texte(choisi) : 'aucun') + '\n\n' + (choisi ? vus.map(id => lettre(id) + '. ' + (id === step.correctId ? 'Bonne réponse. ' : '') + step.choices.find(c => c.id === id).explanation).join('\n\n') : 'Correction non affichée.'),
      hint: '', module: q.module || '', course: q.course || '' };
  }

  // La carte telle que le service la reçoit : « module » et « cours » y sont limités à 80 caractères.
  function captureCarte({ paquet, source, situation, question, copie, reponse }) {
    const morceaux = [situation, question, copie].filter(Boolean).map(x => Array.isArray(x) ? x.join('\n') : String(x));
    return { question: morceaux.join('\n\n').slice(0, 16000), answer: reponse, hint: '', module: ('Carte ' + paquet).slice(0, 80), course: source.slice(0, 80) };
  }

  const questionDe = (q, step) => ({ questionId: q.id + '::qcm::' + step.id, contentRevision: q.qcmRevision });
  const mode = s => s.question.startsWith('Sans les choix\n\n') ? 'sans-choix' : 'qcm';
  // L'avis donné avec les choix ne vaut pas pour la même question sans les choix, et inversement.
  const filActif = (store, state, vote, snap) => { const t = state.threads[store.keyOf(vote)]; return t && mode(t.current.snapshot) === mode(snap) ? t : null; };

  // Icônes dessinées pour le site (pouces, au trait).
  const trait = d => `<svg class="trait" viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/></svg>`;
  const POUCE = { up: trait('M4.75 7v6.25h-2V7h2Zm0 .2L7.4 2.1c.9-.1 1.6.6 1.6 1.6V6h3.3c.9 0 1.5.8 1.3 1.6l-1.1 4.6c-.2.6-.7 1.05-1.3 1.05H4.75'), down: trait('M4.75 9V2.75h-2V9h2Zm0-.2 2.65 5.1c.9.1 1.6-.6 1.6-1.6V10h3.3c.9 0 1.5-.8 1.3-1.6l-1.1-4.6c-.2-.6-.7-1.05-1.3-1.05H4.75') };
  const pouce = (v, nom) => `<button type="button" class="bt pouce" data-pouce="${v}" aria-pressed="false">${POUCE[v]}${nom}</button>`;

  // Le bloc ouvert sous la réponse : rien à toucher pour le faire apparaître.
  const zone = () => `<section class="boite avis" aria-label="Ton avis sur cette question"><div class="partie">
    <div class="duo" role="group" aria-label="Utile ou pas claire">${pouce('up', 'Utile')}${pouce('down', 'Pas claire')}</div>
    <div data-motifs role="group" aria-label="Pourquoi ? Un seul choix, facultatif" hidden></div>
    <p class="petit doux" data-pouce-etat role="status" hidden></p>
    <label class="champ"><span class="vh">Ton message à Maxim</span><textarea id="avis-texte" rows="2" maxlength="7900" placeholder="Ton message (facultatif)"></textarea></label>
    <p class="petit doux" data-envoi-etat role="status" hidden></p>
    <button type="button" class="bt large" data-envoyer disabled>Envoyer à Maxim</button>
    <p class="petit doux">Ton avis part à Maxim, avec un n° d’appareil.</p></div></section>`;

  // Message écrit : le brouillon est rangé sur l'appareil à chaque frappe, et ne part qu'au toucher du bouton.
  function brancherMessage(node, { repo, question, snap, envoi }) {
    const champ = node.querySelector('#avis-texte'), bouton = node.querySelector('[data-envoyer]'), etat = node.querySelector('[data-envoi-etat]');
    const dire = texte => { etat.textContent = texte; etat.hidden = !texte; };
    const saved = S.currentFeedback(repo.state, question, snap);
    const categorie = saved && !saved.deleted && saved.category || 'autre';
    let garde = saved && !saved.deleted ? saved : null, pret = garde, enCours = false;
    const proposer = () => { if (!enCours) { bouton.disabled = !pret; bouton.textContent = 'Envoyer à Maxim'; } };
    const recu = () => { bouton.disabled = true; bouton.textContent = 'Envoyé'; dire('Envoi reçu.'); };
    if (garde) champ.value = garde.comment;
    proposer();
    champ.addEventListener('input', () => {
      if (!champ.value && !garde) return;
      garde = repo.comment(question, categorie, champ.value, snap);
      pret = champ.value.trim() && !repo.warning ? garde : null;
      dire(repo.warning || (pret ? 'Brouillon gardé sur cet appareil.' : ''));
      proposer();
      window.HEPSauvegarde.planifier();
    });
    bouton.addEventListener('click', async () => {
      if (!pret || enCours) return;
      const sent = pret;
      enCours = true; bouton.disabled = true; bouton.textContent = 'Envoi en cours…'; dire('Envoi à Maxim en cours…');
      try {
        await window.HEPFeedbackSend.send(envoi(sent));
        enCours = false;
        if (pret === sent) recu();
        else { proposer(); dire('Le message envoyé a été reçu. Tes modifications restent à envoyer.'); }
      } catch (error) { enCours = false; bouton.disabled = !pret; bouton.textContent = 'Réessayer l’envoi'; dire(error.message); }
    });
    // La question revient à l'écran : un message déjà reçu ne se propose pas à nouveau.
    const initial = pret;
    if (initial) window.HEPFeedbackSend.inspect(envoi(initial)).then(r => { if (r.sent && pret === initial && !enCours) recu(); }).catch(() => {});
  }

  // Pouces : l'avis est gardé sur l'appareil, puis part tout seul. L'instantané est pris au toucher, avant toute attente.
  function brancherPouces(node, { banque, vote, instant }) {
    const boutons = node.querySelectorAll('[data-pouce]'), motifs = node.querySelector('[data-motifs]'), etat = node.querySelector('[data-pouce-etat]');
    const dire = texte => { etat.textContent = texte; etat.hidden = !texte; };
    const magasin = async () => {
      const { store } = await avisDe(banque);
      if (!motifs.firstChild) motifs.innerHTML = '<p class="petit doux">Pourquoi ? (facultatif)</p><div class="choix-puces">' + store.MOTIFS.map(m => `<button type="button" class="puce" data-motif="${esc(m)}" aria-pressed="false">${esc(m)}</button>`).join('') + '</div>';
      return store;
    };
    const montrer = async () => {
      const store = await magasin(), state = await store.read(), actif = filActif(store, state, vote, instant());
      boutons.forEach(b => b.setAttribute('aria-pressed', String(actif?.current.value === b.dataset.pouce)));
      const motif = actif ? store.splitComment(actif.current.comment).motif : '';
      motifs.hidden = actif?.current.value !== 'down';
      motifs.querySelectorAll('[data-motif]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.motif === motif)));
      if (actif) dire((actif.current.value === 'up' ? 'Utile. ' : 'Pas claire. ') + (store.currentReceived(state, actif) ? 'Avis reçu.' : 'Avis enregistré ici ; il part automatiquement à Maxim.'));
      return { store, actif };
    };
    actuel = () => { if (node.isConnected) montrer().catch(() => {}); };
    boutons.forEach(b => b.addEventListener('click', async () => {
      try {
        const snap = instant(), store = await magasin();
        await store.setVote(vote, b.dataset.pouce, snap); await montrer();
        // Les motifs apparaissent sur place : on les amène à la vue s'ils sont sous la barre.
        if (b.dataset.pouce === 'down' && node.isConnected) motifs.querySelector('[data-motif]:last-child')?.scrollIntoView({ block: 'nearest' });
      } catch (error) { dire(error.message); }
    }));
    motifs.addEventListener('click', async event => {
      const b = event.target.closest('[data-motif]'); if (!b) return;
      try {
        const { store, actif } = await montrer(); if (!actif) return;
        const parts = store.splitComment(actif.current.comment);
        await store.setComment(vote, actif.version, store.composeComment(parts.motif === b.dataset.motif ? '' : b.dataset.motif, parts.free)); await montrer();
      } catch (error) { dire(error.message); }
    });
    montrer().catch(error => dire(error.message));
  }

  function brancherQcm(node, donnees) {
    const { banque, q, step } = donnees(), vote = questionDe(q, step), question = { id: vote.questionId, contentRevision: vote.contentRevision };
    brancherPouces(node, { banque, vote, instant: () => capture(donnees()) });
    brancherMessage(node, { repo: depot(collection(banque).cle), question, snap: capture(donnees()),
      envoi: sent => ({ collection: banque, firstName: window.HEPFeedback.name(), feedback: { questionId: question.id, contentRevision: question.contentRevision, category: sent.category, comment: sent.comment, snapshot: sent.snapshot } }) });
  }

  // donnees() : { repo, paquet, carte, revision, source, situation, question, copie, reponse }
  function brancherCarte(node, donnees) {
    const x = donnees(), vu = captureCarte(x), vote = { questionId: x.paquet + '/' + x.carte, contentRevision: x.revision };
    // Le brouillon garde sa forme d'avant (sans « / » : store.js l'écarterait à la relecture) : les remarques déjà
    // écrites sur l'appareil restent lisibles. L'identifiant « paquet/carte » n'est mis qu'à l'envoi.
    const question = { id: 'carte:' + x.paquet + ':' + x.carte, contentRevision: x.revision };
    const snap = { question: x.question, answer: x.reponse, hint: '', module: 'Carte ' + x.paquet, course: x.source };
    brancherPouces(node, { banque: CARTES, vote, instant: () => vu });
    brancherMessage(node, { repo: x.repo, question, snap,
      envoi: sent => ({ collection: CARTES, firstName: window.HEPFeedback.name(), feedback: { ...vote, category: sent.category, comment: sent.comment, snapshot: vu } }) });
  }
  window.HEPAvis = { zone, brancherQcm, brancherCarte, capture, captureCarte, relancer, avisDe };
}());
