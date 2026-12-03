import { VOICE_LINES, matchVoiceLine, type VoiceLineSpec } from './voiceLines';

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
    master: 0.85,
    music: 0.45,
    sfx: 0.82,
    voice: 0.95,
  };

  private buffers = new Map<string, AudioBuffer>();
  private voiceBufferCache = new Map<string, AudioBuffer>();
  private availableVoiceFiles = new Set<string>();
  private manifestFetched = false;

  private spatialPool: PooledSpatialEmitter[] = [];
  private uiPool: PooledUiEmitter[] = [];

  private bindings: AudioSourceBinding = {};
  private environmentalNodes: Array<{
    audio: any;
    zone: 'coastal' | 'palm' | 'neon' | 'journal' | 'music';
    baseVolume: number;
  }> = [];

  private npcVoiceEmitters: Record<'guide' | 'consultant', any> = {
    guide: null,
    consultant: null,
  };
  private voiceAnalyser: AnalyserNode | null = null;
  private voiceAnalyserData: Uint8Array<ArrayBuffer> | null = null;
  private activeVoiceCharacter: 'guide' | 'consultant' | null = null;
  private activeVoiceUtterance: SpeechSynthesisUtterance | null = null;
  private activeVoiceSourceActive = false;
  private voiceRequestId = 0;
  private dynamicVoiceUnavailable = false;

  private lastStepPhaseCycle = 0;
  private lastBumpTime = 0;
  private lastTypeTickTime = 0;
  private lastNearTarget: string | null = null;
  private lastGlobeSpinTime = 0;
  private currentMusicDuck = 1.0;

  private onSettingsChangedCallbacks = new Set<() => void>();

  public isInitialized(): boolean {
    return this.initialized;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getVolumes(): AudioVolumes {
    return { ...this.volumes };
  }

  public onChange(cb: () => void): () => void {
    this.onSettingsChangedCallbacks.add(cb);
    return () => this.onSettingsChangedCallbacks.delete(cb);
  }

  private emitChange(): void {
    this.onSettingsChangedCallbacks.forEach((cb) => {
      try {
        cb();
      } catch {
        // Ignore callback errors
      }
    });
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
    void this.fetchVoicesManifest();
  }

  private async fetchVoicesManifest(): Promise<void> {
    if (this.manifestFetched) return;
    this.manifestFetched = true;
    try {
      const res = await fetch('/api/audio/voices-manifest');
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data?.files)) {
        data.files.forEach((f: unknown) => {
          if (typeof f === 'string' && f) this.availableVoiceFiles.add(f);
        });
      }
    } catch {
      // Optional local Qwen3-TTS voice files not scanned
    }
  }

  /**
   * Unlocks Web Audio on the first user gesture and initializes Three.js AudioListener + 3D spatial scene.
   */
  public unlockAndStart(forceEnable = false): boolean {
    if (!this.THREE || !this.scene || !this.camera) return false;

    if (!this.initialized) {
      this.initAudioGraph();
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    if (forceEnable && !this.userExplicitlyMuted) {
      this.setMuted(false, false);
    }
    return this.initialized;
  }

  public setMuted(mute: boolean, explicitByUser = true): void {
    if (explicitByUser) {
      this.userExplicitlyMuted = mute;
    }
    if (!mute && !this.initialized) {
      this.initAudioGraph();
    }
    if (!mute && this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    this.muted = mute;
    if (mute) {
      this.stopVoice();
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
    if (!this.ctx || !this.masterGain || !this.musicGain || !this.sfxGain || !this.voiceGain) {
      return;
    }
    const now = this.ctx.currentTime;
    const masterTarget = this.muted ? 0 : this.volumes.master;
    this.masterGain.gain.setTargetAtTime(masterTarget, now, 0.03);
    this.musicGain.gain.setTargetAtTime(this.volumes.music * this.currentMusicDuck, now, 0.06);
    this.sfxGain.gain.setTargetAtTime(this.volumes.sfx, now, 0.03);
    this.voiceGain.gain.setTargetAtTime(this.volumes.voice, now, 0.03);
  }

  private initAudioGraph(): void {
    if (this.initialized || !this.THREE || !this.scene || !this.camera) return;
    const THREE = this.THREE;

    const listener = new THREE.AudioListener();
    this.camera.add(listener);
    this.listener = listener;
    const ctx: AudioContext = listener.context;
    this.ctx = ctx;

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

    // Voice amplitude analyser for real-time lip-sync when playing Qwen3-TTS audio
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.65;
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
    const attachHead = (headObj: any, charId: 'guide' | 'consultant') => {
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
      emitter.onEnded = () => {
        if (this.activeVoiceCharacter === charId) {
          this.activeVoiceSourceActive = false;
          this.activeVoiceCharacter = null;
        }
      };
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
      // Steal oldest playing slot cleanly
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
    const onRug =
      pos.x >= -4.25 && pos.x <= -1.55 && pos.z >= -1.65 && pos.z <= 1.45;
    const onWelcomeMat =
      pos.x >= -1.05 && pos.x <= 1.05 && pos.z >= 3.35 && pos.z <= 4.45;
    const isSoft = onRug || onWelcomeMat;
    const variants = isSoft ? 3 : 4;
    const idx = Math.floor(Math.random() * variants);
    const key = isSoft ? `step_rug_${idx}` : `step_wood_${idx}`;
    const rate = (isLeft ? 0.96 : 1.04) + (Math.random() - 0.5) * 0.06;
    this.playSpatial(
      key,
      this.bindings.playerRoot || { x: pos.x, y: 0.08, z: pos.z },
      { volume: isSoft ? 0.36 : 0.44, playbackRate: rate, refDist: 1.5 }
    );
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

  public playDialogueClose(): void {
    this.stopVoice();
    this.playUi('dialogue_close', { volume: 0.45 });
  }

  public playTypeTick(characterId: 'guide' | 'consultant'): void {
    if (!this.initialized || this.muted || this.activeVoiceSourceActive) return;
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
  // QWEN3-TTS 3D SPATIAL VOICE PLAYBACK + REAL-TIME LIP-SYNC AMPLITUDE
  // =========================================================================

  public async playVoice(characterId: 'guide' | 'consultant', text: string): Promise<void> {
    this.stopVoice();
    if (!this.initialized || this.muted) return;
    const reqId = ++this.voiceRequestId;

    // 1. Prefer pre-generated Qwen3-TTS audio files from public/audio/voices/
    const spec = matchVoiceLine(characterId, text);
    if (spec) {
      const stem = spec.filename.replace(/\.[^.]+$/, '');
      for (const ext of ['.wav', '.mp3', '.ogg', '.m4a', '.webm']) {
        const candidate = `${stem}${ext}`;
        if (this.availableVoiceFiles.has(candidate)) {
          const ok = await this.playAudioUrl3D(
            characterId,
            `/audio/voices/${encodeURIComponent(candidate)}`,
            reqId
          );
          if (ok || reqId !== this.voiceRequestId) return;
        }
      }
    }

    // 2. Live Qwen3-TTS fallback for dynamic AI replies or uncached lines (when quota/token available)
    if (!this.dynamicVoiceUnavailable) {
      const ok = await this.tryServerQwenTts3D(characterId, text, reqId);
      if (ok || reqId !== this.voiceRequestId) return;
    }

    // 3. Local browser SpeechSynthesis fallback (if Georgian voice installed on OS)
    if (reqId === this.voiceRequestId) {
      this.trySpeechSynthesisFallback(characterId, text);
    }
  }

  private async playAudioUrl3D(
    characterId: 'guide' | 'consultant',
    url: string,
    reqId: number
  ): Promise<boolean> {
    if (!this.ctx || this.muted || reqId !== this.voiceRequestId) return false;
    const emitter = this.npcVoiceEmitters[characterId];
    if (!emitter) return false;

    let buf = this.voiceBufferCache.get(url);
    if (!buf) {
      try {
        const res = await fetch(url);
        if (!res.ok) return false;
        const arr = await res.arrayBuffer();
        if (reqId !== this.voiceRequestId) return false;
        buf = await this.ctx.decodeAudioData(arr);
        this.voiceBufferCache.set(url, buf);
      } catch {
        return false;
      }
    }

    return this.playDecodedVoiceBuffer3D(characterId, buf, reqId);
  }

  private async tryServerQwenTts3D(
    characterId: 'guide' | 'consultant',
    text: string,
    reqId: number
  ): Promise<boolean> {
    if (!this.ctx || this.muted || reqId !== this.voiceRequestId) return false;
    const cleanText = text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '').trim();
    if (!cleanText) return false;

    const cacheKey = `qwen:${characterId}:${cleanText}`;
    let buf = this.voiceBufferCache.get(cacheKey);
    if (!buf) {
      try {
        const res = await fetch('/api/audio/qwen-tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ characterId, text: cleanText }),
        });
        if (!res.ok) return false;
        const ctype = res.headers.get('content-type') || '';
        if (!ctype.includes('audio/')) {
          const info = await res.json().catch(() => null);
          if (info?.reason === 'quota_exceeded' || info?.reason === 'quota_cooldown') {
            this.dynamicVoiceUnavailable = true;
          }
          return false;
        }
        const arr = await res.arrayBuffer();
        if (reqId !== this.voiceRequestId) return false;
        buf = await this.ctx.decodeAudioData(arr);
        this.voiceBufferCache.set(cacheKey, buf);
      } catch {
        return false;
      }
    }

    return this.playDecodedVoiceBuffer3D(characterId, buf, reqId);
  }

  private playDecodedVoiceBuffer3D(
    characterId: 'guide' | 'consultant',
    buf: AudioBuffer,
    reqId: number
  ): boolean {
    if (this.muted || reqId !== this.voiceRequestId) return false;
    const emitter = this.npcVoiceEmitters[characterId];
    if (!emitter) return false;
    try {
      // Prevent any overlapping dialogue voices across all NPCs
      (['guide', 'consultant'] as const).forEach((id) => {
        const other = this.npcVoiceEmitters[id];
        if (other && other.isPlaying) {
          try {
            other.stop();
          } catch {}
        }
      });
      emitter.setBuffer(buf);
      emitter.setVolume(1.0);
      this.activeVoiceCharacter = characterId;
      this.activeVoiceSourceActive = true;
      emitter.play();
      return true;
    } catch {
      this.activeVoiceSourceActive = false;
      this.activeVoiceCharacter = null;
      return false;
    }
  }

  private trySpeechSynthesisFallback(characterId: 'guide' | 'consultant', text: string): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      const voices = window.speechSynthesis.getVoices();
      const kaVoice = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('ka'));
      if (!kaVoice) return;

      const cleanText = text.replace(/[\u{1F300}-\u{1FAFF}]/gu, '').trim();
      if (!cleanText) return;
      const utt = new SpeechSynthesisUtterance(cleanText);
      utt.voice = kaVoice;
      utt.lang = kaVoice.lang;
      utt.pitch = characterId === 'guide' ? 0.96 : 1.1;
      utt.rate = 1.02;
      utt.volume = Math.max(0, Math.min(1, this.volumes.master * this.volumes.voice));
      utt.onstart = () => {
        this.activeVoiceCharacter = characterId;
        this.activeVoiceSourceActive = true;
      };
      utt.onend = () => {
        if (this.activeVoiceCharacter === characterId) {
          this.activeVoiceCharacter = null;
          this.activeVoiceSourceActive = false;
        }
      };
      this.activeVoiceUtterance = utt;
      window.speechSynthesis.speak(utt);
    } catch {
      // Ignore speechSynthesis errors
    }
  }

  public stopVoice(): void {
    this.voiceRequestId += 1;
    (['guide', 'consultant'] as const).forEach((id) => {
      const em = this.npcVoiceEmitters[id];
      if (em && em.isPlaying) {
        try {
          em.stop();
        } catch {}
      }
    });
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    this.activeVoiceUtterance = null;
    this.activeVoiceSourceActive = false;
    this.activeVoiceCharacter = null;
  }

  public getVoiceLipSyncAmplitude(characterId: 'guide' | 'consultant'): number {
    if (
      !this.activeVoiceSourceActive ||
      this.activeVoiceCharacter !== characterId ||
      !this.voiceAnalyser ||
      !this.voiceAnalyserData
    ) {
      return 0;
    }
    const em = this.npcVoiceEmitters[characterId];
    if (!em || !em.isPlaying) return 0;
    this.voiceAnalyser.getByteTimeDomainData(this.voiceAnalyserData);
    let sumSq = 0;
    for (let i = 0; i < this.voiceAnalyserData.length; i++) {
      const norm = (this.voiceAnalyserData[i] - 128) / 128;
      sumSq += norm * norm;
    }
    const rms = Math.sqrt(sumSq / this.voiceAnalyserData.length);
    return Math.min(1, rms * 4.5);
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

    // 2. Surface-aware footsteps synchronized with playerChar.walkPhase
    if (playerChar && mode === 'PLAYING' && (playerChar.walkSpeedNorm || 0) > 0.12) {
      const cycle = Math.floor(playerChar.walkPhase / Math.PI);
      if (cycle !== this.lastStepPhaseCycle) {
        this.lastStepPhaseCycle = cycle;
        this.playFootstep(playerChar.root.position, cycle % 2 === 0);
      }
    } else if (playerChar) {
      this.lastStepPhaseCycle = Math.floor((playerChar.walkPhase || 0) / Math.PI);
    }

    // 3. Subtle proximity chime when entering NPC or Travel Journal range
    if (mode === 'PLAYING' && nearTarget && nearTarget !== this.lastNearTarget) {
      this.playUi('proximity_ping', { volume: 0.34 });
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

      // Closer to open storefront (+Z) or side window (-X) => warmer coastal atmosphere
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
    const missingVoices = VOICE_LINES.filter((v) => {
      const stem = v.filename.replace(/\.[^.]+$/, '');
      return !['.wav', '.mp3', '.ogg', '.m4a', '.webm'].some((ext) =>
        this.availableVoiceFiles.has(`${stem}${ext}`)
      );
    }).map((v) => v.filename);

    return {
      initialized: this.initialized,
      contextState: this.ctx?.state ?? 'not_started',
      muted: this.muted,
      volumes: this.getVolumes(),
      spatialPoolBusy: this.spatialPool.filter((s) => s.busy).length,
      spatialPoolTotal: this.spatialPool.length,
      uiPoolBusy: this.uiPool.filter((s) => s.busy).length,
      cachedSfxBuffers: this.buffers.size,
      loadedQwenVoices: Array.from(this.availableVoiceFiles),
      missingQwenVoicesCount: missingVoices.length,
      missingQwenVoices: missingVoices,
    };
  }

  public dispose(): void {
    this.stopVoice();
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
        lp = lp * 0.72 + white * 0.28; // warm wooden-room HF damping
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
    // 1. Wood Footstep Variations (warm low-mid resonant plank knock + crisp sole tap)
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

    // 2. Soft Rug / Welcome Mat Footstep Variations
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

    // 3. Furniture / Wall Collision Bump
    this.buffers.set(
      'bump_wood',
      this.makeBuffer(ctx, 0.22, (t) => {
        const f = 92 + 55 * Math.exp(-t * 30);
        return Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 18) * 0.65;
      })
    );

    // 4. Entrance Boutique Door Chime (warm brass fifth + octave)
    this.buffers.set(
      'door_chime',
      this.makeBuffer(ctx, 1.3, (t) => {
        const a = Math.sin(2 * Math.PI * 880 * t) * Math.exp(-t * 3.4) * 0.3;
        const b = t > 0.12 ? Math.sin(2 * Math.PI * 1318.5 * (t - 0.12)) * Math.exp(-(t - 0.12) * 2.9) * 0.28 : 0;
        const c = t > 0.24 ? Math.sin(2 * Math.PI * 1760 * (t - 0.24)) * Math.exp(-(t - 0.24) * 2.6) * 0.18 : 0;
        return a + b + c;
      })
    );

    // 5. Spinning Desk Globe (brass bearing whir + soft travel chime)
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

    // 6. Proximity Ping & Dialogue Chimes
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

    // 7. Gentle Character Dialogue Typewriter Cadence Ticks
    this.buffers.set(
      'type_tick_luka',
      this.makeBuffer(ctx, 0.055, (t) => Math.sin(2 * Math.PI * 360 * t) * Math.exp(-t * 75) * 0.32)
    );
    this.buffers.set(
      'type_tick_nino',
      this.makeBuffer(ctx, 0.055, (t) => Math.sin(2 * Math.PI * 490 * t) * Math.exp(-t * 75) * 0.28)
    );

    // 8. UI & Chat Feedback Sounds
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

    // 9. Travel Journal Paper, Camera Shutter, Stickers & Export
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

    // 10. Booking Bag, Zipper, Desk Items & Passport Stamp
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

    // 11. Environmental Seamless Loops
    // Coastal ocean waves + evening breeze
    this.buffers.set(
      'env_coastal_waves',
      this.makeSeamlessLoopNoise(ctx, 8.0, (t, white, state) => {
        // Double low-pass brownian surf + slow wave swell
        state.lp1 = state.lp1 * 0.94 + white * 0.06;
        state.lp2 = state.lp2 * 0.9 + state.lp1 * 0.1;
        const swell = 0.45 + 0.55 * (0.5 - 0.5 * Math.cos(2 * Math.PI * (t / 4.0)));
        return state.lp2 * 2.8 * swell;
      })
    );

    // Tropical palm frond breeze rustle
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

    // Very warm low-level neon buzz (non-harsh soft rounded harmonic)
    this.buffers.set(
      'env_neon_hum',
      this.makeBuffer(ctx, 2.0, (t) => {
        return (
          Math.sin(2 * Math.PI * 120 * t) * 0.09 +
          Math.sin(2 * Math.PI * 240 * t) * 0.03
        );
      })
    );

    // Open Travel Journal delicate shimmer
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

    // Warm Golden-Hour Tropical Lounge Music Loop (16 seconds: 4 lush mellow Rhodes-like chords)
    const chords = [
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [164.81, 196.0, 246.94, 293.66], // Em7
      [146.83, 220.0, 261.63, 329.63], // Dm9
      [130.81, 196.0, 246.94, 329.63], // Cmaj7
    ];
    const barDur = 4.0;
    this.buffers.set(
      'music_tropical_lounge',
      this.makeStereoBuffer(ctx, 16.0, (t) => {
        const barIdx = Math.floor(t / barDur) % chords.length;
        const lt = t % barDur;
        // Smooth fade in/out within each 4s bar so loop wraps seamlessly
        const attack = Math.min(1, lt / 0.35);
        const release = Math.min(1, (barDur - lt) / 0.55);
        const env = attack * release * (0.72 + 0.28 * Math.exp(-lt * 0.6));
        const notes = chords[barIdx];

        let left = 0;
        let right = 0;
        for (let n = 0; n < notes.length; n++) {
          const f = notes[n];
          // Soft fundamental + gentle warm 2nd harmonic
          const tone =
            Math.sin(2 * Math.PI * f * t) * 0.14 +
            Math.sin(2 * Math.PI * f * 2 * t) * 0.025 * Math.exp(-lt * 1.1);
          const pan = (n - 1.5) * 0.18;
          left += tone * (1 - pan);
          right += tone * (1 + pan);
        }

        // Gentle marimba/kalimba melodic sparkle on beats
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
