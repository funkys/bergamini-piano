// js/audio.js — gestione audio robusta (Sampler pronto prima di suonare)
(function (root) {
  const MP = (root.MidiPlayer ||= {});
  const S  = (MP.state ||= { ui:{} });
  const A  = (MP.audio ||= {});

  // ===== Master bus ==========================================================
  function ensureMasterBus(){
    if (S._masterBus) return;
    S._masterBus = new Tone.Gain(1);
    S._limiter   = new Tone.Limiter(-1).toDestination();
    S._masterBus.connect(S._limiter);
  }

  // ===== Piano Sampler (Salamander) =========================================
  let pianoInitStarted = false;
  let pianoReadyPromise = null;

  A.ensurePiano = async function ensurePiano(){
    await Tone.start();
    ensureMasterBus();
    if (pianoInitStarted) return;
    pianoInitStarted = true;

    // Costruisco il Sampler UNA volta sola
    S.piano = new Tone.Sampler({
      urls: {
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

    // Dry/Wet semplice con un Riverbero leggerezmente bagnato
    const reverb = new Tone.Reverb({ decay:1.8, wet:0.15, preDelay:0.01 });
    try { await reverb.generate(); } catch {}
    S.piano.connect(S._masterBus);  // dry
    S.piano.connect(reverb);        // send
    reverb.connect(S._masterBus);   // return

    // Promise di readiness centralizzata
    pianoReadyPromise = (async () => {
      try { await S.piano.loaded; } catch (e) { console.error('Sampler load error', e); throw e; }
      return S.piano;
    })();
  };

  // Da chiamare sempre prima di suonare
  A.whenPianoReady = async function whenPianoReady(){
    await Tone.start();
    ensureMasterBus();
    if (!pianoInitStarted) await A.ensurePiano();
    return pianoReadyPromise ? pianoReadyPromise : Promise.resolve(S.piano);
  };

  // ===== Warmup (SENZA toccare il Sampler non pronto) ========================
  let didWarmup = false;
  A.warmup = async function warmup(){
    if (didWarmup) return;
    await Tone.start();
    ensureMasterBus();

    // piccolo ping con un synth effimero (non il Sampler)
    try {
      const blip = new Tone.Synth({
        oscillator:{type:'sine'}, envelope:{attack:0.001, decay:0.02, sustain:0, release:0.02}
      }).connect(S._masterBus);
      blip.volume.value = -60;
      blip.triggerAttackRelease('A4', 0.02, Tone.now()+0.03);
      setTimeout(()=>{ try { blip.dispose(); } catch {} }, 200);
    } catch {}
    didWarmup = true;
  };

  // ===== Metronomo (synth semplici, non dipendono dal Sampler) ===============
  let metroInit = false;
  A.ensureMetronome = async function ensureMetronome(){
    await Tone.start();
    ensureMasterBus();
    if (metroInit) return;
    S.metroAccent = new Tone.Synth({
      oscillator:{type:'square'}, envelope:{attack:0.001, decay:0.03, sustain:0, release:0.02}
    });
    S.metroTick = new Tone.Synth({
      oscillator:{type:'square'}, envelope:{attack:0.001, decay:0.02, sustain:0, release:0.01}
    });
    S.metroAccent.volume.value = -3;
    S.metroTick.volume.value   = -6;
    S.metroAccent.connect(S._masterBus);
    S.metroTick.connect(S._masterBus);
    metroInit = true;
  };

  // ===== Ensure stack completo ==============================================
  A.ensureAudioStack = async function ensureAudioStack(){
    await Tone.start();
    try { Tone.context.resume(); } catch {}
    await A.ensurePiano();
    await A.warmup();
  };

})(window);
