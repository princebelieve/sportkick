const recordings = ['entrance', 'crowd', 'kick', 'goal', 'save', 'miss', 'whistle'];
const inMatch = scene => ['practice','friend','open-match'].includes(scene);

export function createGameAudio() {
  let context;
  let music;
  let effects;
  let ambience;
  let scene = 'startup';
  let paused = false;
  let musicVolume = .35;
  let effectsVolume = .75;
  const buffers = new Map();
  const loops = new Map();

  function play(name, bus, { level = 1, rate = 1, delay = 0, loop = false } = {}) {
    const buffer = buffers.get(name);
    if (!buffer || context.state !== 'running') return;
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer;
    source.loop = loop;
    source.playbackRate.value = rate;
    gain.gain.value = level;
    source.connect(gain).connect(bus);
    source.start(context.currentTime + delay);
    return source;
  }

  function mixLoop(name, bus, level) {
    bus.gain.setTargetAtTime(level, context.currentTime, .14);
    if (level > 0 && !loops.has(name)) {
      const source = play(name, bus, { loop: true });
      if (source) loops.set(name, source);
    }
    if (level === 0 && loops.has(name)) {
      loops.get(name).stop(context.currentTime + .45);
      loops.delete(name);
    }
  }

  function updateMix() {
    if (!context) return;
    const on = !paused && !document.hidden && scene !== 'startup';
    const pitch = inMatch(scene);
    mixLoop('entrance', music, on && !pitch ? musicVolume * .62 : 0);
    mixLoop('crowd', ambience, on && pitch ? effectsVolume * .38 : 0);
    effects.gain.setTargetAtTime(on ? effectsVolume : 0, context.currentTime, .04);
  }

  document.addEventListener('visibilitychange', updateMix);

  return {
    unlock() {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      if (!context) {
        try { context = new Audio(); } catch { return; }
        music = context.createGain();
        ambience = context.createGain();
        effects = context.createGain();
        for (const bus of [music, ambience, effects]) {
          bus.gain.value = 0;
          bus.connect(context.destination);
        }
        for (const name of recordings) {
          fetch('/assets/audio/' + name + '.mp3')
            .then(response => {
              if (!response.ok) throw new Error('Audio unavailable');
              return response.arrayBuffer();
            })
            .then(bytes => context.decodeAudioData(bytes))
            .then(buffer => { buffers.set(name, buffer); updateMix(); })
            .catch(() => {});
        }
      }
      if (context.state !== 'running') context.resume().then(updateMix).catch(() => {});
      else updateMix();
    },
    setPaused(value) { paused = value; updateMix(); },
    setScene(next) { if (scene !== next) { scene = next; updateMix(); } },
    setVolume(type, value) {
      if (type === 'music') musicVolume = value;
      else effectsVolume = value;
      updateMix();
    },
    cue(name) {
      if (context?.state !== 'running' || effectsVolume === 0 || document.hidden || paused) return;
      switch (name) {
        case 'kick':
          play('kick', effects, { level: .94, rate: .96 + Math.random() * .08 });
          break;
        case 'goal':
          play('goal', effects, { level: .83 });
          break;
        case 'caught':
        case 'saved':
          play('save', effects, { level: .84, rate: name === 'caught' ? .9 : 1.1 });
          if (name === 'saved') play('miss', effects, { level: .35, delay: .1 });
          break;
        case 'wide':
        case 'over':
          play('miss', effects, { level: .68 });
          break;
        case 'turn':
          play('whistle', effects, { level: .22 });
          break;
        case 'win':
          play('whistle', effects, { level: .32 });
          play('goal', effects, { level: .65, delay: .12 });
          break;
        case 'full-time':
          play('whistle', effects, { level: .32 });
          play('whistle', effects, { level: .28, delay: .52 });
          break;
      }
    },
  };
}
