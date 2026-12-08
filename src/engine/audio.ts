export type SoundEffectName = 'slap' | 'flip' | 'shuffle' | 'miss' | 'hint' | 'victory';

interface AudioEngineDiagnostics {
  contextState: AudioContextState | 'unsupported' | 'uninitialized';
  muted: boolean;
  activeVoices: number;
  lastError: string | null;
}

const MAX_CONCURRENT_VOICES = 8;

/**
 * Tactile tabletop ASMR audio engine powered by Web Audio API AudioBuffers.
 * - Pre-bakes acoustic-modeled cardstock & wooden-table foley into multi-variant AudioBuffers
 *   (with drop-in external sample override hook via loadExternalSamples)
 * - Unlocks cleanly on first pointerdown and recovers from iOS "interrupted" statechange
 * - Applies subtle ±5% playbackRate & gain micro-jitter per tap to eliminate robotic repetition
 */
export class TabletopAudioEngine {
  private ctx: AudioContext | null = null;
  private buffers = new Map<SoundEffectName, AudioBuffer[]>();
  private muted = false;
  private activeVoices = 0;
  private lastVariantIndex = new Map<SoundEffectName, number>();
  private lastError: string | null = null;

  constructor(initialMuted = false) {
    this.muted = initialMuted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public getDiagnostics(): AudioEngineDiagnostics {
    return {
      contextState: this.ctx ? this.ctx.state : typeof AudioContext === 'undefined' ? 'unsupported' : 'uninitialized',
      muted: this.muted,
      activeVoices: this.activeVoices,
      lastError: this.lastError,
    };
  }

  /**
   * Must be called inside a user gesture (pointerdown) to unlock browser audio policies.
   */
  public unlock(): void {
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      if (!this.ctx) {
        this.ctx = new AudioCtx();
        this.ctx.addEventListener('statechange', () => {
          if (this.ctx && (this.ctx.state === 'suspended' || (this.ctx.state as string) === 'interrupted')) {
            // Will resume on next gesture cleanly
          }
        });
        this.bakeProceduralFoleyBuffers(this.ctx);
      }
      if (this.ctx.state === 'suspended' || (this.ctx.state as string) === 'interrupted') {
        void this.ctx.resume().catch((err: unknown) => {
          this.lastError = String(err);
        });
      }
    } catch (err: unknown) {
      this.lastError = String(err);
    }
  }

  /**
   * Optional hook for dropping in real recorded CC0 sample URLs in future themes/updates.
   */
  public async loadExternalSamples(urls: Partial<Record<SoundEffectName, string[]>>): Promise<void> {
    if (!this.ctx) return;
    for (const [name, list] of Object.entries(urls) as [SoundEffectName, string[] | undefined][]) {
      if (!list || list.length === 0) continue;
      const decoded: AudioBuffer[] = [];
      for (const url of list) {
        try {
          const res = await fetch(url);
          if (!res.ok) continue;
          const arr = await res.arrayBuffer();
          const buf = await this.ctx.decodeAudioData(arr);
          decoded.push(buf);
        } catch (err: unknown) {
          this.lastError = `Failed sample ${url}: ${String(err)}`;
        }
      }
      if (decoded.length > 0) {
        this.buffers.set(name, decoded);
      }
    }
  }

  public play(name: SoundEffectName, options?: { intensity?: number }): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (this.activeVoices >= MAX_CONCURRENT_VOICES) return;

    const variants = this.buffers.get(name);
    if (!variants || variants.length === 0) return;

    // Round-robin + jitter avoids back-to-back identical variant playback
    const prevIdx = this.lastVariantIndex.get(name) ?? -1;
    const nextIdx = variants.length === 1
      ? 0
      : (prevIdx + 1 + Math.floor(Math.random() * (variants.length - 1))) % variants.length;
    this.lastVariantIndex.set(name, nextIdx);

    const buffer = variants[nextIdx]!;

