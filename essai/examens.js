// Dates des écrits, lues par l'accueil et les cartes. Seul endroit du site où elles sont écrites.
// Source : la fiche MODULE.md de chaque module (à relire avant chaque publication).
window.HEP_EXAMENS = { shs: '2027-01-11', dev: '2027-01-13', cla: '2027-01-18' };
window.HEPExamen = function (matiere, maintenant = new Date()) {
  const iso = window.HEP_EXAMENS[matiere];
  if (!iso) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const jours = Math.round((new Date(y, m - 1, d) - new Date(maintenant.getFullYear(), maintenant.getMonth(), maintenant.getDate())) / 86400000);
  if (jours < 0) return null;
  const quand = jours === 0 ? 'aujourd’hui' : jours === 1 ? 'demain' : 'dans ' + jours + ' jours';
  return { iso, jours, texte: 'Examen le ' + String(d).padStart(2, '0') + '.' + String(m).padStart(2, '0') + ' · ' + quand };
};

// Une ligne par épreuve : ce qu'elle demande, et la place des QCM dans une série. Source : « Validation » des fiches MODULE.md.
//  - DEV : 15 points de QCM (UF1) et 10 points de réponses ouvertes (UF2) → la moitié de QCM ;
//  - SHS, CLA, FRA : réponses rédigées → un tiers ou un quart de QCM, repris « sans les choix » une fois réussis.
// FRA : la date n'est dans aucune fiche (session du 11 au 29.01.2027). `plan` sert au rythme seulement et n'est jamais affiché comme une date d'examen.
window.HEP_EPREUVES = {
  shs: { court: 'SHS', forme: 'Réponses écrites sur le document. Une feuille A4 manuscrite autorisée.', qcm: 1 / 3, ecrit: true },
  dev: { court: 'DEV', forme: '15 QCM (UF1) et 3 questions ouvertes (UF2). Sans document.', qcm: 1 / 2, ecrit: false },
  cla: { court: 'CLA', forme: 'Analyse d’un cas en 2 h. La liste des apports et des lectures est fournie.', qcm: 1 / 4, ecrit: true },
  fra: { court: 'Français', forme: 'Écrit de 2 h : oral, lecture, écriture. Une feuille A4 manuscrite et un dictionnaire autorisés.', qcm: 1 / 3, ecrit: true, sansDate: 'En janvier · date à compléter', plan: '2027-01-18' },
};
