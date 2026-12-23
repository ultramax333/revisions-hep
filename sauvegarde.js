// Une seule sauvegarde pour tout : séries, QCM (sept collections), exercices rédigés et anciens essais.
// Aucun nouveau format sur l'appareil ni sur Drive : chaque collection garde sa clé, son dossier Drive et ses
// fichiers (ceux que les pages QCM écrivent et relisent déjà avec drive.js). Seules les séries gagnent un dossier.
// Les avis rapides (pouces) n'en font pas partie : ils partent seuls à Maxim.
(function () {
  'use strict';
  const S = window.HEPStore;
  const API = 'https://www.googleapis.com/drive/v3/files';
  const FORMAT = 'hep-revisions-backup/1', DERNIERE = 'hep-revisions-backup-last-v1';
  // `app` et `dossier` recopient les fichiers *-config.js : les changer ferait perdre le lien avec les copies existantes.
  const COLLECTIONS = [
    { scope: 'hep-cartes', cle: 'hep-revisions-cartes-state-v1', app: 'hep-revisions-cartes-v1', dossier: 'Révisions HEP — Séries et cartes' },
    { scope: 'fra-qcm-oral', cle: 'hep-revisions-qcm-oral-state-v1', app: 'hep-revisions-qcm-oral-v1', dossier: 'Révisions HEP — QCM du bloc oral' },
    { scope: 'cla-qcm-s1', cle: 'hep-revisions-qcm-cla-state-v1', app: 'hep-revisions-qcm-cla-v1', dossier: 'Révisions HEP — QCM organisation de la classe' },
    { scope: 'dev-qcm-uf1', cle: 'hep-revisions-qcm-dev-state-v1', app: 'hep-revisions-qcm-dev-uf1-v1', dossier: 'Révisions HEP — QCM développement UF1' },
    { scope: 'shs-qcm-s1', cle: 'hep-revisions-qcm-shs-state-v1', app: 'hep-revisions-qcm-shs-v1', dossier: 'Révisions HEP — QCM sciences humaines et sociales' },
    { scope: 'fra-lecture-pilote', cle: 'hep-revisions-qcm-lecture-state-v1', app: 'hep-revisions-qcm-lecture-essai-v1', dossier: 'Révisions HEP — QCM Lecture (essai)' },
    { scope: 'dev-qcm-uf2', cle: 'hep-revisions-qcm-dev-uf2-state-v1', app: 'hep-revisions-qcm-dev-uf2-v1', dossier: 'Révisions HEP — QCM développement UF2' },
    { scope: 'fra-qcm-ecriture', cle: 'hep-revisions-qcm-ecriture-state-v1', app: 'hep-revisions-qcm-ecriture-v1', dossier: 'Révisions HEP — QCM Écriture' },
    { scope: 'fra-oral', cle: 'hep-revisions-oral-state-v1', app: 'hep-revisions-oral-v1', dossier: 'Révisions HEP — Bloc oral' },
    { scope: 'fra-qcm-pilote', cle: 'hep-revisions-qcm-state-v1', app: 'hep-revisions-qcm-v1', dossier: 'Révisions HEP — Essai QCM' },
    { scope: 'fra01-pilote', cle: 'hep-revisions-exercices-state-v1', app: 'hep-revisions-exercices-v1', dossier: 'Révisions HEP — Exercices' },
  ];
  let jeton = '', expire = 0, occupe = null, minuteur, message = '', ecouteur = () => {}, apres = () => {};
  const lire = cle => { try { return localStorage.getItem(cle); } catch (_) { return null; } };
  const depot = cle => new S.Repository({ getItem: () => localStorage.getItem(cle), setItem: (_, value) => localStorage.setItem(cle, value) });
  const vide = state => !Object.keys(state.attempts).length && !Object.keys(state.drafts).length && !Object.keys(state.feedback).length;
  const connecte = () => !!jeton && Date.now() < expire;
  const dire = texte => { message = texte; ecouteur(texte); };
  const noter = () => { try { localStorage.setItem(DERNIERE, new Date().toISOString()); } catch (_) { /* repère seulement */ } };
  // Date de la dernière copie complète (téléchargement ou Drive) faite depuis cet appareil.
  const derniere = () => { const v = lire(DERNIERE); return v && Number.isFinite(Date.parse(v)) ? new Date(v) : null; };

  function etatLocal(c, prefixe = '') {
    const brut = lire(prefixe + c.cle);
    return brut ? S.normalize(JSON.parse(brut)) : null;
  }

  // ---------- Fichier ----------
  function exporter(appVersion) {
    const collections = {}, illisibles = [];
    for (const c of COLLECTIONS) {
      try { const state = etatLocal(c); if (state && !vide(state)) collections[c.scope] = state; }
      catch (_) { illisibles.push(c.scope); collections[c.scope] = { illisible: lire(c.cle) }; }
    }
    return { format: FORMAT, exportedAt: new Date().toISOString(), appVersion: String(appVersion || ''), collections, illisibles };
  }

  // Accepte la sauvegarde complète et les anciens fichiers d'une seule collection (champ `scope`).
  function contenu(raw) {
    if (raw?.format === FORMAT && raw.collections && typeof raw.collections === 'object') return Object.entries(raw.collections).filter(([, v]) => !v?.illisible);
    if (raw?.schema === S.SCHEMA && typeof raw.scope === 'string') return [[raw.scope, raw]];
    throw new Error('Ce fichier n’est pas une sauvegarde Révisions HEP.');
  }
  // Réunit (rien n'est remplacé ni effacé). Tout est vérifié avant la première écriture.
  function reunir(paires) {
    const prets = paires.map(([scope, state]) => [COLLECTIONS.find(c => c.scope === scope), state]).filter(([c]) => c);
    if (!prets.length) throw new Error('Cette sauvegarde ne contient rien que ce site reconnaît.');
    prets.forEach(([, state]) => S.normalize(state));
    for (const [c, state] of prets) {
      const repo = depot(c.cle);
      if (repo.warning) throw new Error('La progression déjà sur cet appareil ne peut pas être relue (' + c.scope + '). Rien n’a été remplacé.');
      repo.import(state);
      if (repo.warning) throw new Error(repo.warning);
    }
    return prets.length;
  }
  const importer = raw => reunir(contenu(raw));

  // ---------- Version d'essai (stockage préfixé « hep-essai: », lu seulement) ----------
  const essaiPresent = () => COLLECTIONS.some(c => lire('hep-essai:' + c.cle));
  function reprendreEssai() {
    const paires = [];
    for (const c of COLLECTIONS) { try { const state = etatLocal(c, 'hep-essai:'); if (state && !vide(state)) paires.push([c.scope, state]); } catch (_) { /* illisible : laissé en place */ } }
    return reunir(paires);
  }

  // ---------- Google Drive (mêmes requêtes que drive.js) ----------
  async function requete(url, options = {}) {
    if (!connecte()) throw new Error('Reconnecte Google Drive pour synchroniser.');
    const response = await fetch(url, { ...options, headers: { Authorization: 'Bearer ' + jeton, ...(options.headers || {}) } });
    if (response.status === 401) { jeton = ''; throw new Error('La connexion Google a expiré. Reconnecte Drive.'); }
    if (!response.ok) throw new Error('Drive n’a pas pu enregistrer les données (' + response.status + '). Elles restent sur cet appareil.');
    return response;
  }
  async function lister(q) {
    const files = []; let pageToken = '';
    do {
      const params = new URLSearchParams({ q, fields: 'nextPageToken,files(id,name,appProperties)', pageSize: '1000', ...(pageToken ? { pageToken } : {}) });
      const body = await (await requete(API + '?' + params)).json(); files.push(...body.files); pageToken = body.nextPageToken || '';
    } while (pageToken);
    return files;
  }
  async function uneCollection(c) {
    const run = async () => {
      const files = await lister("trashed = false and mimeType != 'application/vnd.google-apps.folder' and appProperties has { key='application' and value='" + c.app + "' }");
      const repo = depot(c.cle);
      if (repo.warning) throw new Error(repo.warning);
      for (const file of files) repo.mergeRemote(await (await requete(API + '/' + encodeURIComponent(file.id) + '?alt=media')).json());
      if (repo.warning) throw new Error(repo.warning);
      if (!files.length && vide(repo.state)) return false;
      const writer = navigator.locks ? repo.deviceId : repo.deviceId + '-' + S.uuid();
      const own = files.find(file => file.appProperties && (file.appProperties.writer || file.appProperties.device) === writer);
      const data = JSON.stringify(repo.state);
      if (own) await requete('https://www.googleapis.com/upload/drive/v3/files/' + encodeURIComponent(own.id) + '?uploadType=media', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: data });
      else {
        let folder = (await lister("trashed = false and mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='application' and value='" + c.app + "' }"))[0];
        if (!folder) folder = await (await requete(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: c.dossier, mimeType: 'application/vnd.google-apps.folder', appProperties: { application: c.app } }) })).json();
        const metadata = { name: 'revisions-' + writer + '.json', parents: [folder.id], appProperties: { application: c.app, device: repo.deviceId, writer } };
        const boundary = 'hep_revisions_' + S.uuid().replace(/-/g, '');
        const body = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(metadata) + '\r\n--' + boundary + '\r\nContent-Type: application/json\r\n\r\n' + data + '\r\n--' + boundary + '--';
        await requete('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body });
      }
      return true;
    };
    // Même verrou que drive.js : un onglet QCM ouvert n'écrit pas en même temps.
    return navigator.locks ? navigator.locks.request(c.app + '-sync', run) : run();
  }
  // `scopes` : limiter à certaines collections (copie automatique des séries). Une seule synchronisation à la fois.
  function synchroniser(scopes) {
    if (occupe) return occupe.then(() => synchroniser(scopes));
    if (!connecte()) { dire('Sauvegarde sur cet appareil · Drive déconnecté'); return Promise.resolve(false); }
    dire('Synchronisation Drive…');
    occupe = (async () => {
      try {
        for (const c of COLLECTIONS) if (!scopes || scopes.includes(c.scope)) await uneCollection(c);
        if (!scopes) noter();
        dire('Synchronisé avec Drive · ' + new Date().toLocaleTimeString('fr-CH', { hour: '2-digit', minute: '2-digit' }));
        apres();
        return true;
      } catch (error) { dire(error.message); return false; }
    })().finally(() => { occupe = null; });
    return occupe;
  }
  // À appeler directement depuis un toucher : la fenêtre Google doit s'ouvrir sans attente préalable.
  async function connecter() {
    if (!window.google?.accounts?.oauth2) throw new Error('La connexion Google est indisponible. Vérifie la connexion et réessaie.');
    if (!window.CONFIG?.GOOGLE_CLIENT_ID) throw new Error('La connexion Drive n’est pas configurée.');
    await new Promise((resolve, reject) => {
      const client = google.accounts.oauth2.initTokenClient({ client_id: window.CONFIG.GOOGLE_CLIENT_ID, scope: 'https://www.googleapis.com/auth/drive.file',
        callback: response => {
          if (response.error || !response.access_token) { reject(new Error('Connexion Google annulée ou refusée.')); return; }
          jeton = response.access_token; expire = Date.now() + (Number(response.expires_in) || 3600) * 1000 - 60000; resolve();
        }, error_callback: () => reject(new Error('Connexion Google annulée.')) });
      client.requestAccessToken({ prompt: '' });
    });
    return synchroniser();
  }
  // Après une réponse dans une série : copie des séries quelques secondes plus tard, si Drive est connecté.
  function planifier() {
    if (!connecte()) return;
    clearTimeout(minuteur); minuteur = setTimeout(() => synchroniser(['hep-cartes']), 4000);
  }
  window.HEPSauvegarde = { COLLECTIONS, exporter, importer, essaiPresent, reprendreEssai, connecter, synchroniser, planifier, connecte, derniere, noter,
    message: () => connecte() || !message.startsWith('Synchronisé') ? message : '', ecouter(fn, relire) { ecouteur = fn; apres = relire || apres; } };
}());
