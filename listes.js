// Cases à écrire (cartes « liste ») : compare ce qui est écrit avec les éléments attendus.
// Ne comptent pas : majuscules, accents, apostrophes, ponctuation, traits d’union, espaces et articles.
// Une faute de frappe dans un mot long est acceptée ; l’écran montre alors l’orthographe du cours.
// Élément : { t: terme du cours, d: ce qu’il désigne, v: autres formes acceptées, pas: formes refusées }.
(function () {
  'use strict';
  const ARTICLES = new Set(['le', 'la', 'les', 'l', 'un', 'une', 'des', 'du', 'de', 'd']);
  const sansArticles = mots => { const reste = mots.filter(x => !ARTICLES.has(x)); return reste.length ? reste : mots; };
  // Clé de comparaison : sans accents, ponctuation, articles ni espaces.
  const cle = texte => sansArticles(String(texte ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/œ/g, 'oe').replace(/æ/g, 'ae').split(/[^a-z0-9]+/).filter(Boolean)).join('');
  // Orthographe écrite : les accents et les traits d’union comptent, pas les majuscules ni les articles.
  const ecrit = texte => sansArticles(String(texte ?? '').normalize('NFC').toLowerCase().replace(/[’']/g, ' ')
    .split(/[^\p{L}\p{N}-]+/u).filter(Boolean)).join(' ');
  // Une faute à partir de 6 lettres, deux à partir de 15.
  const tolerance = n => n >= 15 ? 2 : n >= 6 ? 1 : 0;
  // Lettres ajoutées, oubliées, changées ou interverties.
  function distance(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[a.length][b.length];
  }
  // Un chiffre différent n’est pas une faute de frappe (« CIIP 3-4 » n’est pas « CIIP 1-4 »).
  const chiffres = texte => texte.replace(/[^0-9]/g, '');
  // Quel élément a été écrit ? La forme exacte d’abord ; sinon le plus proche, s’il n’y en a qu’un.
  function reconnaitre(saisie, elements) {
    const k = cle(saisie);
    if (!k) return null;
    const formes = elements.flatMap((e, i) => [e.t, ...(e.v || [])].map(forme => ({ i, forme, k: cle(forme) })));
    const exactes = formes.filter(x => x.k === k);
    if (exactes.length) return exactes.find(x => ecrit(x.forme) === ecrit(saisie)) || exactes[0];
    if (elements.some(e => (e.pas || []).some(p => cle(p) === k))) return null;
    let meilleure = null, ecart = Infinity, egalite = false;
    for (const x of formes) {
      const n = distance(k, x.k);
      if (chiffres(k) !== chiffres(x.k) || n > tolerance(x.k.length) || n > ecart) continue;
      if (n < ecart) { meilleure = x; ecart = n; egalite = false; } else if (x.i !== meilleure.i) egalite = true;
    }
    return egalite ? null : meilleure;
  }
  // liste : { ordre, elements } ; saisies : une chaîne par case. État d’une case : juste, faux, vide, double, place.
  function corriger(liste, saisies) {
    const elements = liste.elements, trouves = new Set();
    const cases = elements.map((_, n) => {
      const saisie = String(saisies[n] ?? '').trim(), x = reconnaitre(saisie, elements);
      const etat = !cle(saisie) ? 'vide' : !x ? 'faux' : liste.ordre && x.i !== n ? 'place' : trouves.has(x.i) ? 'double' : 'juste';
      if (etat === 'juste') trouves.add(x.i);
      const terme = x ? elements[x.i].t : '';
      return { saisie, etat, i: x ? x.i : null, terme, ecart: etat === 'juste' && ecrit(saisie) !== ecrit(terme) };
    });
    return { cases, justes: trouves.size, juste: trouves.size === elements.length, manquants: elements.map((_, i) => i).filter(i => !trouves.has(i)) };
  }
  window.HEPListes = { cle, reconnaitre, corriger };
}());
