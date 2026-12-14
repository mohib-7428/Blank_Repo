/**
 * SUBSPACE — Procedural Audio Manager
 * All sounds are synthesized with Web Audio API. No external assets.
 */
export class AudioManager {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfxGain = null;
    this.musicGain = null;
    this.musicBus = null;
    this.initialized = false;
    this.enabled = true;

    this.music = {
      running: false,
      nodes: [],
      padGain: null,
      pulseGain: null,
      filter: null,
      lfo: null,
      lfoGain: null,
      baseFreq: 55,
      targetFreq: 55,
    };

    this.settings = {
      master: 0.9,
      sfx: 0.8,
      music: 0.6,
    };
  }

  init() {
    if (this.initialized) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();

    this.master = this.ctx.createGain();
    this.master.gain.value = this.settings.master;
    this.master.connect(this.ctx.destination);

    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = this.settings.sfx;
    this.sfxGain.connect(this.master);

    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = this.settings.music;
    this.musicGain.connect(this.master);

    // A small limiter/compressor to keep things tidy
    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -18;
    this.compressor.knee.value = 20;
    this.compressor.ratio.value = 6;
    this.compressor.attack.value = 0.003;
    this.compressor.release.value = 0.25;
    this.sfxGain.disconnect();
    this.musicGain.disconnect();
    this.sfxGain.connect(this.compressor);
    this.musicGain.connect(this.compressor);
    this.compressor.connect(this.master);

    this.initialized = true;
  }

  async resume() {
    if (!this.initialized) this.init();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') {
      try { await this.ctx.resume(); } catch (_) { /* ignore */ }
    }
  }

  setSfxVolume(v) {
    this.settings.sfx = clamp01(v);
    if (this.sfxGain) this.sfxGain.gain.setTargetAtTime(this.settings.sfx, this.ctx.currentTime, 0.05);
  }

  setMusicVolume(v) {
    this.settings.music = clamp01(v);
    if (this.musicGain) this.musicGain.gain.setTargetAtTime(this.settings.music, this.ctx.currentTime, 0.08);
  }

  now() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  /**
   * Create a one-shot oscillator + gain envelope.
   */
  tone({
    freq = 440,
    freqEnd = null,
    type = 'sine',
    duration = 0.2,
    gain = 0.2,
    attack = 0.005,
    release = 0.08,
    detune = 0,
    when = 0,
    destination = null,
    stop = true,
  }) {
    if (!this.ctx) return null;
    const t0 = this.now() + when;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (freqEnd !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + duration);
    }
    osc.detune.value = detune;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0001, gain), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(g);
    g.connect(destination || this.sfxGain);
    osc.start(t0);
    if (stop) osc.stop(t0 + duration + 0.05);
    return { osc, gain: g };
  }

  noise({ duration = 0.2, gain = 0.1, when = 0, destination = null }) {
    if (!this.ctx) return null;
    const t0 = this.now() + when;
    const bufferSize = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    source.connect(g);
    g.connect(destination || this.sfxGain);
    source.start(t0);
    source.stop(t0 + duration + 0.02);
    return { source, gain: g };
  }

  /* ---------- SFX ---------- */

  playMenuClick() {
    if (!this.ctx) return;
    this.tone({ freq: 880, freqEnd: 660, type: 'sine', duration: 0.08, gain: 0.08, attack: 0.002, release: 0.06 });
    this.tone({ freq: 1760, freqEnd: 1320, type: 'sine', duration: 0.05, gain: 0.025, attack: 0.001, release: 0.04, when: 0.01 });
  }

  playMenuHover() {
    if (!this.ctx) return;
    this.tone({ freq: 520, freqEnd: 620, type: 'sine', duration: 0.04, gain: 0.03, attack: 0.002 });
  }

  playStart() {
    if (!this.ctx) return;
    const t = 0;
    this.tone({ freq: 110, freqEnd: 220, type: 'sawtooth', duration: 0.5, gain: 0.06, attack: 0.01, when: t });
    this.tone({ freq: 220, freqEnd: 880, type: 'sine', duration: 0.35, gain: 0.09, attack: 0.005, when: t + 0.02 });
    this.tone({ freq: 440, freqEnd: 1760, type: 'sine', duration: 0.25, gain: 0.05, attack: 0.005, when: t + 0.08 });
    this.noise({ duration: 0.25, gain: 0.06, when: t });
    // rising ping
    this.tone({ freq: 1320, freqEnd: 2640, type: 'sine', duration: 0.18, gain: 0.05, attack: 0.002, when: t + 0.12 });
  }

  playBoost() {
    if (!this.ctx) return;
    const t0 = this.now();
    // Whoosh: filtered noise sweep
    const bufferSize = Math.floor(this.ctx.sampleRate * 0.45);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(200, t0);
    filter.frequency.exponentialRampToValueAtTime(2200, t0 + 0.12);
    filter.frequency.exponentialRampToValueAtTime(500, t0 + 0.42);
    filter.Q.value = 2.5;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.22, t0 + 0.06);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.42);

    source.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    source.start(t0);
    source.stop(t0 + 0.45);

    // Sub thump
    this.tone({ freq: 90, freqEnd: 40, type: 'sine', duration: 0.28, gain: 0.25, attack: 0.005 });
    // High accent
    this.tone({ freq: 660, freqEnd: 1320, type: 'triangle', duration: 0.12, gain: 0.05, attack: 0.003 });
  }

  playPickup() {
    if (!this.ctx) return;
    this.tone({ freq: 880, freqEnd: 1760, type: 'sine', duration: 0.12, gain: 0.11, attack: 0.002 });
    this.tone({ freq: 1320, freqEnd: 2640, type: 'sine', duration: 0.16, gain: 0.07, attack: 0.002, when: 0.04 });
    this.tone({ freq: 1980, freqEnd: 3200, type: 'sine', duration: 0.12, gain: 0.03, attack: 0.002, when: 0.08 });
  }

  playHit() {
    if (!this.ctx) return;
    const t0 = this.now();
    // Crunch noise
    const bufferSize = Math.floor(this.ctx.sampleRate * 0.35);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const decay = 1 - i / bufferSize;
      data[i] = (Math.random() * 2 - 1) * decay * decay;
    }
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1800, t0);
    filter.frequency.exponentialRampToValueAtTime(120, t0 + 0.3);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.35, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.32);
    source.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    source.start(t0);
    source.stop(t0 + 0.35);

    // Low thud
    this.tone({ freq: 120, freqEnd: 35, type: 'sine', duration: 0.4, gain: 0.35, attack: 0.002 });
    // Alarm blip
    this.tone({ freq: 220, freqEnd: 110, type: 'square', duration: 0.12, gain: 0.04, attack: 0.002, when: 0.02 });
  }

  playDeath() {
    if (!this.ctx) return;
    const t0 = this.now();
    // Big noise burst
    const bufferSize = Math.floor(this.ctx.sampleRate * 1.1);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const decay = Math.pow(1 - i / bufferSize, 1.8);
      data[i] = (Math.random() * 2 - 1) * decay;
    }
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2400, t0);
    filter.frequency.exponentialRampToValueAtTime(60, t0 + 1.0);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.4, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.0);
    source.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    source.start(t0);
    source.stop(t0 + 1.05);

    // Descending tones
    this.tone({ freq: 440, freqEnd: 55, type: 'sawtooth', duration: 0.9, gain: 0.07, attack: 0.01 });
    this.tone({ freq: 220, freqEnd: 30, type: 'sine', duration: 1.1, gain: 0.22, attack: 0.01 });
    this.tone({ freq: 110, freqEnd: 25, type: 'sine', duration: 1.2, gain: 0.18, attack: 0.02, when: 0.05 });
  }

  playNearMiss() {
    if (!this.ctx) return;
    this.tone({ freq: 240, freqEnd: 180, type: 'triangle', duration: 0.12, gain: 0.06, attack: 0.002 });
    this.noise({ duration: 0.08, gain: 0.04, when: 0 });
  }

  playSector() {
    if (!this.ctx) return;
    this.tone({ freq: 330, freqEnd: 660, type: 'sine', duration: 0.18, gain: 0.06, attack: 0.01 });
    this.tone({ freq: 660, freqEnd: 990, type: 'sine', duration: 0.22, gain: 0.04, attack: 0.01, when: 0.06 });
  }

  /* ---------- Ambient Music ---------- */

  startMusic() {
    if (!this.ctx || this.music.running) return;
    this.resume();
    const t = this.now();

    // Master music bus for the procedural layers
    this.musicBus = this.ctx.createGain();
    this.musicBus.gain.setValueAtTime(0.0001, t);
    this.musicBus.gain.exponentialRampToValueAtTime(1.0, t + 1.5);
    this.musicBus.connect(this.musicGain);

    // Low drone
    const droneA = this.ctx.createOscillator();
    const droneB = this.ctx.createOscillator();
    droneA.type = 'sawtooth';
    droneB.type = 'sawtooth';
    droneA.frequency.value = this.music.baseFreq;
    droneB.frequency.value = this.music.baseFreq * 1.005; // detune
    droneB.detune.value = 6;

    const droneFilter = this.ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 420;
    droneFilter.Q.value = 2.0;

    const droneGain = this.ctx.createGain();
    droneGain.gain.value = 0.11;

    droneA.connect(droneFilter);
    droneB.connect(droneFilter);
    droneFilter.connect(droneGain);
    droneGain.connect(this.musicBus);

    // Sub bass
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.value = this.music.baseFreq / 2;
    const subGain = this.ctx.createGain();
    subGain.gain.value = 0.12;
    sub.connect(subGain);
    subGain.connect(this.musicBus);

    // LFO modulating filter
    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.08;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 180;
    lfo.connect(lfoGain);
    lfoGain.connect(droneFilter.frequency);

    // Slow pulse (amplitude modulation) for tension
    const pulse = this.ctx.createOscillator();
    pulse.type = 'sine';
    pulse.frequency.value = 0.5;
    const pulseGain = this.ctx.createGain();
    pulseGain.gain.value = 0.015;
    const pulseOffset = this.ctx.createGain();
    pulseOffset.gain.value = 0.085;
    // pulse -> pulseGain -> droneGain.gain (adds modulation around offset)
    pulse.connect(pulseGain);
    pulseGain.connect(droneGain.gain);
    // We set base via offset approach: easier to just set droneGain.gain directly
    // and use pulseGain connected to it. The base is the current value.
    // Actually connecting an oscillator to an AudioParam adds to its value.
    // So set base value and let LFO add.
    droneGain.gain.value = 0.095;

    // High shimmer layer (very quiet)
    const shimmer = this.ctx.createOscillator();
    shimmer.type = 'sine';
    shimmer.frequency.value = 880;
    const shimmerGain = this.ctx.createGain();
    shimmerGain.gain.value = 0.008;
    const shimmerFilter = this.ctx.createBiquadFilter();
    shimmerFilter.type = 'bandpass';
    shimmerFilter.frequency.value = 1400;
    shimmerFilter.Q.value = 8;
    shimmer.connect(shimmerFilter);
    shimmerFilter.connect(shimmerGain);
    shimmerGain.connect(this.musicBus);

    // Start everything
    droneA.start(t);
    droneB.start(t);
    sub.start(t);
    lfo.start(t);
    pulse.start(t);
    shimmer.start(t);

    this.music.running = true;
    this.music.nodes = [droneA, droneB, sub, lfo, pulse, shimmer];
    this.music.padGain = droneGain;
    this.music.pulseGain = pulseGain;
    this.music.filter = droneFilter;
    this.music.lfo = lfo;
    this.music.lfoGain = lfoGain;
    this.music.sub = sub;
    this.music.subGain = subGain;
    this.music.shimmer = shimmer;
    this.music.shimmerGain = shimmerGain;
    this.music.droneA = droneA;
    this.music.droneB = droneB;
  }

  stopMusic() {
    if (!this.ctx || !this.music.running) return;
    const t = this.now();
    try {
      this.musicBus.gain.cancelScheduledValues(t);
      this.musicBus.gain.setValueAtTime(this.musicBus.gain.value, t);
      this.musicBus.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    } catch (_) { /* ignore */ }
    const nodes = this.music.nodes.slice();
    const bus = this.musicBus;
    this.music.nodes = [];
    this.music.running = false;
    this.musicBus = null;
    setTimeout(() => {
      for (const n of nodes) {
        try { n.stop(); } catch (_) { /* already stopped */ }
        try { n.disconnect(); } catch (_) { /* ignore */ }
      }
      try { bus.disconnect(); } catch (_) { /* ignore */ }
    }, 800);
  }

  /**
   * Adjust music intensity based on game speed/danger (0..1).
   */
  setMusicIntensity(level) {
    if (!this.ctx || !this.music.running) return;
    const t = this.now();
    const l = Math.max(0, Math.min(1, level));
    // Raise filter cutoff and pulse rate as intensity grows
    const cutoff = 360 + l * 900;
    const pulseRate = 0.4 + l * 1.6;
    const shimmerVol = 0.006 + l * 0.02;
    const baseFreq = 55 + l * 22;

    if (this.music.filter) this.music.filter.frequency.setTargetAtTime(cutoff, t, 0.25);
    if (this.music.lfo) this.music.lfo.frequency.setTargetAtTime(0.06 + l * 0.12, t, 0.4);
    if (this.music.lfoGain) this.music.lfoGain.gain.setTargetAtTime(120 + l * 260, t, 0.3);
    if (this.music.pulseGain) this.music.pulseGain.gain.setTargetAtTime(0.01 + l * 0.03, t, 0.2);
    // pulse oscillator is the 5th node (index 4) — adjust frequency
    const pulseNode = this.music.nodes[4];
    if (pulseNode && pulseNode.frequency) pulseNode.frequency.setTargetAtTime(pulseRate, t, 0.3);
    if (this.music.shimmerGain) this.music.shimmerGain.gain.setTargetAtTime(shimmerVol, t, 0.3);
    if (this.music.droneA) this.music.droneA.frequency.setTargetAtTime(baseFreq, t, 0.6);
    if (this.music.droneB) this.music.droneB.frequency.setTargetAtTime(baseFreq * 1.005, t, 0.6);
    if (this.music.sub) this.music.sub.frequency.setTargetAtTime(baseFreq / 2, t, 0.6);
  }
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}
