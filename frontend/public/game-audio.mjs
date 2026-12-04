// SpotKick's soundtrack and effects are synthesized locally for offline play.
const bass = [45, 41, 48, 43];
const melody = [
  [69, 72, 76, 72], [69, 72, 77, 72], [67, 72, 76, 72], [67, 71, 74, 71],
];

export function createGameAudio() {
  let context;
  let music;
  let effects;
  let noise;
  let timer;
  let beat = 0;
  let nextBeat = 0;
  let musicVolume = .35;
  let effectsVolume = .75;
  let scene = 'startup';

  function tone(bus, note, at, length, volume, type = 'sine', endNote = note) {
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    const frequency = midi => 440 * 2 ** ((midi - 69) / 12);
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency(note), at);
    oscillator.frequency.exponentialRampToValueAtTime(frequency(endNote), at + length);
    envelope.gain.setValueAtTime(.001, at);
    envelope.gain.exponentialRampToValueAtTime(volume, at + .015);
    envelope.gain.exponentialRampToValueAtTime(.001, at + length);
    oscillator.connect(envelope).connect(bus);
    oscillator.start(at);
    oscillator.stop(at + length + .01);
  }

  function burst(bus, at, length, frequency, volume, attack = .012) {
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const envelope = context.createGain();
    source.buffer = noise;
    filter.type = 'bandpass';
    filter.frequency.value = frequency;
    filter.Q.value = .7;
    envelope.gain.setValueAtTime(.001, at);
    envelope.gain.exponentialRampToValueAtTime(volume, at + attack);
    envelope.gain.exponentialRampToValueAtTime(.001, at + length);
    source.connect(filter).connect(envelope).connect(bus);
    source.start(at);
    source.stop(at + length);
  }

  function schedule() {
    if (context.state !== 'running') return;
    if (nextBeat < context.currentTime) nextBeat = context.currentTime + .035;
    while (nextBeat < context.currentTime + .19) {
      const bar = Math.floor(beat / 8) % bass.length;
      const step = beat % 8;
      if (step % 2 === 0) tone(music, melody[bar][step / 2], nextBeat, .22, .065, 'triangle');
      if (step === 0 || step === 4) tone(music, bass[bar], nextBeat, .40, .095, 'sine');
      if (step === 0 || step === 4) tone(music, 32, nextBeat, .15, .13, 'sine', 23);
      if (step === 2 || step === 6) burst(music, nextBeat, .12, 880, .12);
      if (step % 2 === 1) burst(music, nextBeat, .05, 6200, .065);
      beat++;
      nextBeat += .27;
    }
  }

  function updateMix() {
    if (!context) return;
    const inMatch = scene === 'practice' || scene === 'friend';
    const audible = !document.hidden && scene !== 'startup';
    music.gain.setTargetAtTime(audible ? musicVolume * (inMatch ? .30 : .62) : 0, context.currentTime, .095);
    effects.gain.setTargetAtTime(audible ? effectsVolume : 0, context.currentTime, .05);
    if (audible && musicVolume > 0 && timer === undefined) {
      schedule();
      timer = setInterval(schedule, 120);
    } else if ((!audible || musicVolume === 0) && timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
  }
  document.addEventListener('visibilitychange', updateMix);

  return {
    unlock() {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      if (!context) {
        try { context = new Audio(); } catch { return; }
        music = context.createGain();
        effects = context.createGain();
        music.gain.value = 0;
        effects.gain.value = 0;
        music.connect(context.destination);
        effects.connect(context.destination);
        noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
        const samples = noise.getChannelData(0);
        for (let index = 0; index < samples.length; index++) samples[index] = Math.random() * 2 - 1;
      }
      if (context.state !== 'running') context.resume().then(updateMix).catch(() => {});
      else updateMix();
    },
    setScene(next) { if (scene !== next) { scene = next; updateMix(); } },
    setVolume(type, value) {
      if (type === 'music') musicVolume = value;
      else effectsVolume = value;
      updateMix();
    },
    cue(name) {
      if (context?.state !== 'running' || effectsVolume === 0 || document.hidden) return;
      const at = context.currentTime + .012;
      switch (name) {
        case 'kick':
          tone(effects, 41, at, .18, .26, 'sine', 28);
          burst(effects, at, .095, 470, .53);
          break;
        case 'goal':
          burst(effects, at, 1.05, 1150, .23, .14);
          burst(effects, at + .05, .9, 360, .17, .18);
          [64, 69, 76].forEach((note, index) => tone(effects, note, at + index * .08, .30, .105, 'triangle'));
          break;
        case 'caught':
        case 'saved':
          burst(effects, at, .16, 680, .33);
          tone(effects, 53, at, .19, .15, 'triangle', 43);
          break;
        case 'wide':
        case 'over':
          burst(effects, at, .31, 480, .19, .045);
          tone(effects, 50, at, .24, .105, 'triangle', 42);
          break;
        case 'turn':
          tone(effects, 76, at, .105, .068, 'sine');
          break;
        case 'win':
          [60, 64, 67, 72].forEach((note, index) => tone(effects, note, at + index * .10, .36, .12, 'triangle'));
          break;
        case 'full-time':
          tone(effects, 79, at, .13, .08, 'sine');
          tone(effects, 79, at + .18, .28, .08, 'sine');
          break;
      }
    },
  };
}
