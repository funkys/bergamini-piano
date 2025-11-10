(function (root) {
  const S = root.MidiPlayer.state;
  const U = root.MidiPlayer.utils;
  const UI = root.MidiPlayer.ui;

  document.addEventListener('DOMContentLoaded', ()=>{
    // 1) Collega gli ID dei tuoi elementi (cambiali se usi nomi diversi)
    UI.bindUI({
      bar:'midiPlayer',
      play:'midiPlayPause',
      stop:'midiStop',
      repeat:'midiRepeat',
      metro:'midiMetronome',
      countin:'midiCountIn',
      tempo:'midiTempo',
      tempoDown:'tempoDown',
      tempoUp:'tempoUp',
      tempoLabel:'tempoLabel',
      status:'midiStatus',
      title:'midiTitle',
      duration:'midiDuration'
    });

    // 2) Inizializza barra e listeners
    UI.initBar();
    UI.wireEvents();
    UI.setupMidiRowButtons();

    // 3) Etichette iniziali
    U.updateDurationLabel();
    U.updateTempoLabel();
  });
})(window);
