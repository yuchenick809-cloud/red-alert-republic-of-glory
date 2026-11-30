// ============================================================
// 《红色警戒2：共和国之辉 HD》 Procedural Web Audio SFX, BGM & EVA Voice
// ============================================================

export class AudioEngine {
  private ctx: AudioContext | null = null;
  public sfxEnabled = true;
  public bgmEnabled = false;
  public voiceEnabled = true;
  public volume = 0.45;
  private bgmTimer: number | null = null;
  private bgmStep = 0;
  private lastVoiceTime = 0;
  private lastSfxTime = new Map<string, number>();

  public unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public toggleBgm(enable?: boolean): boolean {
    this.unlock();
    this.bgmEnabled = enable ?? !this.bgmEnabled;
    if (this.bgmEnabled) {
      this.startBgmLoop();
    } else if (this.bgmTimer !== null) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
    return this.bgmEnabled;
  }

  private startBgmLoop(): void {
    if (this.bgmTimer !== null) window.clearInterval(this.bgmTimer);
    // Driving industrial march inspired by classic RTS synth rock (132 BPM 16th steps)
    const bassPattern = [55, 55, 0, 55, 65.4, 0, 55, 49, 55, 55, 0, 73.4, 65.4, 0, 61.7, 49];
    const leadPattern = [220, 0, 220, 261.6, 293.7, 0, 261.6, 220, 196, 0, 220, 0, 329.6, 293.7, 261.6, 246.9];

    this.bgmTimer = window.setInterval(() => {
      if (!this.bgmEnabled || !this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const step = this.bgmStep++ % 16;

      // Kick drum on 0, 4, 8, 12
      if (step % 4 === 0) {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(115, now);
        osc.frequency.exponentialRampToValueAtTime(34, now + 0.11);
        gain.gain.setValueAtTime(0.16 * this.volume, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
        osc.connect(gain).connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.14);
      }

      // Snare / metallic march hit on 4, 12
      if (step === 4 || step === 12) {
        this.playNoiseBurst(0.08, 1600, 0.08 * this.volume);
      }

      // Gritty synth bass riff
      const bf = bassPattern[step];
      if (bf > 0) {
        const osc = this.ctx.createOscillator();
        const filt = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(bf, now);
        filt.type = 'lowpass';
        filt.frequency.setValueAtTime(420, now);
        gain.gain.setValueAtTime(0.11 * this.volume, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        osc.connect(filt).connect(gain).connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.15);
      }

      // Subtle brass/synth lead every 2nd bar
      if (Math.floor(this.bgmStep / 16) % 2 === 1) {
        const lf = leadPattern[step];
        if (lf > 0) {
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          osc.type = 'square';
          osc.frequency.setValueAtTime(lf, now);
          gain.gain.setValueAtTime(0.035 * this.volume, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
          osc.connect(gain).connect(this.ctx.destination);
          osc.start(now);
          osc.stop(now + 0.13);
        }
      }
    }, 135);
  }

  public playSfx(
    kind:
      | 'click'
      | 'build_place'
      | 'bullet'
      | 'cannon'
      | 'prism'
      | 'tesla'
      | 'rocket'
      | 'explosion'
      | 'nuke'
      | 'lightning'
      | 'chrono'
      | 'select'
      | 'order'
      | 'alert'
  ): void {
    if (!this.sfxEnabled) return;
    this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') return;

    const nowMs = performance.now();
    const minGap = kind === 'bullet' ? 55 : kind === 'cannon' || kind === 'explosion' ? 75 : 40;
    if (nowMs - (this.lastSfxTime.get(kind) ?? 0) < minGap) return;
    this.lastSfxTime.set(kind, nowMs);

    const now = this.ctx.currentTime;
    const vol = this.volume;

    switch (kind) {
      case 'click':
        this.playTone(720, 480, 0.045, 'square', 0.08 * vol);
        break;
      case 'select':
        this.playTone(540, 660, 0.06, 'triangle', 0.08 * vol);
        break;
      case 'order':
        this.playTone(440, 580, 0.07, 'sine', 0.08 * vol);
        break;
      case 'build_place':
        this.playTone(150, 55, 0.22, 'sawtooth', 0.2 * vol);
        this.playNoiseBurst(0.15, 700, 0.15 * vol);
        break;
      case 'bullet':
        this.playNoiseBurst(0.04, 2400, 0.07 * vol);
        break;
      case 'cannon':
        this.playTone(135, 38, 0.2, 'sawtooth', 0.22 * vol);
        this.playNoiseBurst(0.14, 900, 0.16 * vol);
        break;
      case 'prism':
        this.playTone(1450, 620, 0.18, 'sine', 0.15 * vol);
        this.playTone(2100, 1200, 0.14, 'triangle', 0.09 * vol);
        break;
      case 'tesla':
        this.playTone(320, 960, 0.14, 'sawtooth', 0.14 * vol);
        this.playNoiseBurst(0.16, 3600, 0.12 * vol);
        break;
      case 'rocket':
        this.playNoiseBurst(0.22, 1300, 0.1 * vol);
        this.playTone(260, 140, 0.2, 'triangle', 0.08 * vol);
        break;
      case 'explosion':
        this.playTone(95, 24, 0.38, 'sawtooth', 0.26 * vol);
        this.playNoiseBurst(0.32, 650, 0.22 * vol);
        break;
      case 'nuke':
        this.playTone(75, 18, 1.4, 'sawtooth', 0.45 * vol);
        this.playNoiseBurst(1.2, 420, 0.38 * vol);
        break;
      case 'lightning':
        this.playNoiseBurst(0.35, 2200, 0.25 * vol);
        this.playTone(680, 90, 0.3, 'sawtooth', 0.16 * vol);
        break;
      case 'chrono':
        this.playTone(260, 1350, 0.35, 'sine', 0.18 * vol);
        break;
      case 'alert': {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(660, now);
        osc.frequency.setValueAtTime(880, now + 0.12);
        osc.frequency.setValueAtTime(660, now + 0.24);
        gain.gain.setValueAtTime(0.12 * vol, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
        osc.connect(gain).connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.4);
        break;
      }
    }
  }

  public speakEva(voiceKey: string): void {
    if (!this.voiceEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const now = performance.now();
    if (now - this.lastVoiceTime < 2200) return;

    const lines: Record<string, string> = {
      construction_complete: '建设完成',
      unit_ready: '训练完成',
      low_power: '电力不足',
      base_under_attack: '警报，基地正在遭受攻击',
      nuke_launched: '警告，检测到核弹发射',
      lightning_storm: '警告，检测到闪电风暴',
      superweapon_ready: '超级武器已就绪',
      superweapon_detected: '警告，发现敌方超级武器',
      kirov_reporting: '基洛夫空艇已出动',
      building_captured: '建筑已占领',
      cannot_deploy: '无法在此处部署',
      unit_promoted: '单位晋升',
      reinforcements: '增援部队已抵达',
      iron_curtain: '铁幕已激活',
      chronosphere: '超时空传送完成',
    };
    const text = lines[voiceKey];
    if (!text) return;

    this.lastVoiceTime = now;
    try {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(text);
      utt.lang = 'zh-CN';
      utt.rate = 1.18;
      utt.pitch = 0.92;
      utt.volume = Math.min(1, this.volume * 1.4);
      window.speechSynthesis.speak(utt);
    } catch {
      // Ignore speech synthesis errors on restricted browsers
    }
  }

  private playTone(f1: number, f2: number, dur: number, type: OscillatorType, gainVal: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f1, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f2), now + dur);
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  private playNoiseBurst(dur: number, cutoffHz: number, gainVal: number): void {
    if (!this.ctx) return;
    const sr = this.ctx.sampleRate;
    const len = Math.max(1, Math.floor(sr * dur));
    const buf = this.ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = cutoffHz;
    const gain = this.ctx.createGain();
    const now = this.ctx.currentTime;
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filter).connect(gain).connect(this.ctx.destination);
    src.start(now);
  }
}
