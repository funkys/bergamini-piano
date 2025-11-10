// js/keyboard.js — Tastiera SVG 88 tasti full-width con bordi visibili e altezza variabile
(function () {
  const host = document.getElementById('pianoKeys');
  if (!host) return;

  // --- Stili minimi auto-iniettati (puoi spostarli nel tuo CSS) ---
  (function injectCSS(){
    const id = 'pk-style-auto';
    if (document.getElementById(id)) return;
    const css = `
#pianoKeys { width:100%; }
#pianoKeys .pk-scroller { width:100%; }
#pianoKeys .pk-canvas { display:inline-block; }
.pk-white { fill:#fff; stroke:#444; stroke-width:0.8; vector-effect: non-scaling-stroke; }
.pk-black { fill:#111; stroke:#000; stroke-width:0.6; vector-effect: non-scaling-stroke; }
.pk.active.pk-white { fill:#bcdcff; }
.pk.active.pk-black { fill:#4ea3ff; }
.pk-edge  { stroke:#444; stroke-width:0.8; shape-rendering:crispEdges; vector-effect: non-scaling-stroke; }
`;
    const st = document.createElement('style');
    st.id = id; st.textContent = css;
    document.head.appendChild(st);
  })();

  // ---------- CONFIG ----------
  const W_WHITE = 20;        // unità viewBox per tasto bianco
  const H_WHITE = 120;       // altezza viewBox “logica”
  const BLACK_W_RATIO = 0.6;
  const BLACK_H_RATIO = 0.64;
  const RADIUS = 2;

  const MIDI_A0 = 21, MIDI_C8 = 108;
  const isWhitePC = (pc)=> [0,2,4,5,7,9,11].includes(pc);

  // ---------- MODEL ----------
  function midiToName(n){
    const names = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
    const pc = n % 12, oct = Math.floor(n/12) - 1;
    return names[pc] + oct;
  }

  const keys = [];
  let whiteCount = 0;
  for (let m = MIDI_A0; m <= MIDI_C8; m++){
    const pc = m % 12, white = isWhitePC(pc), name = midiToName(m);
    if (white){ keys.push({midi:m, name, isWhite:true, whiteIndex:whiteCount}); whiteCount++; }
    else { keys.push({midi:m, name, isWhite:false, whiteIndex:Math.max(whiteCount-1,0)}); }
  }
  const totalWhite = whiteCount;
  const totalWidthUnits = totalWhite * W_WHITE;

  // ---------- DOM: scroller + canvas + svg ----------
  const scroller = document.createElement('div');
  scroller.className = 'table-responsive pk-scroller';

  const canvas = document.createElement('div');
  canvas.className = 'pk-canvas';

  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${totalWidthUnits} ${H_WHITE}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Piano keyboard');

  const gWhite = document.createElementNS(svgNS, 'g');
  const gBlack = document.createElementNS(svgNS, 'g');
  svg.appendChild(gWhite); svg.appendChild(gBlack);

  function rect(x,y,w,h,rx,cls,note){
    const r = document.createElementNS(svgNS, 'rect');
    r.setAttribute('x',x); r.setAttribute('y',y);
    r.setAttribute('width',w); r.setAttribute('height',h);
    if (rx) r.setAttribute('rx',rx);
    r.setAttribute('class',cls); r.setAttribute('data-note',note);
    return r;
  }

  // --- bianchi
  for (const k of keys){
    if (!k.isWhite) continue;
    const x = k.whiteIndex * W_WHITE;
    gWhite.appendChild(rect(x,0,W_WHITE,H_WHITE,RADIUS,'pk pk-white',k.name));
  }

  // --- neri
  const BLACK_W = W_WHITE * BLACK_W_RATIO;
  const BLACK_H = H_WHITE * BLACK_H_RATIO;
  const OFFSET = W_WHITE * (1 - BLACK_W_RATIO/2);      // center tra due bianchi
  const BLACK_PCS = new Set([1,3,6,8,10]);             // C#,D#,F#,G#,A#
  for (const k of keys){
    if (k.isWhite) continue;
    const pc = k.midi % 12;
    if (!BLACK_PCS.has(pc)) continue;
    const x = k.whiteIndex * W_WHITE + OFFSET;
    gBlack.appendChild(rect(x,0,BLACK_W,BLACK_H,RADIUS,'pk pk-black',k.name));
  }

  // --- Bordi “interni” per evitare clipping
  const STROKE = 0.8;

  // bordo destro
  const edgeRight = document.createElementNS(svgNS, 'line');
  const RIGHT_X = totalWidthUnits - STROKE/2;
  edgeRight.setAttribute('x1', RIGHT_X);
  edgeRight.setAttribute('y1', 0);
  edgeRight.setAttribute('x2', RIGHT_X);
  edgeRight.setAttribute('y2', H_WHITE);
  edgeRight.setAttribute('class', 'pk-edge');
  gWhite.appendChild(edgeRight);

  // bordo inferiore
  const edgeBottom = document.createElementNS(svgNS, 'line');
  const BOTTOM_Y = H_WHITE - STROKE/2;
  edgeBottom.setAttribute('x1', 0);
  edgeBottom.setAttribute('y1', BOTTOM_Y);
  edgeBottom.setAttribute('x2', totalWidthUnits);
  edgeBottom.setAttribute('y2', BOTTOM_Y);
  edgeBottom.setAttribute('class', 'pk-edge');
  gWhite.appendChild(edgeBottom);

  // monta
  canvas.appendChild(svg);
  scroller.appendChild(canvas);
  host.innerHTML = '';
  host.appendChild(scroller);

  // ---------- Evidenziazione ----------
  function getKeyRect(note){ return svg.querySelector(`.pk[data-note="${CSS.escape(note)}"]`); }
  function pianoOn(note){ const el = getKeyRect(note); if (el) el.classList.add('active'); }
  function pianoOff(note){ const el = getKeyRect(note); if (el) el.classList.remove('active'); }
  window._pianoOn = pianoOn;
  window._pianoOff = pianoOff;

  // ---------- Altezza variabile ----------
  // 1) attributo HTML: <div id="pianoKeys" data-height="140px"></div>
  // 2) API: window.PianoKeys.setHeight(140) oppure setHeight('12rem')
  function setHeight(h){
    if (h == null) {
      // default: auto (mantiene proporzioni in base alla larghezza)
      svg.style.height = 'auto';
      return;
    }
    const val = (typeof h === 'number') ? `${h}px` : String(h);
    svg.style.height = val;
  }
  // inizializza da data-attribute se presente
  if (host.dataset.height) setHeight(host.dataset.height);
  else setHeight('auto');

  // espone una piccola API globale
  window.PianoKeys = Object.freeze({
    setHeight,            // es: window.PianoKeys.setHeight(140)
    get element(){ return svg; }
  });

  // ---------- Adattamento larghezza = tabelle sopra ----------
  function tablesAbove() {
    const section = host.closest('section') || document;
    const all = Array.from(section.querySelectorAll('.table-responsive'));
    const idx = all.indexOf(scroller);
    const prev = (idx>=0) ? all.slice(0, idx) : all; // tutte quelle prima della tastiera
    return prev;
  }

  function getMaxTableScrollWidth() {
    let max = 0;
    for (const wrap of tablesAbove()){
      const tbl = wrap.querySelector('table');
      const w = tbl ? tbl.scrollWidth : wrap.scrollWidth;
      if (w > max) max = w;
    }
    return Math.max(max, host.clientWidth);
  }

  function resizeToTables() {
    const targetWidth = getMaxTableScrollWidth();
    canvas.style.width = `${targetWidth}px`;  // larghezza fisica come la tabella
    svg.style.width = '100%';
    // altezza lasciata gestire da setHeight()
  }

  resizeToTables();

  const ro = new ResizeObserver(()=> resizeToTables());
  ro.observe(document.body);
  try {
    const mo = new MutationObserver(()=> resizeToTables());
    mo.observe(document.body, {childList:true, subtree:true});
  } catch {}

  // ---------- Scroll sincronizzato ----------
  let syncing = false;

  function syncFromTable(e){
    if (syncing) return;
    syncing = true;
    scroller.scrollLeft = e.currentTarget.scrollLeft;
    syncing = false;
  }
  function syncFromKeyboard(){
    if (syncing) return;
    syncing = true;
    for (const wrap of tablesAbove()){
      wrap.scrollLeft = scroller.scrollLeft;
    }
    syncing = false;
  }

  function wireScrollSync(){
    for (const wrap of tablesAbove()){
      wrap.removeEventListener('scroll', syncFromTable);
      wrap.addEventListener('scroll', syncFromTable, {passive:true});
    }
    scroller.removeEventListener('scroll', syncFromKeyboard);
    scroller.addEventListener('scroll', syncFromKeyboard, {passive:true});
  }
  wireScrollSync();
  setInterval(wireScrollSync, 1000); // DOM dinamico: rewire periodico leggero

  // ---------- (Opzionale) aria label con nota al passaggio ----------
  svg.addEventListener('mousemove', (e)=>{
    const target = e.target.closest('.pk');
    if (target) svg.setAttribute('aria-label', target.getAttribute('data-note'));
  });
})();
