(function (root) {
  const S = root.MidiPlayer.state;

  function makeToToneTicks(midiPPQ){
    const tonePPQ = Tone.Transport.PPQ; // 192
    return (t)=> Math.round((t||0) * tonePPQ / midiPPQ);
  }

  function findTimeSigAtTick(header, tick){
    const arr = header.timeSignatures||[];
    if (!arr.length) return { n:4, d:4, at:0 };
    let best = arr[0];
    for (const ts of arr){ if (ts.ticks<=tick && ts.ticks>=best.ticks) best=ts; }
    const [n,d] = best.timeSignature||[4,4];
    return { n:n||4, d:d||4, at: best.ticks||0 };
  }

  function findTempoAtTick(header, tick){
    const arr = header.tempos||[];
    if (!arr.length) return { bpm:120, at:0 };
    let best = arr[0];
    for (const t of arr){ if (t.ticks<=tick && t.ticks>=best.ticks) best=t; }
    return { bpm: best.bpm||120, at: best.ticks||0 };
  }

  root.MidiPlayer.timing = { makeToToneTicks, findTimeSigAtTick, findTempoAtTick };
})(window);
