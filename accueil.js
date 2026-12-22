// Accueil : « Reprendre » (dernière page travaillée sur cet appareil) et dates des écrits, le plus proche en premier.
(function () {
  'use strict';
  try {
    const last = JSON.parse(localStorage.getItem('hep-revisions-last-v1') || 'null');
    // Valeur lue dans le stockage : seuls les liens internes connus sont acceptés.
    if (last && /^(qcm-[a-z]+\.html|cartes\.html)(#[^\s"<>]*)?$/.test(last.href) && typeof last.label === 'string') {
      const link = document.getElementById('reprendre');
      link.href = last.href; link.textContent = '▶ Reprendre · ' + last.label.slice(0, 80); link.hidden = false;
    }
  } catch (_) { /* Sans stockage, l'accueil reste complet. */ }
  const grid = document.querySelector('.exercise-grid');
  const dated = [];
  for (const tile of grid.querySelectorAll('[data-examen]')) {
    const exam = window.HEPExamen?.(tile.dataset.examen);
    if (!exam) continue;
    const line = document.createElement('p'); line.className = 'exam-line'; line.textContent = exam.texte;
    (tile.querySelector('h3') || tile.querySelector('h2')).after(line);
    dated.push([exam.jours, tile]);
  }
  // Les cartes restent en tête, puis les matières par date d'écrit.
  dated.sort((a, b) => b[0] - a[0]).forEach(([, tile]) => grid.querySelector('[data-cartes]').after(tile));
}());
