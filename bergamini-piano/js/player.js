/* ============================================================
   MIDI Piano Player – player.js (from scratch, metronome-locked)
   - Metronomo generato in DOMINIO MIDI (nessun drift)
   - Fase calcolata rispetto alla PRIMA NOTA GLOBALE (no filtri)
   - Usa il time signature valido a quella tick (non per forza quello “0”)
   - Normalizza melodia e metronomo con lo STESSO zero
   - Micro-compensazione percettiva del click (ritardo di pochi ms)
   - PPQ convert coerente, look-ahead stabile, count-in 1 misura
   Richiede: Tone.js e @tonejs/midi
   ============================================================ */
document.addEventListener('DOMContentLoaded', () => {

  // ===== UI refs =================================================
  const bar        = document.getElementById('midiPlayer');
  const btnPlay    = document.getElementById('midiPlayPause');
  const btnStop    = document.getElementById('midiStop');
  const btnRepeat  = document.getElementById('midiRepeat');
  const btnMetro   = document.getElementById('midiMetronome');
  const btnCountIn = document.getElementById('midiCountIn');
  const tempoRange = document.getElementById('midiTempo');
  const tempoDown  = document.getElementById('tempoDown');
  const tempoUp    = document.getElementById('tempoUp');
  const tempoLabel = document.getElementById('tempoLabel');
  const statusEl   = document.getElementById('midiStatus');
  const titleEl    = document.getElementById('midiTitle');
  const durationEl = document.getElementById('midiDuration');

  const icoPlay  = '▶︎';
  const icoPause = '⏸';

  // ===== Costanti audio/tempo ===================================
  const START_AHEAD_SEC = 0.08;     // look-ahead Transport
  const METRO_NUDGE_SEC = 0.008;    // micro-ritardo del click (percepito)
  const unitMap = { 1:'1n', 2:'2n', 4:'4n', 8:'8n', 16:'16n' };

  // ===== Stato ===================================================
  let piano=null, masterBus=null, limiter=null;
  let metroAccent=null, metroTick=null;
  let part=null, metroPart=null, endEventId=null;

  let isLoaded=false, repeatOn=false, metroOn=false, countInOn=false;
  let baseBpm=120, beatsPerBar=4, beatUnit=4;
  let totalSongTicks=null;           // in Tone ticks (per label)
  let currentUrl=null;
  let userTempoTouched=false;
  const midiCache = new Map();

  // ===== Utils ===================================================
  const clamp = (v,a,b)=>Math.max(a,Math.min(b,v));
  function formatMMSS(sec){
    if (!isFinite(sec)||sec<=0) return '--:--';
    const s=Math.round(sec), m=(s/60)|0, r=s%60;
    return m+':' + (r<10?'0':'') + r;
  }
  function updateDurationLabel(){
    if (!durationEl) return;
    if (totalSongTicks==null) { durationEl.textContent='--:--'; return; }
    durationEl.textContent = formatMMSS(Tone.Ticks(totalSongTicks).toSeconds());
  }
  function updateTempoLabel(){
    if (!tempoLabel) return;
    tempoLabel.textContent = `${Math.round((Number(tempoRange.value)/baseBpm)*100)}% (${tempoRange.value} BPM)`;
  }
  function applyTempo(){
    Tone.Transport.bpm.value = Number(tempoRange.value);
    updateTempoLabel();
    updateDurationLabel();
  }

  // ===== Master & metronome synths ===============================
  function ensureMaster(){
    if (masterBus) return;
    masterBus = new Tone.Gain(1);
    limiter   = new Tone.Limiter(-1);
    masterBus.connect(limiter);
    limiter.toDestination();
  }
  async function ensureMetronome(){
    if (metroAccent&&metroTick) return;
    ensureMaster();
    metroAccent = new Tone.Synth({ oscillator:{type:'square'}, envelope:{attack:0.001,decay:0.03,sustain:0,release:0.02} });
    metroTick   = new Tone.Synth({ oscillator:{type:'square'}, envelope:{attack:0.001,decay:0.02,sustain:0,release:0.01} });
    metroAccent.volume.value = -3;
    metroTick.volume.value   = -6;
    metroAccent.connect(masterBus);
    metroTick.connect(masterBus);
  }

  // ===== Piano Sampler ==========================================
  async function ensurePiano(){
    await Tone.start();
    ensureMaster();
    await ensureMetronome();
    if (piano) return;
    const reverb = new Tone.Reverb({ decay:1.8, wet:0.15, preDelay:0.01 });
    try{ await reverb.generate(); }catch{}
    piano = new Tone.Sampler({
      urls:{
        A0:"A0.mp3",
        C1:"C1.mp3","D#1":"Ds1.mp3","F#1":"Fs1.mp3",A1:"A1.mp3",
        C2:"C2.mp3","D#2":"Ds2.mp3","F#2":"Fs2.mp3",A2:"A2.mp3",
        C3:"C3.mp3","D#3":"Ds3.mp3","F#3":"Fs3.mp3",A3:"A3.mp3",
        C4:"C4.mp3","D#4":"Ds4.mp3","F#4":"Fs4.mp3",A4:"A4.mp3",
        C5:"C5.mp3","D#5":"Ds5.mp3","F#5":"Fs5.mp3",A5:"A5.mp3",
        C6:"C6.mp3","D#6":"Ds6.mp3","F#6":"Fs6.mp3",A6:"A6.mp3",
        C7:"C7.mp3","D#7":"Ds7.mp3","F#7":"Fs7.mp3",A7:"A7.mp3",
        C8:"C8.mp3"
      },
      release:1.2, attack:0.002, curve:'exponential',
      baseUrl:"https://tonejs.github.io/audio/salamander/"
    });
    piano.connect(masterBus);
    piano.connect(reverb);
    reverb.connect(masterBus);
    await piano.loaded;
  }

  // ===== Warmup ==================================================
  let didWarm=false;
  async function warmup(){
    if (didWarm) return;
    await Tone.start();
    await ensurePiano();
    await ensureMetronome();
    const t = Tone.now()+0.05;
    const prev = piano.volume.value;
    try{
      piano.volume.value=-80;
      piano.triggerAttackRelease('A4',0.05,t,0.001);
      metroTick.triggerAttackRelease('A5','32n',t+0.02);
    }finally{ piano.volume.value=prev; }
    didWarm=true;
  }

  // ===== Clear/Stop ==============================================
  function clearEnd(){ if(endEventId!=null){ Tone.Transport.clear(endEventId); endEventId=null; } }
  function clearParts(){
    if (part){ try{ part.stop(); }catch{} part.dispose(); part=null; }
    if (metroPart){ try{ metroPart.stop(); }catch{} metroPart.dispose(); metroPart=null; }
    clearEnd();
    Tone.Transport.stop();
    Tone.Transport.seconds=0;
  }

  // ===== Durata totale (Tone ticks) =============================
  function computeTotalToneTicks(midi, toToneTicks){
    let max=0;
    for(const tr of midi.tracks){
      for(const n of tr.notes){
        const end = toToneTicks((n.ticks||0)+(n.durationTicks||0));
        if (end>max) max=end;
      }
    }
    if (max===0 && Number.isFinite(midi.duration)){
      max = Tone.Time(midi.duration+0.001).toTicks();
    }
    return max||null;
  }

  // ===== Helpers MIDI maps (time sig & tempo alla tick X) =======
  function findTimeSigAtTick(header, tickDefault){
    // header.timeSignatures: [{ticks, timeSignature:[n,d]}]
    const arr = header.timeSignatures||[];
    if (!arr.length) return { n:4, d:4, at:0 };
    let best = arr[0];
    for (const ts of arr){ if (ts.ticks<=tickDefault && ts.ticks>=best.ticks) best=ts; }
    const [n,d] = best.timeSignature||[4,4];
    return { n: n||4, d: d||4, at: best.ticks||0 };
  }
  function findTempoAtTick(header, tickDefault){
    // header.tempos: [{ticks, bpm}]
    const arr = header.tempos||[];
    if (!arr.length) return { bpm:120, at:0 };
    let best = arr[0];
    for (const t of arr){ if (t.ticks<=tickDefault && t.ticks>=best.ticks) best=t; }
    return { bpm: best.bpm||120, at: best.ticks||0 };
  }

  // ===== Carica MIDI + costruisci Parts =========================
  async function loadMidi(url, visibleName, opts={}){
    await Tone.start();
    await ensurePiano();
    await warmup();

    Tone.Transport.loop=false;
    statusEl && (statusEl.textContent='Carico MIDI…');
    btnPlay && (btnPlay.disabled=true);
    btnStop && (btnStop.disabled=true);

    // Buffer (cache)
    let buf;
    if (midiCache.has(url)) buf=midiCache.get(url);
    else {
      const res = await fetch(url, { cache:'no-store' });
      if (!res.ok) throw new Error('Fetch MIDI fallito');
      buf = await res.arrayBuffer();
      midiCache.set(url, buf);
    }

    const midi = new Midi(buf);
    const midiPPQ = midi.header.ppq || 480;
    const tonePPQ = Tone.Transport.PPQ; // 192
    const toToneTicks = (t)=> Math.round((t||0) * tonePPQ / midiPPQ);

    // ----- raccogli tutte le note (per zero globale) -------------
    const allNotes = [];
    midi.tracks.forEach(tr=>{
      tr.notes.forEach(n=>{
        allNotes.push({
          tMidi: n.ticks||0,
          dMidi: n.durationTicks||1,
          ch: (Number.isFinite(n.channel)?n.channel:(Number.isFinite(tr.channel)?tr.channel:null)),
          name: n.name,
          vel: n.velocity ?? 0.8
        });
      });
    });

    // Se vuoto
    if (!allNotes.length){
      clearParts();
      isLoaded=false;
      statusEl&&(statusEl.textContent='Nessuna nota nel file');
      btnStop&&(btnStop.disabled=false);
      return;
    }

    // ----- PRIMA NOTA GLOBALE (zero comune melodia+metronomo) ----
    const globalFirstTickMidi = allNotes.reduce((m,n)=> Math.min(m,n.tMidi), Number.POSITIVE_INFINITY);

    // ----- time signature e tempo VALIDI a quella tick -----------
    const tsNow = findTimeSigAtTick(midi.header, globalFirstTickMidi);
    beatsPerBar = tsNow.n; beatUnit = tsNow.d;
    try { Tone.Transport.timeSignature = [beatsPerBar, beatUnit]; }
    catch { Tone.Transport.timeSignature = beatsPerBar; }

    const tempoNow = findTempoAtTick(midi.header, globalFirstTickMidi);
    baseBpm = tempoNow.bpm || 120;

    // UI tempo: forza BPM file salvo preferenza utente
    const wantFileTempo = opts.forceFileTempo===true;
    if (wantFileTempo){ userTempoTouched=false; }
    if (!userTempoTouched){
      tempoRange.value = clamp(Math.round(baseBpm), 20, 240);
    }
    applyTempo();

    // ----- filtri canali per RH/LH opzionali ---------------------
    const targetCh1b = (opts.targetChannel1based===1)?1:(opts.targetChannel1based===2)?2:null;
    // capire base 0/1 per canale grezzo
    const chSet = new Set(allNotes.map(n=>n.ch).filter(c=>c!==null));
    const hasZero = [...chSet].some(c=>c===0);
    const to1b = (raw)=> (raw==null?null : (hasZero?raw+1:raw));

    function passFilter(n){
      if (!targetCh1b) return true;
      return to1b(n.ch) === targetCh1b;
    }

    // ----- Eventi melodia (Tone ticks), normalizzati allo ZERO ---
    const melRaw = allNotes.filter(passFilter).sort((a,b)=>a.tMidi-b.tMidi);
    if (!melRaw.length){
      clearParts();
      isLoaded=false;
      statusEl&&(statusEl.textContent = `Nessuna nota sul canale ${targetCh1b||'?'} `);
      btnStop&&(btnStop.disabled=false);
      return;
    }

    const firstMelTone = toToneTicks(globalFirstTickMidi); // ZERO comune
    const eventsMel = melRaw.map(ev=>({
      time: Tone.Ticks( toToneTicks(ev.tMidi) - firstMelTone ),
      name: ev.name,
      durTicks: toToneTicks(ev.dMidi),
      velocity: ev.vel
    }));

    // ----- Durata totale (etichetta) -----------------------------
    totalSongTicks = computeTotalToneTicks(midi, toToneTicks);
    updateDurationLabel();

    // ----- reset/offset count-in --------------------------------
    clearParts();
    Tone.Transport.seconds=0;
    const partOffsetStr = countInOn ? '1m' : 0;
    const partOffsetSec = Tone.Time(partOffsetStr).toSeconds();

    // ----- Part melodia ------------------------------------------
    part = new Tone.Part((time, ev)=>{
      const vel = Math.min(1, Math.max(0.02, ev.velocity||0.8));
      const durSec = Tone.Ticks(ev.durTicks).toSeconds();
      piano?.triggerAttackRelease?.(ev.name, Math.max(0.06,durSec), time, vel);

      if (window._pianoOn && window._pianoOff){
        Tone.Draw.schedule(()=>window._pianoOn(ev.name), time);
        Tone.Draw.schedule(()=>window._pianoOff(ev.name), time+Math.max(0.06,durSec));
      }
    }, eventsMel).start(partOffsetStr);

    // ----- METRONOMO: dominio MIDI + zero globale ----------------
    // Beat/misura in MIDI ticks
    const midiBeatTicks = Math.round(midiPPQ * (4/beatUnit));
    const midiBarTicks  = midiBeatTicks * beatsPerBar;

    // Offset di fase rispetto all'INIZIO misura valido a quella zona
    // distanza della prima nota globale dalla SUA misura: (tick - ts.at) % bar
    const offsetWithinBarMidi = ((globalFirstTickMidi - tsNow.at) % midiBarTicks + midiBarTicks) % midiBarTicks;
    const firstAccentMidi = (midiBarTicks - offsetWithinBarMidi) % midiBarTicks;

    // Durata normalizzata (MIDI) rispetto allo zero globale
    const lastNote = allNotes.reduce((m,n)=> Math.max(m, n.tMidi + n.dMidi), 0);
    const songLenMidiNorm = Math.max(0, lastNote - globalFirstTickMidi);

    // Eventi click in MIDI → convertiti in Tone ticks CON LO STESSO ZERO
    const metroEvents = [];
    for (let k=0, tMidi=firstAccentMidi; tMidi<=songLenMidiNorm + beatsPerBar*midiBeatTicks; k++, tMidi+=midiBeatTicks){
      const toneTick = toToneTicks(globalFirstTickMidi + tMidi) - firstMelTone;  // stesso zero
      metroEvents.push({ time: Tone.Ticks(toneTick), accented: (k%beatsPerBar)===0 });
    }

    metroPart = new Tone.Part((time, ev)=>{
      const s = ev.accented ? metroAccent : metroTick;
      s?.triggerAttackRelease?.(ev.accented?'C6':'A5','16n', time + METRO_NUDGE_SEC);
    }, metroEvents).start(partOffsetStr);
    metroPart.mute = !metroOn;

    // ----- Fine brano / repeat -----------------------------------
    const endToneTicks = eventsMel.length
      ? (eventsMel[eventsMel.length-1].time.toTicks() + eventsMel[eventsMel.length-1].durTicks)
      : toToneTicks(songLenMidiNorm);
    const endTimeSec = Tone.Ticks(endToneTicks).toSeconds() + 0.05;

    clearEnd();
    endEventId = Tone.Transport.scheduleOnce(()=>{
      if (repeatOn){
        Tone.Transport.seconds=0;
        // se count-in e metro spento → abilita click solo per 1 misura
        if (countInOn && !metroOn && metroPart){
          metroPart.mute=false;
          Tone.Transport.scheduleOnce(()=>{
            metroPart.mute=true;
          }, Tone.Time('1m').toSeconds());
        }
        statusEl&&(statusEl.textContent='Ripete');
        Tone.Transport.start("+"+START_AHEAD_SEC);
      } else {
        pauseCurrent();
        Tone.Transport.seconds=0;
        statusEl&&(statusEl.textContent='Finito');
      }
    }, partOffsetSec + endTimeSec);

    // ----- UI ready ----------------------------------------------
    currentUrl = url;
    isLoaded = true;
    titleEl && (titleEl.textContent = visibleName || url.split('/').pop());
    const targetLabel = targetCh1b ? ` (canale ${targetCh1b})` : '';
    statusEl && (statusEl.textContent = `Pronto${targetLabel}`);
    btnPlay && (btnPlay.disabled=false);
    btnStop && (btnStop.disabled=false);
  }

  // ===== Play/Pause/Stop ========================================
  async function playCurrent(){
    if(!isLoaded) return;
    await warmup(); await ensureMetronome();

    // Count-in: forza metronomo 1 misura se spento
    if (countInOn && Tone.Transport.seconds===0 && metroPart && !metroOn){
      metroPart.mute=false;
      Tone.Transport.scheduleOnce(()=>{ metroPart.mute=true; }, Tone.Time('1m').toSeconds());
    }

    Tone.Transport.start("+"+START_AHEAD_SEC);
    btnPlay && (btnPlay.textContent=icoPause);
    statusEl && (statusEl.textContent='In riproduzione');
  }
  function pauseCurrent(){
    Tone.Transport.pause();
    btnPlay && (btnPlay.textContent=icoPlay);
    statusEl && (statusEl.textContent='In pausa');
  }
  function stopCurrent(){
    clearParts();
    if (currentUrl){
      isLoaded=true;
      btnPlay && (btnPlay.textContent=icoPlay);
      statusEl && (statusEl.textContent='Pronto');
    }
  }

  // ===== Listeners UI ===========================================
  btnPlay?.addEventListener('click', async ()=>{
    if (!isLoaded) return;
    if (Tone.Transport.state==='started') pauseCurrent();
    else {
      if (!part && currentUrl){
        try{ await loadMidi(currentUrl, titleEl?.textContent); }
        catch(e){ console.error(e); statusEl&&(statusEl.textContent='Errore ricarica'); return; }
      }
      playCurrent();
    }
  });
  btnStop?.addEventListener('click', stopCurrent);

  btnRepeat?.addEventListener('click', ()=>{
    repeatOn = !repeatOn;
    btnRepeat?.classList.toggle('btn-warning', repeatOn);
    btnRepeat?.classList.toggle('btn-outline-secondary', !repeatOn);
    btnRepeat?.setAttribute('aria-pressed', String(repeatOn));
  });

  btnMetro?.addEventListener('click', async ()=>{
    await Tone.start(); await ensureMetronome();
    metroOn = !metroOn;
    btnMetro?.classList.toggle('btn-success', metroOn);
    btnMetro?.classList.toggle('btn-outline-dark', !metroOn);
    btnMetro?.setAttribute('aria-pressed', String(metroOn));
    if (metroPart) metroPart.mute = !metroOn;
  });

  btnCountIn?.addEventListener('click', ()=>{
    countInOn = !countInOn;
    btnCountIn?.classList.toggle('btn-success', countInOn);
    btnCountIn?.classList.toggle('btn-outline-secondary', !countInOn);
    btnCountIn?.setAttribute('aria-pressed', String(countInOn));
  });

  function tempoChanged(){
    Tone.Transport.bpm.value = Number(tempoRange.value);
    userTempoTouched = true;
    updateTempoLabel();
    updateDurationLabel();
  }
  tempoRange?.addEventListener('input', tempoChanged);
  tempoRange?.addEventListener('change', tempoChanged);
  tempoDown?.addEventListener('click', ()=>{ tempoRange.value=clamp(Number(tempoRange.value)-5,20,240); tempoChanged(); });
  tempoUp  ?.addEventListener('click', ()=>{ tempoRange.value=clamp(Number(tempoRange.value)+5,20,240); tempoChanged(); });

  // ===== Iniezione bottoni su link .mid/.midi ====================
  (function setupRowButtons(){
    const CSS = `
      .midi-btn-hand{border:none;background:none;cursor:pointer;margin-left:.35rem}
      .midi-btn-hand span{display:inline-block;font-size:.7rem;font-weight:600;
        padding:.15rem .35rem;border-radius:.3rem;border:1px solid rgba(0,0,0,.2)}
      .midi-btn-rh span{background:#e7f1ff}
      .midi-btn-lh span{background:#eaf9ea}
      .midi-btn-hand:hover span{filter:brightness(0.95)}
      .midi-small-play{border:none;background:none;cursor:pointer;margin-left:.4rem;vertical-align:middle}
      .midi-small-play i{font-size:1rem;line-height:1}
    `;
    const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);

    function getInfoFromAnchor(a){
      const tr = a.closest('tr');
      const href = a.getAttribute('href');
      if (!href) return null;
      return { url: new URL(href, location.href).href, name: (tr?.querySelector('td:first-child')?.textContent || '').trim() };
    }

    async function onPlayWhole(a){
      const info=getInfoFromAnchor(a); if(!info) return;
      try{
        statusEl&&(statusEl.textContent='Carico…');
        await loadMidi(info.url, `${info.name}`, { forceFileTempo:true });
        await playCurrent();
      }catch(e){ console.error(e); statusEl&&(statusEl.textContent='Errore'); }
    }
    async function onPlayRH(a){
      const info=getInfoFromAnchor(a); if(!info) return;
      try{
        statusEl&&(statusEl.textContent='Carico (RH)…');
        await loadMidi(info.url, `${info.name} (RH)`, { targetChannel1based:1, forceFileTempo:true });
        await playCurrent();
      }catch(e){ console.error(e); statusEl&&(statusEl.textContent='Errore (RH)'); }
    }
    async function onPlayLH(a){
      const info=getInfoFromAnchor(a); if(!info) return;
      try{
        statusEl&&(statusEl.textContent='Carico (LH)…');
        await loadMidi(info.url, `${info.name} (LH)`, { targetChannel1based:2, forceFileTempo:true });
        await playCurrent();
      }catch(e){ console.error(e); statusEl&&(statusEl.textContent='Errore (LH)'); }
    }

    function addButtonsForAnchor(a){
      if (a.dataset.midiButtons==='1') return;
      a.dataset.midiButtons='1';

      const btnSmall=document.createElement('button');
      btnSmall.type='button';
      btnSmall.className='midi-small-play';
      btnSmall.setAttribute('aria-label','Riproduci intero brano');
      btnSmall.title='Play intero brano';
      btnSmall.innerHTML=`<i class="bi bi-play-fill"></i>`;
      btnSmall.addEventListener('click',ev=>{ev.preventDefault(); onPlayWhole(a);});

      const btnRH=document.createElement('button');
      btnRH.type='button';
      btnRH.className='midi-btn-hand midi-btn-rh';
      btnRH.title='Riproduci Mano Destra (canale 1)';
      btnRH.setAttribute('aria-label','Riproduci mano destra, canale 1');
      btnRH.innerHTML=`<span>▶︎ RH</span>`;
      btnRH.addEventListener('click',ev=>{ev.preventDefault(); onPlayRH(a);});

      const btnLH=document.createElement('button');
      btnLH.type='button';
      btnLH.className='midi-btn-hand midi-btn-lh';
      btnLH.title='Riproduci Mano Sinistra (canale 2)';
      btnLH.setAttribute('aria-label','Riproduci mano sinistra, canale 2');
      btnLH.innerHTML=`<span>▶︎ LH</span>`;
      btnLH.addEventListener('click',ev=>{ev.preventDefault(); onPlayLH(a);});

      a.after(btnSmall); btnSmall.after(btnRH); btnRH.after(btnLH);
    }

    function injectButtons(){
      const anchors = document.querySelectorAll('section.col-12.col-lg-9 a[href$=".mid"], section.col-12.col-lg-9 a[href$=".midi"]');
      anchors.forEach(addButtonsForAnchor);
    }
    window.refreshMidiButtons = injectButtons;
    if (document.readyState==='complete') injectButtons();
    else { document.addEventListener('DOMContentLoaded', injectButtons); window.addEventListener('load', injectButtons); }
  })();

  // ===== Pulsanti globali data-midi-src ==========================
  document.addEventListener('click', async (e)=>{
    const trg = e.target.closest('[data-midi-src]');
    if (!trg) return;
    e.preventDefault();
    const url = trg.getAttribute('data-midi-src');
    const vis = trg.getAttribute('data-title') || 'MIDI';
    try{
      statusEl&&(statusEl.textContent='Carico…');
      await loadMidi(url, vis, { forceFileTempo:true });
      await playCurrent();
    }catch(err){ console.error(err); statusEl&&(statusEl.textContent='Errore'); }
  });

  // ===== Scorciatoie tastiera ===================================
  document.addEventListener('keydown',(e)=>{
    if (e.target && (/input|textarea|select/i).test(e.target.tagName)) return;
    if (e.code==='Space'){ e.preventDefault(); btnPlay?.click(); }
    else if (e.key?.toLowerCase()==='r'){ e.preventDefault(); btnRepeat?.click(); }
    else if (e.key?.toLowerCase()==='m'){ e.preventDefault(); btnMetro?.click(); }
    else if (e.key==='+'||e.key==='='){ e.preventDefault(); tempoUp?.click(); }
    else if (e.key==='-'){ e.preventDefault(); tempoDown?.click(); }
  });

  // ===== Unlock audio (iOS/Safari) ===============================
  (function(){
    let unlocked=false;
    function unlock(){
      if(unlocked) return;
      if (window.Tone && Tone.context && Tone.context.state!=='running'){
        Tone.start().catch(()=>{});
      }
      unlocked=true;
      window.removeEventListener('pointerdown',unlock,true);
      window.removeEventListener('keydown',unlock,true);
    }
    window.addEventListener('pointerdown',unlock,true);
    window.addEventListener('keydown',unlock,true);
  })();

  // ===== Init ====================================================
  if (bar){
    bar.classList.remove('d-none');
    btnPlay&&(btnPlay.disabled=true);
    btnStop&&(btnStop.disabled=true);
    statusEl&&(statusEl.textContent='Regola i BPM e scegli un brano');
  }
  updateDurationLabel();
});
