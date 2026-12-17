export class NeonAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.engineOsc1 = null;
    this.engineOsc2 = null;
    this.engineGain = null;
    this.engineFilter = null;
    this.boostNoiseGain = null;
    this.noiseSrc = null;
    this.musicTimer = null;
    this.step = 0;
    this.volume = 0.65;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.volume;
    this.masterGain.connect(this.ctx.destination);

    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 260;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.0;

    this.engineOsc1 = this.ctx.createOscillator();
    this.engineOsc1.type = 'sawtooth';
    this.engineOsc1.frequency.value = 65;

    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOsc2.type = 'triangle';
    this.engineOsc2.frequency.value = 130.5;

    this.engineOsc1.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    this.engineOsc1.start();
    this.engineOsc2.start();

    const bufSize = this.ctx.sampleRate * 2;
    const noiseBuf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;

    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;

    const bandFilter = this.ctx.createBiquadFilter();
    bandFilter.type = 'bandpass';
    bandFilter.frequency.value = 950;
    bandFilter.Q.value = 1.4;

    this.boostNoiseGain = this.ctx.createGain();
    this.boostNoiseGain.gain.value = 0.0;

    this.noiseSrc = noiseSrc;
    noiseSrc.connect(bandFilter);
    bandFilter.connect(this.boostNoiseGain);
    this.boostNoiseGain.connect(this.masterGain);
    noiseSrc.start();

    this.startMusicLoop();
  }

  suspend() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.engineGain) {
      this.engineGain.gain.cancelScheduledValues(now);
      this.engineGain.gain.setValueAtTime(0, now);
    }
    if (this.boostNoiseGain) {
      this.boostNoiseGain.gain.cancelScheduledValues(now);
      this.boostNoiseGain.gain.setValueAtTime(0, now);
    }
    if (this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setVolume(val) {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(val) ? val : 0.65));
    this.volume = clamped;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(clamped, this.ctx.currentTime, 0.04);
    }
  }

  updateEngine(speedRatio, isBoosting, active, isStar = false) {
    if (!this.ctx || !this.engineGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (!active) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.boostNoiseGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }
    const starMod = isStar ? Math.sin(now * 28) * 18 : 0;
    const baseFreq = 58 + speedRatio * 145 + (isBoosting ? 42 : 0) + starMod;
    this.engineOsc1.frequency.setTargetAtTime(Math.max(40, baseFreq), now, 0.05);
    this.engineOsc2.frequency.setTargetAtTime(Math.max(80, baseFreq * 1.99), now, 0.05);
    this.engineFilter.frequency.setTargetAtTime(220 + speedRatio * 950 + (isBoosting ? 820 : 0), now, 0.06);
    this.engineGain.gain.setTargetAtTime(0.09 + speedRatio * 0.07, now, 0.06);
    this.boostNoiseGain.gain.setTargetAtTime(isBoosting ? 0.14 : 0.0, now, 0.06);
  }

  playBlip(freq = 680, duration = 0.07, type = 'sine', vol = 0.14) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.35, now + duration);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration);
  }

  playCountdown(isGo = false) {
    this.playBlip(isGo ? 880 : 440, isGo ? 0.34 : 0.16, 'triangle', 0.22);
  }

  playRocketStart(success = true) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (success) {
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc1.type = 'sawtooth';
      osc2.type = 'triangle';
      osc1.frequency.setValueAtTime(190, now);
      osc1.frequency.exponentialRampToValueAtTime(980, now + 0.45);
      osc2.frequency.setValueAtTime(285, now);
      osc2.frequency.exponentialRampToValueAtTime(1470, now + 0.45);
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
      osc1.connect(g);
      osc2.connect(g);
      g.connect(this.masterGain);
      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 0.5);
      osc2.stop(now + 0.5);
    } else {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(210, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.45);
      g.gain.setValueAtTime(0.2, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.48);
    }
  }

  playItemTick() {
    this.playBlip(760 + Math.random() * 260, 0.035, 'square', 0.065);
  }

  playItemReady() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    [587.33, 880, 1174.66].forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.045);
      g.gain.setValueAtTime(0.14, now + idx * 0.045);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.045 + 0.18);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + idx * 0.045);
      osc.stop(now + idx * 0.045 + 0.19);
    });
  }

  playCoin(count = 1) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const pitchBoost = 1 + Math.min(10, count) * 0.022;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(987.77 * pitchBoost, now);
    osc.frequency.setValueAtTime(1318.51 * pitchBoost, now + 0.055);
    g.gain.setValueAtTime(0.15, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.23);
  }

  playHop() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.09);
    g.gain.setValueAtTime(0.13, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  playMiniTurbo(tier = 1) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const base = tier === 3 ? 420 : (tier === 2 ? 330 : 260);
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(base, now);
    osc1.frequency.exponentialRampToValueAtTime(base * 2.8, now + 0.34);
    osc2.frequency.setValueAtTime(base * 1.5, now);
    osc2.frequency.exponentialRampToValueAtTime(base * 3.6, now + 0.34);
    g.gain.setValueAtTime(0.16 + tier * 0.025, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc1.connect(g);
    osc2.connect(g);
    g.connect(this.masterGain);
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.4);
    osc2.stop(now + 0.4);
  }

  playItemUse(itemId = 'SHROOM') {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (itemId === 'LIGHTNING') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(1400, now);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.45);
      g.gain.setValueAtTime(0.24, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.5);
    } else if (itemId === 'STAR' || itemId === 'SHIELD') {
      this.playItemReady();
    } else if (itemId === 'MINE') {
      this.playBlip(310, 0.14, 'square', 0.15);
    } else {
      this.playBoostPad();
    }
  }

  playSpinOut() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.42);
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.45);
  }

  playBoostPad() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(700, now);
    filter.frequency.exponentialRampToValueAtTime(3400, now + 0.28);
    filter.connect(this.masterGain);

    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(260, now);
    osc1.frequency.exponentialRampToValueAtTime(1120, now + 0.32);
    osc2.frequency.setValueAtTime(390, now);
    osc2.frequency.exponentialRampToValueAtTime(1680, now + 0.32);

    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);

    osc1.connect(g);
    osc2.connect(g);
    g.connect(filter);
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.38);
    osc2.stop(now + 0.38);
  }

  playRampLaunch() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc1.type = 'sine';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(220, now);
    osc1.frequency.exponentialRampToValueAtTime(880, now + 0.38);
    osc2.frequency.setValueAtTime(330, now);
    osc2.frequency.exponentialRampToValueAtTime(1320, now + 0.38);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc1.connect(g);
    osc2.connect(g);
    g.connect(this.masterGain);
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.44);
    osc2.stop(now + 0.44);
  }

  playLanding(intensity = 0.7) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.16);
    g.gain.setValueAtTime(Math.min(0.24, 0.12 + intensity * 0.12), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  playCollision(intensity = 0.6) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.22);
    g.gain.setValueAtTime(Math.min(0.28, 0.1 + intensity * 0.2), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  startMusicLoop() {
    if (this.musicTimer) clearInterval(this.musicTimer);
    const bassNotes = [
      73.42, 73.42, 146.83, 73.42, 73.42, 73.42, 146.83, 73.42,
      87.31, 87.31, 174.61, 87.31, 98.00, 98.00, 196.00, 110.00
    ];
    const arpNotes = [
      293.66, 349.23, 440.00, 523.25, 587.33, 523.25, 440.00, 349.23,
      349.23, 440.00, 523.25, 659.25, 392.00, 493.88, 587.33, 659.25
    ];

    this.musicTimer = setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const idx = this.step % 16;

      const bOsc = this.ctx.createOscillator();
      const bFilter = this.ctx.createBiquadFilter();
      const bGain = this.ctx.createGain();
      bOsc.type = 'sawtooth';
      bOsc.frequency.setValueAtTime(bassNotes[idx], now);
      bFilter.type = 'lowpass';
      bFilter.frequency.setValueAtTime(420, now);
      bFilter.frequency.exponentialRampToValueAtTime(110, now + 0.11);
      bGain.gain.setValueAtTime(0.11, now);
      bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.115);
      bOsc.connect(bFilter);
      bFilter.connect(bGain);
      bGain.connect(this.masterGain);
      bOsc.start(now);
      bOsc.stop(now + 0.12);

      if (this.step % 2 === 0) {
        const aOsc = this.ctx.createOscillator();
        const aGain = this.ctx.createGain();
        aOsc.type = 'triangle';
        aOsc.frequency.setValueAtTime(arpNotes[(this.step / 2) % 16], now);
        aGain.gain.setValueAtTime(0.055, now);
        aGain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
        aOsc.connect(aGain);
        aGain.connect(this.masterGain);
        aOsc.start(now);
        aOsc.stop(now + 0.22);
      }

      if (idx % 4 === 0) {
        const kOsc = this.ctx.createOscillator();
        const kGain = this.ctx.createGain();
        kOsc.type = 'sine';
        kOsc.frequency.setValueAtTime(135, now);
        kOsc.frequency.exponentialRampToValueAtTime(36, now + 0.13);
        kGain.gain.setValueAtTime(0.18, now);
        kGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        kOsc.connect(kGain);
        kGain.connect(this.masterGain);
        kOsc.start(now);
        kOsc.stop(now + 0.15);
      }

      this.step++;
    }, 117);
  }

  dispose() {
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    try { this.engineOsc1?.stop(); } catch (_) {}
    try { this.engineOsc2?.stop(); } catch (_) {}
    try { this.noiseSrc?.stop(); } catch (_) {}
    if (this.ctx && this.ctx.state !== 'closed') {
      this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.masterGain = null;
    this.engineOsc1 = null;
    this.engineOsc2 = null;
    this.engineGain = null;
    this.engineFilter = null;
    this.boostNoiseGain = null;
    this.noiseSrc = null;
  }
}
