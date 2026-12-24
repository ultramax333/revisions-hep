// Avis et signalement pendant une série, avec les mêmes modules d'envoi que les pages QCM :
// pouces = quick-feedback-store.js + quick-feedback-send.js (mêmes bases, mêmes messages),
// signalement écrit = brouillon dans la collection de la question, puis feedback-send.js.
// Cartes : le service refuse les envois de cartes (liste fermée des collections) ; la remarque est gardée et copiée.
(function () {
  'use strict';
  const S = window.HEPStore;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const depot = cle => new S.Repository({ getItem: () => localStorage.getItem(cle), setItem: (_, value) => localStorage.setItem(cle, value) });
  const collection = scope => window.HEPSauvegarde.COLLECTIONS.find(c => c.scope === scope);
  const script = src => new Promise((ok, ko) => { const n = document.createElement('script'); n.src = src; n.onload = () => { n.remove(); ok(); }; n.onerror = () => { n.remove(); ko(new Error('Avis indisponibles : reconnecte-toi, puis réessaie.')); }; document.head.appendChild(n); });

  // quick-feedback-store.js sert une collection à la fois (window.QCM_COLLECTION) : un exemplaire par collection,
  // chargés un par un pour que chaque envoyeur garde le bon magasin.
  const modules = new Map(), ecoutes = new Set();
  let file = Promise.resolve();
  function avisDe(scope) {
    if (!modules.has(scope)) {
      const charge = file.then(async () => {
        window.QCM_COLLECTION = { id: scope };
        try {
          await script('quick-feedback-store.js'); const store = window.HEPQuickStore;
          store.subscribe(() => ecoutes.forEach(fn => fn()));
          await script('quick-feedback-send.js'); return { store, send: window.HEPQuickSend };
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

  // Un avis (pouce) se lit et s'écrit de la même façon depuis la barre du bas et depuis la feuille.
  const questionDe = (q, step) => ({ questionId: q.id + '::qcm::' + step.id, contentRevision: q.qcmRevision });
  const mode = s => s.question.startsWith('Sans les choix\n\n') ? 'sans-choix' : 'qcm';
  // L'avis donné avec les choix ne vaut pas pour la même question sans les choix, et inversement.
  const filActif = (store, state, vote, snap) => { const t = state.threads[store.keyOf(vote)]; return t && mode(t.current.snapshot) === mode(snap) ? t : null; };
  async function lireVote(donnees) {
    const x = donnees(), snap = capture(x), { store } = await avisDe(x.banque);
    return filActif(store, await store.read(), questionDe(x.q, x.step), snap)?.current.value || '';
  }
  // L'instantané est pris au toucher, avant toute attente.
  async function voter(donnees, valeur) {
    const x = donnees(), instant = capture(x), { store } = await avisDe(x.banque);
    await store.setVote(questionDe(x.q, x.step), valeur, instant);
  }

  // La feuille « Avis » (ou « Commentaire » sur une carte), ouverte par app.js depuis la barre du bas.
  // Icônes dessinées pour le site (pouces, au trait).
  const trait = d => `<svg class="trait" viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/></svg>`;
  const POUCE = { up: trait('M4.75 7v6.25h-2V7h2Zm0 .2L7.4 2.1c.9-.1 1.6.6 1.6 1.6V6h3.3c.9 0 1.5.8 1.3 1.6l-1.1 4.6c-.2.6-.7 1.05-1.3 1.05H4.75'), down: trait('M4.75 9V2.75h-2V9h2Zm0-.2 2.65 5.1c.9.1 1.6-.6 1.6-1.6V10h3.3c.9 0 1.5-.8 1.3-1.6l-1.1-4.6c-.2-.6-.7-1.05-1.3-1.05H4.75') };
  const BULLE = trait('M2.75 3.25h10.5v7.5H8l-3 2.5v-2.5H2.75Z');
  const pouce = (v, nom) => `<button type="button" class="bt pouce" data-pouce="${v}" aria-pressed="false">${POUCE[v]}${nom}</button>`;
  const champ = (nom, cache) => `<label class="champ"><span${cache ? ' class="vh"' : ''}>${nom}</span><textarea id="avis-texte" rows="3" maxlength="7900" placeholder="Ce qui ne va pas"></textarea></label>`;
  const etatEnvoi = '<p class="petit doux" data-envoi-etat role="status">Brouillon sur cet appareil.</p>';

  function zoneQcm() {
    return { corps: `<div class="duo" role="group" aria-label="Cette question">${pouce('up', 'Utile et claire')}${pouce('down', 'Pas claire')}</div>
      <div class="pourquoi" data-motifs role="group" aria-label="Pourquoi ? Un seul choix, facultatif" hidden></div>
      <p class="petit doux" data-pouce-etat role="status" hidden></p>
      <div class="boite"><details class="pli"><summary><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6.22 3.22a.75.75 0 0 1 1.06 0l4.25 4.25a.75.75 0 0 1 0 1.06l-4.25 4.25a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042L9.94 8 6.22 4.28a.75.75 0 0 1 0-1.06Z"/></svg><span>Écrire un commentaire</span></summary><div class="pli-corps">${champ('Ce qui ne va pas', true)}${etatEnvoi}<button type="button" class="bt large" data-envoyer disabled>Envoyer à Maxim</button></div></details></div>
      <p class="petit doux">L’avis part tout seul à Maxim, avec un numéro d’appareil tiré au hasard, sans nom. En cas d’échec, il reste sur cet appareil.</p>` };
  }
  const zoneCarte = () => ({ corps: `${champ('Un problème dans cette carte ?')}<p class="petit doux">Rien ne part tout seul : copie ta remarque, puis envoie-la à Maxim.</p>${etatEnvoi}`, bas: '<button type="button" class="bt large" data-copier disabled>Copier pour Maxim</button>' });

  // Signalement : le brouillon est rangé dans la collection à chaque frappe.
  function brouillon(node, repo, question, snap, pret) {
    const champTexte = node.querySelector('#avis-texte'), etat = node.querySelector('[data-envoi-etat]');
    const saved = S.currentFeedback(repo.state, question, snap);
    const categorie = saved && !saved.deleted && saved.category || 'autre';
    if (saved && !saved.deleted) champTexte.value = saved.comment;
    let evenement = saved && !saved.deleted ? saved : null;
    const garder = () => {
      if (!champTexte.value && !evenement) return pret(null);
      evenement = repo.comment(question, categorie, champTexte.value, snap);
      etat.textContent = repo.warning || 'Brouillon enregistré sur cet appareil.';
      pret(champTexte.value.trim() && !repo.warning ? evenement : null);
      window.HEPSauvegarde.planifier();
    };
    champTexte.addEventListener('input', garder);
    pret(evenement);
  }

  async function brancherQcm(d, donnees) {
    const { banque, q, step } = donnees();
    const vote = questionDe(q, step), c = collection(banque), question = { id: vote.questionId, contentRevision: vote.contentRevision };
    const snap = () => capture(donnees());
    window.HEPFeedback.bind();
    // Signalement écrit.
    const repo = depot(c.cle), bouton = d.querySelector('[data-envoyer]'), etat = d.querySelector('[data-envoi-etat]');
    let evenement = null, envoi = false;
    brouillon(d, repo, question, snap(), e => { evenement = e; if (!envoi) { bouton.disabled = !e; bouton.textContent = 'Envoyer à Maxim'; } });
    bouton.addEventListener('click', async () => {
      if (!evenement || envoi) return;
      const sent = evenement;
      envoi = true; bouton.disabled = true; bouton.textContent = 'Envoi en cours…'; etat.textContent = 'Envoi à Maxim en cours…';
      try {
        await window.HEPFeedbackSend.send({ collection: banque, firstName: window.HEPFeedback.name(), feedback: { questionId: question.id, contentRevision: question.contentRevision, category: sent.category, comment: sent.comment, snapshot: sent.snapshot } });
        envoi = false;
        if (evenement === sent) { bouton.textContent = 'Envoyé'; etat.textContent = 'Envoi reçu.'; }
        else { bouton.disabled = !evenement; bouton.textContent = 'Envoyer à Maxim'; etat.textContent = 'Le retour envoyé a été reçu. Tes modifications restent à envoyer.'; }
      } catch (error) { envoi = false; bouton.disabled = !evenement; bouton.textContent = 'Réessayer l’envoi'; etat.textContent = error.message; }
    });
    // Pouces.
    const pouceEtat = d.querySelector('[data-pouce-etat]');
    let store;
    const dire = texte => { pouceEtat.textContent = texte; pouceEtat.hidden = !texte; };
    try { ({ store } = await avisDe(banque)); } catch (error) { dire(error.message); return; }
    const motifs = d.querySelector('[data-motifs]');
    motifs.innerHTML = '<p class="petit doux">Pourquoi ? (facultatif)</p><div class="choix-puces">' + store.MOTIFS.map(m => `<button type="button" class="puce" data-motif="${esc(m)}" aria-pressed="false">${esc(m)}</button>`).join('') + '</div>';
    const montrer = async () => {
      const state = await store.read(), actif = filActif(store, state, vote, snap());
      d.querySelectorAll('[data-pouce]').forEach(b => b.setAttribute('aria-pressed', String(actif?.current.value === b.dataset.pouce)));
      const motif = actif ? store.splitComment(actif.current.comment).motif : '';
      motifs.hidden = actif?.current.value !== 'down';
      motifs.querySelectorAll('[data-motif]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.motif === motif)));
      if (actif) dire((actif.current.value === 'up' ? 'Utile et claire. ' : 'Pas claire. ') + (store.currentReceived(state, actif) ? 'Avis reçu.' : 'Avis enregistré ici ; il part automatiquement à Maxim.'));
      return actif;
    };
    store.subscribe(() => { if (d.isConnected) montrer().catch(() => {}); });
    d.querySelectorAll('[data-pouce]').forEach(b => b.addEventListener('click', async () => {
      const instant = snap();
      try { await store.setVote(vote, b.dataset.pouce, instant); await montrer(); } catch (error) { dire(error.message); }
    }));
    motifs.addEventListener('click', async event => {
      const b = event.target.closest('[data-motif]'); if (!b) return;
      try {
        const actif = await montrer(); if (!actif) return;
        const parts = store.splitComment(actif.current.comment);
        await store.setComment(vote, actif.version, store.composeComment(parts.motif === b.dataset.motif ? '' : b.dataset.motif, parts.free)); await montrer();
      } catch (error) { dire(error.message); }
    });
    await montrer().catch(error => { dire(error.message); });
  }

  // donnees() : { repo, paquet, carte, revision, source, question, reponse }
  function brancherCarte(d, donnees) {
    const x = donnees();
    // Pas de « / » ici : store.js écarterait la remarque à la relecture. Un envoi au service (paquet/carte) devra convertir.
    const question = { id: 'carte:' + x.paquet + ':' + x.carte, contentRevision: x.revision };
    const snap = { question: x.question, answer: x.reponse, hint: '', module: 'Carte ' + x.paquet, course: x.source };
    const bouton = d.querySelector('[data-copier]'), etat = d.querySelector('[data-envoi-etat]');
    let evenement = null;
    brouillon(d, x.repo, question, snap, e => { evenement = e; bouton.disabled = !e; });
    bouton.addEventListener('click', async () => {
      if (!evenement) return;
      const texte = window.HEPFeedback.report('Remarque sur une carte · ' + x.paquet, [evenement]);
      try { await navigator.clipboard.writeText(texte); etat.textContent = 'Copié. Colle-le dans un message à Maxim.'; }
      catch (_) { etat.innerHTML = '<span>Copie impossible ici. Sélectionne le texte :</span><textarea rows="6" readonly aria-label="Remarque à copier"></textarea>'; etat.querySelector('textarea').value = texte; }
    });
  }
  window.HEPAvis = { zoneQcm, zoneCarte, brancherQcm, brancherCarte, capture, relancer, avisDe, lireVote, voter, ecouter: fn => ecoutes.add(fn), icones: { ...POUCE, commentaire: BULLE } };
}());
