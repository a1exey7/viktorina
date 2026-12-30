// Вся музыка и звуки синтезируются в браузере: никаких файлов и лицензий.
let ctx: AudioContext | null = null;
let master: GainNode;
let musicBus: GainNode;
let loop: number | undefined;

function tone(freq: number, at: number, dur: number, vol = 0.2, type: OscillatorType = 'triangle', bus: GainNode = master) {
  if (!ctx) return;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(bus); o.start(at); o.stop(at + dur + 0.05);
}

// припев «Jingle Bells» (1857, общественное достояние): [нота, доли]
const C = 261.63, D = 293.66, E = 329.63, F = 349.23, G = 392;
const HEAD: [number, number][] = [[E,1],[E,1],[E,2],[E,1],[E,1],[E,2],[E,1],[G,1],[C,1.5],[D,.5],[E,4],[F,1],[F,1],[F,1.5],[F,.5],[F,1],[E,1],[E,1],[E,.5],[E,.5]];
const TUNE: [number, number][] = [...HEAD, [E,1],[D,1],[D,1],[E,1],[D,2],[G,2], ...HEAD, [G,1],[G,1],[F,1],[D,1],[C,4]];

function playTune() {
  if (!ctx) return;
  const beat = 0.27;
  let t = ctx.currentTime + 0.1;
  TUNE.forEach(([f, len], i) => {
    tone(f * 2, t, len * beat * 0.95, 0.12, 'triangle', musicBus);
    tone(f * 4, t, 0.18, 0.025, 'sine', musicBus);
    if (i % 2 === 0) tone(C / 2, t, 0.2, 0.08, 'sine', musicBus);
    t += len * beat;
  });
  loop = window.setTimeout(playTune, (t - ctx.currentTime + 1) * 1000);
}

export const sound = {
  enable() {
    if (!ctx) {
      const AC = window.AudioContext ?? (window as any).webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx!.createGain(); master.connect(ctx!.destination);
      musicBus = ctx!.createGain(); musicBus.connect(master);
    }
    void ctx!.resume();
    return true;
  },
  setMusic(on: boolean) {
    if (!ctx) return;
    if (on && loop === undefined) { musicBus = ctx.createGain(); musicBus.connect(master); playTune(); }
    if (!on && loop !== undefined) { clearTimeout(loop); loop = undefined; musicBus.disconnect(); }
  },
  setMusicVolume(v: number) { if (ctx) musicBus.gain.setTargetAtTime(v, ctx.currentTime, 0.3); },
  play(name: 'join' | 'start' | 'tick' | 'reveal' | 'scores' | 'final') {
    if (!ctx) return;
    const t = ctx.currentTime;
    const run = (notes: number[], step: number, dur = 0.3) => notes.forEach((f, i) => tone(f, t + i * step, dur, 0.25));
    if (name === 'join') run([880, 1320], 0.08, 0.2);
    if (name === 'start') run([523, 659, 784], 0.12);
    if (name === 'tick') tone(1000, t, 0.09, 0.2, 'square');
    if (name === 'reveal') run([523, 659, 784, 1047], 0.09, 0.6);
    if (name === 'scores') run([784, 988, 1175, 1568], 0.07, 0.4);
    if (name === 'final') run([523, 523, 523, 659, 784, 659, 784, 1047], 0.18, 0.55);
  },
};
