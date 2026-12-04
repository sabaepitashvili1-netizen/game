import {
  ALL_VOICE_IDS,
  PRIORITY_VOICE_IDS,
  USE_GEMINI_TTS_FOR_DYNAMIC as DEFAULT_USE_GEMINI_TTS_FOR_DYNAMIC,
  VOICE_BASE_URL as DEFAULT_VOICE_BASE_URL,
  VOICE_MANIFEST as DEFAULT_VOICE_MANIFEST,
  type VoiceCharacterId,
  type VoiceLineId,
  type VoiceManifestEntry,
} from './voiceLines';

export interface AudioVolumes {
  master: number;
  music: number;
  sfx: number;
  voice: number;
}

export interface AudioSourceBinding {
  guideHead?: any;
  consultantHead?: any;
  globe?: any;
  playerRoot?: any;
  journalPos?: { x: number; y: number; z: number };
}

export interface VoicePlaybackCallbacks {
  onStart?: () => void;
  onEnd?: () => void;
}

export interface VoiceDiagnosticEntry {
  id: string;
  character: VoiceCharacterId | 'unknown';
  url: string;
  requestedAt: string;
  httpStatus: string;
  contentType: string;
  decodeResult: string;
  playbackMethod: string;
  contextState: string;
  ok: boolean;
}

export interface VoiceDiagnosticsSnapshot {
  rawVoiceBaseUrl: string;
  containsPlaceholder: boolean;
  missingTrailingSlash: boolean;
  contextState: string;
  muted: boolean;
  masterVolume: number;
  entries: VoiceDiagnosticEntry[];
}

interface ActiveHtmlVoiceState {
  audio: HTMLAudioElement;
  routedViaWebAudio: boolean;
  mediaSource: MediaElementAudioSourceNode | null;
}

interface PooledSpatialEmitter {
  audio: any;
  anchor: any;
  busy: boolean;
  followTarget: any;
  startedAt: number;
}

interface PooledUiEmitter {
  audio: any;
  busy: boolean;
  startedAt: number;
}

export class AudioManager {
  private THREE: any = null;
  private scene: any = null;
  private camera: any = null;
  private listener: any = null;
  private ctx: AudioContext | null = null;

  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private voiceGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private reverbSendGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  private initialized = false;
  private muted = true;
  private userExplicitlyMuted = false;
  private volumes: AudioVolumes = {
    master: 0.8,
    music: 0.45,
    sfx: 0.82,
    voice: 0.95,
  };

  private buffers = new Map<string, AudioBuffer>();

  // Hosted MP3 + Dynamic Gemini TTS voice state
  private rawVoiceBaseUrl = DEFAULT_VOICE_BASE_URL;
  private voiceBaseUrl = DEFAULT_VOICE_BASE_URL;
  private useGeminiTtsForDynamic = DEFAULT_USE_GEMINI_TTS_FOR_DYNAMIC;
  private voiceManifest: Record<string, VoiceManifestEntry> = { ...DEFAULT_VOICE_MANIFEST };
  private voiceBufferCache = new Map<string, AudioBuffer>();
  private voiceFetchPromises = new Map<string, Promise<AudioBuffer | null>>();
  private failedVoiceIds = new Set<string>();
  private fallbackVoiceTargets = new Map<string, { url: string; allowCorsRouting: boolean }>();
  private voiceDiagnostics: VoiceDiagnosticEntry[] = [];
  private voiceDiagnosticById = new Map<string, VoiceDiagnosticEntry>();
  private preloadingStarted = false;
  private unconfiguredLogged = false;

  private spatialPool: PooledSpatialEmitter[] = [];
  private uiPool: PooledUiEmitter[] = [];

  private bindings: AudioSourceBinding = {};
  private environmentalNodes: Array<{
    audio: any;
    zone: 'coastal' | 'palm' | 'neon' | 'journal' | 'music';
    baseVolume: number;
  }> = [];

  private npcVoiceEmitters: Record<VoiceCharacterId, any> = {
    guide: null,
    consultant: null,
  };
  private activeHtmlVoice: Record<VoiceCharacterId, ActiveHtmlVoiceState | null> = {
    guide: null,
    consultant: null,
  };
  private voiceAnalyser: AnalyserNode | null = null;
  private voiceAnalyserData: Uint8Array<ArrayBuffer> | null = null;
  private playingChars: Record<VoiceCharacterId, boolean> = {
    guide: false,
    consultant: false,
  };
  private voiceRequestIds: Record<VoiceCharacterId, number> = {
    guide: 0,
    consultant: 0,
  };
  private playbackTokens: Record<VoiceCharacterId, number> = {
    guide: 0,
    consultant: 0,
  };
  private onEndedCallbacks: Record<VoiceCharacterId, (() => void) | null> = {
    guide: null,
    consultant: null,
  };
  private smoothedLipAmp: Record<VoiceCharacterId, number> = {
    guide: 0,
    consultant: 0,
  };

  private lastBumpTime = 0;
  private lastTypeTickTime = 0;
  private lastNearTarget: string | null = null;
  private lastGlobeSpinTime = 0;
  private currentMusicDuck = 1.0;
  private activeBrowserSpeechToken = 0;
  private isBrowserSpeechSpeaking = false;
  private browserSpeechChar: VoiceCharacterId | 'traveler' | null = null;

  private onSettingsChangedCallbacks = new Set<() => void>();
  private onDiagnosticsChangedCallbacks = new Set<() => void>();

  public isInitialized(): boolean {
    return this.initialized;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getVolumes(): AudioVolumes {
    return { ...this.volumes };
  }

  public getContextState(): string {
    return this.ctx?.state ?? 'not_started';
  }

  public onChange(cb: () => void): () => void {
    this.onSettingsChangedCallbacks.add(cb);
    return () => this.onSettingsChangedCallbacks.delete(cb);
  }

  public onDiagnosticsChange(cb: () => void): () => void {
    this.onDiagnosticsChangedCallbacks.add(cb);
    return () => this.onDiagnosticsChangedCallbacks.delete(cb);
  }

  private emitChange(): void {
    this.onSettingsChangedCallbacks.forEach((cb) => {
      try {
        cb();
      } catch {
        // Ignore callback errors
      }
    });
    this.emitDiagnostics();
  }

  private emitDiagnostics(): void {
    this.onDiagnosticsChangedCallbacks.forEach((cb) => {
      try {
        cb();
      } catch {
        // Ignore callback errors
      }
    });
  }

  public getVoiceDiagnosticsSnapshot(): VoiceDiagnosticsSnapshot {
    const raw = this.rawVoiceBaseUrl || '';
    return {
      rawVoiceBaseUrl: raw,
      containsPlaceholder: raw.includes('PASTE_BASE_URL_HERE'),
      missingTrailingSlash: !raw.endsWith('/'),
      contextState: this.ctx?.state ?? 'not_started',
      muted: this.muted,
      masterVolume: this.volumes.master,
      entries: this.voiceDiagnostics.map((e) => ({ ...e })),
    };
  }

  public configureVoices(opts: {
    baseUrl?: string;
    useGeminiTtsForDynamic?: boolean;
    manifest?: Record<string, VoiceManifestEntry>;
  }): void {
    if (typeof opts.baseUrl === 'string') {
      const candidate = opts.baseUrl.trim();
      if (
        candidate !== 'PASTE_BASE_URL_HERE/' ||
        DEFAULT_VOICE_BASE_URL === 'PASTE_BASE_URL_HERE/'
      ) {
        this.rawVoiceBaseUrl = candidate;
        this.voiceBaseUrl = candidate;
        this.failedVoiceIds.clear();
        this.fallbackVoiceTargets.clear();
        this.unconfiguredLogged = false;
        console.log('[Earth Voyage Voice] Configured VOICE_BASE_URL:', this.rawVoiceBaseUrl);
        if (this.rawVoiceBaseUrl.includes('PASTE_BASE_URL_HERE')) {
          console.error('[Earth Voyage Voice] Warning: VOICE_BASE_URL still contains "PASTE_BASE_URL_HERE":', this.rawVoiceBaseUrl);
        }
        if (!this.rawVoiceBaseUrl.endsWith('/')) {
          console.error('[Earth Voyage Voice] Warning: VOICE_BASE_URL does not end with "/":', this.rawVoiceBaseUrl);
        }
      }
    }
    if (typeof opts.useGeminiTtsForDynamic === 'boolean') {
      this.useGeminiTtsForDynamic = opts.useGeminiTtsForDynamic;
    }
    if (opts.manifest) {
      this.voiceManifest = { ...opts.manifest };
    }
    this.emitDiagnostics();
  }

  public isVoiceBaseUrlConfigured(): boolean {
    const url = (this.rawVoiceBaseUrl || '').trim();
    return Boolean(url && !url.includes('PASTE_BASE_URL_HERE'));
  }

  public bindSceneObjects(
    THREE: any,
    scene: any,
    camera: any,
    bindings: AudioSourceBinding
  ): void {
    this.THREE = THREE;
    this.scene = scene;
    this.camera = camera;
    this.bindings = bindings;
  }

  public async ensureAudioContextRunning(source = 'gesture', waitMs = 250): Promise<boolean> {
    if (!this.initialized && this.THREE && this.scene && this.camera) {
      this.initAudioGraph();
    }
    const ctx = this.ctx;
    if (!ctx) return false;
    if (ctx.state === 'running') return true;

    console.log(`[Earth Voyage Audio] Resuming AudioContext (${source}), current state: ${ctx.state}`);
    try {
      await Promise.race([
        ctx.resume(),
        new Promise<void>((resolve) => setTimeout(resolve, waitMs)),
      ]);
      console.log(`[Earth Voyage Audio] AudioContext state after resume (${source}): ${ctx.state}`);
    } catch (err) {
      console.error(`[Earth Voyage Audio] AudioContext.resume() failed (${source}):`, err);
    }
    this.emitDiagnostics();
    return (ctx.state as string) === 'running';
  }

  /**
   * Unlocks Web Audio on the first user gesture and initializes Three.js AudioListener + 3D spatial scene.
   */
  public unlockAndStart(forceEnable = false): boolean {
    if (!this.THREE || !this.scene || !this.camera) return false;

    if (!this.initialized) {
      this.initAudioGraph();
    }

    if (this.ctx) {
      console.log(`[Earth Voyage Audio] unlockAndStart(forceEnable=${forceEnable}) AudioContext state: ${this.ctx.state}`);
      if (this.ctx.state !== 'running') {
        void this.ctx.resume()
          .then(() => {
            console.log('[Earth Voyage Audio] AudioContext resumed -> state:', this.ctx?.state);
            this.emitDiagnostics();
          })
          .catch((err) => {
            console.error('[Earth Voyage Audio] AudioContext.resume() rejected on unlockAndStart:', err);
          });
      }
    }

    if (forceEnable && !this.userExplicitlyMuted) {
      this.setMuted(false, false);
    }
    this.emitDiagnostics();
    return this.initialized;
  }

  public setMuted(mute: boolean, explicitByUser = true): void {
    if (explicitByUser) {
      this.userExplicitlyMuted = mute;
    }
    if (!mute && !this.initialized) {
      this.initAudioGraph();
    }
    if (!mute && this.ctx && this.ctx.state !== 'running') {
      void this.ctx.resume()
        .then(() => this.emitDiagnostics())
        .catch((err) => console.error('[Earth Voyage Audio] Failed to resume AudioContext on unmute:', err));
    }
    this.muted = mute;
    if (mute) {
      this.stopVoice();
      this.stopBrowserSpeech();
    }
    this.applyGainValues();
    this.emitChange();
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted, true);
    return !this.muted;
  }

