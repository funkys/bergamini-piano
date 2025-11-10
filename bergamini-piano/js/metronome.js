// js/metronome.js — Metronomo riscritto da zero
// Dipendenze: Tone.js
// API esposta in window.MidiPlayer.metronome
(function (root) {
  const MP = root.MidiPlayer || (root.MidiPlayer = {});
  const S  = MP.state     || (MP.state     = { ui:{} });
  const M  = MP.metronome || (MP.metronome = {});

  // ===== Config =====
  const GAIN_ACCENT_DB = -3;
  const GAIN_TICK_DB   = -6;

  // Stato interno
  let accent = null;   // Tone.Synth
  let tick   = null;   // Tone.Synth
  let part   = null;   // Tone.Part (eventi metronomo)
  let attachedBtn = null;

  // ===== Helpers =====
  function db(v){ return (new Tone.Gain().toDestination(), v); } // placeholder

  function ensureAudioGraph(){
    if (accent && tick) return;

    // Bus master (riusa se esiste)
    if (!S._masterBus){
      S._masterBus = new Tone.Gain(1);
      S._limiter   = new Tone.Limiter(-1).toDestination();
      S._masterBus.connect(S._limiter);
    }

    accent = new Tone.Synth({
      oscillator:{ type:'square' },
      envelope:{ attack:0.001, decay:0.03, sustain:0, release:0.02 }
    });
    tick   = new Tone.Synth({
      oscillator:{ type:'square' },
      envelope:{ attack:0.001, decay:0.02, sustain:0, release:0.01 }
    });

    accent.volume.value = GAIN_ACCENT_DB;
    tick.volume.value   = GAIN_TICK_DB;

    accent.connect(S._masterBus);
    tick.connect(S._masterBus);

    // Esponi in state (retrocompatibilità se altri moduli li leggono)
    S.metroAccent = accent;
    S.metroTick   = tick;
  }

  function unitStrFromBeatUnit(beatUnit){
    // 1,2,4,8,16 -> '1n','2n','4n','8n','16n'
    const map = {1:'1n',2:'2n',4:'4n',8:'8n',16:'16n'};
    return map[beatUnit] || '4n';
  }

  function uiUpdate(btn){
    const b = btn || attachedBtn;
    if (!b) return;
    b.classList.toggle('btn-success', !!S.metroOn);
    b.classList.toggle('btn-outline-dark', !S.metroOn);
    b.setAttribute('aria-pressed', String(!!S.metroOn));
    b.title = S.metroOn ? 'Metronomo attivo' : 'Metronomo disattivato';
  }

  function disposePart(){
    if (part){ try{ part.stop(); }catch{} part.dispose(); part = null; }
  }

  // ===== API: toggle / set / isOn ============================================
  M.setOn = function(on){
    S.metroOn = !!on;
    if (part) part.mute = !S.metroOn;
    uiUpdate();
  };
  M.toggle = function(){ M.setOn(!S.metroOn); };
  M.isOn   = function(){ return !!S.metroOn; };

  // ===== API: collega il bottone (anche click dentro l'SVG) ===================
  M.attachButton = function(selectorOrEl){
    const btn = typeof selectorOrEl === 'string' ? document.querySelector(selectorOrEl) : selectorOrEl;
    if (!btn) return;
    attachedBtn = btn;
    uiUpdate(btn);

    // Delega: cattura anche click su <svg>/<path>
    document.addEventListener('click', async (e)=>{
      const targetBtn = e.target.closest('#' + btn.id);
      if (!targetBtn) return;
      e.preventDefault();

      // Sblocco + synth pronti
      try { await Tone.start(); Tone.context.resume(); } catch {}
      ensureAudioGraph();

      M.toggle();
    });
  };

  // ===== API: costruisci gli eventi del metronomo per un brano ===============
  /**
   * buildForSong(options)
   * @param {Object} options
   * @param {number} options.midiPPQ                 - PPQ del file MIDI (es. 480)
   * @param {[number,number]} options.timeSignature  - [beatsPerBar, beatUnit] es. [4,4]
   * @param {number} options.tsTicks                 - tick MIDI della time signature (0 se primissima)
   * @param {function(number):number} options.toToneTicks - converter MIDI ticks -> Tone ticks
   * @param {number} options.globalFirstTickMidi     - tick MIDI della PRIMA nota globale (usato per l’allineamento)
   * @param {number} options.lastEndTickMidi         - tick MIDI della FINE (max end note)
   * @param {string|number} options.partOffset       - '1m' oppure 0 (per il count-in)
   * @param {number} [options.nudgeSeconds=0]        - micro correzione in secondi (se vuoi anticipare/ritardare i click)
   */
  M.buildForSong = function(options){
    disposePart();
    ensureAudioGraph();

    const {
      midiPPQ,
      timeSignature,
      tsTicks,
      toToneTicks,
      globalFirstTickMidi,
      lastEndTickMidi,
      partOffset,
      nudgeSeconds = 0
    } = options;

    const beatsPerBar = Number(timeSignature?.[0] || 4);
    const beatUnit    = Number(timeSignature?.[1] || 4);

    // imposta TS sul Transport (aiuta count-in e label '1m')
    try { Tone.Transport.timeSignature = [beatsPerBar, beatUnit]; }
    catch { Tone.Transport.timeSignature = beatsPerBar; }

    // calcola ampiezza del battito in TICKS MIDI
    const beatTicksMidi = Math.round(midiPPQ * (4/beatUnit));
    const barTicksMidi  = beatTicksMidi * beatsPerBar;

    // Offset della prima nota rispetto alla griglia di misura
    // (quanti tick mancano al prossimo battito 1 della misura)
    const offsetWithinBarMidi = ((globalFirstTickMidi - (tsTicks||0)) % barTicksMidi + barTicksMidi) % barTicksMidi;
    const firstAccentDeltaMidi = (barTicksMidi - offsetWithinBarMidi) % barTicksMidi;

    // Distribuisci eventi da quel primo accento fino alla fine del brano (2 battiti extra)
    const songLenMidiNorm = Math.max(0, lastEndTickMidi - globalFirstTickMidi);
    const metroEvents = [];
    for (let k=0, tMidi=firstAccentDeltaMidi; tMidi<=songLenMidiNorm + 2*beatTicksMidi; k++, tMidi += beatTicksMidi){
      const toneTickFromZero = toToneTicks(globalFirstTickMidi + tMidi) - toToneTicks(globalFirstTickMidi);
      metroEvents.push({ time: Tone.Ticks(toneTickFromZero), accented: (k % beatsPerBar) === 0 });
    }

    // Crea Part (in tempo musicale: si adatta ai cambi BPM)
    const startAt = partOffset || 0; // '1m' oppure 0
    part = new Tone.Part((time, ev)=>{
      const s = ev.accented ? accent : tick;
      s?.triggerAttackRelease?.(ev.accented ? 'C6' : 'A5', '16n', time + nudgeSeconds);
    }, metroEvents).start(startAt);

    // Rispetta ON/OFF attuale
    part.mute = !S.metroOn;

    // Esponi (retrocompatibilità se altri moduli la usano)
    S.metroPart = part;

    return part;
  };

  // ===== API: clear (cancella eventi) ========================================
  M.clear = function(){
    disposePart();
  };

  // ===== API: init (facoltativa) =============================================
  M.ensure = async function(){
    await Tone.start();
    ensureAudioGraph();
  };

})(window);
