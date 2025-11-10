// js/midiLoader.js — attende il Sampler prima di suonare (fix "buffer not loaded")
// e NON cancella più le Part quando si preme play (rimosso Transport.cancel in playCurrent)
(function (root) {
  const S  = (root.MidiPlayer.state  ||= { ui:{} });
  const U  = (root.MidiPlayer.utils  ||= {});
  const A  = (root.MidiPlayer.audio  ||= {});
  const M  =  root.MidiPlayer.metronome; // opzionale se usi metronome.js

  S.midiCache = S.midiCache instanceof Map ? S.midiCache : new Map();

  function setStatus(txt){ try{ S.ui.statusEl && (S.ui.statusEl.textContent=txt); }catch{} }
  function makeToToneTicks(midiPPQ){ const tonePPQ = Tone.Transport.PPQ; return (t)=> Math.round((t||0)*tonePPQ/midiPPQ); }

  function clearParts(){
    if (S.notePart){ try{ S.notePart.stop(); }catch{} S.notePart.dispose(); S.notePart=null; }
    if (S.metroPart){ try{ S.metroPart.stop(); }catch{} S.metroPart.dispose(); S.metroPart=null; }
    if (S.endEvt!=null){ Tone.Transport.clear(S.endEvt); S.endEvt=null; }
    try { Tone.Transport.stop(); } catch {}
    // Qui si può cancellare tutto perché stiamo anche distruggendo le Part
    Tone.Transport.cancel(0);
    Tone.Transport.position = 0;
    Tone.Transport.seconds  = 0;
  }

  function computeTotalToneTicks(midi, toToneTicks){
    let max=0;
    for(const tr of midi.tracks){
      for(const n of tr.notes){
        const end = toToneTicks((n.ticks||0)+(n.durationTicks||0));
        if (end>max) max=end;
      }
    }
    if (max===0 && Number.isFinite(midi.duration)){
      max = Tone.Time(midi.duration + 0.001).toTicks();
    }
    return max||null;
  }

  async function loadMidi(url, visibleName, opts={}){
    try{
      await A.ensureAudioStack();
      await A.whenPianoReady(); // aspetta davvero i campioni

      Tone.Transport.loop = false;
      setStatus('Carico MIDI…');
      S.ui.btnPlay && (S.ui.btnPlay.disabled = true);
      S.ui.btnStop && (S.ui.btnStop.disabled = true);

      // fetch + cache
      let buf;
      if (S.midiCache.has(url)) buf = S.midiCache.get(url);
      else {
        const res = await fetch(url, { cache:'no-store' });
        if (!res.ok) throw new Error(`Fetch MIDI fallito (${res.status}) per "${url}"`);
        buf = await res.arrayBuffer();
        S.midiCache.set(url, buf);
      }
      const midi = new Midi(buf);

      const midiPPQ = midi.header.ppq || 480;
      const toToneTicks = makeToToneTicks(midiPPQ);

      // raccogli note
      const all = [];
      midi.tracks.forEach(tr=>{
        tr.notes.forEach(n=>{
          all.push({
            t: n.ticks||0,
            d: n.durationTicks||1,
            ch: (Number.isFinite(n.channel)?n.channel:(Number.isFinite(tr.channel)?tr.channel:null)),
            name: n.name,
            vel: n.velocity ?? 0.8
          });
        });
      });
      if (!all.length){
        clearParts();
        S.isLoaded=false;
        setStatus('Nessuna nota nel file');
        S.ui.btnStop && (S.ui.btnStop.disabled=false);
        return { built:false };
      }

      // primi/ultimi tick
      const globalFirstTickMidi = all.reduce((m,n)=> Math.min(m,n.t), Number.POSITIVE_INFINITY);
      const lastEndTickMidi     = all.reduce((m,n)=> Math.max(m, n.t + n.d), 0);

      // TS attiva
      const tsArr = midi.header.timeSignatures || [];
      let tsBest = tsArr[0] || { ticks:0, timeSignature:[4,4] };
      for (const ts of tsArr){ if (ts.ticks <= globalFirstTickMidi && ts.ticks >= tsBest.ticks) tsBest = ts; }
      const beatsPerBar = (tsBest.timeSignature?.[0]) || 4;
      const beatUnit    = (tsBest.timeSignature?.[1]) || 4;
      try { Tone.Transport.timeSignature = [beatsPerBar, beatUnit]; }
      catch { Tone.Transport.timeSignature = beatsPerBar; }

      // tempo iniziale
      const tempoArr = midi.header.tempos || [];
      let tempoBest = tempoArr[0] || { ticks:0, bpm:120 };
      for (const t of tempoArr){ if (t.ticks <= globalFirstTickMidi && t.ticks >= tempoBest.ticks) tempoBest = t; }
      S.baseBpm = tempoBest.bpm || 120;

      // slider BPM
      const wantFileTempo = opts.forceFileTempo===true;
      if (wantFileTempo){ S.userTempoTouched=false; }
      if (!S.userTempoTouched && S.ui.tempoRange){
        S.ui.tempoRange.value = (Math.max(20, Math.min(240, Math.round(S.baseBpm))));
      }
      Tone.Transport.bpm.value = Number(S.ui.tempoRange?.value || S.baseBpm);
      U.updateTempoLabel?.();

      // filtro canali
      const targetCh1b = (opts.targetChannel1based===1)?1:(opts.targetChannel1based===2)?2:null;
      const chSet = new Set(all.map(n=>n.ch).filter(c=>c!==null));
      const hasZero = [...chSet].some(c=>c===0);
      const to1b = (raw)=> (raw==null?null : (hasZero?raw+1:raw));
      const mel = all.filter(n=> !targetCh1b || to1b(n.ch)===targetCh1b).sort((a,b)=>a.t-b.t);
      if (!mel.length){
        clearParts();
        S.isLoaded=false;
        setStatus(`Nessuna nota sul canale ${targetCh1b||'?'} `);
        S.ui.btnStop && (S.ui.btnStop.disabled=false);
        return { built:false };
      }

      // eventi melodia (Tone) normalizzati allo zero globale
      const zeroTone = toToneTicks(globalFirstTickMidi); // importantissimo
      const eventsMel = mel.map(ev=>({
        time: Tone.Ticks(toToneTicks(ev.t) - zeroTone),
        name: ev.name,
        durTicks: toToneTicks(ev.d),
        velocity: ev.vel
      }));

      // durata label
      S.totalSongTicks = computeTotalToneTicks(midi, toToneTicks);
      U.updateDurationLabel?.();

      // reset/offset
      clearParts();
      const partOffset = S.countInOn ? '1m' : 0;
      const partOffsetSec = Tone.Time(partOffset).toSeconds();

      // === Part melodia (Sampler garantito pronto)
      S.notePart = new Tone.Part((time, ev)=>{
        const vel = Math.min(1, Math.max(0.02, ev.velocity||0.8));
        const durSec = Tone.Ticks(ev.durTicks).toSeconds();
        S.piano?.triggerAttackRelease?.(ev.name, Math.max(0.06, durSec), time, vel);
        if (window._pianoOn && window._pianoOff){
          Tone.Draw.schedule(()=>window._pianoOn(ev.name), time);
          Tone.Draw.schedule(()=>window._pianoOff(ev.name), time+Math.max(0.06,durSec));
        }
      }, eventsMel).start(partOffset);

      // === Metronomo (se presente)
      if (M?.ensure && M?.buildForSong){
        await M.ensure();
        M.buildForSong({
          midiPPQ,
          timeSignature: [beatsPerBar, beatUnit],
          tsTicks: tsBest.ticks || 0,
          toToneTicks,
          globalFirstTickMidi,
          lastEndTickMidi,
          partOffset,
          nudgeSeconds: 0
        });
      }

      // Fine / repeat
      const endToneTicks = eventsMel.length
        ? (eventsMel[eventsMel.length-1].time.toTicks() + eventsMel[eventsMel.length-1].durTicks)
        : Tone.Ticks(toToneTicks(lastEndTickMidi - globalFirstTickMidi)).toTicks();
      const endTimeSec = Tone.Ticks(endToneTicks).toSeconds() + 0.05;

      if (S.endEvt!=null){ Tone.Transport.clear(S.endEvt); S.endEvt=null; }
      S.endEvt = Tone.Transport.scheduleOnce(()=>{
        if (S.repeatOn){
          Tone.Transport.seconds=0;
          if (S.countInOn && !S.metroOn && S.metroPart){
            S.metroPart.mute=false;
            Tone.Transport.scheduleOnce(()=>{ S.metroPart.mute=true; }, Tone.Time('1m').toSeconds());
          }
          setStatus('Ripete');
          playCurrent();
        } else {
          pauseCurrent();
          Tone.Transport.seconds=0;
          setStatus('Finito');
        }
      }, partOffsetSec + endTimeSec);

      // UI ready
      S.currentUrl = url;
      S.isLoaded   = true;
      if (S.ui.titleEl) S.ui.titleEl.textContent = visibleName || url.split('/').pop();
      setStatus(targetCh1b ? `Pronto (canale ${targetCh1b})` : 'Pronto');
      S.ui.btnPlay && (S.ui.btnPlay.disabled=false);
      S.ui.btnStop && (S.ui.btnStop.disabled=false);

      return { built:true };
    }catch(err){
      console.error('[MIDI LOAD ERROR]', err);
      setStatus('Errore: ' + (err?.message || String(err)));
      throw err;
    }
  }

  async function playCurrent(){
    if (!S.isLoaded) return;
    await A.ensureAudioStack();
    await A.whenPianoReady(); // Sampler pronto

    // Count-in se metro OFF
    if (S.countInOn && Tone.Transport.seconds === 0 && S.metroPart && !S.metroOn){
      S.metroPart.mute = false;
      Tone.Transport.scheduleOnce(()=>{ S.metroPart.mute = true; }, Tone.Time('1m').toSeconds());
    }

    // ⚠️ NON cancelliamo la timeline qui, altrimenti spariscono le Part
    try { Tone.Transport.stop(); } catch {}
    Tone.Transport.position = 0;
    Tone.Transport.seconds  = 0;

    const t = Tone.now() + 0.12;
    Tone.Transport.start(t);

    if (S.ui.btnPlay) S.ui.btnPlay.textContent = S.ICONS?.pause || '⏸';
    setStatus('In riproduzione');
  }

  function pauseCurrent(){
    Tone.Transport.pause();
    if (S.ui.btnPlay) S.ui.btnPlay.textContent = S.ICONS?.play || '▶︎';
    setStatus('In pausa');
  }

  function stopCurrent(){
    clearParts();
    if (S.currentUrl){
      S.isLoaded = true;
      if (S.ui.btnPlay) S.ui.btnPlay.textContent = S.ICONS?.play || '▶︎';
      setStatus('Pronto');
    }
  }

  async function playUrl(url, visibleName, opts={}){
    try{
      await A.ensureAudioStack();
      await A.whenPianoReady();
      await loadMidi(url, visibleName, opts);
      await playCurrent();
    }catch(e){
      console.error('[PLAY URL ERROR]', e);
      // status già impostato
    }
  }

  root.MidiPlayer.midiLoader = { loadMidi, playCurrent, pauseCurrent, stopCurrent, playUrl };
})(window);