  public setVolume(channel: keyof AudioVolumes, value: number): void {
    const clamped = Math.max(0, Math.min(1, Number(value) || 0));
    this.volumes[channel] = clamped;
    if (clamped > 0 && this.muted && channel === 'master') {
      this.setMuted(false, true);
    } else {
      if (!this.initialized && !this.muted) {
        this.initAudioGraph();
      }
      this.applyGainValues();
      this.emitChange();
    }
  }

  private applyGainValues(): void {
    if (this.ctx && this.masterGain && this.musicGain && this.sfxGain && this.voiceGain) {
      const now = this.ctx.currentTime;
      const masterTarget = this.muted ? 0 : this.volumes.master;
      this.masterGain.gain.setTargetAtTime(masterTarget, now, 0.025);
      this.musicGain.gain.setTargetAtTime(this.volumes.music * this.currentMusicDuck, now, 0.06);
      this.sfxGain.gain.setTargetAtTime(this.volumes.sfx, now, 0.025);
      this.voiceGain.gain.setTargetAtTime(this.volumes.voice, now, 0.025);
    }

    // Sync active HTMLAudioElement fallbacks (direct volume when CORS prevents MediaElementSource routing)
    (['guide', 'consultant'] as VoiceCharacterId[]).forEach((charId) => {
      const active = this.activeHtmlVoice[charId];
      if (!active) return;
      if (active.routedViaWebAudio) {
        active.audio.volume = 1.0;
      } else {
        active.audio.volume = this.muted
          ? 0
          : Math.max(0, Math.min(1, this.volumes.master * this.volumes.voice));
      }
    });
  }

  private initAudioGraph(): void {
    if (this.initialized || !this.THREE || !this.scene || !this.camera) return;
    const THREE = this.THREE;

    if (!this.camera.parent && this.scene) {
      this.scene.add(this.camera);
    }
    const listener = new THREE.AudioListener();
    this.camera.add(listener);
    this.listener = listener;
    const ctx: AudioContext = listener.context;
    this.ctx = ctx;
    console.log('[Earth Voyage Audio] Created shared AudioContext, initial state:', ctx.state);
    ctx.onstatechange = () => {
      console.log('[Earth Voyage Audio] AudioContext state changed ->', ctx.state);
      this.emitDiagnostics();
    };

    // Master Limiter/Compressor -> Three.js AudioListener input
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-14, ctx.currentTime);
    compressor.knee.setValueAtTime(18, ctx.currentTime);
    compressor.ratio.setValueAtTime(3.2, ctx.currentTime);
    compressor.attack.setValueAtTime(0.008, ctx.currentTime);
    compressor.release.setValueAtTime(0.18, ctx.currentTime);
    compressor.connect(listener.getInput());
    this.compressor = compressor;

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(this.muted ? 0 : this.volumes.master, ctx.currentTime);
    masterGain.connect(compressor);
    this.masterGain = masterGain;

    const musicGain = ctx.createGain();
    musicGain.gain.setValueAtTime(this.volumes.music, ctx.currentTime);
    musicGain.connect(masterGain);
    this.musicGain = musicGain;

    const sfxGain = ctx.createGain();
    sfxGain.gain.setValueAtTime(this.volumes.sfx, ctx.currentTime);
    sfxGain.connect(masterGain);
    this.sfxGain = sfxGain;

    const ambientGain = ctx.createGain();
    ambientGain.gain.setValueAtTime(1.0, ctx.currentTime);
    ambientGain.connect(sfxGain);
    this.ambientGain = ambientGain;

    const voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(this.volumes.voice, ctx.currentTime);
    voiceGain.connect(masterGain);
    this.voiceGain = voiceGain;

    // Warm interior room early-reflection reverb send
    try {
      const convolver = ctx.createConvolver();
      convolver.buffer = this.buildRoomImpulseBuffer(ctx, 0.85, 2.8);
      const reverbReturn = ctx.createGain();
      reverbReturn.gain.setValueAtTime(0.16, ctx.currentTime);
      convolver.connect(reverbReturn);
      reverbReturn.connect(sfxGain);

      const send = ctx.createGain();
      send.gain.setValueAtTime(0.45, ctx.currentTime);
      send.connect(convolver);
      this.reverbSendGain = send;
    } catch {
      this.reverbSendGain = null;
    }

    // Voice amplitude analyser for real-time lip-sync
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.68;
    this.voiceAnalyser = analyser;
    this.voiceAnalyserData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

    // Pre-synthesize all acoustic, environmental, and UI buffers once
    this.buildProceduralBufferLibrary(ctx);

    // Build reusable pools
    this.initPools(THREE, listener);

    // Setup 3D spatial environmental sources & NPC voice emitters
    this.initSpatialEnvironment(THREE, listener);
    this.initNpcVoiceEmitters(THREE, listener);