    try {
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;

      // Subtle organic pitch & gain variation (±5%)
      const rateJitter = name === 'victory' ? 1 : 0.95 + Math.random() * 0.1;
      source.playbackRate.value = rateJitter;

      const gain = this.ctx.createGain();
      const baseVol = (options?.intensity ?? 1) * (0.94 + Math.random() * 0.12);
      gain.gain.value = Math.min(1, Math.max(0.05, baseVol));

      source.connect(gain);
      gain.connect(this.ctx.destination);

      this.activeVoices += 1;
      source.onended = () => {
        this.activeVoices = Math.max(0, this.activeVoices - 1);
      };
      source.start();
    } catch (err: unknown) {
      this.lastError = String(err);
    }
  }

  private bakeProceduralFoleyBuffers(ctx: AudioContext): void {
    const sr = ctx.sampleRate;
    this.buffers.set('slap', [
      this.createCardSlapBuffer(ctx, sr, 152, 2900, 0.115),
      this.createCardSlapBuffer(ctx, sr, 168, 3400, 0.105),
      this.createCardSlapBuffer(ctx, sr, 138, 2550, 0.125),
    ]);
    this.buffers.set('flip', [
      this.createCardFlipBuffer(ctx, sr, 0.095, 1.0),
      this.createCardFlipBuffer(ctx, sr, 0.11, 0.92),
      this.createCardFlipBuffer(ctx, sr, 0.088, 1.08),
    ]);
    this.buffers.set('shuffle', [this.createShuffleRiffleBuffer(ctx, sr)]);
    this.buffers.set('miss', [
      this.createWoodKnockBuffer(ctx, sr, 195, 310),
      this.createWoodKnockBuffer(ctx, sr, 178, 285),
    ]);
    this.buffers.set('hint', [this.createSoftChimeBuffer(ctx, sr)]);
    this.buffers.set('victory', [this.createVictoryChordBuffer(ctx, sr)]);
  }

  /**
   * Acoustic model of a heavy cardstock circular card slapping onto a wooden/felt table:
   * 1) Soft air-pocket low-frequency thump (135-170Hz damped body)
   * 2) Crisp cardstock edge snap transient (<6ms shaped velvet noise)
   * 3) Gentle matte-paper settle brush (35-65ms filtered friction tail)
   */
  private createCardSlapBuffer(
    ctx: AudioContext,
    sr: number,
    tableFreq: number,
    snapCutoff: number,
    durationSec: number,
  ): AudioBuffer {
    const length = Math.floor(sr * durationSec);
    const buffer = ctx.createBuffer(1, length, sr);
    const data = buffer.getChannelData(0);

    let lp1 = 0;
    let lp2 = 0;
    let hpPrev = 0;
    let prevSample = 0;
    const snapAlpha = Math.min(0.95, (2 * Math.PI * snapCutoff) / (sr + 2 * Math.PI * snapCutoff));
    const brushAlpha = Math.min(0.95, (2 * Math.PI * 1900) / (sr + 2 * Math.PI * 1900));

    for (let i = 0; i < length; i += 1) {
      const t = i / sr;

      // Layer 1: Damped wooden table + felt air thump
      const thumpEnv = Math.exp(-t * 58) * Math.min(1, t / 0.0022);
      const thumpPitch = tableFreq * (1 + 0.35 * Math.exp(-t * 140));
      const thump = Math.sin(2 * Math.PI * thumpPitch * t) * thumpEnv * 0.48;

      // Layer 2: Crisp cardstock edge snap
      const white = Math.random() * 2 - 1;
      lp1 += snapAlpha * (white - lp1);
      const hp = lp1 - hpPrev;
      hpPrev = lp1 * 0.85;
      const snapEnv = Math.exp(-t * 210) * Math.min(1, t / 0.0008);
      const snap = hp * snapEnv * 0.62;

      // Layer 3: Paper-on-paper soft brush settle
      const brushWhite = Math.random() * 2 - 1;
      lp2 += brushAlpha * (brushWhite - lp2);
      const brushEnv = t > 0.006 ? Math.exp(-(t - 0.006) * 38) * Math.min(1, (t - 0.006) / 0.01) : 0;
      const brush = (lp2 - prevSample * 0.45) * brushEnv * 0.28;
      prevSample = lp2;

      data[i] = Math.tanh((thump + snap + brush) * 1.15) * 0.72;
    }
    return buffer;
  }

  /**
   * Soft matte-cardstock slide / flip swoosh.
   */
  private createCardFlipBuffer(
    ctx: AudioContext,
    sr: number,
    durationSec: number,
    brightness: number,
  ): AudioBuffer {
    const length = Math.floor(sr * durationSec);
    const buffer = ctx.createBuffer(1, length, sr);
    const data = buffer.getChannelData(0);

    let lp = 0;
    let prevLp = 0;

    for (let i = 0; i < length; i += 1) {
      const progress = i / length;
      const env = Math.sin(Math.PI * progress) ** 1.35;
      const cutoff = (900 + 2100 * Math.sin(Math.PI * progress)) * brightness;
      const alpha = Math.min(0.95, (2 * Math.PI * cutoff) / (sr + 2 * Math.PI * cutoff));
      const noise = Math.random() * 2 - 1;
      lp += alpha * (noise - lp);
      const bp = lp - prevLp * 0.72;
      prevLp = lp;

      // Subtle card edge flick near peak
      const flick = progress > 0.55 && progress < 0.72
        ? Math.sin((progress - 0.55) * 35) * Math.exp(-(progress - 0.55) * 24) * 0.16
        : 0;

      data[i] = Math.tanh((bp * env * 0.52 + flick)) * 0.6;
    }
    return buffer;
  }

  /**
   * Tactile deck riffle / deal cascade played on new game start.
   */
  private createShuffleRiffleBuffer(ctx: AudioContext, sr: number): AudioBuffer {
    const durationSec = 0.34;
    const length = Math.floor(sr * durationSec);
    const buffer = ctx.createBuffer(1, length, sr);
    const data = buffer.getChannelData(0);

    const cardCount = 11;
    for (let c = 0; c < cardCount; c += 1) {
      const startSec = 0.01 + c * 0.024 + (Math.random() * 0.005);
      const startIdx = Math.floor(startSec * sr);
      const miniLen = Math.floor(0.032 * sr);
      let lp = 0;
      let prev = 0;
      const vol = 0.24 + (c / cardCount) * 0.22;

      for (let i = 0; i < miniLen && startIdx + i < length; i += 1) {
        const t = i / sr;
        const n = Math.random() * 2 - 1;
        lp += 0.36 * (n - lp);
        const snap = (lp - prev * 0.68) * Math.exp(-t * 175);
        prev = lp;
        const body = Math.sin(2 * Math.PI * (220 + c * 14) * t) * Math.exp(-t * 120) * 0.22;
        data[startIdx + i] = Math.tanh((data[startIdx + i] ?? 0) + (snap * 0.7 + body) * vol);
      }
    }
    return buffer;
  }

  /**
   * Damped hollow wooden table knock (organic tactile error feedback — no harsh electronic buzzer).
   */
  private createWoodKnockBuffer(ctx: AudioContext, sr: number, f1: number, f2: number): AudioBuffer {
    const durationSec = 0.14;
    const length = Math.floor(sr * durationSec);
    const buffer = ctx.createBuffer(1, length, sr);
    const data = buffer.getChannelData(0);

    for (let i = 0; i < length; i += 1) {
      const t = i / sr;
      const attack = Math.min(1, t / 0.0025);
      const m1 = Math.sin(2 * Math.PI * f1 * (1 - 0.15 * t) * t) * Math.exp(-t * 36);
      const m2 = Math.sin(2 * Math.PI * f2 * t) * Math.exp(-t * 62) * 0.45;
      const tap = (Math.random() * 2 - 1) * Math.exp(-t * 280) * 0.22;
      data[i] = Math.tanh((m1 + m2 + tap) * attack * 0.72) * 0.65;
    }
    return buffer;
  }

  /**
   * Gentle marimba wooden ping for Hint highlight.
   */
  private createSoftChimeBuffer(ctx: AudioContext, sr: number): AudioBuffer {
    const durationSec = 0.26;
    const length = Math.floor(sr * durationSec);
    const buffer = ctx.createBuffer(1, length, sr);
    const data = buffer.getChannelData(0);

    for (let i = 0; i < length; i += 1) {
      const t = i / sr;
      const attack = Math.min(1, t / 0.004);
      const f = 587.33; // D5 warm wood marimba
      const tone =
        Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 13) +
        Math.sin(2 * Math.PI * f * 2 * t) * Math.exp(-t * 30) * 0.22;
      data[i] = tone * attack * 0.34;
    }
    return buffer;
  }

  /**
   * Warm organic wooden kalimba arpeggio on clearing the entire deck.
   */
  private createVictoryChordBuffer(ctx: AudioContext, sr: number): AudioBuffer {
    const durationSec = 0.9;
    const length = Math.floor(sr * durationSec);
    const buffer = ctx.createBuffer(1, length, sr);
    const data = buffer.getChannelData(0);

    const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 E5 G5 C6
    notes.forEach((freq, idx) => {
      const startSec = idx * 0.075;
      const startIdx = Math.floor(startSec * sr);
      for (let i = startIdx; i < length; i += 1) {
        const t = (i - startIdx) / sr;
        const attack = Math.min(1, t / 0.005);
        const env = Math.exp(-t * 5.2) * attack;
        const val =
          (Math.sin(2 * Math.PI * freq * t) + 0.18 * Math.sin(2 * Math.PI * freq * 2 * t) * Math.exp(-t * 15)) *
          env *
          0.22;
        data[i] = Math.tanh((data[i] ?? 0) + val);
      }
    });
    return buffer;
  }
}
