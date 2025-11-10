/* ============================================================
   Sidebar: evidenzia link attivo
   ============================================================ */
document.addEventListener('DOMContentLoaded', () => {
  const current = new URL(location.href);
  const norm = (urlStr) => {
    try {
      const u = new URL(urlStr, current);
      // normalizza: niente hash, niente query, lowercase path, rimuovi index.html
      let p = u.pathname.toLowerCase();
      p = p.replace(/\/index\.html?$/,'/'); // .../index.html -> .../
      if (!p.endsWith('/')) {
        // se è una pagina, lascia com'è; se è root, aggiungi '/'
        if (!p.split('/').pop().includes('.')) p += '/';
      }
      return p;
    } catch {
      return urlStr.toLowerCase();
    }
  };

  const here = norm(current.href);

  document.querySelectorAll('.sidebar a[href]').forEach(link => {
    const href = link.getAttribute('href');
    const target = norm(href);
    if (target === here) {
      link.classList.add('active-link');
    } else {
      // anche se siamo su /clementi.html e il link è relativo uguale
      const abs = norm(new URL(href, location.href).href);
      if (abs === here) link.classList.add('active-link');
    }
  });
});
