// js/ui.js — solo bottone Play per riga; forza canale 4 (1-based)
(function (root) {
  const S = root.MidiPlayer.state  ||= { ui:{} };
  const L = root.MidiPlayer.midiLoader;

  // ==== refs barra ====
  S.ui.bar        = document.getElementById('midiPlayer');
  S.ui.btnPlay    = document.getElementById('midiPlayPause');
  S.ui.btnStop    = document.getElementById('midiStop');
  S.ui.btnRepeat  = document.getElementById('midiRepeat');
  S.ui.btnMetro   = document.getElementById('midiMetronome');
  S.ui.btnCountIn = document.getElementById('midiCountIn');
  S.ui.tempoRange = document.getElementById('midiTempo');
  S.ui.tempoDown  = document.getElementById('tempoDown');
  S.ui.tempoUp    = document.getElementById('tempoUp');
  S.ui.tempoLabel = document.getElementById('tempoLabel');
  S.ui.statusEl   = document.getElementById('midiStatus');
  S.ui.titleEl    = document.getElementById('midiTitle');
  S.ui.durationEl = document.getElementById('midiDuration');

  const DEFAULT_CHANNEL_1B = 4; // <- i tuoi file suonano sul canale 4 (1-based)

  function setStatus(txt){ if (S.ui.statusEl) S.ui.statusEl.textContent = txt; }

  // rimuovi eventuali vecchi RH/LH iniettati altrove
  function removeHandButtons(){
    document.querySelectorAll('.midi-btn-hand, .midi-btn-rh, .midi-btn-lh')
      .forEach(el => el.remove());
  }
  removeHandButtons();
  window.addEventListener('load', removeHandButtons);

  // stile inline per i pulsanti per riga
  (function injectCSS(){
    const id='midi-inline-tools-style';
    if (document.getElementById(id)) return;
    const st=document.createElement('style');
    st.id=id;
    st.textContent = `
      .midi-inline-tools { display:inline-flex; gap:.35rem; vertical-align:middle; margin-left:.4rem; }
      .midi-inline-tools button { border:none; background:none; cursor:pointer; }
      .midi-inline-tools .btn-sm i { font-size:1rem; line-height:1; }
    `;
    document.head.appendChild(st);
  })();

  function getInfoFromAnchor(a){
    const tr   = a.closest('tr');
    const href = a.getAttribute('href');
    if (!href) return null;
    return {
      url: new URL(href, location.href).href,
      name: (tr?.querySelector('td:first-child')?.textContent || a.textContent || 'MIDI').trim()
    };
  }

  async function onPlayWhole(a){
    const info = getInfoFromAnchor(a);
    if (!info) return;
    try {
      setStatus('Carico…');
      await L.playUrl(
        info.url,
        `${info.name} (CH ${DEFAULT_CHANNEL_1B})`,
        { targetChannel1based: DEFAULT_CHANNEL_1B, forceFileTempo: true }
      );
    } catch (e) {
      console.error(e);
      setStatus('Errore');
    }
  }

  function addButtonsForAnchor(a){
    if (a.dataset.midiButtons === '1') return;
    a.dataset.midiButtons = '1';

    const wrap = document.createElement('span');
    wrap.className = 'midi-inline-tools';

    // Solo PLAY ▶︎ — forza canale 4
    const btnAll = document.createElement('button');
    btnAll.type = 'button';
    btnAll.className = 'btn btn-sm btn-outline-primary';
    btnAll.title = `Play (canale ${DEFAULT_CHANNEL_1B})`;
    btnAll.innerHTML = '<i class="bi bi-play-fill"></i>';
    btnAll.addEventListener('click', ev => { ev.preventDefault(); onPlayWhole(a); });
    wrap.appendChild(btnAll);

    a.insertAdjacentElement('afterend', wrap);
  }

  function injectButtons(){
    removeHandButtons();
    const anchors = document.querySelectorAll(
      'section.col-12.col-lg-9 a[href$=".mid"], section.col-12.col-lg-9 a[href$=".midi"], a[href$=".mid"], a[href$=".midi"]'
    );
    anchors.forEach(addButtonsForAnchor);
  }

  if (document.readyState === 'complete') injectButtons();
  else {
    document.addEventListener('DOMContentLoaded', injectButtons);
    window.addEventListener('load', injectButtons);
  }

  try {
    const mo = new MutationObserver(()=>{ injectButtons(); });
    mo.observe(document.body, {childList:true, subtree:true});
  } catch {}
})(window);
