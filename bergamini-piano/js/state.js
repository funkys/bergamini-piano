(function (root) {
  const S = {
    // UI refs (riempiti in ui.js)
    ui: {
      bar: null, btnPlay:null, btnStop:null, btnRepeat:null, btnMetro:null, btnCountIn:null,
      tempoRange:null, tempoDown:null, tempoUp:null, tempoLabel:null,
      statusEl:null, titleEl:null, durationEl:null
    },

    // Costanti
    ICONS: { play: '▶︎', pause: '⏸' },
    START_AHEAD_SEC: 0.08,
    METRO_NUDGE_SEC: 0.008, // micro-ritardo click
    unitMap: { 1:'1n', 2:'2n', 4:'4n', 8:'8n', 16:'16n' },

    // Stato audio
    masterBus:null, limiter:null,
    piano:null, metroAccent:null, metroTick:null,

    // Parti
    notePart:null, metroPart:null, endEvt:null,

    // Flag
    isLoaded:false, repeatOn:false, metroOn:false, countInOn:false,
    userTempoTouched:false,

    // Tempo/TS
    baseBpm:120, beatsPerBar:4, beatUnit:4,

    // Durata label (Tone ticks)
    totalSongTicks:null,

    // MIDI cache + URL corrente
    midiCache: new Map(),
    currentUrl:null,

    // Warmup
    didWarm:false,
  };

  root.MidiPlayer = root.MidiPlayer || {};
  root.MidiPlayer.state = S;
})(window);
