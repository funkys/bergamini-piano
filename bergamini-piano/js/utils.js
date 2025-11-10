(function (root) {
  const S = root.MidiPlayer.state;

  function clamp(v,a,b){ return Math.max(a, Math.min(b, v)); }
  function formatMMSS(sec){
    if (!isFinite(sec) || sec<=0) return '--:--';
    const s = Math.round(sec), m = (s/60)|0, r = s%60;
    return m + ':' + (r<10?'0':'') + r;
  }
  function updateDurationLabel(){
    const el = S.ui.durationEl;
    if (!el){ return; }
    if (S.totalSongTicks==null){ el.textContent='--:--'; return; }
    el.textContent = formatMMSS(Tone.Ticks(S.totalSongTicks).toSeconds());
  }
  function updateTempoLabel(){
    const bpm = Number(S.ui.tempoRange?.value || S.baseBpm);
    if (S.ui.tempoLabel) S.ui.tempoLabel.textContent = `${Math.round((bpm/S.baseBpm)*100)}% (${bpm} BPM)`;
  }
  function applyTempo(){
    Tone.Transport.bpm.value = Number(S.ui.tempoRange?.value || S.baseBpm);
    updateTempoLabel();
    updateDurationLabel();
  }
  function toggleBtn(btn, on, add, remove){
    btn?.classList.toggle(add, on);
    btn?.classList.toggle(remove, !on);
    btn?.setAttribute?.('aria-pressed', String(!!on));
  }
  function setStatus(txt){ if (S.ui.statusEl) S.ui.statusEl.textContent = txt; }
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
  function clearEnd(){ if (S.endEvt!=null){ Tone.Transport.clear(S.endEvt); S.endEvt=null; } }
  function clearParts(){
    if (S.notePart){ try{ S.notePart.stop(); }catch{} S.notePart.dispose(); S.notePart=null; }
    if (S.metroPart){ try{ S.metroPart.stop(); }catch{} S.metroPart.dispose(); S.metroPart=null; }
    clearEnd();
    Tone.Transport.stop();
    Tone.Transport.seconds=0;
  }

  root.MidiPlayer.utils = {
    clamp, formatMMSS, updateDurationLabel, updateTempoLabel,
    applyTempo, toggleBtn, setStatus, computeTotalToneTicks,
    clearEnd, clearParts
  };
})(window);
