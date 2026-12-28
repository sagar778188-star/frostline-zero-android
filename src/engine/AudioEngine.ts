import { AssetRegistry } from './AssetRegistry';

/**
 * Procedural Web Audio API Sound Architecture
 * ------------------------------------------
 * Synthesizes supersonic rifle shots, bullet whizzes, distant explosions,
 * snow footsteps, reloads, hitmarkers, and continuous alpine wind.
 * Includes clean hooks via AssetRegistry.audioOverrides for .mp3/.wav swaps.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private windSource: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private muted = false;
  private readonly assets?: AssetRegistry;

  constructor(assets?: AssetRegistry) {
    this.assets = assets;
  }

  public init(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.75;
    this.masterGain.connect(this.ctx.destination);

    // Pre-generate 2-second pink/white noise buffer for reuse
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.2;
    }

    this.startAmbientWind();
  }

  public getContext(): AudioContext | null {
    return this.ctx;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.75, this.ctx.currentTime, 0.04);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private playExternalBuffer(key: string, volume = 1, pan = 0): boolean {
    if (!this.ctx || !this.masterGain) return false;
    const buf = this.assets?.audioOverrides.get(key);
    if (!buf) return false;

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;

    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      src.connect(gain).connect(panner).connect(this.masterGain);
    } else {
      src.connect(gain).connect(this.masterGain);
    }
    src.start();
    return true;
  }

  private startAmbientWind(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.windSource) return;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 340;
    filter.Q.value = 1.6;

    const gain = this.ctx.createGain();
    gain.gain.value = 0.16;

    src.connect(filter).connect(gain).connect(this.masterGain);
    src.start();

    this.windSource = src;
    this.windFilter = filter;
    this.windGain = gain;
  }

  public updateWind(elapsed: number): void {
    if (!this.ctx || !this.windFilter || !this.windGain) return;
    const gust = 0.5 + 0.5 * Math.sin(elapsed * 0.42) * Math.cos(elapsed * 0.17);
    this.windFilter.frequency.setTargetAtTime(240 + gust * 420, this.ctx.currentTime, 0.2);
    this.windGain.gain.setTargetAtTime(0.11 + gust * 0.12, this.ctx.currentTime, 0.2);
  }

  public playRifleShot(isEnemy = false, pan = 0, distance = 0): void {
    this.init();
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    if (!isEnemy && this.playExternalBuffer('rifleShot', 0.85, pan)) return;

    const now = this.ctx.currentTime;
    const distAtten = isEnemy ? Math.max(0.08, 1 - distance / 85) : 1.0;

    // 1. Supersonic transient crack
    const crackSrc = this.ctx.createBufferSource();
    crackSrc.buffer = this.noiseBuffer;
    const crackFilter = this.ctx.createBiquadFilter();
    crackFilter.type = 'bandpass';
    crackFilter.frequency.setValueAtTime(isEnemy ? 1600 : 2300, now);
    crackFilter.frequency.exponentialRampToValueAtTime(420, now + 0.14);
    crackFilter.Q.value = 0.8;

    const crackGain = this.ctx.createGain();
    crackGain.gain.setValueAtTime(0.95 * distAtten, now);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

    // 2. Chest-thump low-end punch
    const thumpOsc = this.ctx.createOscillator();
    thumpOsc.type = 'triangle';
    thumpOsc.frequency.setValueAtTime(165, now);
    thumpOsc.frequency.exponentialRampToValueAtTime(42, now + 0.11);

    const thumpGain = this.ctx.createGain();
    thumpGain.gain.setValueAtTime(0.65 * distAtten, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    // 3. Alpine valley echo tail
    const tailSrc = this.ctx.createBufferSource();
    tailSrc.buffer = this.noiseBuffer;
    const tailFilter = this.ctx.createBiquadFilter();
    tailFilter.type = 'lowpass';
    tailFilter.frequency.value = 950;
    const tailGain = this.ctx.createGain();
    tailGain.gain.setValueAtTime(0.001, now);
    tailGain.gain.linearRampToValueAtTime(0.24 * distAtten, now + 0.06);
    tailGain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);

    const outNode = typeof this.ctx.createStereoPanner === 'function'
      ? (() => {
          const p = this.ctx!.createStereoPanner();
          p.pan.value = Math.max(-1, Math.min(1, pan));
          p.connect(this.masterGain!);
          return p;
        })()
      : this.masterGain;

    crackSrc.connect(crackFilter).connect(crackGain).connect(outNode);
    thumpOsc.connect(thumpGain).connect(outNode);
    tailSrc.connect(tailFilter).connect(tailGain).connect(outNode);

    crackSrc.start(now);
    crackSrc.stop(now + 0.2);
    thumpOsc.start(now);
    thumpOsc.stop(now + 0.13);
    tailSrc.start(now);
    tailSrc.stop(now + 0.6);
  }

  public playBulletWhiz(pan = 0): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    if (this.playExternalBuffer('bulletWhiz', 0.6, pan)) return;

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 5.5;
    bp.frequency.setValueAtTime(3800, now);
    bp.frequency.exponentialRampToValueAtTime(680, now + 0.16);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.42, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);

    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      src.connect(bp).connect(gain).connect(panner).connect(this.masterGain);
    } else {
      src.connect(bp).connect(gain).connect(this.masterGain);
    }
    src.start(now);
    src.stop(now + 0.18);
  }

  public playDistantExplosion(pan = 0): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    if (this.playExternalBuffer('explosion', 0.55, pan)) return;

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(220, now);
    lp.frequency.exponentialRampToValueAtTime(55, now + 1.4);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.45, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.65);

    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      src.connect(lp).connect(gain).connect(panner).connect(this.masterGain);
    } else {
      src.connect(lp).connect(gain).connect(this.masterGain);
    }

    src.start(now);
    src.stop(now + 1.7);
  }

  public playSnowFootstep(isSprint: boolean): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    if (this.playExternalBuffer('snowStep', isSprint ? 0.45 : 0.3, 0)) return;

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1150 + Math.random() * 450, now);
    bp.Q.value = 1.4;

    const gain = this.ctx.createGain();
    const peak = isSprint ? 0.24 : 0.16;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    src.connect(bp).connect(gain).connect(this.masterGain);
    src.start(now, Math.random() * 0.5, 0.13);
  }

  public playReload(): void {
    this.init();
    if (!this.ctx || !this.masterGain) return;
    if (this.playExternalBuffer('reload', 0.7, 0)) return;

    const now = this.ctx.currentTime;
    const clickAt = (offset: number, freq: number, dur: number) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(freq, now + offset);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.45, now + offset + dur);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.18, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + dur);
      osc.connect(gain).connect(this.masterGain);
      osc.start(now + offset);
      osc.stop(now + offset + dur + 0.01);
    };

    // Mag release -> Mag seat -> Bolt rack
    clickAt(0.05, 720, 0.04);
    clickAt(0.65, 360, 0.06);
    clickAt(1.08, 980, 0.05);
    clickAt(1.16, 620, 0.05);
  }

  public playHitmarker(isHeadshot: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = isHeadshot ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(isHeadshot ? 1650 : 940, now);
    osc.frequency.exponentialRampToValueAtTime(isHeadshot ? 2100 : 620, now + 0.06);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(isHeadshot ? 0.34 : 0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public playPlayerHit(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  public dispose(): void {
    try {
      this.windSource?.stop();
    } catch {
      // ignore if already stopped
    }
    this.windSource = null;
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
