// Dates des écrits, lues par l'accueil et les cartes. Seul endroit du site où elles sont écrites.
// Source : la fiche MODULE.md de chaque module (à relire avant chaque publication).
window.HEP_EXAMENS = { shs: '2027-01-11', dev: '2027-01-13', fra: '2027-01-14', cla: '2027-01-18' };
window.HEPExamen = function (matiere, maintenant = new Date()) {
  const iso = window.HEP_EXAMENS[matiere];
  if (!iso) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const jours = Math.round((new Date(y, m - 1, d) - new Date(maintenant.getFullYear(), maintenant.getMonth(), maintenant.getDate())) / 86400000);
  if (jours < 0) return null;
  const quand = jours === 0 ? 'aujourd’hui' : jours === 1 ? 'demain' : 'dans ' + jours + ' jours';
  return { iso, jours, texte: 'Examen le ' + String(d).padStart(2, '0') + '.' + String(m).padStart(2, '0') + ' · ' + quand };
};