    this.initialized = true;
    this.applyGainValues();
  }

  private routeAudioToBus(sound: any, bus: GainNode | null, withReverb = false): void {
    if (!sound || !sound.gain || !bus) return;
    try {
      sound.gain.disconnect();
      sound.gain.connect(bus);
      if (withReverb && this.reverbSendGain) {
        sound.gain.connect(this.reverbSendGain);
      }
    } catch {
      // Safe guard
    }
  }

  private configurePositional(
    posAudio: any,
    refDist: number,
    rolloff: number,
    maxDist: number
  ): void {
    posAudio.setDistanceModel('inverse');
    posAudio.setRefDistance(refDist);
    posAudio.setRolloffFactor(rolloff);
    posAudio.setMaxDistance(maxDist);
    try {
      if (posAudio.panner) {
        posAudio.panner.panningModel = 'HRTF';
      }
    } catch {
      // Fallback to equalpower if HRTF unavailable
    }
  }

  private initPools(THREE: any, listener: any): void {
    for (let i = 0; i < 8; i++) {
      const anchor = new THREE.Object3D();
      this.scene.add(anchor);
      const audio = new THREE.PositionalAudio(listener);
      this.configurePositional(audio, 1.4, 1.55, 13);
      anchor.add(audio);
      this.routeAudioToBus(audio, this.sfxGain, true);
      const slot: PooledSpatialEmitter = {
        audio,
        anchor,
        busy: false,
        followTarget: null,
        startedAt: 0,
      };
      audio.onEnded = () => {
        slot.busy = false;
        slot.followTarget = null;
      };
      this.spatialPool.push(slot);
    }

    for (let i = 0; i < 6; i++) {
      const audio = new THREE.Audio(listener);
      this.routeAudioToBus(audio, this.sfxGain, false);
      const slot: PooledUiEmitter = { audio, busy: false, startedAt: 0 };
      audio.onEnded = () => {
        slot.busy = false;
      };
      this.uiPool.push(slot);
    }
  }

  private initSpatialEnvironment(THREE: any, listener: any): void {
    const createPosLoop = (
      x: number,
      y: number,
      z: number,
      bufferKey: string,
      zone: 'coastal' | 'palm' | 'neon' | 'journal',
      baseVolume: number,
      refDist: number,
      rolloff: number,
      maxDist: number,
      withReverb: boolean
    ) => {
      const buf = this.buffers.get(bufferKey);
      if (!buf) return;
      const anchor = new THREE.Object3D();
      anchor.position.set(x, y, z);
      this.scene.add(anchor);

      const audio = new THREE.PositionalAudio(listener);
      this.configurePositional(audio, refDist, rolloff, maxDist);
      audio.setBuffer(buf);
      audio.setLoop(true);
      audio.setVolume(baseVolume);
      anchor.add(audio);
      this.routeAudioToBus(audio, this.ambientGain, withReverb);
      audio.play();
      this.environmentalNodes.push({ audio, zone, baseVolume });
    };

    // 1. Coastal Sunset Ocean Waves & Breeze through Open Storefront Doorway & Left Window
    createPosLoop(0, 1.5, 5.4, 'env_coastal_waves', 'coastal', 0.42, 1.8, 1.65, 12, false);
    createPosLoop(-6.2, 1.8, 0.0, 'env_coastal_waves', 'coastal', 0.34, 1.6, 1.75, 11, false);

    // 2. Swaying Tropical Palm Fronds outside entrance & side patio
    createPosLoop(-5.6, 2.3, 1.4, 'env_palm_rustle', 'palm', 0.22, 1.4, 1.85, 10, false);
    createPosLoop(3.2, 2.3, 6.2, 'env_palm_rustle', 'palm', 0.2, 1.4, 1.85, 10, false);

    // 3. Subtle Warm Neon Sign Hum on storefront "OPEN" & Neon Plane Icon
    createPosLoop(3.2, 2.05, 4.44, 'env_neon_hum', 'neon', 0.08, 0.75, 2.4, 5.0, false);
    createPosLoop(-3.2, 2.1, 4.42, 'env_neon_hum', 'neon', 0.08, 0.75, 2.4, 5.0, false);

    // 4. Open Travel Journal gentle warm shimmer on the coffee table
    const jp = this.bindings.journalPos || { x: -2.35, y: 0.65, z: -0.1 };
    createPosLoop(jp.x, jp.y, jp.z, 'env_journal_shimmer', 'journal', 0.14, 0.7, 2.2, 3.4, true);

    // 5. Interior Golden-Hour Tropical Lounge Music Bed (warm non-fatiguing Rhodes/marimba chords)
    const musicBuf = this.buffers.get('music_tropical_lounge');
    if (musicBuf) {
      const musicAudio = new THREE.Audio(listener);
      musicAudio.setBuffer(musicBuf);
      musicAudio.setLoop(true);
      musicAudio.setVolume(0.55);
      this.routeAudioToBus(musicAudio, this.musicGain, false);
      musicAudio.play();
      this.environmentalNodes.push({ audio: musicAudio, zone: 'music', baseVolume: 0.55 });
    }
  }

  private initNpcVoiceEmitters(THREE: any, listener: any): void {
    const attachHead = (headObj: any, charId: VoiceCharacterId) => {
      if (!headObj) return;
      const emitter = new THREE.PositionalAudio(listener);
      this.configurePositional(emitter, 1.85, 1.25, 12);
      emitter.setVolume(1.0);
      headObj.add(emitter);
      this.routeAudioToBus(emitter, this.voiceGain, true);
      if (this.voiceAnalyser) {
        try {
          emitter.gain.connect(this.voiceAnalyser);
        } catch {
          // Safe guard
        }
      }
      this.npcVoiceEmitters[charId] = emitter;
    };

    attachHead(this.bindings.guideHead, 'guide');
    attachHead(this.bindings.consultantHead, 'consultant');
  }

  // =========================================================================
  // PLAYBACK HELPERS (Spatial Pooled + UI Pooled)
  // =========================================================================

  private acquireSpatialSlot(): PooledSpatialEmitter | null {
    if (this.spatialPool.length === 0) return null;
    let free = this.spatialPool.find((s) => !s.busy);
    if (!free) {
      free = this.spatialPool.reduce((a, b) => (a.startedAt < b.startedAt ? a : b));
      if (free.audio.isPlaying) {
        try {
          free.audio.stop();
        } catch {}
      }
    }
    return free;
  }

  private acquireUiSlot(): PooledUiEmitter | null {
    if (this.uiPool.length === 0) return null;
    let free = this.uiPool.find((s) => !s.busy);
    if (!free) {
      free = this.uiPool.reduce((a, b) => (a.startedAt < b.startedAt ? a : b));
      if (free.audio.isPlaying) {
        try {
          free.audio.stop();
        } catch {}
      }
    }
    return free;
  }

  public playSpatial(
    bufferKey: string,
    posOrObj: any,
    opts: { volume?: number; playbackRate?: number; detune?: number; refDist?: number } = {}
  ): void {
    if (!this.initialized || this.muted) return;
    const buf = this.buffers.get(bufferKey);
    const slot = this.acquireSpatialSlot();
    if (!buf || !slot) return;

    if (posOrObj && posOrObj.isObject3D && typeof posOrObj.getWorldPosition === 'function') {
      slot.followTarget = posOrObj;
      posOrObj.getWorldPosition(slot.anchor.position);
    } else if (posOrObj && typeof posOrObj.x === 'number') {
      slot.followTarget = null;
      slot.anchor.position.set(posOrObj.x, posOrObj.y ?? 1.0, posOrObj.z ?? 0);
    } else {
      slot.followTarget = null;
      slot.anchor.position.set(0, 1.0, 0);
    }

    if (opts.refDist) {
      slot.audio.setRefDistance(opts.refDist);
    } else {
      slot.audio.setRefDistance(1.4);
    }

    slot.busy = true;
    slot.startedAt = performance.now();
    slot.audio.setBuffer(buf);
    slot.audio.setVolume(opts.volume ?? 0.65);
    slot.audio.setPlaybackRate(opts.playbackRate ?? 1.0);
    if (typeof opts.detune === 'number') {
      try {
        slot.audio.setDetune(opts.detune);
      } catch {}
    } else {
      try {
        slot.audio.setDetune(0);
      } catch {}
    }
    slot.audio.play();
  }

  public playUi(
    bufferKey: string,
    opts: { volume?: number; playbackRate?: number } = {}
  ): void {
    if (!this.initialized || this.muted) return;
    const buf = this.buffers.get(bufferKey);
    const slot = this.acquireUiSlot();
    if (!buf || !slot) return;

    slot.busy = true;
    slot.startedAt = performance.now();
    slot.audio.setBuffer(buf);
    slot.audio.setVolume(opts.volume ?? 0.55);
    slot.audio.setPlaybackRate(opts.playbackRate ?? 1.0);
    slot.audio.play();
  }

  // =========================================================================
  // GAMEPLAY EVENT SOUND HOOKS
  // =========================================================================

  public playDoorWelcome(): void {
    this.playSpatial('door_chime', { x: 0, y: 2.3, z: 4.3 }, { volume: 0.72, refDist: 2.2 });
  }

  public playCollisionBump(pos: { x: number; y: number; z: number }): void {
    const now = performance.now();
    if (now - this.lastBumpTime < 420) return;
    this.lastBumpTime = now;
    this.playSpatial(
      'bump_wood',
      { x: pos.x, y: 0.5, z: pos.z },
      { volume: 0.36, playbackRate: 0.92 + Math.random() * 0.16 }
    );
  }

  public playFootstep(pos: { x: number; y: number; z: number }, isLeft: boolean): void {
    this.playFirstPersonFootstep(pos, false, isLeft);
  }

  /**
   * Triggers a single wooden-floor footstep synced strictly to head-bob half-cycles.
   * Uses subtle random pitch/volume and scales up cleanly when sprinting.
   */
  public playFirstPersonFootstep(
    pos: { x: number; y: number; z: number },
    isSprinting: boolean,
    isLeft: boolean
  ): void {
    if (!this.initialized || this.muted) return;
    const onRug =
      pos.x >= -4.25 && pos.x <= -1.55 && pos.z >= -1.65 && pos.z <= 1.45;
    const onWelcomeMat =
      pos.x >= -1.05 && pos.x <= 1.05 && pos.z >= 3.35 && pos.z <= 4.45;
    const isSoft = onRug || onWelcomeMat;
    const variants = isSoft ? 3 : 4;
    const idx = Math.floor(Math.random() * variants);
    const key = isSoft ? `step_rug_${idx}` : `step_wood_${idx}`;
    const randPitch = (Math.random() - 0.5) * 0.09;
    const randVol = 0.88 + Math.random() * 0.24;
    const rate = (isLeft ? 0.96 : 1.04) + (isSprinting ? 0.05 : 0) + randPitch;
    const baseVol = isSoft ? 0.34 : 0.44;
    const sprintScale = isSprinting ? 1.42 : 1.0;
    this.playSpatial(
      key,
      { x: pos.x + (isLeft ? -0.14 : 0.14), y: 0.08, z: pos.z },
      { volume: Math.min(0.88, baseVol * sprintScale * randVol), playbackRate: rate, refDist: 1.5 }
    );
  }

  public playCoffeeBrew(pos?: { x: number; y: number; z: number }): void {
    this.playSpatial('coffee_brew', pos || { x: 4.35, y: 1.15, z: -0.35 }, { volume: 0.64, refDist: 1.8 });
  }

  public playGateUnlock(pos?: { x: number; y: number; z: number }): void {
    this.playSpatial('gate_unlock', pos || { x: -2.65, y: 1.5, z: -3.85 }, { volume: 0.72, refDist: 2.2 });
  }

  public playTvSwitch(pos?: { x: number; y: number; z: number }): void {
    this.playSpatial('tv_switch', pos || { x: -3.75, y: 2.38, z: -4.4 }, { volume: 0.54, refDist: 2.0 });
  }

  public playFinaleChime(): void {
    this.playUi('finale_chime', { volume: 0.68 });
  }

  public playGlobeSpin(): void {
    const now = performance.now();
    if (now - this.lastGlobeSpinTime < 350) return;
    this.lastGlobeSpinTime = now;
    this.playSpatial(
      'globe_spin',
      this.bindings.globe || { x: -0.98, y: 1.335, z: -2.02 },
      { volume: 0.72, refDist: 1.6 }
    );
  }

  public playDialogueOpen(npc: any): void {
    const head = npc?.id === 'guide' ? this.bindings.guideHead : this.bindings.consultantHead;
    this.playSpatial('dialogue_open', head || { x: 0, y: 1.4, z: 0 }, { volume: 0.58 });
  }

  public playDialogueClose(keepVoice = false): void {
    if (!keepVoice) {
      this.stopVoice();
    }
    this.playUi('dialogue_close', { volume: 0.45 });
  }

  public playTypeTick(characterId: VoiceCharacterId): void {
    if (
      !this.initialized ||
      this.muted ||
      this.playingChars.guide ||
      this.playingChars.consultant
    ) {
      return;
    }
    const now = performance.now();
    if (now - this.lastTypeTickTime < 72) return;
    this.lastTypeTickTime = now;
    const head = characterId === 'guide' ? this.bindings.guideHead : this.bindings.consultantHead;
    const key = characterId === 'guide' ? 'type_tick_luka' : 'type_tick_nino';
    this.playSpatial(key, head || { x: 0, y: 1.4, z: 0 }, {
      volume: 0.16,
      playbackRate: 0.94 + Math.random() * 0.14,
      refDist: 2.0,
    });
  }

  public playUiClick(variant: 'default' | 'chip' | 'send' | 'reply' | 'error' | 'success' = 'default'): void {
    const map: Record<string, [string, number]> = {
      default: ['ui_click', 0.44],
      chip: ['ui_chip', 0.42],
      send: ['chat_send', 0.46],
      reply: ['chat_reply', 0.5],
      error: ['chat_error', 0.52],
      success: ['doc_valid', 0.58],
    };
    const [key, vol] = map[variant] || map.default;
    this.playUi(key, { volume: vol });
  }

  public playJournalEvent(
    event: 'open' | 'close' | 'flip' | 'photoAdd' | 'photoDelete' | 'sticker' | 'export' | 'postcard'
  ): void {
    const jp = this.bindings.journalPos || { x: -2.35, y: 0.5, z: -0.1 };
    const map: Record<string, [string, number, boolean]> = {
      open: ['journal_open', 0.65, true],
      close: ['journal_close', 0.55, true],
      flip: ['page_flip', 0.58, false],
      photoAdd: ['photo_shutter', 0.62, false],
      photoDelete: ['photo_delete', 0.48, false],
      sticker: ['sticker_pop', 0.55, false],
      export: ['export_success', 0.65, false],
      postcard: ['page_flip', 0.52, false],
    };
    const [key, vol, spatial] = map[event];
    if (spatial) {
      this.playSpatial(key, jp, { volume: vol, refDist: 1.5 });
    } else {
      this.playUi(key, { volume: vol });
    }
  }

  public playBookingEvent(
    event:
      | 'bagLand'
      | 'zipper'
      | 'popId'
      | 'popPassport'
      | 'popPhone'
      | 'docOpen'
      | 'docClose'
      | 'docInvalid'
      | 'docSaved'
      | 'stampImpact'
      | 'confirmed',
    targetObjOrPos?: any
  ): void {
    switch (event) {
      case 'bagLand':
        this.playSpatial('bag_thud', targetObjOrPos || { x: -0.44, y: 0.88, z: -1.84 }, { volume: 0.72 });
        break;
      case 'zipper':
        this.playSpatial('zipper_slide', targetObjOrPos || { x: -0.44, y: 1.05, z: -1.84 }, { volume: 0.56 });
        break;
      case 'popId':
        this.playSpatial('item_pop_card', targetObjOrPos || { x: -0.08, y: 0.89, z: -1.73 }, { volume: 0.62 });
        break;
      case 'popPassport':
        this.playSpatial('item_pop_book', targetObjOrPos || { x: 0.24, y: 0.89, z: -1.74 }, { volume: 0.64 });
        break;
      case 'popPhone':
        this.playSpatial('item_pop_phone', targetObjOrPos || { x: 0.55, y: 0.89, z: -1.73 }, { volume: 0.62 });
        break;
      case 'docOpen':
        this.playUi('journal_open', { volume: 0.46 });
        break;
      case 'docClose':
        this.playUi('journal_close', { volume: 0.4 });
        break;
      case 'docInvalid':
        this.playUi('doc_invalid', { volume: 0.48 });
        break;
      case 'docSaved':
        this.playUi('doc_valid', { volume: 0.62 });
        break;
      case 'stampImpact':
        this.playSpatial('stamp_thump', targetObjOrPos || { x: 0.27, y: 0.92, z: -1.695 }, { volume: 0.82 });
        break;
      case 'confirmed':
        this.playUi('booking_fanfare', { volume: 0.68 });
        break;
    }
  }

  // =========================================================================
  // HOSTED MP3 VOICE SYSTEM + OPTIONAL GEMINI TTS FOR DYNAMIC REPLIES
  // =========================================================================

  private getVoiceFileUrl(id: string): string {
    return `${this.rawVoiceBaseUrl}${encodeURIComponent(id)}.mp3`;
  }

  private upsertVoiceDiagnostic(entry: VoiceDiagnosticEntry): VoiceDiagnosticEntry {
    const existing = this.voiceDiagnosticById.get(entry.id);
    if (existing) {
      Object.assign(existing, entry);
      this.emitDiagnostics();
      return existing;
    }
    this.voiceDiagnosticById.set(entry.id, entry);
    this.voiceDiagnostics.push(entry);
    this.emitDiagnostics();
    return entry;
  }

  private decodeAudioBufferCompat(
    ctx: AudioContext,
    arrayBuffer: ArrayBuffer
  ): Promise<AudioBuffer> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const onSuccess = (buffer: AudioBuffer) => {
        if (settled) return;
        settled = true;
        resolve(buffer);
      };
      const onError = (err: unknown) => {
        if (settled) return;
        settled = true;
        reject(
          err instanceof Error
            ? err
            : new Error(typeof err === 'string' && err ? err : 'decodeAudioData failed')
        );
      };
      try {
        const copy = arrayBuffer.slice(0);
        const maybePromise = ctx.decodeAudioData(copy, onSuccess, onError);
        if (maybePromise && typeof (maybePromise as Promise<AudioBuffer>).then === 'function') {
          (maybePromise as Promise<AudioBuffer>).then(onSuccess, onError);
        }
      } catch (err) {
        onError(err);
      }
    });
  }

  private async fetchAndDecodeVoiceLine(id: string): Promise<AudioBuffer | null> {
    const entry = this.voiceManifest[id];
    const character: VoiceCharacterId | 'unknown' = entry?.character ?? 'unknown';
    const url = this.getVoiceFileUrl(id);
    const nowTime = new Date().toLocaleTimeString();

    if (!this.isVoiceBaseUrlConfigured()) {
      const diag = this.upsertVoiceDiagnostic({
        id,
        character,
        url,
        requestedAt: nowTime,
        httpStatus: 'Not fetched',
        contentType: '—',
        decodeResult: 'Error: VOICE_BASE_URL contains "PASTE_BASE_URL_HERE"',
        playbackMethod: 'none',
        contextState: this.ctx?.state ?? 'not_started',
        ok: false,
      });
      console.error(`[Earth Voyage Voice] Cannot load "${id}" — VOICE_BASE_URL still contains "PASTE_BASE_URL_HERE". Exact URL: ${diag.url}`);
      return null;
    }

    const cached = this.voiceBufferCache.get(id);
    if (cached) {
      this.upsertVoiceDiagnostic({
        id,
        character,
        url,
        requestedAt: nowTime,
        httpStatus: '200 (cached)',
        contentType: this.voiceDiagnosticById.get(id)?.contentType || 'audio/mpeg',
        decodeResult: `success (cached ${cached.duration.toFixed(2)}s)`,
        playbackMethod: '3D PositionalAudio',
        contextState: this.ctx?.state ?? 'not_started',
        ok: true,
      });
      console.log(`[Earth Voyage Voice] Cache hit for "${id}" (${url}), AudioContext: ${this.ctx?.state}`);
      return cached;
    }

    if (this.fallbackVoiceTargets.has(id)) {
      return null;
    }

    const inflight = this.voiceFetchPromises.get(id);
    if (inflight) return inflight;

    const ctx = this.ctx;
    if (!ctx) {
      console.error(`[Earth Voyage Voice] No AudioContext available when requesting "${id}" (${url})`);
      this.upsertVoiceDiagnostic({
        id,
        character,
        url,
        requestedAt: nowTime,
        httpStatus: 'Not fetched',
        contentType: '—',
        decodeResult: 'Error: AudioContext not created yet',
        playbackMethod: 'none',
        contextState: 'not_started',
        ok: false,
      });
      return null;
    }

    const diag = this.upsertVoiceDiagnostic({
      id,
      character,
      url,
      requestedAt: nowTime,
      httpStatus: 'Fetching...',
      contentType: '—',
      decodeResult: 'Pending...',
      playbackMethod: 'Pending...',
      contextState: ctx.state,
      ok: false,
    });

    const promise = (async () => {
      let fetchSucceeded = false;
      try {
        console.log(`[Earth Voyage Voice] Step 1/3 fetch(url) for "${id}": ${url} (AudioContext=${ctx.state})`);
        const res = await fetch(url);
        const statusLabel = `${res.status}${res.statusText ? ' ' + res.statusText : ''}`;
        const ctype = res.headers.get('content-type') || '(none)';
        diag.httpStatus = statusLabel;
        diag.contentType = ctype;
        diag.contextState = ctx.state;
        this.emitDiagnostics();

        console.log(`[Earth Voyage Voice] Step 2/3 HTTP response for "${id}": status=${statusLabel}, content-type="${ctype}", url=${url}`);

        if (!res.ok) {
          const httpErr = new Error(`HTTP ${statusLabel} loading ${url}`);
          diag.decodeResult = `Fetch failed: HTTP ${statusLabel}`;
          diag.playbackMethod = 'none';
          diag.ok = false;
          this.failedVoiceIds.add(id);
          this.emitDiagnostics();
          console.error(`[Earth Voyage Voice] HTTP failure for "${id}" (${url}): ${httpErr.message}`);
          return null;
        }

        fetchSucceeded = true;
        if (ctype.toLowerCase().includes('text/html')) {
          console.error(`[Earth Voyage Voice] Unexpected content-type "${ctype}" (HTML) for "${id}" at exact URL: ${url}`);
        }

        const arr = await res.arrayBuffer();
        console.log(`[Earth Voyage Voice] Step 3/3 decoding ${arr.byteLength} bytes for "${id}" (${url})...`);
        const decoded = await this.decodeAudioBufferCompat(ctx, arr);
        this.voiceBufferCache.set(id, decoded);

        diag.decodeResult = `success (${decoded.duration.toFixed(2)}s, ${decoded.sampleRate}Hz)`;
        diag.playbackMethod = '3D PositionalAudio';
        diag.contextState = ctx.state;
        diag.ok = true;
        this.emitDiagnostics();
        console.log(`[Earth Voyage Voice] Decoded "${id}" successfully (${decoded.duration.toFixed(2)}s): ${url}`);
        return decoded;
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        diag.contextState = ctx.state;
        if (!fetchSucceeded) {
          diag.httpStatus = diag.httpStatus === 'Fetching...' ? 'Fetch error / CORS' : diag.httpStatus;
          diag.decodeResult = `Fetch error: ${errMsg} (will try HTMLAudioElement fallback)`;
        } else {
          diag.decodeResult = `decodeAudioData error: ${errMsg} (will try HTMLAudioElement fallback)`;
        }
        diag.playbackMethod = 'HTMLAudioElement fallback ready';
        diag.ok = false;
        this.failedVoiceIds.add(id);
        this.fallbackVoiceTargets.set(id, { url, allowCorsRouting: fetchSucceeded });
        this.emitDiagnostics();
        console.error(`[Earth Voyage Voice] Failed load/decode for "${id}" at exact URL "${url}":`, err);
        return null;
      } finally {
        this.voiceFetchPromises.delete(id);
      }
    })();

    this.voiceFetchPromises.set(id, promise);
    return promise;
  }

  /**
   * Preloads priority lines (nino_01 and guide_01) immediately after Start,
   * then preloads the remaining manifest lines cleanly in the background.
   */
  public preloadVoicesOnStart(): void {
    if (this.preloadingStarted || !this.ctx) return;
    if (!this.isVoiceBaseUrlConfigured()) {
      if (!this.unconfiguredLogged) {
        this.unconfiguredLogged = true;
        console.error('[Earth Voyage Voice] VOICE_BASE_URL still contains "PASTE_BASE_URL_HERE"; skipping background preload:', this.rawVoiceBaseUrl);
      }
      return;
    }
    this.preloadingStarted = true;
    console.log('[Earth Voyage Voice] Starting voice preload from:', this.rawVoiceBaseUrl);

    void (async () => {
      await Promise.allSettled(
        PRIORITY_VOICE_IDS.map((id) => this.fetchAndDecodeVoiceLine(id))
      );

      const remaining = ALL_VOICE_IDS.filter(
        (id) => !PRIORITY_VOICE_IDS.includes(id)
      );
      for (let i = 0; i < remaining.length; i += 2) {
        const batch = remaining.slice(i, i + 2);
        await Promise.allSettled(batch.map((id) => this.fetchAndDecodeVoiceLine(id)));
      }
    })();
  }

  public isCharacterVoicePlaying(characterId: VoiceCharacterId): boolean {
    const emitter = this.npcVoiceEmitters[characterId];
    const htmlActive = this.activeHtmlVoice[characterId];
    return Boolean(
      (this.isBrowserSpeechSpeaking && this.browserSpeechChar === characterId) ||
        (this.playingChars[characterId] &&
          ((emitter && emitter.isPlaying) || (htmlActive && !htmlActive.audio.paused && !htmlActive.audio.ended)))
    );
  }

  public stopBrowserSpeech(): void {
    this.activeBrowserSpeechToken += 1;
    this.isBrowserSpeechSpeaking = false;
    this.browserSpeechChar = null;
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {}
  }

  public speakWithBrowserSynthesis(
    text: string,
    speaker: VoiceCharacterId | 'traveler' = 'consultant',
    callbacks?: VoicePlaybackCallbacks
  ): boolean {
    if (this.muted) return false;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
    const clean = (text || '').replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '').trim();
    if (!clean) return false;

    const token = ++this.activeBrowserSpeechToken;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(clean);
      utter.lang = 'en-US';
      utter.volume = this.muted
        ? 0
        : Math.max(0.05, Math.min(1, this.volumes.master * this.volumes.voice));
      utter.rate = speaker === 'guide' ? 1.03 : speaker === 'traveler' ? 1.01 : 0.98;
      utter.pitch = speaker === 'consultant' ? 1.12 : speaker === 'guide' ? 0.94 : 1.02 + (Math.random() - 0.5) * 0.14;

      const voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
      const enVoices = voices.filter((v) => /^en/i.test(v.lang));
      if (enVoices.length > 0) {
        if (speaker === 'consultant') {
          const fem = enVoices.find((v) => /female|samantha|victoria|karen|zira|aria|jenny|google us english/i.test(v.name));
          utter.voice = fem || enVoices[0];
        } else if (speaker === 'guide') {
          const male = enVoices.find((v) => /male|daniel|alex|david|mark|guy|google uk english male/i.test(v.name));
          utter.voice = male || enVoices[0];
        } else {
          utter.voice = enVoices[Math.floor(Math.random() * enVoices.length)];
        }
      }

      this.isBrowserSpeechSpeaking = true;
      this.browserSpeechChar = speaker;

      const done = () => {
        if (this.activeBrowserSpeechToken !== token) return;
        this.isBrowserSpeechSpeaking = false;
        this.browserSpeechChar = null;
        callbacks?.onEnd?.();
      };

      utter.onstart = () => {
        if (this.activeBrowserSpeechToken !== token) return;
        callbacks?.onStart?.();
      };
      utter.onend = done;
      utter.onerror = done;

      window.speechSynthesis.speak(utter);
      callbacks?.onStart?.();
      return true;
    } catch {
      this.isBrowserSpeechSpeaking = false;
      this.browserSpeechChar = null;
      return false;
    }
  }

  public stopCharacterVoice(characterId: VoiceCharacterId): void {
    this.voiceRequestIds[characterId] += 1;
    this.playbackTokens[characterId] += 1;
    if (this.browserSpeechChar === characterId) {
      this.stopBrowserSpeech();
    }

    const em = this.npcVoiceEmitters[characterId];
    if (em) {
      em.onEnded = () => {};
      if (em.isPlaying) {
        try {
          em.stop();
        } catch {}
      }
    }

    const htmlState = this.activeHtmlVoice[characterId];
    if (htmlState) {
      this.activeHtmlVoice[characterId] = null;
      try {
        htmlState.audio.onended = null;
        htmlState.audio.onerror = null;
        htmlState.audio.pause();
        htmlState.audio.currentTime = 0;
        if (htmlState.mediaSource) {
          htmlState.mediaSource.disconnect();
        }
      } catch {}
    }

    const oldCb = this.onEndedCallbacks[characterId];
    this.onEndedCallbacks[characterId] = null;
    this.playingChars[characterId] = false;
    this.smoothedLipAmp[characterId] = 0;
    if (oldCb) {
      try {
        oldCb();
      } catch {}
    }
  }

  public stopVoice(): void {
    this.stopCharacterVoice('guide');
    this.stopCharacterVoice('consultant');
    this.stopBrowserSpeech();
  }

  private playDecodedVoiceBuffer3D(
    characterId: VoiceCharacterId,
    buf: AudioBuffer,
    reqId: number,
    callbacks?: VoicePlaybackCallbacks
  ): boolean {
    if (this.muted || !this.initialized || reqId !== this.voiceRequestIds[characterId]) {
      return false;
    }
    const emitter = this.npcVoiceEmitters[characterId];
    if (!emitter) return false;

    try {
      if (emitter.isPlaying) {
        try {
          emitter.stop();
        } catch {}
      }

      const token = ++this.playbackTokens[characterId];
      this.onEndedCallbacks[characterId] = callbacks?.onEnd ?? null;

      emitter.onEnded = () => {
        if (this.playbackTokens[characterId] !== token) return;
        this.playingChars[characterId] = false;
        this.smoothedLipAmp[characterId] = 0;
        const cb = this.onEndedCallbacks[characterId];
        this.onEndedCallbacks[characterId] = null;
        if (cb) {
          try {
            cb();
          } catch {}
        }
      };

      emitter.setBuffer(buf);
      emitter.setVolume(1.0);
      this.playingChars[characterId] = true;
      emitter.play();

      if (callbacks?.onStart) {
        try {
          callbacks.onStart();
        } catch {}
      }
      return true;
    } catch (err) {
      console.error(`[Earth Voyage Voice] Failed to play 3D voice buffer for ${characterId}:`, err);
      this.playingChars[characterId] = false;
      this.onEndedCallbacks[characterId] = null;
      return false;
    }
  }

  private async playHtmlAudioFallback(
    id: string,
    characterId: VoiceCharacterId,
    url: string,
    allowCorsRouting: boolean,
    reqId: number,
    callbacks?: VoicePlaybackCallbacks
  ): Promise<boolean> {
    if (this.muted || reqId !== this.voiceRequestIds[characterId]) {
      return false;
    }

    const diag = this.voiceDiagnosticById.get(id);
    console.log(`[Earth Voyage Voice] Trying HTMLAudioElement fallback for "${id}": ${url} (allowCorsRouting=${allowCorsRouting})`);

    const tryWithElement = async (useWebAudioRouting: boolean): Promise<boolean> => {
      const audioEl = useWebAudioRouting ? new Audio() : new Audio(url);
      let mediaSource: MediaElementAudioSourceNode | null = null;
      let routed = false;

      if (useWebAudioRouting) {
        audioEl.crossOrigin = 'anonymous';
        audioEl.src = url;
        if (this.ctx && this.voiceGain) {
          try {
            mediaSource = this.ctx.createMediaElementSource(audioEl);
            mediaSource.connect(this.voiceGain);
            if (this.voiceAnalyser) {
              mediaSource.connect(this.voiceAnalyser);
            }
            audioEl.volume = 1.0;
            routed = true;
          } catch (routeErr) {
            console.error(`[Earth Voyage Voice] Could not route HTMLAudioElement through masterGain (${url}), using direct volume:`, routeErr);
            routed = false;
            mediaSource = null;
          }
        }
      }

      if (!routed) {
        audioEl.volume = this.muted
          ? 0
          : Math.max(0, Math.min(1, this.volumes.master * this.volumes.voice));
      }

      const token = ++this.playbackTokens[characterId];
      this.activeHtmlVoice[characterId] = { audio: audioEl, routedViaWebAudio: routed, mediaSource };
      this.onEndedCallbacks[characterId] = callbacks?.onEnd ?? null;

      audioEl.onended = () => {
        if (this.playbackTokens[characterId] !== token) return;
        if (this.activeHtmlVoice[characterId]?.audio === audioEl) {
          this.activeHtmlVoice[characterId] = null;
        }
        try {
          mediaSource?.disconnect();
        } catch {}
        this.playingChars[characterId] = false;
        this.smoothedLipAmp[characterId] = 0;
        const cb = this.onEndedCallbacks[characterId];
        this.onEndedCallbacks[characterId] = null;
        if (cb) {
          try {
            cb();
          } catch {}
        }
      };

      audioEl.onerror = () => {
        const mediaErr = audioEl.error ? `code ${audioEl.error.code} (${audioEl.error.message || 'media error'})` : 'unknown media error';
        console.error(`[Earth Voyage Voice] HTMLAudioElement error for "${id}" (${url}): ${mediaErr}`);
        if (diag) {
          diag.decodeResult = `${diag.decodeResult} | HTMLAudio error: ${mediaErr}`;
          diag.playbackMethod = 'failed';
          diag.ok = false;
          this.emitDiagnostics();
        }
        if (this.playbackTokens[characterId] === token) {
          this.activeHtmlVoice[characterId] = null;
          this.playingChars[characterId] = false;
          const cb = this.onEndedCallbacks[characterId];
          this.onEndedCallbacks[characterId] = null;
          if (cb) {
            try {
              cb();
            } catch {}
          }
        }
      };

      try {
        this.playingChars[characterId] = true;
        await audioEl.play();
        if (reqId !== this.voiceRequestIds[characterId] || this.muted) {
          audioEl.pause();
          return false;
        }
        if (diag) {
          diag.playbackMethod = routed
            ? 'HTMLAudioElement -> masterGain'
            : 'HTMLAudioElement (synced to master)';
          diag.contextState = this.ctx?.state ?? 'not_started';
          diag.ok = true;
          this.emitDiagnostics();
        }
        console.log(`[Earth Voyage Voice] HTMLAudioElement fallback playing "${id}" (${diag?.playbackMethod}): ${url}`);
        callbacks?.onStart?.();
        return true;
      } catch (playErr) {
        const playErrMsg = playErr instanceof Error ? playErr.message : String(playErr);
        console.error(`[Earth Voyage Voice] HTMLAudioElement.play() failed for "${id}" (${url}):`, playErr);
        if (this.activeHtmlVoice[characterId]?.audio === audioEl) {
          this.activeHtmlVoice[characterId] = null;
        }
        try {
          mediaSource?.disconnect();
        } catch {}
        this.playingChars[characterId] = false;
        this.onEndedCallbacks[characterId] = null;
        if (diag) {
          diag.decodeResult = `${diag.decodeResult} | HTMLAudio.play() error: ${playErrMsg}`;
          diag.playbackMethod = 'failed';
          diag.ok = false;
          this.emitDiagnostics();
        }
        return false;
      }
    };

    if (allowCorsRouting) {
      const ok = await tryWithElement(true);
      if (ok) return true;
      // Retry without crossOrigin/WebAudio routing in case CORS blocked MediaElementAudioSourceNode
      if (reqId === this.voiceRequestIds[characterId] && !this.muted) {
        return tryWithElement(false);
      }
      return false;
    }

    return tryWithElement(false);
  }

  /**
   * Plays a fixed pre-recorded hosted MP3 voice line by ID (never uses Gemini TTS).
   * Returns true if audio actually started playing, or false on mute / load failure.
   */
  public async playVoiceLine(
    id: VoiceLineId | string,
    callbacks?: VoicePlaybackCallbacks
  ): Promise<boolean> {
    const entry = this.voiceManifest[id];
    if (!entry) {
      console.error(`[Earth Voyage Voice] Unknown voice manifest id: ${id}`);
      return false;
    }

    const characterId = entry.character;
    this.stopCharacterVoice(characterId);
    const reqId = this.voiceRequestIds[characterId];
    const url = this.getVoiceFileUrl(id);

    await this.ensureAudioContextRunning(`playVoiceLine(${id})`, 250);
    console.log(`[Earth Voyage Voice] playVoiceLine("${id}") requested -> url=${url}, ctx=${this.ctx?.state ?? 'not_started'}, muted=${this.muted}, master=${this.volumes.master}`);

    if (!this.isVoiceBaseUrlConfigured()) {
      this.upsertVoiceDiagnostic({
        id,
        character: characterId,
        url,
        requestedAt: new Date().toLocaleTimeString(),
        httpStatus: 'Not fetched',
        contentType: '—',
        decodeResult: 'Error: VOICE_BASE_URL still contains "PASTE_BASE_URL_HERE"',
        playbackMethod: 'none',
        contextState: this.ctx?.state ?? 'not_started',
        ok: false,
      });
      console.error(`[Earth Voyage Voice] Cannot play "${id}" because VOICE_BASE_URL is not configured. Exact URL: ${url}`);
      return false;
    }

    if (!this.initialized || !this.ctx) {
      this.upsertVoiceDiagnostic({
        id,
        character: characterId,
        url,
        requestedAt: new Date().toLocaleTimeString(),
        httpStatus: 'Not fetched',
        contentType: '—',
        decodeResult: 'Error: AudioManager not initialized yet',
        playbackMethod: 'none',
        contextState: 'not_started',
        ok: false,
      });
      console.error(`[Earth Voyage Voice] Cannot play "${id}" — AudioManager not initialized. Exact URL: ${url}`);
      return false;
    }

    if (this.muted) {
      this.upsertVoiceDiagnostic({
        id,
        character: characterId,
        url,
        requestedAt: new Date().toLocaleTimeString(),
        httpStatus: 'Skipped (muted)',
        contentType: '—',
        decodeResult: 'Muted by speaker toggle',
        playbackMethod: 'none',
        contextState: this.ctx.state,
        ok: false,
      });
      console.log(`[Earth Voyage Voice] Skipped "${id}" because audio is muted (${url})`);
      return false;
    }

    const buf = await this.fetchAndDecodeVoiceLine(id);
    if (reqId !== this.voiceRequestIds[characterId] || this.muted) {
      return false;
    }

    if (buf) {
      const started = this.playDecodedVoiceBuffer3D(characterId, buf, reqId, callbacks);
      const diag = this.voiceDiagnosticById.get(id);
      if (diag) {
        diag.contextState = this.ctx.state;
        diag.playbackMethod = started ? '3D PositionalAudio -> masterGain' : 'failed to start 3D emitter';
        this.emitDiagnostics();
      }
      return started;
    }

    const fallbackTarget = this.fallbackVoiceTargets.get(id);
    if (fallbackTarget) {
      return this.playHtmlAudioFallback(
        id,
        characterId,
        fallbackTarget.url,
        fallbackTarget.allowCorsRouting,
        reqId,
        callbacks
      );
    }

    return false;
  }

  /**
   * Plays Consultant's dynamic free-form Gemini AI reply via Gemini TTS (when enabled).
   * Never used for fixed manifest lines.
   */
  public async playDynamicGeminiVoice(
    characterId: VoiceCharacterId,
    text: string,
    callbacks?: VoicePlaybackCallbacks
  ): Promise<boolean> {
    this.stopCharacterVoice(characterId);
    const reqId = this.voiceRequestIds[characterId];

    await this.ensureAudioContextRunning('playDynamicGeminiVoice', 250);
    if (!this.useGeminiTtsForDynamic || !this.initialized || this.muted || !this.ctx) {
      return false;
    }

    const cleanText = (text || '')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 700);
    if (!cleanText) return false;

    const cacheKey = `gemini-tts:${characterId}:${cleanText}`;
    let buf = this.voiceBufferCache.get(cacheKey);
    if (!buf) {
      try {
        const res = await fetch('/api/audio/gemini-tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ characterId, text: cleanText }),
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} from /api/audio/gemini-tts`);
        }
        const arr = await res.arrayBuffer();
        if (reqId !== this.voiceRequestIds[characterId] || !this.ctx) return false;
        buf = await this.decodeAudioBufferCompat(this.ctx, arr);
        this.voiceBufferCache.set(cacheKey, buf);
      } catch (err) {
        console.error('[Earth Voyage Voice] Dynamic Gemini TTS failed:', err);
        return false;
      }
    }

    if (!buf || reqId !== this.voiceRequestIds[characterId] || this.muted) {
      return false;
    }
    return this.playDecodedVoiceBuffer3D(characterId, buf, reqId, callbacks);
  }

  public getVoiceLipSyncAmplitude(characterId: VoiceCharacterId): number {
    const htmlActive = this.activeHtmlVoice[characterId];
    if (htmlActive && !htmlActive.routedViaWebAudio && !htmlActive.audio.paused && !htmlActive.audio.ended) {
      const t = performance.now() * 0.015;
      const target = 0.28 + Math.abs(Math.sin(t)) * 0.35;
      this.smoothedLipAmp[characterId] =
        this.smoothedLipAmp[characterId] * 0.52 + target * 0.48;
      return this.smoothedLipAmp[characterId];
    }

    if (
      !this.isCharacterVoicePlaying(characterId) ||
      !this.voiceAnalyser ||
      !this.voiceAnalyserData
    ) {
      this.smoothedLipAmp[characterId] *= 0.65;
      if (this.smoothedLipAmp[characterId] < 0.01) {
        this.smoothedLipAmp[characterId] = 0;
      }
      return this.smoothedLipAmp[characterId];
    }

    this.voiceAnalyser.getByteTimeDomainData(this.voiceAnalyserData);
    let sumSq = 0;
    for (let i = 0; i < this.voiceAnalyserData.length; i++) {
      const norm = (this.voiceAnalyserData[i] - 128) / 128;
      sumSq += norm * norm;
    }
    const rms = Math.sqrt(sumSq / this.voiceAnalyserData.length);
    const target = Math.min(1, rms * 5.2);
    this.smoothedLipAmp[characterId] =
      this.smoothedLipAmp[characterId] * 0.52 + target * 0.48;
    return this.smoothedLipAmp[characterId];
  }

  // =========================================================================
  // PER-FRAME SPATIAL TRACKING, FOOTSTEPS, AREA TRANSITIONS & DUCKING
  // =========================================================================

  public update(
    dt: number,
    playerChar: any,
    mode: string,
    nearTarget: string | null,
    globeSpinning: boolean
  ): void {
    if (!this.initialized) return;

    // 1. Update pooled spatial emitters following moving 3D objects
    for (let i = 0; i < this.spatialPool.length; i++) {
      const slot = this.spatialPool[i];
      if (slot.busy && slot.followTarget && typeof slot.followTarget.getWorldPosition === 'function') {
        slot.followTarget.getWorldPosition(slot.anchor.position);
      }
    }

    // 2. Subtle proximity chime when entering valid interactable range
    if (mode === 'PLAYING' && nearTarget && nearTarget !== this.lastNearTarget) {
      this.playUi('proximity_ping', { volume: 0.28 });
    }
    this.lastNearTarget = nearTarget;

    // 4. Spinning globe sound cue
    if (globeSpinning) {
      this.playGlobeSpin();
    }

    // 5. Natural Area Transitions & Mode Ducking
    if (playerChar && this.ctx) {
      const px = playerChar.root.position.x;
      const pz = playerChar.root.position.z;

      const doorFactor = Math.max(0, Math.min(1, (pz + 1.0) / 5.2));
      const windowFactor = Math.max(0, Math.min(1, (-px - 0.5) / 4.2));
      const coastalBlend = Math.max(doorFactor, windowFactor * 0.85);

      const desiredDuck =
        mode === 'DIALOGUE' || mode === 'BOOKING'
          ? 0.52
          : mode === 'PAUSED'
            ? 0.32
            : mode === 'JOURNAL'
              ? 0.65
              : 1.0;
      this.currentMusicDuck += (desiredDuck - this.currentMusicDuck) * Math.min(1, dt * 5);
      if (this.musicGain) {
        this.musicGain.gain.setTargetAtTime(
          this.volumes.music * this.currentMusicDuck,
          this.ctx.currentTime,
          0.08
        );
      }

      for (let i = 0; i < this.environmentalNodes.length; i++) {
        const node = this.environmentalNodes[i];
        if (node.zone === 'coastal' || node.zone === 'palm') {
          const factor = 0.42 + coastalBlend * 0.72;
          node.audio.setVolume(node.baseVolume * factor);
        } else if (node.zone === 'music') {
          const interiorWarmth = 0.85 + (1 - coastalBlend) * 0.25;
          node.audio.setVolume(node.baseVolume * interiorWarmth);
        }
      }
    }
  }

  // =========================================================================
  // DIAGNOSTICS & RESOURCE CLEANUP
  // =========================================================================

  public getDiagnostics() {
    return {
      initialized: this.initialized,
      contextState: this.ctx?.state ?? 'not_started',
      muted: this.muted,
      volumes: this.getVolumes(),
      voiceBaseUrl: this.voiceBaseUrl,
      useGeminiTtsForDynamic: this.useGeminiTtsForDynamic,
      cachedVoicesCount: this.voiceBufferCache.size,
      failedVoiceIds: Array.from(this.failedVoiceIds),
      spatialPoolBusy: this.spatialPool.filter((s) => s.busy).length,
      spatialPoolTotal: this.spatialPool.length,
      uiPoolBusy: this.uiPool.filter((s) => s.busy).length,
      cachedSfxBuffers: this.buffers.size,
    };
  }

  public dispose(): void {
    this.stopVoice();
    this.stopBrowserSpeech();
    for (const node of this.environmentalNodes) {
      try {
        if (node.audio.isPlaying) node.audio.stop();
        node.audio.disconnect();
      } catch {}
    }
    this.environmentalNodes = [];

    for (const slot of this.spatialPool) {
      try {
        if (slot.audio.isPlaying) slot.audio.stop();
        slot.audio.disconnect();
        this.scene?.remove(slot.anchor);
      } catch {}
    }
    this.spatialPool = [];

    for (const slot of this.uiPool) {
      try {
        if (slot.audio.isPlaying) slot.audio.stop();
        slot.audio.disconnect();
      } catch {}
    }
    this.uiPool = [];

    if (this.camera && this.listener) {
      this.camera.remove(this.listener);
    }
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close().catch(() => {});
    }
    this.buffers.clear();
    this.voiceBufferCache.clear();
    this.voiceFetchPromises.clear();
    this.initialized = false;
  }

  // =========================================================================
  // ACOUSTIC & ENVIRONMENTAL BUFFER SYNTHESIS (Warm, Pleasant, Zero Harshness)
  // =========================================================================

  private buildRoomImpulseBuffer(ctx: AudioContext, durationSec: number, decay: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * durationSec);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, decay);
        const white = Math.random() * 2 - 1;
        lp = lp * 0.72 + white * 0.28;
        data[i] = lp * env;
      }
    }
    return buf;
  }

  private makeBuffer(
    ctx: AudioContext,
    durationSec: number,
    generator: (t: number, i: number, sr: number) => number
  ): AudioBuffer {
    const sr = ctx.sampleRate;
    const len = Math.max(1, Math.floor(sr * durationSec));
    const buf = ctx.createBuffer(1, len, sr);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = Math.max(-0.98, Math.min(0.98, generator(i / sr, i, sr)));
    }
    return buf;
  }

  private makeStereoBuffer(
    ctx: AudioContext,
    durationSec: number,
    generator: (t: number, i: number, sr: number) => [number, number]
  ): AudioBuffer {
    const sr = ctx.sampleRate;
    const len = Math.max(1, Math.floor(sr * durationSec));
    const buf = ctx.createBuffer(2, len, sr);
    const l = buf.getChannelData(0);
    const r = buf.getChannelData(1);
    for (let i = 0; i < len; i++) {
      const [vl, vr] = generator(i / sr, i, sr);
      l[i] = Math.max(-0.98, Math.min(0.98, vl));
      r[i] = Math.max(-0.98, Math.min(0.98, vr));
    }
    return buf;
  }

  private makeSeamlessLoopNoise(
    ctx: AudioContext,
    durationSec: number,
    buildSample: (t: number, white: number, state: { lp1: number; lp2: number }) => number
  ): AudioBuffer {
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * durationSec);
    const fadeLen = Math.floor(sr * 0.6);
    const raw = new Float32Array(len + fadeLen);
    const state = { lp1: 0, lp2: 0 };
    for (let i = 0; i < raw.length; i++) {
      const white = Math.random() * 2 - 1;
      raw[i] = buildSample(i / sr, white, state);
    }
    const buf = ctx.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      if (i < fadeLen) {
        const w = i / fadeLen;
        out[i] = raw[i] * w + raw[len + i] * (1 - w);
      } else {
        out[i] = raw[i];
      }
    }
    return buf;
  }

  private buildProceduralBufferLibrary(ctx: AudioContext): void {
    for (let v = 0; v < 4; v++) {
      const baseF = 115 + v * 9;
      let lp = 0;
      this.buffers.set(
        `step_wood_${v}`,
        this.makeBuffer(ctx, 0.14, (t) => {
          const thud = Math.sin(2 * Math.PI * (baseF + 70 * Math.exp(-t * 48)) * t) * Math.exp(-t * 36);
          const n = Math.random() * 2 - 1;
          lp = lp * 0.62 + n * 0.38;
          const tap = lp * Math.exp(-t * 72) * 0.32;
          return (thud * 0.48 + tap) * 0.85;
        })
      );
    }

    for (let v = 0; v < 3; v++) {
      let lp = 0;
      this.buffers.set(
        `step_rug_${v}`,
        this.makeBuffer(ctx, 0.13, (t) => {
          const n = Math.random() * 2 - 1;
          lp = lp * 0.85 + n * 0.15;
          const thump = Math.sin(2 * Math.PI * (82 + v * 5) * t) * Math.exp(-t * 32) * 0.24;
          return (lp * Math.exp(-t * 40) * 0.55 + thump) * 0.9;
        })
      );
    }

    this.buffers.set(
      'bump_wood',
      this.makeBuffer(ctx, 0.22, (t) => {
        const f = 92 + 55 * Math.exp(-t * 30);
        return Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 18) * 0.65;
      })
    );

    this.buffers.set(
      'door_chime',
      this.makeBuffer(ctx, 1.3, (t) => {
        const a = Math.sin(2 * Math.PI * 880 * t) * Math.exp(-t * 3.4) * 0.3;
        const b = t > 0.12 ? Math.sin(2 * Math.PI * 1318.5 * (t - 0.12)) * Math.exp(-(t - 0.12) * 2.9) * 0.28 : 0;
        const c = t > 0.24 ? Math.sin(2 * Math.PI * 1760 * (t - 0.24)) * Math.exp(-(t - 0.24) * 2.6) * 0.18 : 0;
        return a + b + c;
      })
    );

    let gLp = 0;
    this.buffers.set(
      'globe_spin',
      this.makeBuffer(ctx, 0.95, (t) => {
        const env = Math.sin(Math.PI * Math.min(1, t / 0.95));
        const n = Math.random() * 2 - 1;
        gLp = gLp * 0.8 + n * 0.2;
        const whir = gLp * (0.35 + 0.25 * Math.sin(2 * Math.PI * 6 * t)) * 0.28;
        const bell = Math.sin(2 * Math.PI * 1046.5 * t) * Math.exp(-t * 4.2) * 0.22;
        return (whir + bell) * env;
      })
    );

    this.buffers.set(
      'proximity_ping',
      this.makeBuffer(ctx, 0.35, (t) => {
        return (
          (Math.sin(2 * Math.PI * 784 * t) * 0.28 + Math.sin(2 * Math.PI * 1174.66 * t) * 0.14) *
          Math.exp(-t * 11)
        );
      })
    );

    this.buffers.set(
      'dialogue_open',
      this.makeBuffer(ctx, 0.42, (t) => {
        const n1 = Math.sin(2 * Math.PI * 523.25 * t) * Math.exp(-t * 9) * 0.28;
        const n2 = t > 0.06 ? Math.sin(2 * Math.PI * 783.99 * (t - 0.06)) * Math.exp(-(t - 0.06) * 8) * 0.26 : 0;
        return n1 + n2;
      })
    );

    this.buffers.set(
      'dialogue_close',
      this.makeBuffer(ctx, 0.28, (t) => {
        const n1 = Math.sin(2 * Math.PI * 659.25 * t) * Math.exp(-t * 12) * 0.22;
        const n2 = t > 0.05 ? Math.sin(2 * Math.PI * 440 * (t - 0.05)) * Math.exp(-(t - 0.05) * 12) * 0.22 : 0;
        return n1 + n2;
      })
    );

    this.buffers.set(
      'type_tick_luka',
      this.makeBuffer(ctx, 0.055, (t) => Math.sin(2 * Math.PI * 360 * t) * Math.exp(-t * 75) * 0.32)
    );
    this.buffers.set(
      'type_tick_nino',
      this.makeBuffer(ctx, 0.055, (t) => Math.sin(2 * Math.PI * 490 * t) * Math.exp(-t * 75) * 0.28)
    );

    this.buffers.set(
      'ui_click',
      this.makeBuffer(ctx, 0.07, (t) => Math.sin(2 * Math.PI * 680 * t) * Math.exp(-t * 58) * 0.35)
    );
    this.buffers.set(
      'ui_chip',
      this.makeBuffer(ctx, 0.09, (t) => Math.sin(2 * Math.PI * 820 * t) * Math.exp(-t * 46) * 0.32)
    );
    this.buffers.set(
      'chat_send',
      this.makeBuffer(ctx, 0.16, (t) => {
        const f = 440 + t * 1400;
        return Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 20) * 0.26;
      })
    );
    this.buffers.set(
      'chat_reply',
      this.makeBuffer(ctx, 0.38, (t) => {
        const a = Math.sin(2 * Math.PI * 587.33 * t) * Math.exp(-t * 9) * 0.24;
        const b = t > 0.07 ? Math.sin(2 * Math.PI * 880 * (t - 0.07)) * Math.exp(-(t - 0.07) * 8) * 0.24 : 0;
        return a + b;
      })
    );
    this.buffers.set(
      'chat_error',
      this.makeBuffer(ctx, 0.34, (t) => {
        const a = Math.sin(2 * Math.PI * 293.66 * t) * Math.exp(-t * 10) * 0.26;
        const b = t > 0.11 ? Math.sin(2 * Math.PI * 246.94 * (t - 0.11)) * Math.exp(-(t - 0.11) * 9) * 0.28 : 0;
        return a + b;
      })
    );

    let paperLp = 0;
    this.buffers.set(
      'journal_open',
      this.makeBuffer(ctx, 0.36, (t) => {
        const n = Math.random() * 2 - 1;
        paperLp = paperLp * 0.65 + n * 0.35;
        const swish = paperLp * Math.sin(Math.PI * Math.min(1, t / 0.34)) * 0.34;
        const thump = Math.sin(2 * Math.PI * 140 * t) * Math.exp(-t * 24) * 0.25;
        return swish + thump;
      })
    );
    this.buffers.set(
      'journal_close',
      this.makeBuffer(ctx, 0.26, (t) => {
        const thud = Math.sin(2 * Math.PI * 118 * t) * Math.exp(-t * 22) * 0.42;
        return thud;
      })
    );
    let flipLp = 0;
    this.buffers.set(
      'page_flip',
      this.makeBuffer(ctx, 0.24, (t) => {
        const n = Math.random() * 2 - 1;
        const prev = flipLp;
        flipLp = flipLp * 0.45 + n * 0.55;
        const band = flipLp - prev * 0.35;
        const env = Math.sin(Math.PI * Math.min(1, t / 0.24)) * Math.exp(-t * 4);
        return band * env * 0.55;
      })
    );
    this.buffers.set(
      'photo_shutter',
      this.makeBuffer(ctx, 0.24, (t) => {
        const click1 = Math.sin(2 * Math.PI * 1650 * t) * Math.exp(-t * 95) * 0.4;
        const click2 = t > 0.065 ? Math.sin(2 * Math.PI * 1150 * (t - 0.065)) * Math.exp(-(t - 0.065) * 85) * 0.38 : 0;
        const slap = t > 0.11 ? (Math.random() * 2 - 1) * Math.exp(-(t - 0.11) * 55) * 0.18 : 0;
        return click1 + click2 + slap;
      })
    );
    this.buffers.set(
      'photo_delete',
      this.makeBuffer(ctx, 0.16, (t) => {
        const f = 520 - t * 1800;
        return Math.sin(2 * Math.PI * Math.max(140, f) * t) * Math.exp(-t * 24) * 0.32;
      })
    );
    this.buffers.set(
      'sticker_pop',
      this.makeBuffer(ctx, 0.11, (t) => {
        const f = 460 + 520 * (1 - Math.exp(-t * 35));
        return Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 32) * 0.42;
      })
    );
    this.buffers.set(
      'export_success',
      this.makeBuffer(ctx, 0.72, (t) => {
        const notes = [523.25, 659.25, 783.99, 987.77];
        let s = 0;
        notes.forEach((f, idx) => {
          const dt = t - idx * 0.075;
          if (dt > 0) s += Math.sin(2 * Math.PI * f * dt) * Math.exp(-dt * 4.5) * 0.22;
        });
        return s;
      })
    );

    this.buffers.set(
      'bag_thud',
      this.makeBuffer(ctx, 0.28, (t) => {
        const f = 78 + 42 * Math.exp(-t * 28);
        const body = Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 16) * 0.62;
        const canvas = (Math.random() * 2 - 1) * Math.exp(-t * 35) * 0.18;
        return body + canvas;
      })
    );
    this.buffers.set(
      'zipper_slide',
      this.makeBuffer(ctx, 0.46, (t) => {
        const tooth = Math.sin(2 * Math.PI * 190 * t) > 0 ? 1 : 0.2;
        const metallic = Math.sin(2 * Math.PI * (2400 + t * 900) * t) * tooth;
        const env = Math.sin(Math.PI * Math.min(1, t / 0.46));
        return metallic * env * 0.16;
      })
    );
    this.buffers.set(
      'item_pop_card',
      this.makeBuffer(ctx, 0.16, (t) => {
        const f = 620 + 280 * Math.exp(-t * 30);
        return Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 28) * 0.36;
      })
    );
    this.buffers.set(
      'item_pop_book',
      this.makeBuffer(ctx, 0.2, (t) => {
        const f = 190 + 110 * Math.exp(-t * 26);
        return Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 20) * 0.46;
      })
    );
    this.buffers.set(
      'item_pop_phone',
      this.makeBuffer(ctx, 0.28, (t) => {
        const a = Math.sin(2 * Math.PI * 987.77 * t) * Math.exp(-t * 12) * 0.22;
        const b = t > 0.05 ? Math.sin(2 * Math.PI * 1318.51 * (t - 0.05)) * Math.exp(-(t - 0.05) * 11) * 0.22 : 0;
        return a + b;
      })
    );
    this.buffers.set(
      'doc_valid',
      this.makeBuffer(ctx, 0.45, (t) => {
        const freqs = [523.25, 659.25, 783.99];
        let s = 0;
        freqs.forEach((f, idx) => {
          const dt = t - idx * 0.065;
          if (dt > 0) s += Math.sin(2 * Math.PI * f * dt) * Math.exp(-dt * 7.5) * 0.24;
        });
        return s;
      })
    );
    this.buffers.set(
      'doc_invalid',
      this.makeBuffer(ctx, 0.18, (t) => Math.sin(2 * Math.PI * 210 * t) * Math.exp(-t * 22) * 0.34)
    );
    this.buffers.set(
      'stamp_thump',
      this.makeBuffer(ctx, 0.48, (t) => {
        const impact = Math.sin(2 * Math.PI * (86 + 75 * Math.exp(-t * 45)) * t) * Math.exp(-t * 16) * 0.68;
        const crisp = (Math.random() * 2 - 1) * Math.exp(-t * 55) * 0.24;
        const seal = t > 0.04 ? Math.sin(2 * Math.PI * 659.25 * (t - 0.04)) * Math.exp(-(t - 0.04) * 5.5) * 0.22 : 0;
        return impact + crisp + seal;
      })
    );
    this.buffers.set(
      'booking_fanfare',
      this.makeBuffer(ctx, 1.35, (t) => {
        const chord = [523.25, 659.25, 783.99, 1046.5];
        let s = 0;
        chord.forEach((f, idx) => {
          const dt = t - idx * 0.08;
          if (dt > 0) {
            s += Math.sin(2 * Math.PI * f * dt) * Math.exp(-dt * 2.4) * 0.2;
          }
        });
        return s;
      })
    );

    let coffeeLp = 0;
    this.buffers.set(
      'coffee_brew',
      this.makeBuffer(ctx, 0.9, (t) => {
        const n = Math.random() * 2 - 1;
        coffeeLp = coffeeLp * 0.68 + n * 0.32;
        const steam = coffeeLp * Math.sin(Math.PI * Math.min(1, t / 0.55)) * (t < 0.55 ? 0.26 : 0);
        const ping1 = t > 0.52 ? Math.sin(2 * Math.PI * 783.99 * (t - 0.52)) * Math.exp(-(t - 0.52) * 8) * 0.25 : 0;
        const ping2 = t > 0.62 ? Math.sin(2 * Math.PI * 1046.5 * (t - 0.62)) * Math.exp(-(t - 0.62) * 6.5) * 0.26 : 0;
        return steam + ping1 + ping2;
      })
    );

    let gateLp = 0;
    this.buffers.set(
      'gate_unlock',
      this.makeBuffer(ctx, 1.15, (t) => {
        const beep1 = Math.sin(2 * Math.PI * 880 * t) * Math.exp(-t * 14) * 0.25;
        const beep2 = t > 0.14 ? Math.sin(2 * Math.PI * 1174.66 * (t - 0.14)) * Math.exp(-(t - 0.14) * 11) * 0.26 : 0;
        const n = Math.random() * 2 - 1;
        gateLp = gateLp * 0.86 + n * 0.14;
        const whooshT = t - 0.28;
        const whoosh = whooshT > 0 ? gateLp * Math.sin(Math.PI * Math.min(1, whooshT / 0.8)) * 0.34 : 0;
        return beep1 + beep2 + whoosh;
      })
    );

    this.buffers.set(
      'tv_switch',
      this.makeBuffer(ctx, 0.16, (t) => {
        const a = Math.sin(2 * Math.PI * 740 * t) * Math.exp(-t * 28) * 0.24;
        const b = t > 0.04 ? Math.sin(2 * Math.PI * 1108.73 * (t - 0.04)) * Math.exp(-(t - 0.04) * 24) * 0.2 : 0;
        return a + b;
      })
    );

    this.buffers.set(
      'finale_chime',
      this.makeBuffer(ctx, 1.6, (t) => {
        const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
        let s = 0;
        notes.forEach((f, idx) => {
          const dt = t - idx * 0.09;
          if (dt > 0) {
            s += Math.sin(2 * Math.PI * f * dt) * Math.exp(-dt * 2.1) * 0.18;
          }
        });
        return s;
      })
    );

    this.buffers.set(
      'env_coastal_waves',
      this.makeSeamlessLoopNoise(ctx, 8.0, (t, white, state) => {
        state.lp1 = state.lp1 * 0.94 + white * 0.06;
        state.lp2 = state.lp2 * 0.9 + state.lp1 * 0.1;
        const swell = 0.45 + 0.55 * (0.5 - 0.5 * Math.cos(2 * Math.PI * (t / 4.0)));
        return state.lp2 * 2.8 * swell;
      })
    );

    this.buffers.set(
      'env_palm_rustle',
      this.makeSeamlessLoopNoise(ctx, 6.0, (t, white, state) => {
        const prev = state.lp1;
        state.lp1 = state.lp1 * 0.78 + white * 0.22;
        const band = state.lp1 - prev * 0.5;
        const breeze = 0.35 + 0.65 * Math.pow(Math.sin((Math.PI * t) / 3.0), 2);
        return band * 0.9 * breeze;
      })
    );

    this.buffers.set(
      'env_neon_hum',
      this.makeBuffer(ctx, 2.0, (t) => {
        return (
          Math.sin(2 * Math.PI * 120 * t) * 0.09 +
          Math.sin(2 * Math.PI * 240 * t) * 0.03
        );
      })
    );

    this.buffers.set(
      'env_journal_shimmer',
      this.makeBuffer(ctx, 4.0, (t) => {
        const swell = 0.5 + 0.5 * Math.sin(2 * Math.PI * (t / 4.0) - Math.PI / 2);
        return (
          (Math.sin(2 * Math.PI * 523.25 * t) * 0.08 +
            Math.sin(2 * Math.PI * 659.25 * t) * 0.06 +
            Math.sin(2 * Math.PI * 783.99 * t) * 0.05) *
          swell
        );
      })
    );

    const chords = [
      [174.61, 220.0, 261.63, 329.63],
      [164.81, 196.0, 246.94, 293.66],
      [146.83, 220.0, 261.63, 329.63],
      [130.81, 196.0, 246.94, 329.63],
    ];
    const barDur = 4.0;
    this.buffers.set(
      'music_tropical_lounge',
      this.makeStereoBuffer(ctx, 16.0, (t) => {
        const barIdx = Math.floor(t / barDur) % chords.length;
        const lt = t % barDur;
        const attack = Math.min(1, lt / 0.35);
        const release = Math.min(1, (barDur - lt) / 0.55);
        const env = attack * release * (0.72 + 0.28 * Math.exp(-lt * 0.6));
        const notes = chords[barIdx];

        let left = 0;
        let right = 0;
        for (let n = 0; n < notes.length; n++) {
          const f = notes[n];
          const tone =
            Math.sin(2 * Math.PI * f * t) * 0.14 +
            Math.sin(2 * Math.PI * f * 2 * t) * 0.025 * Math.exp(-lt * 1.1);
          const pan = (n - 1.5) * 0.18;
          left += tone * (1 - pan);
          right += tone * (1 + pan);
        }

        const beatIdx = Math.floor(lt / 1.0);
        const bt = lt - beatIdx * 1.0;
        const melNote = notes[(beatIdx + barIdx) % notes.length] * 2;
        const sparkle =
          Math.sin(2 * Math.PI * melNote * bt) * Math.exp(-bt * 4.2) * 0.055;

        return [left * env + sparkle * 0.85, right * env + sparkle * 1.15];
      })
    );
  }
}
