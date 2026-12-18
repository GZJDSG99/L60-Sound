'use strict';

// One oscillator cycle spans two crankshaft revolutions. Add a pulse for
// each combustion event; bank weighting gives the V8 its uneven rumble.
function exhaustWave(ctx, id, side) {
  const banks = {
    v8:  [0, 1, 0, 0, 1, 0, 1, 1],
    v12: [0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1],
    i6:  [0, 1, 0, 1, 0, 1]
  }[id];
  const real = new Float32Array(129);
  const imag = new Float32Array(129);
  for (let h = 1; h < real.length; h++) {
    const order = h / banks.length;
    const amp = Math.exp(-order * (id === 'v8' ? 0.42 : 0.22)) * Math.min(1, order * 2.4);
    banks.forEach((bank, i) => {
      const weight = bank === side ? 1 : id === 'v8' ? 0.12 : 0.39;
      const phase = 2 * Math.PI * h * (i + 0.018 * Math.sin(i * 7 + side)) / banks.length;
      real[h] += weight * amp * Math.cos(phase);
      imag[h] += weight * amp * Math.sin(phase);
    });
  }
  return ctx.createPeriodicWave(real, imag);
}

function gainNode(ctx, output, level) {
  const node = ctx.createGain();
  node.gain.value = level;
  node.connect(output);
  return node;
}

function filterNode(ctx, output, type, frequency, q) {
  const node = ctx.createBiquadFilter();
  node.type = type;
  node.frequency.value = frequency;
  node.Q.value = q;
  node.connect(output);
  return node;
}

function smooth(param, value, now, tau = 0.024) {
  param.setTargetAtTime(value, now, tau);
}

class Voice {
  constructor(ctx, output, id, noiseBuffer) {
    this.ctx = ctx;
    this.id = id;
    this.mix = gainNode(ctx, output, 0);
    smooth(this.mix.gain, 1, ctx.currentTime, 0.045);
    this.breath = gainNode(ctx, this.mix, 0);
    this.tone = filterNode(ctx, this.breath, 'lowpass', 400, -3);
    this.sources = [0, 1].map(side => {
      const osc = ctx.createOscillator();
      osc.setPeriodicWave(exhaustWave(ctx, id, side));
      osc.frequency.value = 3;
      // Different pipe lengths prevent the two banks from cancelling out.
      const delay = ctx.createDelay(0.05);
      delay.delayTime.value = side ? 0.0037 : 0;
      osc.connect(delay);
      delay.connect(gainNode(ctx, this.tone, side ? 0.61 : 0.95));
      osc.start();
      return osc;
    });
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    noise.loop = true;
    this.air = gainNode(ctx, this.mix, 0);
    this.airFilter = filterNode(ctx, this.air, 'bandpass', 310, 0.86);
    noise.connect(this.airFilter);
    this.burst = gainNode(ctx, this.mix, 0);
    noise.connect(filterNode(ctx, this.burst, 'lowpass', id === 'i6' ? 3200 : 670, 2));
    noise.start();
    this.sources.push(noise);
    if (id === 'i6') {
      this.whistle = ctx.createOscillator();
      this.turbo = gainNode(ctx, this.mix, 0);
      this.whistle.connect(this.turbo);
      this.whistle.start();
      this.sources.push(this.whistle);
    }
    this.armed = false;
  }

  update(engine) {
    const now = this.ctx.currentTime;
    const { time, rpm, load, cutting } = engine;
    const rev = rpm / engines[this.id].limit;
    const wobble = (1 - rev) * (0.014 * Math.sin(time * 22) + 0.024 * Math.sin(time * 13));
    const hz = Math.max(2, rpm * (1 + wobble) / 120);
    for (let i = 0; i < 2; i++) smooth(this.sources[i].frequency, hz, now);
    const brightness = this.id === 'v8' ? 1550 : this.id === 'v12' ? 4200 : 2550;
    smooth(this.tone.frequency, 320 + brightness * (0.65 * rev + 0.35 * load), now);
    const level = (0.36 + load * 0.54 + 0.22 * rev) * (cutting ? 0.12 : 1);
    smooth(this.breath.gain, level, now, 0.009);
    smooth(this.airFilter.frequency, 145 + rev * 1050, now);
    smooth(this.air.gain, 0.042 + load * 0.18 + (time < 0.24 ? 0.36 : 0), now);
    if (this.whistle) {
      smooth(this.whistle.frequency, 680 + rev * 1900, now, 0.23);
      smooth(this.turbo.gain, 0.033 * rev * load, now, 0.1);
    }
    if (load > 0.72 && rev > 0.55) this.armed = true;
    if (this.armed && load < 0.36) {
      this.armed = false;
      const burst = this.burst.gain;
      burst.cancelScheduledValues(now);
      burst.setValueAtTime(0.001, now);
      burst.linearRampToValueAtTime(this.whistle ? 0.27 : 0.58, now + 0.008);
      burst.exponentialRampToValueAtTime(0.001, now + (this.whistle ? 0.58 : 0.16));
    }
  }

  fadeOut() {
    const now = this.ctx.currentTime;
    smooth(this.mix.gain, 0, now, 0.035);
    this.sources.forEach(source => source.stop(now + 0.25));
    this.sources[0].onended = () => this.mix.disconnect();
  }
}

class Sound {
  constructor() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) throw new Error('Web Audio unavailable');
    const ctx = this.ctx = new Context();
    this.master = gainNode(ctx, ctx.destination, 0);
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.knee.value = 6;
    limiter.ratio.value = 10;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.16;
    limiter.connect(this.master);
    this.output = filterNode(ctx, limiter, 'highpass', 32, -2);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  }

  volume(value) {
    smooth(this.master.gain, value, this.ctx.currentTime, 0.012);
  }

  update(engine) {
    if (!this.voice || this.voice.id !== engine.id) {
      if (this.voice) this.voice.fadeOut();
      this.voice = new Voice(this.ctx, this.output, engine.id, this.noise);
    }
    this.voice.update(engine);
  }

  close() {
    this.volume(0);
    setTimeout(() => this.ctx.close().catch(() => {}), 90);
  }
}
