/* ============================================================
   Durata MIDI per tabelle: scrive mm:ss nella colonna "Durata"
   Richiede: @tonejs/midi (global: Midi)
   ============================================================ */
document.addEventListener('DOMContentLoaded', () => {
  if (typeof Midi === 'undefined') {
    console.warn('[midi-duration] @tonejs/midi non trovato. Includi la libreria prima di questo script.');
    return;
  }

  // format mm:ss
  const fmt = (seconds) => {
    if (!isFinite(seconds)) return '—';
    const s = Math.max(0, Math.round(seconds));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m + ':' + (r < 10 ? '0' + r : r);
  };

  function ensureBadge(cell){
    let badge = cell.querySelector('.badge');
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'badge text-bg-secondary';
      // Se la cella contiene altro, lo sostituiamo (pensata per colonna "Durata")
      cell.innerHTML = '';
      cell.appendChild(badge);
    }
    return badge;
  }

  // trova l’indice (0-based) della colonna "Durata" (case-insensitive)
  function getDurataColIndex(table){
    const ths = table.tHead ? table.tHead.querySelectorAll('th') : [];
    const arr = Array.from(ths);
    return arr.findIndex(th => th.textContent.trim().toLowerCase() === 'durata');
  }

  async function computeRow(tr, durataColIdx){
    const link = tr.querySelector('a[href$=".mid"], a[href$=".midi"]');
    if (!link) return;

    const tds = tr.querySelectorAll('td');
    if (!tds[durataColIdx]) return;
    const durCell = tds[durataColIdx];
    if (durCell.dataset.midiDurationDone === '1') return; // già calcolato
    durCell.dataset.midiDurationDone = '1';

    const badge = ensureBadge(durCell);
    badge.textContent = '…';
    badge.removeAttribute('title');

    const href = link.getAttribute('href');
    const midUrl = new URL(href, location.href).href;

    try {
      const res = await fetch(midUrl, { cache: 'no-store' });
      if (!res.ok) {
        badge.textContent = '—';
        badge.title = `Errore fetch ${res.status} ${res.statusText}`;
        return;
      }
      const buf = await res.arrayBuffer();
      const midi = new Midi(buf);

      // durata preferita
      let seconds = midi.duration;
      if (!isFinite(seconds) || seconds <= 0) {
        // fallback: ultima fine nota
        const allNotes = midi.tracks.flatMap(t => t.notes || []);
        if (allNotes.length) {
          const lastEnd = Math.max(...allNotes.map(n => n.time + n.duration));
          seconds = lastEnd;
        }
      }

      badge.textContent = isFinite(seconds) && seconds > 0 ? fmt(seconds) : '—';
    } catch (e) {
      badge.textContent = '—';
      const hint =
        location.protocol === 'file:' ? 'Apri via http:// (server locale), non file://.' :
        (location.protocol === 'https:' && midUrl.startsWith('http://')) ? 'Mixed content: usa HTTPS per i MIDI.' :
        'Possibile CORS o percorso errato.';
      badge.title = `${hint}\nURL: ${midUrl}\nErrore: ${e?.message || e}`;
      console.error('[midi-duration] Errore', midUrl, e);
    }
  }

  // Per default analizza tutte le tabelle nella colonna di destra
  const tables = document.querySelectorAll('section.col-12.col-lg-9 table');
  tables.forEach(table => {
    const durataIdx = getDurataColIndex(table);
    if (durataIdx === -1) return; // tabella senza colonna "Durata" → skip

    const rows = table.querySelectorAll('tbody tr');
    // opzionale: piccolo throttle per non fare troppe richieste in parallelo
    const MAX_PARALLEL = 3;
    let i = 0;
    async function runner() {
      while (i < rows.length) {
        const row = rows[i++];
        await computeRow(row, durataIdx);
      }
    }
    // lancia 3 worker
    for (let k=0; k<MAX_PARALLEL; k++) runner();
  });
});
