import { PhonkTrackId, PhonkTrackInfo } from '../types';

export interface AudioPlaybackInfo {
  startTime: number;
  durationMs: number;
}

export const PHONK_TRACKS: Record<PhonkTrackId, PhonkTrackInfo> = {
  marlon_mogged: {
    id: 'marlon_mogged',
    title: 'MARLON GETS MOGGED (VIRAL 2026)',
    bpm: 104,
    vibe: 'Wasted Effect + Slowed Mog Beat',
    dropDelaySeconds: 4.7, // Wasted effect hits at 4.7s (stays 1s), then 808 drop at 6.71s
  },
  montagem_tomada: {
    id: 'montagem_tomada',
    title: 'MONTAGEM TOMADA (GHOST IMPACT 2026)',
    bpm: 130,
    vibe: 'Phonk Ghost-Trails + 808 Sub Shatter',
    dropDelaySeconds: 3.57, // Measured exact 808 sub-bass drop at 3570ms
  },
  mogger: {
    id: 'mogger',
    title: 'MOGGER (DARK MANGA 2026)',
    bpm: 130,
    vibe: 'Dark Manga Invert & Strobe Glitch',
    dropDelaySeconds: 2.5,
  },
  bare_minimum: {
    id: 'bare_minimum',
    title: 'BARE MINIMUM (PHONK EDIT)',
    bpm: 84,
    vibe: 'Heavy 808 Pressure + Raw Cowbell',
    dropDelaySeconds: 13.25,
  },
  void: {
    id: 'void',
    title: 'VOID (PHONK EDIT)',
    bpm: 92,
    vibe: 'Dark Void Build-Up + Massive Bass Drop',
    dropDelaySeconds: 5.55,
  },
  worth_it: {
    id: 'worth_it',
    title: 'WORTH IT (PHONK EDIT)',
    bpm: 133,
    vibe: 'Slow Tension Build + Explosive Drop',
    dropDelaySeconds: 10.3,
  },
  metamorphosis: {
    id: 'metamorphosis',
    title: 'METAMORPHOSIS (VIRAL PHONK)',
    bpm: 165,
    vibe: 'Interworld Synth Wave + Bass Drop',
    dropDelaySeconds: 35.0,
  },
};

interface CustomAudioTrackConfig {
  file: string;
  fallbackFile?: string;
  dropTimesMs: number[];
  lowpassAutomation?: Array<{ atSeconds: number; frequency: number }>;
}

// MP3-backed tracks served from public/audios (full-track playback, cached after decode)
const CUSTOM_AUDIO_TRACKS: Partial<Record<PhonkTrackId, CustomAudioTrackConfig>> = {
  montagem_tomada: {
    file: 'Montagem_Tomada.mp3',
    fallbackFile: 'Montagem_Tomada.mp3',
    dropTimesMs: [3570],
    lowpassAutomation: [
      { atSeconds: 0, frequency: 420 },
      { atSeconds: 3.4, frequency: 3600 },
      { atSeconds: 3.57, frequency: 20000 },
    ],
  },
  marlon_mogged: {
    file: 'marlon_gets_mogged.mp3',
    fallbackFile: 'marlon_gets_mogged.mp3',
    dropTimesMs: [4750, 6710],
  },
  mogger: {
    file: 'mogger.mp3',
    fallbackFile: 'mogger.mp3',
    dropTimesMs: [2500],
  },
  bare_minimum: {
    file: 'bare_minimum.mp3',
    dropTimesMs: [13250],
  },
  void: {
    file: 'void.mp3',
    dropTimesMs: [5550, 16250],
  },
  worth_it: {
    file: 'worth_it.mp3',
    dropTimesMs: [10300, 19750],
  },
  metamorphosis: {
    file: 'metamorphosis.mp3',
    dropTimesMs: [35000],
  },
};

class PhonkAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private recordingDestination: MediaStreamAudioDestinationNode | null = null;
  private isPlaying = false;
  private activeTimers: number[] = [];
  private volume = 0.9;
  private muted = false;

  // Decoded custom MP3 buffers keyed by track id (loaded lazily and cached)
  private customAudioBuffers: Partial<Record<PhonkTrackId, AudioBuffer>> = {};
  private loadingTracks: Partial<Record<PhonkTrackId, Promise<void>>> = {};
  private currentAudioSource: AudioBufferSourceNode | null = null;
  private lowpassFilter: BiquadFilterNode | null = null;

  private initContext() {
    if (!this.ctx) {
      const AudioCtxClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtxClass({ sampleRate: 48000 });
      
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime);

      this.recordingDestination = this.ctx.createMediaStreamDestination();
      
      // Connect master to speakers and recording destination
      this.masterGain.connect(this.ctx.destination);
      this.masterGain.connect(this.recordingDestination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  private keepAliveOscillator: OscillatorNode | null = null;

  /**
   * Starts an inaudible audio keep-alive oscillator.
   * Tells Chrome & Windows OS that this tab has active media playback,
   * exempting it from Windows 11 EcoQoS (Efficiency Mode) and background timer clamping!
   */
  public startKeepAlive(): void {
    this.initContext();
    if (!this.ctx || this.keepAliveOscillator) return;
    try {
      const osc = this.ctx.createOscillator();
      const silentGain = this.ctx.createGain();
      // 18 Hz infrasound (sub-audible to human ear, speaker physical rolloff < 40Hz)
      // Gain 0.003 exceeds Chromium's internal TabAudioTracker kSilenceThreshold (0.001f)
      // to keep tab classified as ACTIVE MEDIA PLAYBACK without making audible sound!
      silentGain.gain.setValueAtTime(0.003, this.ctx.currentTime);
      osc.frequency.setValueAtTime(18, this.ctx.currentTime);
      osc.connect(silentGain);
      silentGain.connect(this.ctx.destination);
      osc.start();
      this.keepAliveOscillator = osc;

      if ('mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'playing';
      }
    } catch (e) {
      console.warn('[PhonkAudioEngine] Could not start keep-alive oscillator:', e);
    }
  }

  private async fetchAndDecodeAudio(audioUrl: string): Promise<AudioBuffer> {
    const response = await fetch(audioUrl);
    if (!response.ok) {
      throw new Error(`Failed to fetch audio (${response.status}): ${response.statusText}`);
    }
    const arrayBuffer = await response.arrayBuffer();
    if (!this.ctx) {
      throw new Error('AudioContext is not initialized');
    }
    return this.ctx.decodeAudioData(arrayBuffer);
  }

  /**
   * Pre-loads and decodes a custom MP3 track into the buffer cache.
   * Safe to call repeatedly; concurrent calls share the same in-flight request.
   */
  public preloadTrack(trackId: PhonkTrackId): Promise<void> {
    const config = CUSTOM_AUDIO_TRACKS[trackId];
    if (!config || this.customAudioBuffers[trackId]) return Promise.resolve();

    const inFlight = this.loadingTracks[trackId];
    if (inFlight) return inFlight;

    this.initContext();

    const task = (async () => {
      try {
        const buffer = await this.fetchAndDecodeAudio(`/audios/${config.file}`);
        this.customAudioBuffers[trackId] = buffer;
        console.log(`${trackId} Audio loaded successfully! Duration:`, buffer.duration.toFixed(2), 's');
      } catch (err) {
        console.warn(`Could not load ${trackId} audio file, checking fallback path...`, err);
        try {
          const buffer = await this.fetchAndDecodeAudio(`/src/audios/${config.fallbackFile ?? config.file}`);
          this.customAudioBuffers[trackId] = buffer;
          console.log(`${trackId} fallback loaded successfully! Duration:`, buffer.duration.toFixed(2), 's');
        } catch (fbErr) {
          console.warn(`Failed to load ${trackId} fallback audio:`, fbErr);
        }
      } finally {
        delete this.loadingTracks[trackId];
      }
    })();

    this.loadingTracks[trackId] = task;
    return task;
  }

  /**
   * Pre-loads every MP3-backed track in the catalog.
   */
  public async preloadAllTracks(): Promise<void> {
    const trackIds = Object.keys(CUSTOM_AUDIO_TRACKS) as PhonkTrackId[];
    await Promise.all(trackIds.map((trackId) => this.preloadTrack(trackId)));
  }

  /**
   * Pre-loads and decodes the viral "Marlon gets mogged" audio file
   */
  public preloadMoggedAudio(): Promise<void> {
    return this.preloadTrack('marlon_mogged');
  }

  /**
   * Pre-loads and decodes the Montagem Tomada audio file for the Parallax preset
   */
  public preloadTomadaAudio(): Promise<void> {
    return this.preloadTrack('montagem_tomada');
  }

  /**
   * Pre-loads and decodes the mogger.mp3 audio file for Dark Manga Invert preset
   */
  public preloadMoggerAudio(): Promise<void> {
    return this.preloadTrack('mogger');
  }

  public getAudioStream(): MediaStream | null {
    this.initContext();
    return this.recordingDestination ? this.recordingDestination.stream : null;
  }

  public setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setValueAtTime(this.volume, this.ctx.currentTime);
    }
  }

  public setMuted(mute: boolean) {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getVolume(): number {
    return this.volume;
  }

  public getContext(): AudioContext | null {
    this.initContext();
    return this.ctx;
  }

  // --- Sound Generation Primitives ---

  // Distortion curve for crunchy Phonk saturation
  private makeDistortionCurve(amount = 25): Float32Array {
    const n = 256;
    const buffer = new ArrayBuffer(n * 4);
    const curve = new Float32Array(buffer);
    const deg = Math.PI / 180;
    for (let i = 0; i < n; ++i) {
      const x = (i * 2) / n - 1;
      curve[i] = ((3 + amount) * x * 20 * deg) / (Math.PI + amount * Math.abs(x));
    }
    return curve as unknown as Float32Array;
  }

  // Classic 808 Phonk Cowbell (2 detuned square waves + bandpass + drive)
  private playPhonkCowbell(time: number, freq: number, gainVal = 0.6) {
    if (!this.ctx || !this.masterGain) return;

    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    osc1.type = 'square';
    osc2.type = 'square';
    osc1.frequency.setValueAtTime(freq, time);
    osc2.frequency.setValueAtTime(freq * 1.485, time);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq * 1.2, time);
    filter.Q.setValueAtTime(4.0, time);

    const distortion = this.ctx.createWaveShaper();
    distortion.curve = this.makeDistortionCurve(18) as any;
    distortion.oversample = '2x';

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(gainVal, time);
    env.gain.exponentialRampToValueAtTime(0.001, time + 0.35);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(distortion);
    distortion.connect(env);
    env.connect(this.masterGain);

    osc1.start(time);
    osc2.start(time);
    osc1.stop(time + 0.36);
    osc2.stop(time + 0.36);
  }

  // Punchy 808 Kick Drum with pitch envelope
  private playKick(time: number, punch = 1.0) {
    if (!this.ctx || !this.masterGain) return;

    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.08);

    env.gain.setValueAtTime(punch, time);
    env.gain.exponentialRampToValueAtTime(0.001, time + 0.35);

    osc.connect(env);
    env.connect(this.masterGain);

    osc.start(time);
    osc.stop(time + 0.36);
  }

  // Deep Sliding 808 Sub-Bass with overdrive crunch
  private play808Sub(time: number, duration: number, startFreq: number, endFreq: number, gainVal = 0.9) {
    if (!this.ctx || !this.masterGain) return;

    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    const distortion = this.ctx.createWaveShaper();
    distortion.curve = this.makeDistortionCurve(10) as any;

    osc.type = 'sawtooth';
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(180, time);

    osc.frequency.setValueAtTime(startFreq * 1.5, time);
    osc.frequency.exponentialRampToValueAtTime(startFreq, time + 0.03);
    if (startFreq !== endFreq) {
      osc.frequency.linearRampToValueAtTime(endFreq, time + duration * 0.8);
    }

    env.gain.setValueAtTime(0.01, time);
    env.gain.linearRampToValueAtTime(gainVal, time + 0.02);
    env.gain.exponentialRampToValueAtTime(0.001, time + duration);

    osc.connect(lp);
    lp.connect(distortion);
    distortion.connect(env);
    env.connect(this.masterGain);

    osc.start(time);
    osc.stop(time + duration);
  }

  // Trap Hi-Hat (Bandpassed metallic noise)
  private playHiHat(time: number, open = false, volume = 0.3) {
    if (!this.ctx || !this.masterGain) return;

    const bufferSize = this.ctx.sampleRate * (open ? 0.2 : 0.05);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(8000, time);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(volume, time);
    env.gain.exponentialRampToValueAtTime(0.001, time + (open ? 0.2 : 0.04));

    noise.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);

    noise.start(time);
    noise.stop(time + (open ? 0.21 : 0.05));
  }

  // Snappy Trap Snare / Clap
  private playSnare(time: number) {
    if (!this.ctx || !this.masterGain) return;

    const bufferSize = this.ctx.sampleRate * 0.18;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(1200, time);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.5, time);
    env.gain.exponentialRampToValueAtTime(0.001, time + 0.18);

    noise.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, time);
    osc.frequency.exponentialRampToValueAtTime(90, time + 0.1);

    const bodyEnv = this.ctx.createGain();
    bodyEnv.gain.setValueAtTime(0.4, time);
    bodyEnv.gain.exponentialRampToValueAtTime(0.001, time + 0.12);

    osc.connect(bodyEnv);
    bodyEnv.connect(this.masterGain);

    noise.start(time);
    noise.stop(time + 0.19);
    osc.start(time);
    osc.stop(time + 0.13);
  }

  // Tactical Riser / Sweep for edit build-up
  private playRiser(time: number, duration: number) {
    if (!this.ctx || !this.masterGain) return;

    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(100, time);
    osc.frequency.exponentialRampToValueAtTime(1200, time + duration);

    env.gain.setValueAtTime(0.01, time);
    env.gain.linearRampToValueAtTime(0.35, time + duration * 0.9);
    env.gain.exponentialRampToValueAtTime(0.001, time + duration);

    osc.connect(env);
    env.connect(this.masterGain);

    osc.start(time);
    osc.stop(time + duration);
  }

  // Massive Bass Drop Explosion
  public playBassDropImpact(timeOffset = 0) {
    this.initContext();
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime + timeOffset;

    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(120, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.8);

    env.gain.setValueAtTime(1.0, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + 1.2);

    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 1.25);

    this.playKick(now, 1.2);
  }

  /**
   * Plays the real iconic Phonk beat drop (Montagem Tomada 808 drop)
   * into masterGain for instant verification!
   */
  public async playQuickPhonkTest(): Promise<void> {
    this.initContext();
    if (this.ctx && this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    this.stop();

    // Ensure Montagem Tomada buffer is preloaded
    if (!this.customAudioBuffers.montagem_tomada) {
      await this.preloadTomadaAudio();
    }

    const buffer = this.customAudioBuffers.montagem_tomada || this.customAudioBuffers.marlon_mogged;
    if (buffer && this.ctx && this.masterGain) {
      this.isPlaying = true;
      const hSource = this.ctx.createBufferSource();
      hSource.buffer = buffer;
      hSource.connect(this.masterGain);
      // Start right at 3.2s for 4.2s (the iconic "TOMADA" vocal tag right into the massive 808 drop!)
      hSource.start(0, 3.2, 4.2);
      this.currentAudioSource = hSource;

      const timer = window.setTimeout(() => {
        this.stop();
      }, 4250);
      this.activeTimers.push(timer);
    } else {
      // Procedural fallback if audio file still loading
      if (!this.ctx || !this.masterGain) return;
      const now = this.ctx.currentTime;
      this.playPhonkCowbell(now, 740, 0.7);
      this.playPhonkCowbell(now + 0.2, 880, 0.75);
      this.playBassDropImpact(0.55);
      this.playKick(now + 0.55, 1.3);
      this.play808Sub(now + 0.55, 1.2, 46.2, 55.0, 1.0);
    }
  }

  // --- Voice / Meme Soundboard Line ---
  public playMemeSound(soundName: string) {
    this.initContext();
    if (!this.ctx) return;

    if (soundName === 'bass_cannon') {
      this.playBassDropImpact(0);
      return;
    }

    if (soundName === 'vinyl_scratch') {
      this.playVinylScratch();
      return;
    }

    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(soundName);
      utterance.pitch = 0.6;
      utterance.rate = 1.1;
      utterance.volume = this.muted ? 0 : this.volume;

      const voices = window.speechSynthesis.getVoices();
      const preferredVoice = voices.find(v => v.lang.startsWith('en') && (v.name.includes('Male') || v.name.includes('Natural') || v.name.includes('David')));
      if (preferredVoice) utterance.voice = preferredVoice;

      window.speechSynthesis.speak(utterance);
    }
  }

  private playVinylScratch() {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(2500, now);
    osc.frequency.linearRampToValueAtTime(400, now + 0.12);
    osc.frequency.linearRampToValueAtTime(1800, now + 0.22);
    env.gain.setValueAtTime(0.4, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  // --- Phonk Track Sequencing ---

  /**
   * Starts playing the selected Phonk edit sequence synced precisely with the edit timeline!
   * Plays the COMPLETE audio track from start to finish without early cutoffs!
   * @param trackId Selected track (defaults to 'marlon_mogged')
   * @param onDropCallback Fired exactly when the beat drop hits
   * @param onEndedCallback Fired when the audio track finishes playing
   */
  public async playEditSequence(
    trackId: PhonkTrackId = 'marlon_mogged',
    onDropCallback?: () => void,
    onEndedCallback?: () => void
  ): Promise<AudioPlaybackInfo> {
    this.initContext();
    if (this.ctx && this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    this.stop();
    this.isPlaying = true;

    if (!this.ctx) return { startTime: performance.now(), durationMs: 15940 };

    // 1. Custom MP3-backed tracks (full-track playback, cached & decoded on demand)
    const customConfig = CUSTOM_AUDIO_TRACKS[trackId];
    if (customConfig) {
      if (!this.customAudioBuffers[trackId]) {
        await this.preloadTrack(trackId);
      }

      const customBuffer = this.customAudioBuffers[trackId];
      if (customBuffer && this.isPlaying) {
        const durationMs = customBuffer.duration * 1000;
        const source = this.ctx.createBufferSource();
        source.buffer = customBuffer;

        if (customConfig.lowpassAutomation) {
          // Dynamic low-pass filter: muffled buildup, opening up right on the drop (Montagem Tomada)
          const filter = this.ctx.createBiquadFilter();
          filter.type = 'lowpass';
          const now = this.ctx.currentTime;
          customConfig.lowpassAutomation.forEach((point, index) => {
            if (index === 0) {
              filter.frequency.setValueAtTime(point.frequency, now + point.atSeconds);
            } else {
              filter.frequency.exponentialRampToValueAtTime(point.frequency, now + point.atSeconds);
            }
          });
          source.connect(filter);
          filter.connect(this.masterGain!);
          this.lowpassFilter = filter;
        } else {
          source.connect(this.masterGain!);
        }

        // Play the complete audio track from 0 to completion
        source.start(0);
        this.currentAudioSource = source;
        const audioStartTime = performance.now();

        if (onEndedCallback) {
          source.onended = () => {
            if (this.isPlaying) {
              onEndedCallback();
            }
          };
        }

        // Schedule drop impact callbacks at the measured beat-drop timestamps
        customConfig.dropTimesMs.forEach((delayMs) => {
          const dropTimer = window.setTimeout(() => {
            if (this.isPlaying && onDropCallback) {
              onDropCallback();
            }
          }, delayMs);
          this.activeTimers.push(dropTimer);
        });

        return { startTime: audioStartTime, durationMs };
      }
    }

    // 2. Procedural Fallback if another track is picked or mp3 fails to load
    const track = PHONK_TRACKS[trackId] || PHONK_TRACKS.marlon_mogged;
    const startTime = this.ctx.currentTime + 0.05;
    const dropTime = startTime + track.dropDelaySeconds;
    const beatDuration = 60 / track.bpm;
    const sixteenth = beatDuration / 4;

    this.playRiser(startTime, track.dropDelaySeconds);

    let rollTime = startTime + 0.2;
    let rollInterval = beatDuration;
    while (rollTime < dropTime - 0.1) {
      this.playSnare(rollTime);
      this.playHiHat(rollTime, false, 0.25);
      rollInterval *= 0.85;
      rollTime += Math.max(rollInterval, sixteenth);
    }

    const dropTimerDelayMs = (dropTime - this.ctx.currentTime) * 1000;
    const dropTimer = window.setTimeout(() => {
      if (this.isPlaying && onDropCallback) {
        onDropCallback();
      }
    }, Math.max(0, dropTimerDelayMs));
    this.activeTimers.push(dropTimer);

    this.playBassDropImpact(track.dropDelaySeconds);

    const cowbellNotes = [740, 880, 988, 1109, 880, 740, 659, 740, 988, 1109, 1319, 1109];
    const dropLengthBeats = 16;
    for (let b = 0; b < dropLengthBeats; b++) {
      const beatTime = dropTime + b * beatDuration;

      if (b % 2 === 0 || b === 3 || b === 7 || b === 11 || b === 14) {
        this.playKick(beatTime, 1.1);
      }

      if (b % 2 === 1) {
        this.playSnare(beatTime);
      }

      if (b % 4 === 0) {
        this.play808Sub(beatTime, beatDuration * 1.8, 46.2, 55.0, 0.95);
      } else if (b % 4 === 2) {
        this.play808Sub(beatTime, beatDuration * 1.8, 41.2, 46.2, 0.95);
      }

      for (let s = 0; s < 4; s++) {
        const subTime = beatTime + s * sixteenth;
        const isRoll = (b === 3 || b === 7 || b === 11) && s >= 2;
        if (isRoll) {
          this.playHiHat(subTime, false, 0.35);
          this.playHiHat(subTime + sixteenth / 2, false, 0.25);
        } else {
          this.playHiHat(subTime, s === 0 && b % 2 === 1, 0.3);
        }
      }

      const note1 = cowbellNotes[(b * 2) % cowbellNotes.length];
      const note2 = cowbellNotes[(b * 2 + 1) % cowbellNotes.length];
      this.playPhonkCowbell(beatTime, note1, 0.65);
      this.playPhonkCowbell(beatTime + sixteenth * 2, note2, 0.6);
    }

    const totalProceduralDurationMs = (track.dropDelaySeconds + dropLengthBeats * beatDuration) * 1000;
    if (onEndedCallback) {
      const endTimer = window.setTimeout(() => {
        if (this.isPlaying) {
          onEndedCallback();
        }
      }, totalProceduralDurationMs);
      this.activeTimers.push(endTimer);
    }

    return { startTime: performance.now(), durationMs: totalProceduralDurationMs };
  }

  public stop() {
    this.isPlaying = false;
    this.activeTimers.forEach(t => clearTimeout(t));
    this.activeTimers = [];

    if (this.currentAudioSource) {
      try {
        this.currentAudioSource.stop();
        this.currentAudioSource.disconnect();
      } catch {}
      this.currentAudioSource = null;
    }

    if (this.lowpassFilter) {
      try {
        this.lowpassFilter.disconnect();
      } catch {}
      this.lowpassFilter = null;
    }
  }
}

export const phonkAudio = new PhonkAudioEngine();