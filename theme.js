// Thème sombre par défaut (demande de Maxim, 23.12.2026). « Thème clair » se choisit dans « Aide et sauvegarde ».
// Chargé avant les feuilles de style, pour que le bon thème soit là dès le premier affichage.
(() => {
  const CLE = 'hep-revisions-theme';
  let clair = false;
  try { clair = localStorage.getItem(CLE) === 'clair'; } catch (_) {}
  function appliquer() {
    if (clair) document.documentElement.dataset.theme = 'clair'; else delete document.documentElement.dataset.theme;
    const barre = document.querySelector('meta[name="theme-color"]'), schema = document.querySelector('meta[name="color-scheme"]');
    if (barre) { barre.dataset.sombre ||= barre.content; barre.content = clair ? barre.dataset.clair || barre.content : barre.dataset.sombre; }
    if (schema) schema.content = clair ? 'light' : 'dark';
  }
  appliquer();
  window.Theme = {
    get clair() { return clair; },
    basculer() { clair = !clair; appliquer(); try { localStorage.setItem(CLE, clair ? 'clair' : 'sombre'); } catch (_) { return false; } return true; },
  };
})();
