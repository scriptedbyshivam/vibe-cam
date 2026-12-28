import { FrameRecord, EditPresetId, MultiTakeClips, PostTriggerMoments } from '../types';
import { unthrottledDriver } from './unthrottledDriver';
import { FULL_TRACK_PROFILES, FullTrackEditProfile } from './fullTrackEditProfiles';

export interface EditRenderOptions {
  canvas: HTMLCanvasElement;
  frames?: FrameRecord[];
  actionFrames?: FrameRecord[]; // captured physical action
  multiTakes?: MultiTakeClips;
  sessionStartTime?: number;    // exact trigger timestamp when live session started
  getPostTriggerMoments?: (nowTimestamp: number) => PostTriggerMoments; // dynamically extracts moments recorded AFTER trigger!
  getSessionFrames?: () => FrameRecord[];
  getCurrentEyeCenter?: () => { x: number; y: number } | undefined;
  actionType: 'drink' | 'glasses' | 'manual';
  eyeCenter?: { x: number; y: number }; // fallback normalized 0-1
  isMirrored?: boolean;
  startTime?: number; // exact synchronized audio start timestamp
  durationMs?: number; // exact track duration matching audio completion!
  preset?: EditPresetId;
  onComplete: () => void;
  onDropImpact: () => void;
}

interface ZoomedCoverOptions {
  scale?: number;
  focusX?: number;
  focusY?: number;
  shakeX?: number;
  shakeY?: number;
  dx?: number;
  dy?: number;
  alpha?: number;
  filter?: string;
  composite?: GlobalCompositeOperation;
}

interface FullTrackFrameState {
  prevCutFrame: FrameRecord | null;
  lastCutIdx: number;
  lastFrame: FrameRecord | null;
}

interface FullTrackFrameCtx {
  ctx: CanvasRenderingContext2D;
  options: EditRenderOptions;
  profile: FullTrackEditProfile;
  frames: FrameRecord[];
  latest: FrameRecord | null;
  w: number;
  h: number;
  elapsed: number;
  totalDuration: number;
  sessionStartTime: number;
  isMirrored: boolean;
  eyeFocus: { x: number; y: number };
  pattern: number[];
  state: FullTrackFrameState;
}

const CUT_SLOT_PATTERN = [0, 8, 2, 10, 4, 12, 1, 9, 3, 11, 5, 13, 6, 14, 7, 15];

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function easeOutCubic(t: number): number {
  const inv = 1 - clamp01(t);
  return 1 - inv * inv * inv;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.min(1, Math.max(0, alpha))})`;
}

function findFrameIndexAtTime(frames: FrameRecord[], timestamp: number): number {
  if (frames.length === 0) return -1;
  if (timestamp <= frames[0].timestamp) return 0;
  if (timestamp >= frames[frames.length - 1].timestamp) return frames.length - 1;
  let lo = 0;
  let hi = frames.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].timestamp <= timestamp) lo = mid;
    else hi = mid;
  }
  return lo;
}

function getFramePairAtTime(
  frames: FrameRecord[],
  timestamp: number
): { a: FrameRecord | null; b: FrameRecord | null; t: number } {
  if (frames.length === 0) return { a: null, b: null, t: 0 };
  const idx = findFrameIndexAtTime(frames, timestamp);
  const a = frames[idx];
  if (idx >= frames.length - 1) return { a, b: a, t: 0 };
  const b = frames[idx + 1];
  const span = b.timestamp - a.timestamp;
  const t = span > 0 ? clamp01((timestamp - a.timestamp) / span) : 0;
  return { a, b, t };
}

function pickCutFrame(
  frames: FrameRecord[],
  cutIdx: number,
  cutElapsed: number,
  cutDuration: number,
  pattern: number[],
  variant = 0
): FrameRecord | null {
  if (frames.length === 0) return null;
  const n = frames.length;
  if (n <= 2) return frames[Math.min(n - 1, Math.max(0, cutIdx))] || frames[0];
  const usable = Math.max(1, n - 10);
  const slot = pattern[(cutIdx + variant * 5 + pattern.length * 4) % pattern.length] % 16;
  const slotFraction = slot / 16;
  const drift = Math.min(9, Math.max(1, Math.round(cutDuration / 95)));
  const local = clamp01(cutElapsed / Math.max(1, cutDuration));
  const startPos = Math.floor(slotFraction * usable) + variant * 3;
  const pos = Math.min(n - 1, Math.max(0, startPos + local * drift));
  return frames[Math.floor(pos)] || frames[0];
}

function getCutState(
  cuts: number[],
  elapsed: number,
  sectionEnd: number
): { cutIdx: number; cutStart: number; cutElapsed: number; cutDuration: number } {
  let cutIdx = 0;
  for (let i = 0; i < cuts.length; i++) {
    if (elapsed >= cuts[i]) cutIdx = i;
    else break;
  }
  const cutStart = cuts[cutIdx];
  const cutEnd = cutIdx < cuts.length - 1 ? cuts[cutIdx + 1] : Math.max(cutStart + 100, sectionEnd);
  const cutDuration = Math.max(100, cutEnd - cutStart);
  const cutElapsed = Math.max(0, elapsed - cutStart);
  return { cutIdx, cutStart, cutElapsed, cutDuration };
}

function getKickState(kicks: number[], elapsed: number): { idx: number; dt: number } {
  let idx = -1;
  let last = -1;
  for (let i = 0; i < kicks.length; i++) {
    if (kicks[i] <= elapsed) {
      idx = i;
      last = kicks[i];
    } else {
      break;
    }
  }
  return { idx, dt: idx >= 0 ? elapsed - last : 999 };
}

export class SigmaEditRenderer {
  private isRendering = false;
  private animFrameId: number | null = null;
  private unregisterWorkerTick: (() => void) | null = null;
  private currentTargetWin: Window | null = null;
  private moggedImage: HTMLImageElement | null = null;
  private moggedImageLoaded = false;

  constructor() {
    this.loadMoggedPng();
  }

  private loadMoggedPng() {
    const img = new Image();
    img.src = '/pngs/MoggedPng.jpeg';
    img.onload = () => {
      this.moggedImage = img;
      this.moggedImageLoaded = true;
      console.log('MoggedPng overlay loaded successfully!');
    };
    img.onerror = () => {
      console.warn('Failed to load /pngs/MoggedPng.jpeg, checking alternative paths...');
      // Fallback path
      const fallbackImg = new Image();
      fallbackImg.src = '/src/pngs/MoggedPng.jpeg';
      fallbackImg.onload = () => {
        this.moggedImage = fallbackImg;
        this.moggedImageLoaded = true;
      };
    };
  }

  /**
   * Universal helper: Draw an ImageBitmap to destination rectangle with object-fit: cover
   * Guarantees zero black borders, perfect subject centering, and horizontal mirror alignment!
   */
  private drawCover(
    ctx: CanvasRenderingContext2D,
    img: ImageBitmap | null | undefined,
    destX: number,
    destY: number,
    destW: number,
    destH: number,
    mirror = false
  ) {
    if (!img || img.width === 0 || img.height === 0) return;
    const imgW = img.width;
    const imgH = img.height;

    const scale = Math.max(destW / imgW, destH / imgH);
    const sw = Math.min(imgW, destW / scale);
    const sh = Math.min(imgH, destH / scale);
    const sx = Math.max(0, (imgW - sw) / 2);
    const sy = Math.max(0, (imgH - sh) / 2);

    if (mirror) {
      ctx.save();
      ctx.translate(destX + destW, destY);
      ctx.scale(-1, 1);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, destW, destH);
      ctx.restore();
    } else {
      ctx.drawImage(img, sx, sy, sw, sh, destX, destY, destW, destH);
    }
  }
  /**
   * Fluid 60fps frame blending to make slow motion buttery smooth without any lag or freezing
   */
  private drawBlendedFrame(
    ctx: CanvasRenderingContext2D,
    frameA: FrameRecord | null | undefined,
    frameB: FrameRecord | null | undefined,
    blendT: number,
    w: number,
    h: number,
    isMirrored: boolean
  ) {
    if (frameA?.bitmap) {
      this.drawCover(ctx, frameA.bitmap, 0, 0, w, h, isMirrored);
    }
    if (frameB?.bitmap && blendT > 0.02 && frameB !== frameA) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, Math.max(0, blendT));
      this.drawCover(ctx, frameB.bitmap, 0, 0, w, h, isMirrored);
      ctx.restore();
    }
  }

  public startEdit(options: EditRenderOptions) {
    this.stop();
    this.isRendering = true;

    if (options.preset === 'ghost_trail_impact' || options.preset === 'parallax_dual_speed') {
      this.startGhostTrailImpact(options);
      return;
    }

    if (options.preset === 'dark_manga_strobe') {
      this.startDarkMangaStrobe(options);
      return;
    }

    const fullTrackProfile = options.preset ? FULL_TRACK_PROFILES[options.preset] : undefined;
    if (fullTrackProfile) {
      this.startFullTrackEdit(options, fullTrackProfile);
      return;
    }

    // Ensure MoggedPng is loaded
    if (!this.moggedImageLoaded) {
      this.loadMoggedPng();
    }

    const { canvas, isMirrored = false, onComplete, onDropImpact } = options;

    const getFrames = (): FrameRecord[] => {
      if (options.getSessionFrames) {
        const live = options.getSessionFrames();
        if (live && live.length > 0) return live;
      }
      return options.frames || [];
    };

    // Dedicated immutable gesture frames for Phase 1 slow-mo build-up:
    // Prioritize actionFrames (3.5s pre-roll clip containing 100+ recorded frames of the gesture)
    const gestureFrames = (options.actionFrames && options.actionFrames.length > 5)
      ? options.actionFrames.filter(f => f && f.bitmap && f.bitmap.width > 0)
      : getFrames().filter(f => f && f.bitmap && f.bitmap.width > 0);
    const gestureCount = Math.max(1, gestureFrames.length);

    const ctx = canvas.getContext('2d', { willReadFrequently: false });
    if (!ctx) return;

    const startTime = options.startTime ?? performance.now();
    const totalDuration = options.durationMs ?? 11150; // exact duration matching audio track completion
    const wastedStartTime = 4750; // 4.75s mark: GTA "Wasted" / Mogged effect starts (exact audio peak)
    const popupStartTime = 5250;  // 5.25s: user image pops up from below (overlapping MOGGED text)
    const zoomStartTime = 6100;   // 6.1s: explosive full-screen zoom takeover begins
    const dropBeatTime = 6710;    // 6.71s: EXACT 808 drop impact in audio waveform
    const popupEndTime = 6710;    // Exactly 6.71s: full-screen takeover hits precisely on the 808 drop
    const beatKicks = [6710, 7470, 8050, 8640, 9260, 9880, 10500]; // exact audio 808 beats measured from audio waveform!

    let wastedFired = false;
    let dropFired = false;

    // Snapshot variables for the 4.7s Present-Action snap
    let frozenMoggedFrame: FrameRecord | null = null;
    let frozenEyeCenter: { x: number; y: number } | undefined = undefined;

    const targetWin = (canvas.ownerDocument && canvas.ownerDocument.defaultView) ? canvas.ownerDocument.defaultView : window;
    this.currentTargetWin = targetWin;
    let lastRenderTime = 0;

    const renderLoop = (now: number) => {
      if (!this.isRendering) return;

      const elapsed = now - startTime;

      // Event triggers
      if (elapsed >= wastedStartTime && !wastedFired) {
        wastedFired = true;
        onDropImpact();
      }

      if (elapsed >= dropBeatTime && !dropFired) {
        dropFired = true;
        onDropImpact();
      }

      const w = canvas.width;
      const h = canvas.height;

      ctx.save();
      ctx.fillStyle = '#050508';
      ctx.fillRect(0, 0, w, h);

      // Dynamically fetch current valid frames from the live session
      const currentFrames = getFrames().filter(f => f && f.bitmap && f.bitmap.width > 0);
      if (currentFrames.length === 0) {
        ctx.restore();
        return;
      }

      const totalFrames = currentFrames.length;
      const getValidFrame = (idx: number): FrameRecord => {
        const clamped = Math.min(totalFrames - 1, Math.max(0, idx));
        return currentFrames[clamped];
      };

      // 1. Calculate Frame Selection across Edit Phases
      let fCenter: FrameRecord;

      if (elapsed < wastedStartTime) {
        // --- PHASE 1: SLOW-MOTION BUILD-UP (0.0s to 4.75s) ---
        // Plays the physical trigger gesture (e.g. touching glasses / sip) in buttery smooth slow motion!
        const buildRatio = Math.min(1, Math.max(0, elapsed / wastedStartTime));
        const rampIdx = Math.floor(buildRatio * (gestureCount - 1));
        const safeRampIdx = Math.min(gestureCount - 1, Math.max(0, rampIdx));
        fCenter = gestureFrames[safeRampIdx] || currentFrames[0];

      } else if (elapsed >= wastedStartTime && elapsed < popupEndTime) {
        // --- PHASE 2: GTA "WASTED" / MOGGED EFFECT (4.75s to 6.71s) ---
        // Snaps to the latest present camera frame and holds it on the background layer!
        if (!frozenMoggedFrame) {
          frozenMoggedFrame = currentFrames[currentFrames.length - 1];
          frozenEyeCenter = options.getCurrentEyeCenter ? options.getCurrentEyeCenter() : options.eyeCenter;
        }
        fCenter = frozenMoggedFrame;

      } else {
        // --- PHASE 3: LIVE CAMERA WITH HARD CUT JUMPS (6.71s to 11.0s) ---
        // Continuous live camera feed with instant hard jump cuts on the beat!
        const latestIdx = totalFrames - 1;
        fCenter = getValidFrame(latestIdx);
      }

      // Dynamic eye position (frozen during mogged phase, live tracking during drop phase)
      const liveEye = options.getCurrentEyeCenter ? options.getCurrentEyeCenter() : undefined;
      const effectiveEye = (elapsed >= wastedStartTime && elapsed < popupEndTime)
        ? (frozenEyeCenter || liveEye || options.eyeCenter)
        : (liveEye || frozenEyeCenter || options.eyeCenter);

      // 2. Camera Shake (active only during Wasted impact)
      let shakeX = 0;
      let shakeY = 0;

      if (elapsed >= wastedStartTime && elapsed < wastedStartTime + 300) {
        // Wasted impact shock
        const shock = 1 - (elapsed - wastedStartTime) / 300;
        shakeX = (Math.random() - 0.5) * shock * 30;
        shakeY = (Math.random() - 0.5) * shock * 30;
      }

      if (shakeX !== 0 || shakeY !== 0) {
        ctx.translate(w / 2 + shakeX, h / 2 + shakeY);
        ctx.translate(-w / 2, -h / 2);
      }

      // 3. Render Background Layer
      const isWastedPhase = elapsed >= wastedStartTime && elapsed < popupEndTime;

      if (elapsed < wastedStartTime) {
        // --- PHASE 1: SLOW-MOTION BUILD-UP (0.0s to 4.75s) ---
        // Plays gesture in buttery smooth slow-mo with commercial cinematic grade!
        const buildProgress = Math.min(1, Math.max(0, elapsed / wastedStartTime));
        const slowScale = 1.0 + buildProgress * 0.08; // subtle smooth zoom toward face

        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.clip();

        const eyeX = effectiveEye ? effectiveEye.x * w : w / 2;
        const eyeY = effectiveEye ? effectiveEye.y * h : h * 0.40;
        ctx.translate(eyeX, eyeY);
        ctx.scale(slowScale, slowScale);
        ctx.translate(-eyeX, -eyeY);

        ctx.filter = 'contrast(125%) brightness(96%) saturate(106%) hue-rotate(-5deg)';
        if (fCenter && fCenter.bitmap) {
          this.drawCover(ctx, fCenter.bitmap, 0, 0, w, h, isMirrored);
        }
        this.applyCinematicGrade(ctx, 0, 0, w, h);
        ctx.restore();

      } else if (isWastedPhase) {
        // --- PHASE 2: GTA "WASTED" / MOGGED EFFECT (4.75s to 6.71s) ---
        ctx.save();
        ctx.filter = 'grayscale(100%) contrast(140%) brightness(95%)';
        if (fCenter && fCenter.bitmap) {
          this.drawCover(ctx, fCenter.bitmap, 0, 0, w, h, isMirrored);
        }
        ctx.restore();

        // Soft dark vignette around perimeter
        const radialGrad = ctx.createRadialGradient(w / 2, h / 2, h * 0.25, w / 2, h / 2, Math.max(w, h) * 0.7);
        radialGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
        radialGrad.addColorStop(1, 'rgba(0, 0, 0, 0.75)');
        ctx.fillStyle = radialGrad;
        ctx.fillRect(0, 0, w, h);

      } else {
        // --- PHASE 3: HARD CUT JUMP EFFECTS (6.71s to 11.0s) ---
        this.renderBeatHardSnaps(ctx, fCenter, w, h, elapsed, beatKicks, effectiveEye, isMirrored);
      }

      // 4. === THE "MOGGED" PNG OVERLAY ON BACKGROUND LAYER ===
      if (isWastedPhase) {
        ctx.save();

        // Calculate center position directly over the user's eyes from present snap
        const effectiveEyePos = frozenEyeCenter || (options.getCurrentEyeCenter ? options.getCurrentEyeCenter() : options.eyeCenter);
        const targetX = effectiveEyePos ? effectiveEyePos.x * w : w / 2;
        const targetY = effectiveEyePos ? effectiveEyePos.y * h : h * 0.38;

        // Box size: compact, covering eyes (matching reference Image 3)
        // Image aspect ratio: 420x100 = 4.2
        const boxW = Math.max(160, Math.min(w * 0.35, 360));
        const boxH = boxW / 4.2;
        const boxX = targetX - boxW / 2;
        const boxY = targetY - boxH / 2;

        // Soft red aura behind the box
        const glowGrad = ctx.createRadialGradient(targetX, targetY, 10, targetX, targetY, boxW * 0.55);
        glowGrad.addColorStop(0, 'rgba(230, 0, 30, 0.45)');
        glowGrad.addColorStop(0.6, 'rgba(180, 0, 20, 0.15)');
        glowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = glowGrad;
        ctx.fillRect(boxX - 30, boxY - 30, boxW + 60, boxH + 60);

        // Draw the user-provided Mogged PNG overlay image
        if (this.moggedImage && this.moggedImageLoaded) {
          ctx.drawImage(this.moggedImage, boxX, boxY, boxW, boxH);
        } else {
          ctx.fillStyle = '#000000';
          ctx.fillRect(boxX, boxY, boxW, boxH);
          ctx.font = 'bold 36px sans-serif';
          ctx.fillStyle = '#ff0033';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('MOGGED', targetX, targetY);
        }

        ctx.restore();
      }

      // 5. === FOREGROUND SUBJECT POP-UP & FULL-SCREEN ZOOM TAKEOVER ===
      // Exact match to user's reference image:
      // - Pops up from below between 5.2s and 6.2s
      // - Physically overlaps and partially covers the MOGGED text, leaving the left red "M" visible
      // - Then violently zooms in covering the full screen on the 6.5s 808 drop
      if (elapsed >= popupStartTime && elapsed < popupEndTime) {
        const latestFrame = currentFrames[totalFrames - 1];
        this.renderPopUpZoomTakeover(
          ctx,
          latestFrame,
          w,
          h,
          elapsed,
          popupStartTime,
          zoomStartTime,
          popupEndTime,
          isMirrored
        );
      }

      ctx.restore();

      if (elapsed >= totalDuration) {
        this.stop();
        onComplete();
      }
    };

    const onWorkerTick = (now: number) => {
      if (!this.isRendering) return;
      if (now - lastRenderTime < 13) return;
      lastRenderTime = now;
      renderLoop(now);
    };

    const onRafTick = (now: number) => {
      if (!this.isRendering) return;
      unthrottledDriver.recordRafTick(now);
      if (now - lastRenderTime < 13) {
        this.animFrameId = targetWin.requestAnimationFrame(onRafTick);
        return;
      }
      lastRenderTime = now;
      renderLoop(now);
      if (this.isRendering) {
        this.animFrameId = targetWin.requestAnimationFrame(onRafTick);
      }
    };

    this.unregisterWorkerTick = unthrottledDriver.register(onWorkerTick);
    this.animFrameId = targetWin.requestAnimationFrame(onRafTick);
  }

  private getLastKickIndex(beatKicks: number[], elapsed: number): number {
    for (let i = beatKicks.length - 1; i >= 0; i--) {
      if (elapsed >= beatKicks[i]) return i;
    }
    return -1;
  }

  /**
   * High-End Commercial Cinema Color Grading
   * Eliminates cheap/muddy webcam look, counteracts yellowish incandescent room casts,
   * adds filmic S-curves, healthy warm skin tones, and rich optical depth.
   */
  private applyCinematicGrade(
    ctx: CanvasRenderingContext2D,
    x = 0,
    y = 0,
    w?: number,
    h?: number
  ) {
    const width = w ?? ctx.canvas.width;
    const height = h ?? ctx.canvas.height;

    ctx.save();

    // 1. Shadow Depth & Clean Black Crush (removes muddy webcam sensor noise in dark areas)
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = 'rgba(16, 14, 20, 0.12)';
    ctx.fillRect(x, y, width, height);

    // 2. Filmic Tone S-Curve & Color Balance (Warm amber face glow + neutral cinematic shadows)
    ctx.globalCompositeOperation = 'soft-light';
    const toneGrad = ctx.createLinearGradient(x, y, x, y + height);
    toneGrad.addColorStop(0, 'rgba(255, 200, 150, 0.16)'); // rich golden highlight warmth
    toneGrad.addColorStop(0.42, 'rgba(255, 180, 130, 0.09)'); // healthy skin tone enrichment
    toneGrad.addColorStop(1, 'rgba(12, 14, 22, 0.20)');     // deep charcoal shadow anchor
    ctx.fillStyle = toneGrad;
    ctx.fillRect(x, y, width, height);

    // 3. Optical Cinema Vignette (Feathered lens falloff focusing attention on the subject)
    ctx.globalCompositeOperation = 'source-over';
    const cx = x + width / 2;
    const cy = y + height * 0.44;
    const rInner = Math.min(width, height) * 0.32;
    const rOuter = Math.max(width, height) * 0.70;
    const vignette = ctx.createRadialGradient(cx, cy, rInner, cx, cy, rOuter);
    vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vignette.addColorStop(0.55, 'rgba(0, 0, 0, 0.08)');
    vignette.addColorStop(0.82, 'rgba(0, 0, 0, 0.32)');
    vignette.addColorStop(1, 'rgba(0, 0, 0, 0.60)'); // smooth feathered neutral dark border
    ctx.fillStyle = vignette;
    ctx.fillRect(x, y, width, height);

    ctx.restore();
  }

  /**
   * HARD CUT JUMP EFFECTS (PERFECTLY SYNCED WITH AUDIO 808 BEATS)
   * - Instant scale jumps: Instant jump-cuts between extreme face close-up and wide shot
   * - Hard RGB chromatic split on bass hits (first 160ms with exponential decay)
   * - High-contrast flash frames on beat transients (first 65ms)
   * - Perfectly synced with exact audio kicks: [6710, 7470, 8050, 8640, 9260, 9880, 10500]
   * - Signature Cold Phonk color grading throughout
   */
  private renderBeatHardSnaps(
    ctx: CanvasRenderingContext2D,
    frame: FrameRecord,
    w: number,
    h: number,
    elapsed: number,
    beatKicks: number[],
    effectiveEye: { x: number; y: number } | undefined,
    isMirrored: boolean
  ) {
    if (!frame || !frame.bitmap) return;

    const kickIdx = this.getLastKickIndex(beatKicks, elapsed);
    const lastKickTime = kickIdx >= 0 ? beatKicks[kickIdx] : beatKicks[0];
    const timeSinceKick = elapsed - lastKickTime;

    // Alternating Hard Jump Cut Scale:
    // Kick 0 (6710ms - Main 808 Drop): Instant Extreme Close-Up Slam (1.68x) right on drop!
    // Kick 1 (7470ms - 2nd Kick): Instant Wide Angle Snap (1.12x)
    // Kick 2 (8050ms - 3rd Kick): Instant Extreme Face Close-Up Snap (1.75x)
    // Kick 3 (8640ms - 4th Kick): Instant Wide Angle Snap (1.12x)
    // Kick 4 (9260ms - 5th Kick): Instant Extreme Face Close-Up Snap (1.78x)
    // Kick 5 (9880ms - 6th Kick): Instant Wide Angle Snap (1.12x)
    // Kick 6 (10500ms - 7th Kick): Instant Climax Face Slam (1.82x)
    const isCloseUpKick = (kickIdx === 0 || kickIdx === 2 || kickIdx === 4 || kickIdx === 6);
    let jumpScale = 1.12;

    if (isCloseUpKick) {
      if (kickIdx === 6) jumpScale = 1.82;
      else if (kickIdx === 4) jumpScale = 1.78;
      else if (kickIdx === 2) jumpScale = 1.75;
      else jumpScale = 1.68;
    } else {
      jumpScale = 1.12;
    }

    // Framing focus: locked onto user's eyes/jaw during close-up snaps, center during wide
    let focusX = w / 2;
    let focusY = h / 2;
    if (isCloseUpKick) {
      focusX = effectiveEye ? effectiveEye.x * w : w / 2;
      focusY = effectiveEye ? effectiveEye.y * h : h * 0.38;
    }

    // 1-frame violent jagged shake: ±15px random displacement dropping straight back over 60ms
    let shakeX = 0;
    let shakeY = 0;
    if (timeSinceKick < 60) {
      if (timeSinceKick < 30) {
        const signX = (kickIdx % 2 === 0) ? 1 : -1;
        const signY = (kickIdx % 3 === 0) ? 1 : -1;
        shakeX = signX * (14 + ((kickIdx * 5) % 5));
        shakeY = signY * (14 + ((kickIdx * 7) % 5));
      } else {
        shakeX = (kickIdx % 2 === 0 ? 1 : -1) * 3;
        shakeY = (kickIdx % 3 === 0 ? 1 : -1) * 3;
      }
    }

    ctx.save();
    // Strict boundary clip: eliminates any border bleed or side stripes
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();

    // Instant scale transform + violent jagged shake (Hard Cut Jump)
    ctx.translate(focusX + shakeX, focusY + shakeY);
    ctx.scale(jumpScale, jumpScale);
    ctx.translate(-focusX, -focusY);

    // 2. High-Contrast Flash Frames (first 65ms of every beat hit)
    const isFlashFrame = timeSinceKick < 65;
    if (isFlashFrame) {
      ctx.filter = 'contrast(280%) brightness(190%) saturate(140%)';
    } else {
      ctx.filter = 'contrast(128%) brightness(96%) saturate(106%) hue-rotate(-5deg)';
    }

    // Draw live webcam feed
    this.drawCover(ctx, frame.bitmap, 0, 0, w, h, isMirrored);

    // 3. Hard RGB Chromatic Split on Bass Hit (first 160ms of kick impact)
    if (timeSinceKick < 160 && !isFlashFrame) {
      const splitProgress = 1 - timeSinceKick / 160;
      const splitDist = Math.pow(splitProgress, 1.2) * 26; // 26px hard split

      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = Math.pow(splitProgress, 1.5) * 0.70;

      // Hard Red channel shear
      ctx.filter = 'hue-rotate(90deg) contrast(180%) brightness(120%)';
      this.drawCover(ctx, frame.bitmap, -splitDist, -2, w, h, isMirrored);

      // Hard Cyan channel shear
      ctx.filter = 'hue-rotate(-90deg) contrast(180%) brightness(120%)';
      this.drawCover(ctx, frame.bitmap, splitDist, 2, w, h, isMirrored);

      ctx.restore();
    }

    // 4. Commercial Cinematic Grade
    if (!isFlashFrame) {
      this.applyCinematicGrade(ctx, 0, 0, w, h);
    }

    ctx.restore();
  }

  /**
   * FOREGROUND POP-UP FROM BELOW & EXPLOSIVE FULL-SCREEN ZOOM TAKEOVER
   * Directly replicates the user's reference image:
   * - Foreground subject pops up from beneath the bottom edge.
   * - Physically overlaps the MOGGED text on the background, leaving the left red "M" visible.
   * - Then violently zooms in on the 808 drop until it covers the entire screen edge-to-edge.
   */
  private renderPopUpZoomTakeover(
    ctx: CanvasRenderingContext2D,
    frame: FrameRecord,
    w: number,
    h: number,
    elapsed: number,
    popupStartTime: number,
    zoomStartTime: number,
    popupEndTime: number,
    isMirrored: boolean
  ) {
    if (!frame || !frame.bitmap) return;

    ctx.save();

    // Initial card dimensions during pop-up
    const initialW = w * 0.58;
    const initialH = h * 0.75;
    // PERFECT HORIZONTAL CENTER
    const initialX = (w - initialW) / 2;
    const startY = h; // starts completely below the screen
    const targetY = h * 0.20; // settled height in upper-center

    let cardX = initialX;
    let cardY = targetY;
    let cardW = initialW;
    let cardH = initialH;
    let cornerRadius = 16;
    let shadowAlpha = 0.92;

    const isZooming = elapsed >= zoomStartTime;

    if (!isZooming) {
      // 1. POP-UP FROM BELOW (5200ms to 6200ms) - PERFECT HORIZONTAL CENTER
      const t = Math.min(1, Math.max(0, (elapsed - popupStartTime) / (zoomStartTime - popupStartTime)));
      // Snappy overshoot spring easing
      const s = 1.6;
      const springT = (t - 1) * (t - 1) * ((s + 1) * (t - 1) + s) + 1;
      const clampedSpring = Math.max(0, springT);

      // Springs straight up into the perfect center
      cardX = initialX;
      cardY = startY - clampedSpring * (startY - targetY);
      cardW = initialW;
      cardH = initialH;
      cornerRadius = 16;
      shadowAlpha = 0.92;
    } else {
      // 2. ZOOM IN AND EXPAND TO FIT THE SCREEN FRAME (6200ms to 6750ms)
      const zT = Math.min(1, Math.max(0, (elapsed - zoomStartTime) / (popupEndTime - zoomStartTime)));
      // Smooth S-curve ease-in-out for explosive expansion
      const ease = zT < 0.5 ? 2 * zT * zT : 1 - Math.pow(-2 * zT + 2, 2) / 2;

      // Card bounding box smoothly expands directly into the full screen frame [0, 0, w, h]
      cardX = initialX * (1 - ease) + 0 * ease;
      cardY = targetY * (1 - ease) + 0 * ease;
      cardW = initialW * (1 - ease) + w * ease;
      cardH = initialH * (1 - ease) + h * ease;

      cornerRadius = Math.max(0, 16 * (1 - ease * 1.5));
      shadowAlpha = Math.max(0, 0.92 * (1 - ease));
    }

    // Drop shadow while in floating card mode
    ctx.save();
    if (shadowAlpha > 0.05) {
      ctx.shadowColor = `rgba(0, 0, 0, ${shadowAlpha})`;
      ctx.shadowBlur = 25;
      ctx.shadowOffsetY = 12;
    }

    // Clipping path: rounded portrait mask during rise, smoothly expands to full screen frame
    ctx.beginPath();
    if (cornerRadius > 0.5 && typeof ctx.roundRect === 'function') {
      ctx.roundRect(cardX, cardY, cardW, cardH, cornerRadius);
    } else {
      ctx.rect(cardX, cardY, cardW, cardH);
    }
    ctx.clip();

    // High clarity & contrast on the foreground subject (Clean cinematic film look)
    ctx.filter = 'contrast(125%) brightness(96%) saturate(106%) hue-rotate(-5deg)';
    this.drawCover(ctx, frame.bitmap, cardX, cardY, cardW, cardH, isMirrored);

    // Subtle cinematic grade on the pop-up subject
    this.applyCinematicGrade(ctx, cardX, cardY, cardW, cardH);

    ctx.restore(); // restore shadow & clip
    ctx.restore(); // restore main save
  }

  /**
   * PHONK GHOST-TRAIL & BEAT IMPACT ENGINE
   * Pure canvas math, frame buffers, holographic motion trails, RGB split, and hard beat snaps.
   * Zero machine learning models. Locked 60 FPS.
   * Total Duration: 4.5 Seconds (4500ms)
   */
  private startGhostTrailImpact(options: EditRenderOptions) {
    const { canvas, isMirrored = false, onComplete, onDropImpact } = options;

    const getFrames = (): FrameRecord[] => {
      if (options.getSessionFrames) {
        const live = options.getSessionFrames();
        if (live && live.length > 0) return live;
      }
      return options.frames || [];
    };

    const ctx = canvas.getContext('2d', { willReadFrequently: false });
    if (!ctx) return;

    const startTime = options.startTime ?? performance.now();
    const totalDuration = options.durationMs ?? 15940; // Full duration matching complete Montagem Tomada audio
    const dropBeatTime = 4940;  // 4.94s (~5.0s): Exact real fast beats drop in Montagem Tomada!

    // Complete measured 808 sub-bass kick timestamps starting from 4.94s / 5.0s drop onwards!
    const beatKicks = [
      4940, 5220, 5470, 5720, 6010, 6230, 6450, 6730, 7080, 7320,
      7550, 7960, 8260, 8510, 8720, 8950, 9160, 9400, 9620, 9900,
      10120, 10360, 10580, 10800, 11020, 11230, 11530, 11750, 12010, 12350,
      12620, 12830, 13070, 13340, 13550, 13790, 14010, 14220, 14460, 14700, 14920
    ];

    let dropFired = false;
    let frozenFrameRecord: FrameRecord | null = null;
    let lastRenderedFrame: FrameRecord | null = null;

    const targetWin = (canvas.ownerDocument && canvas.ownerDocument.defaultView) ? canvas.ownerDocument.defaultView : window;
    this.currentTargetWin = targetWin;
    let lastRenderTime = 0;

    const renderLoop = (now: number) => {
      if (!this.isRendering) return;

      const elapsed = now - startTime;

      if (elapsed >= dropBeatTime && !dropFired) {
        dropFired = true;
        onDropImpact();
      }

      const w = canvas.width;
      const h = canvas.height;
      ctx.save();
      ctx.fillStyle = '#050508';
      ctx.fillRect(0, 0, w, h);

      // Dynamically fetch live present camera frames (STRICTLY post-trigger session frames)
      const liveFrames = getFrames().filter(f => f && f.bitmap && f.bitmap.width > 0);
      const latestLiveFrame = liveFrames[liveFrames.length - 1] || lastRenderedFrame;
      if (latestLiveFrame) {
        lastRenderedFrame = latestLiveFrame;
      }

      // Dynamically extract moments that happened AFTER the trigger action
      const postMoments = options.getPostTriggerMoments ? options.getPostTriggerMoments(now) : undefined;

      // ----------------------------------------------------
      // PHASE 1: CLIP 1 - LIVE ACTION PERFORMANCE (0.0s - 3.0s)
      // Displays user's live performance after trigger with smooth cinematic camera push!
      // ----------------------------------------------------
      if (elapsed < 3000) {
        const progress = elapsed / 3000;
        const frame = latestLiveFrame || lastRenderedFrame;

        // Continuous slow camera push toward face (scale: 1.0 -> 1.15)
        const scale = 1.0 + progress * 0.15;

        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.clip(); // strict boundary clip: zero edge leaks

        const liveEye = options.getCurrentEyeCenter ? options.getCurrentEyeCenter() : undefined;
        const eye = liveEye || options.eyeCenter;
        const focusX = eye ? eye.x * w : w / 2;
        const focusY = eye ? eye.y * h : h * 0.40;

        ctx.translate(focusX, focusY);
        ctx.scale(scale, scale);
        ctx.translate(-focusX, -focusY);

        ctx.filter = 'contrast(125%) brightness(96%) saturate(106%) hue-rotate(-5deg)';
        if (frame?.bitmap) {
          this.drawCover(ctx, frame.bitmap, 0, 0, w, h, isMirrored);
        }
        this.applyCinematicGrade(ctx, 0, 0, w, h);

        ctx.restore();
      }

      // ----------------------------------------------------
      // PHASE 2: TRANSITION BETWEEN CLIP 1 & CLIP 2 (3.0s - 3.45s)
      // Whip-zoom punch + vocal silence invert strobe ("Tomada" tag)
      // ----------------------------------------------------
      else if (elapsed >= 3000 && elapsed < 3450) {
        // Freeze peak live frame from the end of Phase 1 for the transition impact
        if (!frozenFrameRecord && (latestLiveFrame || lastRenderedFrame)) {
          frozenFrameRecord = latestLiveFrame || lastRenderedFrame;
        }

        const transProgress = (elapsed - 3000) / 450; // 0 to 1
        const isPastCut = elapsed >= 3250;
        const frame = frozenFrameRecord || latestLiveFrame || lastRenderedFrame;

        // Whip-zoom scale & horizontal shear punch
        const whipScale = 1.15 + Math.sin(transProgress * Math.PI) * 0.18;
        const whipDx = Math.sin(transProgress * Math.PI) * (isPastCut ? 12 : -12);

        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.clip();

        ctx.translate(w / 2 + whipDx, h / 2);
        ctx.scale(whipScale, whipScale);
        ctx.translate(-w / 2, -h / 2);

        // Vocal tag invert strobe & high-contrast flash on the cut
        if (elapsed >= 3200 && elapsed < 3270) {
          ctx.filter = 'invert(100%) contrast(140%)';
        } else if (elapsed >= 3270 && elapsed < 3360) {
          ctx.filter = 'grayscale(100%) contrast(240%) brightness(112%)';
        } else {
          ctx.filter = 'contrast(125%) saturate(106%) brightness(96%) hue-rotate(-5deg)';
        }

        if (frame?.bitmap) {
          this.drawCover(ctx, frame.bitmap, 0, 0, w, h, isMirrored);
        }
        this.applyCinematicGrade(ctx, 0, 0, w, h);

        ctx.restore();
      }

      // ----------------------------------------------------
      // PHASE 3: CLIP 2 - POST-TRIGGER BUTTERY SLOW-MO & PERCUSSION BUILD-UP (3.45s - 4.94s)
      // Dramatic slow-motion close-up replay of the user's post-trigger action building tension toward drop!
      // ----------------------------------------------------
      else if (elapsed >= 3450 && elapsed < 4940) {
        // Pool of frames recorded strictly AFTER trigger (between 0.0s and 3.45s)
        const recordedFrames = (postMoments?.allRecorded && postMoments.allRecorded.length > 0)
          ? postMoments.allRecorded
          : liveFrames;

        const replayPool = (postMoments?.motionMoment && postMoments.motionMoment.length > 3)
          ? postMoments.motionMoment
          : (recordedFrames.length > 6
              ? recordedFrames.slice(Math.floor(recordedFrames.length * 0.2))
              : recordedFrames);

        const poolLen = Math.max(1, replayPool.length);
        const progress = (elapsed - 3450) / (4940 - 3450); // 0.0 to 1.0
        const rampIdx = Math.min(poolLen - 1, Math.max(0, Math.floor(progress * (poolLen - 1))));
        const frame = replayPool[rampIdx] || frozenFrameRecord || latestLiveFrame || lastRenderedFrame;

        // Keep frozenFrameRecord updated to the climax of Clip 2 so drop slams into it!
        frozenFrameRecord = frame;

        // Dramatic close-up zoom building tension toward the drop (scale: 1.28 -> 1.50)
        let scale = 1.28 + progress * 0.22;

        // Subtle drum pulse rhythm as percussion builds up from 4.2s to 4.94s
        if (elapsed >= 4200) {
          scale += Math.sin((elapsed - 4200) * 0.025) * 0.03;
        }

        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.clip();

        const liveEye = options.getCurrentEyeCenter ? options.getCurrentEyeCenter() : undefined;
        const eye = liveEye || options.eyeCenter;
        const focusX = eye ? eye.x * w : w / 2;
        const focusY = eye ? eye.y * h : h * 0.40;

        ctx.translate(focusX, focusY);
        ctx.scale(scale, scale);
        ctx.translate(-focusX, -focusY);

        ctx.filter = 'contrast(125%) brightness(96%) saturate(106%) hue-rotate(-5deg)';
        if (frame?.bitmap) {
          this.drawCover(ctx, frame.bitmap, 0, 0, w, h, isMirrored);
        }
        this.applyCinematicGrade(ctx, 0, 0, w, h);

        ctx.restore();
      }

      // ----------------------------------------------------
      // PHASE 4: THE REAL FAST PHONK DROP & RANDOM POST-TRIGGER MONTAGE (4.94s - 14.5s)
      // Fast cuts, snap zooms, quick clip transitions, and ghost trails on real fast beats!
      // ----------------------------------------------------
      else if (elapsed >= 4940 && elapsed < 14500) {
        // Find most recent kick
        let dtKick = 999;
        let lastKickIdx = 0;
        for (let i = 0; i < beatKicks.length; i++) {
          const k = beatKicks[i];
          if (elapsed >= k && (elapsed - k) < dtKick) {
            dtKick = elapsed - k;
            lastKickIdx = i;
          }
        }

        // 1-FRAME VIOLENT JAGGED SHAKE (±15px random displacement dropping straight back in 60ms)
        let shakeX = 0;
        let shakeY = 0;

        if (dtKick < 60) {
          if (dtKick < 30) {
            const signX = (lastKickIdx % 2 === 0) ? 1 : -1;
            const signY = (lastKickIdx % 3 === 0) ? 1 : -1;
            shakeX = signX * (14 + ((lastKickIdx * 7) % 6)); // 14px to 19px
            shakeY = signY * (14 + ((lastKickIdx * 11) % 6));
          } else {
            shakeX = (lastKickIdx % 2 === 0 ? 1 : -1) * 3;
            shakeY = (lastKickIdx % 3 === 0 ? 1 : -1) * 3;
          }
        }

        // === RANDOM POST-TRIGGER MOMENT SELECTOR ===
        // Randomly cuts between live present video and the moments saved AFTER trigger:
        type TakeType = 'LIVE_FEED' | 'POST_CLIMAX' | 'POST_MOTION' | 'POST_START' | 'POST_DROP_RECENT';
        let currentTakeType: TakeType = 'LIVE_FEED';
        let snapScale = 1.12;
        let isCloseUp = false;

        // Kick 0 (Main 808 Drop Slam): Always slam into the peak post-trigger climax (sip / pose)!
        if (lastKickIdx === 0) {
          currentTakeType = 'POST_CLIMAX';
          snapScale = 1.74;
          isCloseUp = true;
        } else if (lastKickIdx === 1) {
          // Kick 1: Cut to live reaction
          currentTakeType = 'LIVE_FEED';
          snapScale = 1.12;
        } else {
          // Deterministic pseudo-random seed per kick (stable for the duration of the kick)
          const seed = (lastKickIdx * 23 + 17) % 100;
          if (seed < 36) {
            // 36% chance: Live present webcam movement
            currentTakeType = 'LIVE_FEED';
            snapScale = 1.12;
          } else if (seed < 62) {
            // 26% chance: Post-trigger climax (peak sip / direct gaze)
            currentTakeType = 'POST_CLIMAX';
            snapScale = 1.76;
            isCloseUp = true;
          } else if (seed < 80) {
            // 18% chance: Post-trigger motion take (raising cup / hand movement stutter)
            currentTakeType = 'POST_MOTION';
            snapScale = 1.42;
          } else if (seed < 90) {
            // 10% chance: Post-trigger start take (initial reaction)
            currentTakeType = 'POST_START';
            snapScale = 1.25;
          } else {
            // 10% chance: Recent drop moment (captured 1-2s ago during drop)
            currentTakeType = 'POST_DROP_RECENT';
            snapScale = 1.48;
          }
        }

        // Punch kick scale transient
        if (dtKick < 50 && !isCloseUp) {
          snapScale = Math.max(snapScale, 1.26);
        }

        // Available post-trigger moment pools
        const climaxPool = (postMoments?.climaxMoment && postMoments.climaxMoment.length > 0)
          ? postMoments.climaxMoment
          : (frozenFrameRecord ? [frozenFrameRecord] : (latestLiveFrame ? [latestLiveFrame] : (lastRenderedFrame ? [lastRenderedFrame] : [])));

        const motionPool = (postMoments?.motionMoment && postMoments.motionMoment.length > 0)
          ? postMoments.motionMoment
          : climaxPool;

        const startPool = (postMoments?.startMoment && postMoments.startMoment.length > 0)
          ? postMoments.startMoment
          : motionPool;

        const dropPool = (postMoments?.dropMoments && postMoments.dropMoments.length > 0)
          ? postMoments.dropMoments[postMoments.dropMoments.length - 1]
          : climaxPool;

        // Select the active frame based on the active take type
        let activeFrame: FrameRecord;
        if (currentTakeType === 'POST_CLIMAX') {
          // 3-frame micro-shatter around the peak climax moment
          const microIdx = Math.max(0, climaxPool.length - 1 - (Math.floor(dtKick / 35) % Math.min(3, climaxPool.length)));
          activeFrame = climaxPool[microIdx] || climaxPool[climaxPool.length - 1] || latestLiveFrame || lastRenderedFrame;
        } else if (currentTakeType === 'POST_MOTION') {
          // Rapid forward movement playback
          const motionIdx = Math.floor((dtKick / 40)) % motionPool.length;
          activeFrame = motionPool[motionIdx] || motionPool[0] || latestLiveFrame || lastRenderedFrame;
        } else if (currentTakeType === 'POST_START') {
          const startIdx = Math.floor((dtKick / 50)) % startPool.length;
          activeFrame = startPool[startIdx] || startPool[0] || latestLiveFrame || lastRenderedFrame;
        } else if (currentTakeType === 'POST_DROP_RECENT') {
          const dropIdx = Math.floor((dtKick / 45)) % dropPool.length;
          activeFrame = dropPool[dropIdx] || dropPool[0] || latestLiveFrame || lastRenderedFrame;
        } else {
          // Live camera feed
          activeFrame = latestLiveFrame || lastRenderedFrame;
        }

        // Focus framing: lock onto eyes/face during close-ups, center during wide
        let focusX = w / 2;
        let focusY = h / 2;
        if (isCloseUp) {
          const liveEye = options.getCurrentEyeCenter ? options.getCurrentEyeCenter() : undefined;
          const eye = liveEye || options.eyeCenter;
          focusX = eye ? eye.x * w : w / 2;
          focusY = eye ? eye.y * h : h * 0.38;
        }

        ctx.save();
        // Strict boundary clip: eliminates any border bleed or side stripes
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.clip();

        // Apply violent 1-frame shake + instant snap scale
        ctx.translate(focusX + shakeX, focusY + shakeY);
        ctx.scale(snapScale, snapScale);
        ctx.translate(-focusX, -focusY);

        // --- SILVER HOLOGRAPHIC GHOST ECHO TRAILS (ZERO BLUE BORDERS) ---
        const isQuadEcho = lastKickIdx >= 38;
        // Trail 1: Ethereal silver motion echo (-8 frames)
        const trail1Frame = liveFrames[Math.max(0, liveFrames.length - 8)] || latestLiveFrame || lastRenderedFrame;
        if (trail1Frame && trail1Frame.bitmap) {
          ctx.save();
          ctx.globalCompositeOperation = 'screen';
          ctx.globalAlpha = 0.22;
          ctx.filter = 'grayscale(90%) contrast(135%) brightness(112%)'; // silver holographic, ZERO cyan
          ctx.translate(w / 2 - 8, h / 2);
          ctx.translate(-w / 2, -h / 2);
          this.drawCover(ctx, trail1Frame.bitmap, 0, 0, w, h, isMirrored);
          ctx.restore();
        }

        // Trail 2: Secondary silver echo (-14 frames)
        if (isQuadEcho || lastKickIdx < 12) {
          const trail2Frame = liveFrames[Math.max(0, liveFrames.length - 14)] || latestLiveFrame || lastRenderedFrame;
          if (trail2Frame && trail2Frame.bitmap) {
            ctx.save();
            ctx.globalCompositeOperation = 'screen';
            ctx.globalAlpha = 0.14;
            ctx.filter = 'grayscale(90%) contrast(135%) brightness(112%)';
            ctx.translate(w / 2 + 8, h / 2);
            ctx.translate(-w / 2, -h / 2);
            this.drawCover(ctx, trail2Frame.bitmap, 0, 0, w, h, isMirrored);
            ctx.restore();
          }
        }

        // Main frame rendering with clean commercial film color grading
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1.0;

        const isRgbSplit = dtKick < 55;
        if (isRgbSplit) {
          // Hard punch contrast & saturation on bass kick hit
          ctx.filter = 'contrast(138%) brightness(101%) saturate(114%) hue-rotate(-5deg)';
        } else {
          ctx.filter = 'contrast(125%) brightness(96%) saturate(106%) hue-rotate(-5deg)';
        }

        this.drawCover(ctx, activeFrame?.bitmap, 0, 0, w, h, isMirrored);

        // Optical chromatic punch on bass hits (ZERO drop-shadow / ZERO blue fringes)
        if (isRgbSplit && activeFrame?.bitmap) {
          ctx.save();
          ctx.globalCompositeOperation = 'screen';
          ctx.globalAlpha = 0.22;
          ctx.filter = 'contrast(140%) brightness(115%)';
          this.drawCover(ctx, activeFrame.bitmap, -5, 0, w, h, isMirrored);
          ctx.restore();
        }

        this.applyCinematicGrade(ctx, 0, 0, w, h);
        ctx.restore();

        ctx.restore(); // restore shake, snap scale, and clip

        // 1-frame bleached white blast on real fast 808 drop impact (4.94s - 5.01s)
        if (elapsed >= 4940 && elapsed < 5010) {
          ctx.save();
          ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
          ctx.fillRect(0, 0, w, h);
          ctx.restore();
        }
      }

      // ----------------------------------------------------
      // PHASE 5: STUTTER CLIMAX & OUTRO RESET (14.5s - totalDuration)
      // Synchronized to finish with the complete audio!
      // ----------------------------------------------------
      else {
        let displayFrame: FrameRecord;

        const climaxPool = (postMoments?.climaxMoment && postMoments.climaxMoment.length > 0)
          ? postMoments.climaxMoment
          : (frozenFrameRecord ? [frozenFrameRecord] : (latestLiveFrame ? [latestLiveFrame] : (lastRenderedFrame ? [lastRenderedFrame] : [])));

        if (elapsed < 15200) {
          // 3-frame violent stutter loop of the post-trigger climax
          const twitchPattern = [0, 1, 2, 1, 0, 1, 2, 1];
          const stutterOffset = twitchPattern[Math.floor((elapsed - 14500) / 33) % twitchPattern.length];
          displayFrame = climaxPool[(climaxPool.length - 1 - stutterOffset + climaxPool.length) % climaxPool.length] || latestLiveFrame || lastRenderedFrame;
        } else {
          displayFrame = latestLiveFrame || lastRenderedFrame;
        }

        // Smooth ease transforms back to default
        let outroScale = 1.12;
        let fadeAlpha = 1.0;

        if (elapsed >= 15200) {
          const tFade = Math.min(1, (elapsed - 15200) / Math.max(100, totalDuration - 15200));
          outroScale = 1.12 - tFade * 0.12; // 1.12 -> 1.00
          fadeAlpha = 1.0 - tFade * 0.35;   // gentle fade out
        }

        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.clip();

        ctx.translate(w / 2, h / 2);
        ctx.scale(outroScale, outroScale);
        ctx.translate(-w / 2, -h / 2);
        ctx.globalAlpha = fadeAlpha;

        ctx.filter = 'contrast(120%) brightness(97%) saturate(105%) hue-rotate(-5deg)';
        this.drawCover(ctx, displayFrame?.bitmap, 0, 0, w, h, isMirrored);
        this.applyCinematicGrade(ctx, 0, 0, w, h);
        ctx.restore();
      }

      ctx.restore();

      if (elapsed >= totalDuration) {
        this.stop();
        onComplete();
      }
    };

    const onWorkerTick = (now: number) => {
      if (!this.isRendering) return;
      if (now - lastRenderTime < 13) return;
      lastRenderTime = now;
      renderLoop(now);
    };

    const onRafTick = (now: number) => {
      if (!this.isRendering) return;
      unthrottledDriver.recordRafTick(now);
      if (now - lastRenderTime < 13) {
        this.animFrameId = targetWin.requestAnimationFrame(onRafTick);
        return;
      }
      lastRenderTime = now;
      renderLoop(now);
      if (this.isRendering) {
        this.animFrameId = targetWin.requestAnimationFrame(onRafTick);
      }
    };

    this.unregisterWorkerTick = unthrottledDriver.register(onWorkerTick);
    this.animFrameId = targetWin.requestAnimationFrame(onRafTick);
  }

  /**
   * Preset 3: Dark Manga Invert & Strobe Glitch
   * - 0.0s - 3.0s: Smooth buttery slow motion opening with cinematic camera push
   * - 3.0s - 10.58s: Exactly 16 beat-synchronized cuts where the face snaps in close and zooms out in slow motion on each beat
   * - 10.58s - 15.07s: Extended beat groove + smooth outro reset back to live camera
   * Synchronized precisely with the complete duration of mogger.mp3 (~15.07s)
   */
  private startDarkMangaStrobe(options: EditRenderOptions) {
    const { canvas, isMirrored = false, onComplete, onDropImpact } = options;

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const startTime = options.startTime ?? performance.now();
    const totalDuration = options.durationMs ?? 15070; // Full duration of mogger.mp3
    const dropBeatTime = 3000; // 3.0s: The 16 cuts start right on the beat at 3.0s

    // Session start timestamp: Only frames recorded AFTER this timestamp are used!
    const sessionStartTime = options.sessionStartTime ?? startTime;

    // Exactly 16 beat-synced cut timestamps measured from mogger.mp3
    const cutBeats = [
      3000, 3460, 3900, 4260, 4840, 5280, 5980, 6420,
      6840, 7200, 7600, 8040, 8480, 8860, 9420, 9840
    ];

    let dropFired = false;
    let lastRenderedFrame: FrameRecord | null = null;
    let prevCutFrame: FrameRecord | null = null;
    let activeCutIdx = -1;

    // Smooth focal center tracking to eliminate camera micro-jitter
    let smoothFocusX = 0;
    let smoothFocusY = 0;
    let focusInitialized = false;

    const targetWin = (canvas.ownerDocument && canvas.ownerDocument.defaultView) ? canvas.ownerDocument.defaultView : window;
    this.currentTargetWin = targetWin;
    let lastRenderTime = 0;

    const renderLoop = (now: number) => {
      if (!this.isRendering) return;

      const elapsed = now - startTime;

      if (elapsed >= dropBeatTime && !dropFired) {
        dropFired = true;
        onDropImpact();
      }

      const w = canvas.width;
      const h = canvas.height;
      ctx.save();
      ctx.fillStyle = '#050508';
      ctx.fillRect(0, 0, w, h);

      // Strictly post-trigger session frames (zero pre-trigger footage!)
      const rawSession = options.getSessionFrames ? options.getSessionFrames() : [];
      const sessionFrames = rawSession.filter(
        f => f && f.bitmap && f.bitmap.width > 0 && f.timestamp >= sessionStartTime
      );
      const availFrames = sessionFrames.length;

      // Focus framing locked on face/eyes with smooth exponential interpolation
      const liveEye = options.getCurrentEyeCenter ? options.getCurrentEyeCenter() : undefined;
      const eye = liveEye || options.eyeCenter;
      const targetFocusX = eye ? eye.x * w : w / 2;
      const targetFocusY = eye ? eye.y * h : h * 0.40;

      if (!focusInitialized) {
        smoothFocusX = targetFocusX;
        smoothFocusY = targetFocusY;
        focusInitialized = true;
      } else {
        smoothFocusX += (targetFocusX - smoothFocusX) * 0.08;
        smoothFocusY += (targetFocusY - smoothFocusY) * 0.08;
      }

      // ----------------------------------------------------
      // SECTION 1: SMOOTH SLO-MO OPENING (0.0s - 3.0s)
      // Plays user's post-trigger action with 60fps frame blending.
      // Continuous camera push toward face (scale: 1.00 -> 1.28).
      // ----------------------------------------------------
      if (elapsed < 3000) {
        const progress = elapsed / 3000;
        // Camera smooth push toward face reaching 1.28 at 3.0s
        const pushEase = 0.5 - 0.5 * Math.cos(Math.PI * progress);
        const scale = 1.00 + pushEase * 0.28;

        // Smooth slow-motion with 60fps frame interpolation (zero lag/freeze)
        let frameA: FrameRecord | null = null;
        let frameB: FrameRecord | null = null;
        let subT = 0;

        if (availFrames > 0) {
          const targetPos = progress * Math.max(1, (availFrames - 1) * 0.55);
          const idxA = Math.min(availFrames - 1, Math.max(0, Math.floor(targetPos)));
          const idxB = Math.min(availFrames - 1, idxA + 1);
          subT = targetPos - Math.floor(targetPos);
          frameA = sessionFrames[idxA];
          frameB = sessionFrames[idxB];
        } else {
          frameA = lastRenderedFrame;
        }

        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.clip();

        ctx.translate(smoothFocusX, smoothFocusY);
        ctx.scale(scale, scale);
        ctx.translate(-smoothFocusX, -smoothFocusY);

        ctx.filter = 'grayscale(100%) contrast(140%) brightness(98%)';
        this.drawBlendedFrame(ctx, frameA, frameB, subT, w, h, isMirrored);

        if (frameA) {
          lastRenderedFrame = frameA;
          prevCutFrame = frameA; // Seed transition frame for Cut 0 at 3.0s
        }

        ctx.restore();
      }

      // ----------------------------------------------------
      // SECTION 2: 16 BEAT-SYNCED CUTS (3.0s - 10.58s)
      // Exactly 16 smooth cuts in perfect sync with the beat.
      //  - DISTINCT CUT MOMENTS: Alternates across 16 different poses/takes of the user!
      //  - SMOOTH ZOOM OUT ON EACH CUT: Starts close (1.22) and smoothly glides out to 1.08 with zero bounce!
      //  - 60FPS BLENDED SLOW MOTION: Buttery fluid slow motion with zero lag or freezing.
      //  - 45ms cross-dissolve & soft 35ms beat flash marking each cut in sync with phonk kicks.
      // ----------------------------------------------------
      else if (elapsed >= 3000 && elapsed < 10580) {
        // Determine active cut index (0 to 15)
        let cutIdx = 0;
        for (let i = 0; i < cutBeats.length; i++) {
          if (elapsed >= cutBeats[i]) {
            cutIdx = i;
          }
        }

        // Capture outgoing frame on cut switch for smooth crossfade
        if (cutIdx !== activeCutIdx) {
          activeCutIdx = cutIdx;
          if (lastRenderedFrame) {
            prevCutFrame = lastRenderedFrame;
          }
        }

        const tStart = cutBeats[cutIdx];
        const tEnd = cutIdx < cutBeats.length - 1 ? cutBeats[cutIdx + 1] : 10580;
        const cutDuration = Math.max(100, tEnd - tStart);
        const cutElapsed = elapsed - tStart;
        const cutProgress = Math.min(1, Math.max(0, cutElapsed / cutDuration));

        // 1. CAMERA SMOOTHLY AND SLOWLY ZOOMS OUT ON EACH CUT (1.22 -> 1.08)
        // Gentle quarter-sine deceleration: strictly zooms OUT with zero bouncing!
        const startZoom = 1.22;
        const endZoom = 1.08;
        const zoomEase = Math.sin(cutProgress * (Math.PI / 2));
        const currentZoom = startZoom - zoomEase * (startZoom - endZoom);

        // 2. 16 DISTINCT NON-OVERLAPPING MOMENTS ACROSS RECORDED PERFORMANCE
        // Alternates between different parts of the user's action so every beat is an unmistakable cut!
        const momentPattern = [0, 8, 2, 10, 4, 12, 1, 9, 3, 11, 5, 13, 6, 14, 7, 15];
        const momentSlot = momentPattern[cutIdx % 16];
        const momentProgress = momentSlot / 16;
        const momentStartIdx = Math.floor(momentProgress * Math.max(1, availFrames - 10));

        // 3. BUTTERY SMOOTH 60FPS SLOW MOTION PLAYBACK
        const framesInCut = Math.max(4, Math.min(8, Math.round(cutDuration / 75)));
        const framePos = momentStartIdx + cutProgress * framesInCut;

        const idxA = Math.min(availFrames - 1, Math.max(0, Math.floor(framePos)));
        const idxB = Math.min(availFrames - 1, idxA + 1);
        const subT = framePos - Math.floor(framePos);

        const frameA = sessionFrames[idxA] || lastRenderedFrame;
        const frameB = sessionFrames[idxB] || frameA;

        // Smooth 45ms crossfade between cut boundaries
        const transMs = 45;
        const isCrossfading = prevCutFrame?.bitmap && cutElapsed < transMs;
        const crossfadeAlpha = isCrossfading ? Math.min(1, Math.max(0, cutElapsed / transMs)) : 1.0;

        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.clip();

        ctx.translate(smoothFocusX, smoothFocusY);
        ctx.scale(currentZoom, currentZoom);
        ctx.translate(-smoothFocusX, -smoothFocusY);

        ctx.filter = 'grayscale(100%) contrast(140%) brightness(98%)';

        if (isCrossfading && prevCutFrame?.bitmap) {
          // Draw outgoing cut's frame
          this.drawCover(ctx, prevCutFrame.bitmap, 0, 0, w, h, isMirrored);
          // Dissolve incoming cut's interpolated frame on top
          ctx.save();
          ctx.globalAlpha = crossfadeAlpha;
          this.drawBlendedFrame(ctx, frameA, frameB, subT, w, h, isMirrored);
          ctx.restore();
        } else {
          this.drawBlendedFrame(ctx, frameA, frameB, subT, w, h, isMirrored);
        }

        // Soft, sleek exposure bloom on cut impact marking the beat kick (first 35ms)
        if (cutElapsed < 35) {
          const flashAlpha = 0.18 * (1 - cutElapsed / 35);
          ctx.save();
          ctx.fillStyle = `rgba(255, 255, 255, ${flashAlpha})`;
          ctx.fillRect(0, 0, w, h);
          ctx.restore();
        }

        if (frameA) {
          lastRenderedFrame = frameA;
        }

        ctx.restore();
      }

      // ----------------------------------------------------
      // SECTION 3: EXTENDED GROOVE (10.58s - 13.5s)
      // Continues smooth slow-motion replay of past moments.
      // Camera gently drifts from 1.02 to 1.005 with ZERO bouncing.
      // ----------------------------------------------------
      else if (elapsed >= 10580 && elapsed < 13500) {
        const grooveProgress = (elapsed - 10580) / (13500 - 10580);
        const grooveEase = Math.sin(grooveProgress * (Math.PI / 2));
        const grooveZoom = 1.02 - grooveEase * 0.015; // 1.02 -> 1.005 smoothly

        const startIdx = Math.floor(availFrames * 0.65);
        const targetPos = startIdx + grooveProgress * Math.max(1, (availFrames - 1 - startIdx) * 0.50);
        const idxA = Math.min(availFrames - 1, Math.max(0, Math.floor(targetPos)));
        const idxB = Math.min(availFrames - 1, idxA + 1);
        const subT = targetPos - Math.floor(targetPos);

        const frameA = sessionFrames[idxA] || lastRenderedFrame;
        const frameB = sessionFrames[idxB] || frameA;

        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.clip();

        ctx.translate(smoothFocusX, smoothFocusY);
        ctx.scale(grooveZoom, grooveZoom);
        ctx.translate(-smoothFocusX, -smoothFocusY);

        ctx.filter = 'grayscale(100%) contrast(140%) brightness(98%)';
        this.drawBlendedFrame(ctx, frameA, frameB, subT, w, h, isMirrored);

        if (frameA) {
          lastRenderedFrame = frameA;
        }

        ctx.restore();
      }

      // ----------------------------------------------------
      // SECTION 4: OUTRO & CLEAN RESET (13.5s - totalDuration)
      // Seamless ease-out from 1.005 to 1.00, restoring natural color,
      // resetting cleanly into live camera feed as mogger.mp3 completes at 15.07s
      // ----------------------------------------------------
      else {
        const outroT = Math.min(1, Math.max(0, (elapsed - 13500) / Math.max(100, totalDuration - 13500)));
        const smoothOutro = 0.5 - 0.5 * Math.cos(Math.PI * outroT);
        const outroScale = 1.005 - smoothOutro * 0.005; // 1.005 -> 1.000 seamlessly
        const sat = Math.round(smoothOutro * 100);       // 0% -> 100% natural color
        const cont = Math.round(140 - smoothOutro * 40); // 140% -> 100% contrast

        const latestFrame = sessionFrames[availFrames - 1] || lastRenderedFrame;

        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.clip();

        ctx.translate(smoothFocusX, smoothFocusY);
        ctx.scale(outroScale, outroScale);
        ctx.translate(-smoothFocusX, -smoothFocusY);

        ctx.filter = `saturate(${sat}%) contrast(${cont}%)`;
        if (latestFrame?.bitmap) {
          this.drawCover(ctx, latestFrame.bitmap, 0, 0, w, h, isMirrored);
          lastRenderedFrame = latestFrame;
        }

        ctx.restore();
      }

      ctx.restore();

      if (elapsed >= totalDuration) {
        this.stop();
        onComplete();
      }
    };

    const onWorkerTick = (now: number) => {
      if (!this.isRendering) return;
      if (now - lastRenderTime < 13) return;
      lastRenderTime = now;
      renderLoop(now);
    };

    const onRafTick = (now: number) => {
      if (!this.isRendering) return;
      unthrottledDriver.recordRafTick(now);
      if (now - lastRenderTime < 13) {
        this.animFrameId = targetWin.requestAnimationFrame(onRafTick);
        return;
      }
      lastRenderTime = now;
      renderLoop(now);
      if (this.isRendering) {
        this.animFrameId = targetWin.requestAnimationFrame(onRafTick);
      }
    };

    this.unregisterWorkerTick = unthrottledDriver.register(onWorkerTick);
    this.animFrameId = targetWin.requestAnimationFrame(onRafTick);
  }

  // =====================================================================
  // FULL-TRACK EDIT ENGINE (full-length beat-synced edits)
  // =====================================================================

  private getValidSessionFrames(options: EditRenderOptions, sessionStartTime: number): FrameRecord[] {
    const raw = options.getSessionFrames ? options.getSessionFrames() : (options.frames || []);
    if (!raw || raw.length === 0) return [];
    return raw.filter((f) => f && f.bitmap && f.bitmap.width > 0 && f.timestamp >= sessionStartTime);
  }

  private drawZoomedCover(
    ctx: CanvasRenderingContext2D,
    frame: FrameRecord | null | undefined,
    w: number,
    h: number,
    isMirrored: boolean,
    opts: ZoomedCoverOptions = {}
  ) {
    const bitmap = frame?.bitmap;
    if (!bitmap || bitmap.width === 0 || bitmap.height === 0) return;
    const alpha = opts.alpha ?? 1;
    if (alpha <= 0.002) return;

    const scale = opts.scale ?? 1;
    const focusX = opts.focusX ?? w / 2;
    const focusY = opts.focusY ?? h / 2;
    const shakeX = opts.shakeX ?? 0;
    const shakeY = opts.shakeY ?? 0;
    const dx = opts.dx ?? 0;
    const dy = opts.dy ?? 0;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    ctx.globalAlpha = clamp01(alpha);
    if (opts.composite) ctx.globalCompositeOperation = opts.composite;
    if (opts.filter) ctx.filter = opts.filter;
    ctx.translate(focusX + shakeX + dx, focusY + shakeY + dy);
    ctx.scale(scale, scale);
    ctx.translate(-focusX, -focusY);
    try {
      this.drawCover(ctx, bitmap, 0, 0, w, h, isMirrored);
    } catch {
      // Bitmap may have been recycled by frame buffer compaction
    }
    ctx.restore();
  }

  private drawSlowMo(c: FullTrackFrameCtx, rate: number, opts: ZoomedCoverOptions, alpha = 1) {
    const pair = getFramePairAtTime(c.frames, c.sessionStartTime + c.elapsed * rate);
    if (!pair.a) return;
    const baseAlpha = (opts.alpha ?? 1) * alpha;
    this.drawZoomedCover(c.ctx, pair.a, c.w, c.h, c.isMirrored, { ...opts, alpha: baseAlpha });
    if (pair.b && pair.b !== pair.a && pair.t > 0.02) {
      this.drawZoomedCover(c.ctx, pair.b, c.w, c.h, c.isMirrored, { ...opts, alpha: baseAlpha * clamp01(pair.t) });
    }
  }

  private drawColorWash(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    color: string,
    alpha: number,
    mode: GlobalCompositeOperation = 'soft-light'
  ) {
    if (alpha <= 0.003) return;
    ctx.save();
    ctx.globalCompositeOperation = mode;
    ctx.fillStyle = hexToRgba(color, alpha);
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  private drawSynthWash(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    colorA: string,
    colorB: string,
    alpha: number
  ) {
    if (alpha <= 0.003) return;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, hexToRgba(colorA, alpha));
    grad.addColorStop(1, hexToRgba(colorB, alpha * 0.7));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  private drawVignette(ctx: CanvasRenderingContext2D, w: number, h: number, strength: number) {
    if (strength <= 0.003) return;
    ctx.save();
    const cx = w / 2;
    const cy = h * 0.46;
    const grad = ctx.createRadialGradient(cx, cy, Math.min(w, h) * 0.28, cx, cy, Math.max(w, h) * 0.72);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    grad.addColorStop(0.6, `rgba(0, 0, 0, ${strength * 0.25})`);
    grad.addColorStop(1, `rgba(0, 0, 0, ${strength})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  private drawPulseRing(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    maxRadius: number,
    color: string,
    progress: number,
    lineWidth = 6
  ) {
    if (progress < 0 || progress >= 1) return;
    const radius = maxRadius * (0.18 + 0.82 * progress);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.strokeStyle = hexToRgba(color, (1 - progress) * 0.55);
    ctx.lineWidth = Math.max(1, lineWidth * (1 - progress));
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawEchoes(
    c: FullTrackFrameCtx,
    frame: FrameRecord | null,
    count: number,
    offsetStep: number,
    alpha: number,
    opts: ZoomedCoverOptions,
    filter: string
  ) {
    if (!frame?.bitmap) return;
    for (let i = 0; i < count; i++) {
      const dir = i % 2 === 0 ? 1 : -1;
      const tier = Math.floor(i / 2) + 1;
      const offset = offsetStep * tier * dir;
      this.drawZoomedCover(c.ctx, frame, c.w, c.h, c.isMirrored, {
        ...opts,
        dx: offset,
        dy: dir * offsetStep * 0.25 * tier,
        alpha: alpha * Math.pow(0.62, i),
        composite: 'screen',
        filter,
      });
    }
  }

  private drawImpactFlash(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    accentColor: string,
    dt: number
  ) {
    if (dt < 0 || dt > 380) return;
    if (dt < 90) {
      const alpha = 0.85 * (1 - dt / 90);
      ctx.save();
      ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
    const p = dt / 380;
    const cx = w / 2;
    const cy = h * 0.46;
    const maxR = Math.hypot(w, h) * 0.58;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.strokeStyle = hexToRgba(accentColor, (1 - p) * 0.85);
    ctx.lineWidth = 2 + 14 * (1 - p);
    ctx.beginPath();
    ctx.arc(cx, cy, 40 + maxR * Math.sin(p * Math.PI * 0.5), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawTitleSlam(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    title: string,
    subtitle: string,
    accentColor: string,
    dt: number,
    impactIndex: number
  ) {
    if (dt < 0 || dt > 1050) return;
    const minDim = Math.min(w, h);
    const fontSize = Math.max(54, Math.min(minDim * 0.19, 190));
    const fadeIn = clamp01(dt / 150);
    const fadeOut = dt > 860 ? clamp01(1 - (dt - 860) / 190) : 1;
    const alpha = fadeIn * fadeOut;
    if (alpha <= 0.01) return;

    const slamEase = 1 - Math.pow(1 - fadeIn, 3);
    const scale = 1.85 - 0.85 * slamEase;
    const cx = w / 2;
    const cy = h * 0.46;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${fontSize}px "Bebas Neue", Impact, "Arial Narrow", sans-serif`;
    ctx.lineJoin = 'round';

    const jitter = dt < 110 ? (1 - dt / 110) * 10 : 0;
    if (jitter > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = 'rgba(255, 40, 70, 0.8)';
      ctx.fillText(title, -jitter, 0);
      ctx.fillStyle = 'rgba(40, 220, 255, 0.8)';
      ctx.fillText(title, jitter, 0);
      ctx.restore();
    }

    ctx.lineWidth = Math.max(4, fontSize * 0.055);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.88)';
    ctx.strokeText(title, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(title, 0, 0);

    const barW = Math.min(w * 0.46, fontSize * Math.max(2, title.length) * 0.58);
    const barH = Math.max(4, fontSize * 0.045);
    const barY = fontSize * 0.58;
    const barIn = clamp01((dt - 60) / 220);
    ctx.fillStyle = accentColor;
    ctx.fillRect(-(barW * barIn) / 2, barY, barW * barIn, barH);

    const subIn = clamp01((dt - 110) / 200);
    if (subIn > 0) {
      ctx.globalAlpha = alpha * subIn;
      ctx.font = `${Math.max(13, fontSize * 0.14)}px "Share Tech Mono", "Courier New", monospace`;
      ctx.fillStyle = accentColor;
      const suffix = impactIndex > 0 ? ` · HIT ${impactIndex + 1}` : '';
      ctx.fillText(`// ${subtitle}${suffix}`, 0, barY + barH + fontSize * 0.19);
    }
    ctx.restore();
  }

  private drawBuildCaption(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    text: string,
    accentColor: string,
    progress: number,
    dt: number
  ) {
    if (progress < 0 || progress > 1) return;
    const fade = Math.min(1, Math.sin(progress * Math.PI) * 2.2);
    if (fade <= 0.01) return;
    const fontSize = Math.max(26, Math.min(w * 0.06, 58));
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${fontSize}px "Bebas Neue", Impact, "Arial Narrow", sans-serif`;
    ctx.lineJoin = 'round';
    const pulse = 1 + Math.sin(dt * 0.02) * 0.03;
    const jitter = Math.sin(dt * 0.045) * 3;
    ctx.translate(w / 2, h * 0.2);
    ctx.scale(pulse, pulse);
    const chromatic = (1 - progress) * 8 + 2;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = 'rgba(255, 70, 70, 0.65)';
    ctx.fillText(text, -chromatic + jitter, 0);
    ctx.fillStyle = 'rgba(70, 220, 255, 0.65)';
    ctx.fillText(text, chromatic - jitter, 0);
    ctx.restore();
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)';
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, 0, 0);
    const barW = fontSize * text.length * 0.42;
    ctx.fillStyle = accentColor;
    ctx.fillRect(-barW / 2, fontSize * 0.62, barW, 3);
    ctx.restore();
  }

  private drawEditHud(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    profile: FullTrackEditProfile,
    progress: number,
    alpha: number
  ) {
    if (alpha <= 0.01) return;
    const accent = profile.accentColor;
    const inset = Math.max(14, Math.min(26, Math.min(w, h) * 0.035));
    const len = Math.min(36, Math.min(w, h) * 0.06);
    ctx.save();
    ctx.globalAlpha = clamp01(alpha);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(inset, inset + len);
    ctx.lineTo(inset, inset);
    ctx.lineTo(inset + len, inset);
    ctx.moveTo(w - inset - len, inset);
    ctx.lineTo(w - inset, inset);
    ctx.lineTo(w - inset, inset + len);
    ctx.moveTo(inset, h - inset - len);
    ctx.lineTo(inset, h - inset);
    ctx.lineTo(inset + len, h - inset);
    ctx.moveTo(w - inset - len, h - inset);
    ctx.lineTo(w - inset, h - inset);
    ctx.lineTo(w - inset, h - inset - len);
    ctx.stroke();

    ctx.font = `${Math.max(10, Math.min(13, w * 0.012))}px "Share Tech Mono", "Courier New", monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = accent;
    ctx.fillText(`${profile.title} // ${profile.subtitle}`, inset + len + 10, inset + 4);

    const barY = h - inset + 2;
    const barW = w - inset * 2;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fillRect(inset, barY, barW, 3);
    ctx.fillStyle = accent;
    ctx.fillRect(inset, barY, barW * clamp01(progress), 3);
    ctx.restore();
  }

  // ---------------------------------------------------------------
  // STYLE 1: GHOST (void) - cold void trails, blue wash, pulse rings
  // ---------------------------------------------------------------
  // ---------------------------------------------------------------
  // STYLE 1: GHOST TRAILS (void) - cold hollow drop, ghost-cut residue
  //   intro   : slow void dive, sonar rings on intro pulses
  //   groove 1: snap-zoom cuts, previous-shot ghost residue, kick RGB
  //   bridge  : hollow dark push-in -> riser glitch build
  //   groove 2: short strobe burst, heavier shake + split
  //   outro   : cold slow-mo settle
  // ---------------------------------------------------------------
  private renderGhostFrame(c: FullTrackFrameCtx) {
    const { ctx, profile, frames, w, h, elapsed, totalDuration, isMirrored, eyeFocus, pattern } = c;
    const latest = c.latest;
    if (!latest) return;
    const accent = profile.accentColor;
    const deep = '#4f46e5';
    const drop = profile.dropTime;
    const groove1 = profile.grooves[0];
    const groove2 = profile.grooves[1];
    const bridgeEnd = groove2?.start ?? profile.outroStart;
    const activeGroove = profile.grooves.find((g) => elapsed >= g.start && elapsed < g.end);

    if (activeGroove) {
      const isSecond = groove2 != null && activeGroove === groove2;
      const intensity = activeGroove.intensity ?? 1;
      const { cutIdx, cutElapsed, cutDuration } = getCutState(activeGroove.cuts, elapsed, activeGroove.end);
      const isClose = cutIdx % 2 === 0;
      const cutProgress = clamp01(cutElapsed / cutDuration);
      const kick = getKickState(activeGroove.kicks, elapsed);
      const kickSince = kick.idx >= 0 ? kick.dt : 999;
      const kickPulse = kickSince < 170 ? Math.pow(1 - kickSince / 170, 2) * intensity : 0;
      const frame = pickCutFrame(frames, cutIdx, cutElapsed, cutDuration, pattern, cutIdx % 3) || latest;

      // Smooth snap zoom-out at cut start, then gentle drift
      const snap = easeOutCubic(clamp01(cutElapsed / 160));
      const zoomStart = isClose ? (isSecond ? 1.62 : 1.5) : (isSecond ? 1.16 : 1.13);
      const zoomOut = isClose ? (isSecond ? 0.34 : 0.26) : (isSecond ? 0.03 : 0.02);
      const scale = zoomStart - snap * zoomOut
        - cutProgress * (isClose ? 0.03 : -0.03)
        + kickPulse * (isClose ? 0.05 : 0.028) * intensity;
      const focusX = isClose ? eyeFocus.x : w / 2;
      const focusY = isClose ? eyeFocus.y : h / 2;

      let shakeX = 0;
      let shakeY = 0;
      if (kickSince < 60 && kick.idx >= 0) {
        const sign = kick.idx % 2 === 0 ? 1 : -1;
        const amp = (isSecond ? 20 : 12) * intensity;
        const falloff = kickSince < 30 ? 1 : 0.25;
        shakeX = sign * amp * falloff;
        shakeY = -sign * amp * 0.8 * falloff;
      }

      const invertHit = !isSecond && cutIdx % 6 === 5 && cutElapsed < 42;
      const baseFilter = invertHit
        ? 'invert(100%) contrast(140%) brightness(104%)'
        : isSecond
        ? 'contrast(142%) brightness(96%) saturate(124%)'
        : 'contrast(136%) brightness(92%) saturate(112%)';
      const baseOpts: ZoomedCoverOptions = { scale, focusX, focusY, shakeX, shakeY, filter: baseFilter };

      this.drawZoomedCover(ctx, frame, w, h, isMirrored, baseOpts);

      // Ghost residue from the previous cut smears across the cut boundary
      if (cutIdx > 0 && cutElapsed < 100 && !invertHit) {
        const prevFrame = pickCutFrame(frames, cutIdx - 1, cutDuration * 0.9, cutDuration, pattern, (cutIdx - 1) % 3);
        const residue = 1 - cutElapsed / 100;
        const dir = cutIdx % 2 === 0 ? 1 : -1;
        this.drawZoomedCover(ctx, prevFrame, w, h, isMirrored, {
          scale: scale * 1.06,
          focusX,
          focusY,
          dx: dir * 24,
          dy: dir * 6,
          alpha: 0.36 * residue,
          composite: 'screen',
          filter: 'grayscale(70%) contrast(140%) brightness(135%)',
        });
        this.drawZoomedCover(ctx, prevFrame, w, h, isMirrored, {
          scale: scale * 1.12,
          focusX,
          focusY,
          dx: dir * 46,
          dy: dir * 10,
          alpha: 0.16 * residue,
          composite: 'screen',
          filter: 'grayscale(90%) contrast(150%) brightness(140%)',
        });
      }

      // RGB split on kicks
      if (kickSince < 150) {
        const split = Math.pow(1 - kickSince / 150, 1.3) * (isSecond ? 20 : 14) * intensity;
        const alpha = Math.pow(1 - kickSince / 150, 1.4) * 0.42;
        this.drawZoomedCover(ctx, frame, w, h, isMirrored, {
          ...baseOpts, dx: -split, alpha, composite: 'screen',
          filter: 'hue-rotate(65deg) contrast(150%) brightness(122%)',
        });
        this.drawZoomedCover(ctx, frame, w, h, isMirrored, {
          ...baseOpts, dx: split, alpha, composite: 'screen',
          filter: 'hue-rotate(-65deg) contrast(150%) brightness(122%)',
        });
      }

      // Hollow sonar ring on every 4th kick
      if (kick.idx >= 0 && kick.idx % 4 === 0 && kickSince < 420) {
        this.drawPulseRing(ctx, eyeFocus.x, eyeFocus.y, Math.min(w, h) * 0.46, accent, kickSince / 420, 2.5);
      }

      this.drawSynthWash(ctx, w, h, accent, isSecond ? '#7c3aed' : deep, (isSecond ? 0.2 : 0.16) + kickPulse * 0.1);
      this.drawColorWash(ctx, w, h, accent, 0.12 + kickPulse * 0.08, 'soft-light');
      this.drawVignette(ctx, w, h, isSecond ? 0.46 : 0.5);

      if (cutElapsed < 40) {
        const flashMax = isSecond ? 0.22 : 0.14;
        ctx.save();
        ctx.fillStyle = `rgba(255, 255, 255, ${flashMax * (1 - cutElapsed / 40)})`;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
    } else if (elapsed < drop) {
      // VOID DIVE: cold slow push-in with sonar rings on intro pulses
      const progress = clamp01(elapsed / Math.max(1, drop));
      const riser = clamp01((elapsed - (drop - 320)) / 320);
      const lastPulse = this.getLastKickIndex(profile.introPulses, elapsed);
      let bump = 0;
      if (lastPulse >= 0) {
        const dtPulse = elapsed - profile.introPulses[lastPulse];
        if (dtPulse < 160) bump = (1 - dtPulse / 160) * 0.03;
      }
      this.drawSlowMo(c, 0.42, {
        scale: 1.03 + progress * 0.17 + bump + riser * riser * 0.06,
        focusX: eyeFocus.x,
        focusY: eyeFocus.y,
        filter: `contrast(${Math.round(118 + progress * 12 + riser * 10)}%) brightness(${Math.round(82 + progress * 8 + riser * 10)}%) saturate(${Math.round(70 + progress * 22 + riser * 20)}%)`,
      });
      for (const pulse of profile.introPulses) {
        const dt = elapsed - pulse;
        if (dt >= 0 && dt < 800) {
          this.drawPulseRing(ctx, eyeFocus.x, eyeFocus.y, Math.min(w, h) * 0.42, accent, dt / 800, 4);
        }
      }
      this.drawSynthWash(ctx, w, h, accent, deep, 0.08 + progress * 0.14 + riser * 0.08);
      this.drawVignette(ctx, w, h, 0.48 + progress * 0.16);
      if (riser > 0 && Math.floor(elapsed / 45) % 2 === 0) {
        ctx.save();
        ctx.fillStyle = `rgba(255, 255, 255, ${0.04 + riser * 0.14})`;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
    } else if (elapsed < groove1.start) {
      // Drop hero gap: slow-mo pop with chromatic split
      const t = clamp01((elapsed - drop) / Math.max(1, groove1.start - drop));
      const pair = getFramePairAtTime(frames, c.sessionStartTime + elapsed * 0.5);
      const frame = pair.a || latest;
      const gapScale = 1.36 - t * 0.14;
      this.drawZoomedCover(ctx, frame, w, h, isMirrored, {
        scale: gapScale, focusX: eyeFocus.x, focusY: eyeFocus.y,
        filter: 'contrast(140%) brightness(96%) saturate(120%)',
      });
      const gapSplit = 12 * (1 - t * 0.5);
      this.drawZoomedCover(ctx, frame, w, h, isMirrored, {
        scale: gapScale, focusX: eyeFocus.x, focusY: eyeFocus.y, dx: -gapSplit,
        alpha: 0.36 * (1 - t * 0.5), composite: 'screen',
        filter: 'hue-rotate(70deg) contrast(150%) brightness(122%)',
      });
      this.drawZoomedCover(ctx, frame, w, h, isMirrored, {
        scale: gapScale, focusX: eyeFocus.x, focusY: eyeFocus.y, dx: gapSplit,
        alpha: 0.36 * (1 - t * 0.5), composite: 'screen',
        filter: 'hue-rotate(-70deg) contrast(150%) brightness(122%)',
      });
      this.drawSynthWash(ctx, w, h, accent, '#38bdf8', 0.22);
      this.drawVignette(ctx, w, h, 0.5);
    } else if (elapsed < bridgeEnd) {
      // BRIDGE: hollow dark push-in -> riser glitch build
      const span = Math.max(1, bridgeEnd - groove1.end);
      const prog = clamp01((elapsed - groove1.end) / span);
      const dark = clamp01(prog / 0.75);
      const riserStart = bridgeEnd - 500;
      const riser = clamp01((elapsed - riserStart) / 500);
      const slowOptions: ZoomedCoverOptions = {
        scale: 1.12 + dark * 0.14 + riser * riser * 0.16 + Math.sin(elapsed * 0.02) * 0.006,
        focusX: eyeFocus.x,
        focusY: eyeFocus.y,
        shakeX: Math.sin(elapsed * 0.085) * riser * 6,
        shakeY: Math.cos(elapsed * 0.11) * riser * 5,
        filter: `contrast(${Math.round(126 + dark * 10 + riser * 10)}%) brightness(${Math.round(88 - dark * 14 + riser * 20)}%) saturate(${Math.round(88 - dark * 45 + riser * 65)}%)`,
      };
      this.drawSlowMo(c, 0.32, slowOptions);

      // Sparse hits in the quiet bridge
      for (const hit of [14990, 15640]) {
        const dt = elapsed - hit;
        if (dt >= 0 && dt < 700) {
          this.drawPulseRing(ctx, eyeFocus.x, eyeFocus.y, Math.min(w, h) * 0.4, accent, dt / 700, 3);
        }
      }

      if (riser > 0) {
        const period = Math.max(120, 420 - riser * 320);
        const within = (elapsed - riserStart) % period;
        if (within < 55) {
          const pair = getFramePairAtTime(frames, c.sessionStartTime + elapsed * 0.32);
          const gf = pair.a || latest;
          const offset = 5 + riser * 16;
          this.drawZoomedCover(ctx, gf, w, h, isMirrored, {
            ...slowOptions, dx: -offset, alpha: 0.3 + riser * 0.22, composite: 'screen',
            filter: 'hue-rotate(70deg) contrast(160%) brightness(130%)',
          });
          this.drawZoomedCover(ctx, gf, w, h, isMirrored, {
            ...slowOptions, dx: offset, alpha: 0.3 + riser * 0.22, composite: 'screen',
            filter: 'hue-rotate(-70deg) contrast(160%) brightness(130%)',
          });
          this.drawColorWash(ctx, w, h, '#ffffff', 0.05 + riser * 0.1, 'screen');
        }
      }

      this.drawSynthWash(ctx, w, h, accent, '#312e81', 0.16 + riser * 0.12);
      this.drawVignette(ctx, w, h, 0.52 + dark * 0.16);

      const remain = bridgeEnd - elapsed;
      if (remain < 240 && remain > 0) {
        const rise = 1 - remain / 240;
        if (Math.floor(elapsed / 45) % 2 === 0) {
          ctx.save();
          ctx.fillStyle = `rgba(255, 255, 255, ${0.06 + rise * 0.18})`;
          ctx.fillRect(0, 0, w, h);
          ctx.restore();
        }
      }
    } else {
      // OUTRO: cold slow-mo settle
      const t = clamp01((elapsed - profile.outroStart) / Math.max(1, totalDuration - profile.outroStart));
      const smooth = 0.5 - 0.5 * Math.cos(Math.PI * t);
      this.drawSlowMo(c, 0.8, {
        scale: 1.08 - smooth * 0.06,
        focusX: eyeFocus.x,
        focusY: eyeFocus.y,
        filter: `contrast(${Math.round(134 - smooth * 30)}%) brightness(${Math.round(94 + smooth * 6)}%) saturate(${Math.round(110 - smooth * 10)}%)`,
      });
      this.drawColorWash(ctx, w, h, accent, 0.12 * (1 - smooth), 'soft-light');
      this.drawVignette(ctx, w, h, 0.42 * (1 - smooth));
    }
  }

  // ---------------------------------------------------------------
  // STYLE 2: SNAPS (worth_it) - warm heartbeat build, hard snaps
  // ---------------------------------------------------------------
  private renderSnapsFrame(c: FullTrackFrameCtx) {
    const { ctx, profile, frames, w, h, elapsed, totalDuration, isMirrored, eyeFocus, pattern } = c;
    const latest = c.latest;
    if (!latest) return;
    const accent = profile.accentColor;
    const groove = profile.grooves.find((g) => elapsed >= g.start && elapsed < g.end);
    const buildCaption = profile.buildCaption;

    if (groove) {
      const intensity = groove.intensity ?? 1;
      const { cutIdx, cutElapsed, cutDuration } = getCutState(groove.cuts, elapsed, groove.end);
      const isClose = cutIdx % 2 === 0;
      const cutProgress = clamp01(cutElapsed / cutDuration);
      const kick = getKickState(groove.kicks, elapsed);
      const kickSince = kick.idx >= 0 ? kick.dt : 999;
      const kickPulse = kickSince < 160 ? Math.pow(1 - kickSince / 160, 2) : 0;
      const frame = pickCutFrame(frames, cutIdx, cutElapsed, cutDuration, pattern, cutIdx % 3) || latest;

      const scale = isClose
        ? 1.62 - cutProgress * 0.14 + kickPulse * 0.06 * intensity
        : 1.06 + cutProgress * 0.06 + kickPulse * 0.04 * intensity;
      const focusX = isClose ? eyeFocus.x : w / 2;
      const focusY = isClose ? eyeFocus.y : h / 2;

      let shakeX = 0;
      let shakeY = 0;
      if (kickSince < 70 && kick.idx >= 0) {
        const sign = kick.idx % 2 === 0 ? 1 : -1;
        const amp = 14 * intensity;
        const falloff = kickSince < 35 ? 1 : 0.25;
        shakeX = sign * amp * falloff;
        shakeY = -sign * amp * 0.8 * falloff;
      }

      const isFlashFrame = cutElapsed < 45;
      const mainFilter = isFlashFrame
        ? 'contrast(200%) brightness(150%) saturate(130%)'
        : 'contrast(132%) brightness(96%) saturate(112%) hue-rotate(-6deg)';

      this.drawZoomedCover(ctx, frame, w, h, isMirrored, {
        scale, focusX, focusY, shakeX, shakeY, filter: mainFilter,
      });

      if (intensity >= 0.9 && kickSince < 110) {
        const split = Math.pow(1 - kickSince / 110, 1.2) * 12;
        const alpha = Math.pow(1 - kickSince / 110, 1.4) * 0.42;
        this.drawZoomedCover(ctx, frame, w, h, isMirrored, {
          scale, focusX, focusY, shakeX, shakeY, dx: -split, alpha, composite: 'screen',
          filter: 'hue-rotate(70deg) contrast(150%) brightness(118%)',
        });
        this.drawZoomedCover(ctx, frame, w, h, isMirrored, {
          scale, focusX, focusY, shakeX, shakeY, dx: split, alpha, composite: 'screen',
          filter: 'hue-rotate(-70deg) contrast(150%) brightness(118%)',
        });
      }

      this.drawColorWash(ctx, w, h, accent, 0.14 * intensity + kickPulse * 0.1 * intensity, 'soft-light');
      this.drawVignette(ctx, w, h, 0.42);

      if (kickSince < 90) {
        const flashAlpha = Math.pow(1 - kickSince / 90, 2) * 0.16 * intensity;
        ctx.save();
        ctx.fillStyle = `rgba(255, 236, 210, ${flashAlpha})`;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
    } else if (elapsed < profile.dropTime) {
      const progress = clamp01(elapsed / Math.max(1, profile.dropTime));
      const buildEase = progress * progress;
      const lastPulse = this.getLastKickIndex(profile.introPulses, elapsed);
      let beatBump = 0;
      if (lastPulse >= 0) {
        const dtPulse = elapsed - profile.introPulses[lastPulse];
        if (dtPulse < 150) beatBump = (1 - dtPulse / 150) * 0.045;
      }
      const opts: ZoomedCoverOptions = {
        scale: 1.02 + buildEase * 0.16 + beatBump,
        focusX: eyeFocus.x,
        focusY: eyeFocus.y,
        filter: `contrast(${Math.round(116 + progress * 14)}%) brightness(${Math.round(86 - progress * 8)}%) saturate(94%)`,
      };
      this.drawSlowMo(c, 0.5, opts);
      this.drawColorWash(ctx, w, h, accent, 0.1 + progress * 0.12, 'soft-light');
      this.drawVignette(ctx, w, h, 0.4 + progress * 0.2);

      for (let i = 0; i < profile.introPulses.length; i++) {
        const dt = elapsed - profile.introPulses[i];
        if (dt >= 0 && dt < 650) {
          const strong = i >= profile.introPulses.length - 3;
          this.drawPulseRing(
            ctx, eyeFocus.x, eyeFocus.y, Math.min(w, h) * (strong ? 0.46 : 0.34),
            accent, dt / 650, strong ? 7 : 4
          );
        }
      }

      if (buildCaption && elapsed >= buildCaption.start && elapsed <= buildCaption.end) {
        const capProgress = clamp01((elapsed - buildCaption.start) / Math.max(1, buildCaption.end - buildCaption.start));
        this.drawBuildCaption(ctx, w, h, buildCaption.text, accent, capProgress, elapsed - buildCaption.start);
      }
    } else {
      const t = clamp01((elapsed - profile.outroStart) / Math.max(1, totalDuration - profile.outroStart));
      this.drawSlowMo(c, 0.75, {
        scale: 1.03 - t * 0.03,
        focusX: eyeFocus.x,
        focusY: eyeFocus.y,
        filter: `contrast(${Math.round(124 - t * 18)}%) brightness(${Math.round(90 + t * 6)}%) saturate(104%)`,
      });
      this.drawVignette(ctx, w, h, 0.3 * (1 - t));
    }
  }

  // ---------------------------------------------------------------
  // STYLE 3: MANGA (bare_minimum) - hard B&W anime cuts, negative
  // impact frames, ink speed lines, punch zooms, red accent
  // ---------------------------------------------------------------
  private drawMangaSpeedLines(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    maxR: number,
    color: string,
    alpha: number,
    seed: number,
    inward: number
  ) {
    if (alpha <= 0.01) return;
    const lineCount = 64;
    ctx.save();
    ctx.strokeStyle = color;
    for (let i = 0; i < lineCount; i++) {
      const h1 = Math.abs(Math.sin(i * 127.1 + seed * 311.7) * 43758.5453) % 1;
      const h2 = Math.abs(Math.sin(i * 269.5 + seed * 183.3) * 24634.6345) % 1;
      const h3 = Math.abs(Math.sin(i * 419.2 + seed * 71.9) * 13758.5453) % 1;
      const angle = (i / lineCount) * Math.PI * 2 + (h1 - 0.5) * 0.16;
      const inner = maxR * (0.4 + h2 * 0.32) * (1 - clamp01(inward) * 0.22);
      const outer = maxR * 1.2;
      ctx.globalAlpha = clamp01(alpha * (0.55 + h1 * 0.45));
      ctx.lineWidth = Math.max(1, (1.2 + h3 * 3.4) * (maxR / 620));
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
      ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
      ctx.stroke();
    }
    ctx.restore();
  }

  private renderMangaFrame(c: FullTrackFrameCtx) {
    const { ctx, profile, frames, w, h, elapsed, totalDuration, isMirrored, eyeFocus, pattern, state } = c;
    const latest = c.latest;
    if (!latest) return;
    const mainGroove = profile.grooves[0];
    const preGroove = profile.preGrooves?.[0];
    const activeGroove = preGroove && elapsed >= preGroove.start && elapsed < preGroove.end
      ? preGroove
      : (mainGroove && elapsed >= mainGroove.start && elapsed < mainGroove.end ? mainGroove : null);
    const maxR = Math.hypot(w, h) * 0.55;

    if (activeGroove) {
      const intensity = activeGroove.intensity ?? 1;
      const { cutIdx, cutElapsed, cutDuration } = getCutState(activeGroove.cuts, elapsed, activeGroove.end);
      const isClose = cutIdx % 2 === 0;
      const cutProgress = clamp01(cutElapsed / cutDuration);
      const kick = getKickState(activeGroove.kicks, elapsed);
      const kickSince = kick.idx >= 0 ? kick.dt : 999;
      const kickPulse = kickSince < 170 ? Math.pow(1 - kickSince / 170, 2) : 0;
      const frame = pickCutFrame(frames, cutIdx, cutElapsed, cutDuration, pattern, cutIdx % 3) || latest;

      // Hard snap zoom-out on every cut (fast ease-out, then gentle drift)
      const snap = easeOutCubic(clamp01(cutElapsed / 150));
      const baseScale = isClose
        ? 1.42 - 0.28 * snap - 0.045 * cutProgress
        : 1.15 - 0.1 * snap + 0.025 * cutProgress;
      const scale = baseScale + kickPulse * (isClose ? 0.055 : 0.03) * intensity;
      const focusX = isClose ? eyeFocus.x : w / 2;
      const focusY = isClose ? eyeFocus.y : h / 2;

      let shakeX = 0;
      let shakeY = 0;
      if (kickSince < 65 && kick.idx >= 0) {
        const sign = kick.idx % 2 === 0 ? 1 : -1;
        const amp = 15 * intensity;
        const falloff = kickSince < 32 ? 1 : 0.3;
        shakeX = sign * amp * falloff;
        shakeY = -sign * amp * 0.75 * falloff;
      }

      // Negative impact frames: every 4th cut opens on a full inverted frame
      const negWindow = isClose ? 62 : 48;
      const negFrame = cutIdx % 4 === 3 && cutElapsed < negWindow;
      const negFade = negFrame ? 1 - cutElapsed / negWindow : 0;
      const filter = negFrame
        ? `grayscale(100%) invert(100%) contrast(${Math.round(175 + negFade * 30)}%) brightness(105%)`
        : `grayscale(100%) contrast(172%) brightness(${Math.round(93 + kickPulse * 12)}%)`;

      this.drawZoomedCover(ctx, frame, w, h, isMirrored, {
        scale,
        focusX,
        focusY,
        shakeX,
        shakeY,
        filter,
      });

      // Kick hit: white flash; every 3rd kick gets a heavy flash + black ink speed lines
      const strongKick = kick.idx >= 0 && kick.idx % 3 === 0;
      if (kickSince < 80) {
        const flashStrength = strongKick ? 0.5 : 0.16;
        const flashAlpha = Math.pow(1 - kickSince / 80, 1.8) * flashStrength * intensity;
        ctx.save();
        ctx.fillStyle = `rgba(255, 255, 255, ${flashAlpha})`;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
        if (strongKick) {
          this.drawMangaSpeedLines(
            ctx, focusX, focusY, maxR, '#000000',
            Math.pow(1 - kickSince / 80, 1.4) * 0.42 * intensity, cutIdx * 7 + kick.idx, kickSince / 80
          );
        }
      }

      // Ink speed lines on every close-up cut start
      if (isClose && cutElapsed < 110) {
        this.drawMangaSpeedLines(
          ctx, focusX, focusY, maxR, '#000000',
          0.34 * (1 - cutElapsed / 110) * intensity, cutIdx + 3, cutElapsed / 110
        );
      }

      // Negative frame gets white focus lines + trailing white bloom
      if (negFrame) {
        this.drawMangaSpeedLines(
          ctx, focusX, focusY, maxR, '#ffffff', negFade * 0.8, cutIdx + 11, cutElapsed / negWindow
        );
      } else if (cutIdx % 4 === 3 && cutElapsed >= negWindow && cutElapsed < negWindow + 80) {
        const bloom = 1 - (cutElapsed - negWindow) / 80;
        ctx.save();
        ctx.fillStyle = `rgba(255, 255, 255, ${bloom * 0.32})`;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }

      this.drawVignette(ctx, w, h, 0.5);
      state.lastFrame = frame;
    } else if (mainGroove && elapsed >= mainGroove.end) {
      const t = clamp01((elapsed - profile.outroStart) / Math.max(1, totalDuration - profile.outroStart));
      const smooth = 0.5 - 0.5 * Math.cos(Math.PI * t);
      this.drawSlowMo(c, 0.8, {
        scale: 1.06 - smooth * 0.06,
        focusX: eyeFocus.x,
        focusY: eyeFocus.y,
        filter: `grayscale(${Math.round((1 - smooth) * 100)}%) saturate(${Math.round(smooth * 100)}%) contrast(${Math.round(172 - smooth * 72)}%) brightness(${Math.round(93 + smooth * 7)}%)`,
      });
      state.lastFrame = latest;
    } else if (preGroove && mainGroove && elapsed >= preGroove.end && elapsed < mainGroove.start) {
      // Pre-drop build: monochrome push-in, rising ink lines, strobing negative frames
      const t = clamp01((elapsed - preGroove.end) / Math.max(1, mainGroove.start - preGroove.end));
      const remain = mainGroove.start - elapsed;
      const strobe = remain < 360 && Math.floor(elapsed / 60) % 2 === 0;
      this.drawSlowMo(c, 0.5, {
        scale: 1.1 + t * 0.22,
        focusX: eyeFocus.x,
        focusY: eyeFocus.y,
        shakeX: Math.sin(elapsed * 0.085) * t * 6,
        shakeY: Math.cos(elapsed * 0.11) * t * 5,
        filter: strobe
          ? 'grayscale(100%) invert(100%) contrast(195%) brightness(108%)'
          : `grayscale(100%) contrast(${Math.round(160 + t * 40)}%) brightness(${Math.round(96 - t * 10)}%)`,
      });
      this.drawMangaSpeedLines(
        ctx, eyeFocus.x, eyeFocus.y, maxR, strobe ? '#ffffff' : '#000000',
        (0.18 + t * 0.5) * (strobe ? 0.9 : 1), 5, t
      );
      this.drawVignette(ctx, w, h, 0.5 + t * 0.25);
      state.lastFrame = latest;
    } else {
      // Opening lead-in before pre-groove starts
      const t = preGroove ? clamp01(elapsed / Math.max(1, preGroove.start)) : 0;
      this.drawSlowMo(c, 0.55, {
        scale: 1.16 - t * 0.1,
        focusX: eyeFocus.x,
        focusY: eyeFocus.y,
        filter: `grayscale(100%) contrast(${Math.round(165 + t * 10)}%) brightness(${Math.round(92 + t * 2)}%)`,
      });
      this.drawMangaSpeedLines(ctx, eyeFocus.x, eyeFocus.y, maxR, '#000000', 0.22 * (0.5 + t * 0.5), 9, t);
      this.drawVignette(ctx, w, h, 0.48);
      state.lastFrame = latest;
    }
  }

  // ---------------------------------------------------------------
  // STYLE 4: METAMORPHOSIS (metamorphosis) - cinematic transformation
  //   0.0s  - 10.1s : DORMANT       smooth cool slow-mo, pulse rings
  //   10.1s - 23.1s : AWAKENING     beat-synced slow-mo cuts, color returns
  //   23.1s - 33.8s : QUIET         near-monochrome deep slow-mo, sparse pulses
  //   33.8s - 35.0s : RISER         push-in, chromatic split, flicker build
  //   35.0s - 64.5s : METAMORPHOSIS vivid violet/cyan cut groove + echoes
  //   64.5s - end   : OUTRO         slow-mo fade back to natural color
  // ---------------------------------------------------------------
  private renderStrobeFrame(c: FullTrackFrameCtx) {
    const { ctx, profile, frames, w, h, elapsed, totalDuration, isMirrored, eyeFocus, pattern } = c;
    const latest = c.latest;
    if (!latest) return;
    const accent = profile.accentColor;
    const ice = '#38bdf8';
    const mainGroove = profile.grooves[0];
    const preGroove = profile.preGrooves?.[0];
    const breakdownStart = profile.breakdownStart ?? preGroove?.end ?? profile.dropTime;
    const preStart = preGroove?.start ?? profile.dropTime;
    const riserStart = profile.dropTime - 1200;
    const activeGroove = preGroove && elapsed >= preGroove.start && elapsed < preGroove.end
      ? preGroove
      : (mainGroove && elapsed >= mainGroove.start && elapsed < mainGroove.end ? mainGroove : null);

    if (activeGroove) {
      const isPre = activeGroove === preGroove;
      const intensity = activeGroove.intensity ?? 1;
      const { cutIdx, cutElapsed, cutDuration } = getCutState(activeGroove.cuts, elapsed, activeGroove.end);
      const isClose = cutIdx % 2 === 0;
      const cutProgress = clamp01(cutElapsed / cutDuration);
      const kick = getKickState(activeGroove.kicks, elapsed);
      const kickSince = kick.idx >= 0 ? kick.dt : 999;
      const kickPulse = kickSince < 160 ? Math.pow(1 - kickSince / 160, 2) : 0;
      const frame = pickCutFrame(frames, cutIdx, cutElapsed, cutDuration, pattern, cutIdx % 3) || latest;

      // Smooth snap zoom-out at cut start, then gentle drift
      const snap = easeOutCubic(clamp01(cutElapsed / 170));
      const zoomStart = isClose ? (isPre ? 1.34 : 1.56) : (isPre ? 1.14 : 1.17);
      const zoomOut = isClose ? (isPre ? 0.22 : 0.28) : (isPre ? 0.06 : 0.09);
      const scale = zoomStart - snap * zoomOut - cutProgress * (isClose ? 0.02 : 0.01)
        + kickPulse * (isClose ? 0.045 : 0.025) * intensity;
      const focusX = isClose ? eyeFocus.x : w / 2;
      const focusY = isClose ? eyeFocus.y : h / 2;

      let shakeX = 0;
      let shakeY = 0;
      if (kickSince < 60 && kick.idx >= 0) {
        const sign = kick.idx % 2 === 0 ? 1 : -1;
        const amp = (isPre ? 8 : 13) * intensity;
        const falloff = kickSince < 30 ? 1 : 0.25;
        shakeX = sign * amp * falloff;
        shakeY = -sign * amp * 0.8 * falloff;
      }

      // Color returns during AWAKENING (cool desaturated -> full violet/cyan)
      const awaken = isPre ? clamp01((elapsed - preStart) / Math.max(1, activeGroove.end - preStart)) : 1;
      const invertHit = !isPre && cutIdx % 8 === 7 && cutElapsed < 50;
      const baseFilter = invertHit
        ? 'invert(100%) contrast(145%) brightness(104%)'
        : isPre
        ? `contrast(${Math.round(128 + awaken * 10)}%) brightness(${Math.round(94 + awaken * 4)}%) saturate(${Math.round(75 + awaken * 45)}%)`
        : 'contrast(138%) brightness(97%) saturate(122%)';
      const baseOpts: ZoomedCoverOptions = { scale, focusX, focusY, shakeX, shakeY, filter: baseFilter };

      // Subtle afterimage echoes on main-groove close-ups
      if (!isPre && isClose && !invertHit) {
        this.drawEchoes(c, frame, 2, 16, 0.18, baseOpts, 'grayscale(60%) contrast(140%) brightness(130%)');
      }

      this.drawZoomedCover(ctx, frame, w, h, isMirrored, baseOpts);

      // Chromatic split on kicks
      const splitWindow = isPre ? 80 : 110;
      if (kickSince < splitWindow) {
        const split = Math.pow(1 - kickSince / splitWindow, 1.3) * (isPre ? 8 : 16) * intensity;
        const alpha = Math.pow(1 - kickSince / splitWindow, 1.5) * (isPre ? 0.32 : 0.45);
        this.drawZoomedCover(ctx, frame, w, h, isMirrored, {
          ...baseOpts, dx: -split, alpha, composite: 'screen',
          filter: 'hue-rotate(75deg) contrast(150%) brightness(122%)',
        });
        this.drawZoomedCover(ctx, frame, w, h, isMirrored, {
          ...baseOpts, dx: split, alpha, composite: 'screen',
          filter: 'hue-rotate(-75deg) contrast(150%) brightness(122%)',
        });
      }

      if (isPre) {
        this.drawSynthWash(ctx, w, h, accent, '#5b8cff', 0.12 + kickPulse * 0.06 + awaken * 0.05);
      } else if (!isClose) {
        this.drawSynthWash(ctx, w, h, accent, ice, 0.15 + kickPulse * 0.08);
      } else {
        this.drawSynthWash(ctx, w, h, ice, accent, 0.13 + kickPulse * 0.06);
      }
      this.drawVignette(ctx, w, h, isPre ? 0.42 : 0.45);

      if (cutElapsed < 45) {
        const flashMax = isPre ? 0.12 : 0.2;
        ctx.save();
        ctx.fillStyle = `rgba(255, 255, 255, ${flashMax * (1 - cutElapsed / 45)})`;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
    } else if (elapsed < preStart) {
      // DORMANT: smooth cool slow-motion opening with pulse rings
      const progress = clamp01(elapsed / Math.max(1, preStart));
      const lastPulse = this.getLastKickIndex(profile.introPulses, elapsed);
      let bump = 0;
      if (lastPulse >= 0) {
        const dtPulse = elapsed - profile.introPulses[lastPulse];
        if (dtPulse < 160) bump = (1 - dtPulse / 160) * 0.035;
      }
      this.drawSlowMo(c, 0.4, {
        scale: 1.02 + progress * 0.16 + bump,
        focusX: eyeFocus.x,
        focusY: eyeFocus.y,
        filter: `contrast(${Math.round(122 + progress * 8)}%) brightness(${Math.round(88 + progress * 6)}%) saturate(${Math.round(72 + progress * 18)}%)`,
      });
      this.drawSynthWash(ctx, w, h, accent, '#5b8cff', 0.1 + progress * 0.1);
      this.drawVignette(ctx, w, h, 0.4 + progress * 0.12);
      for (const pulse of profile.introPulses) {
        const dt = elapsed - pulse;
        if (dt >= 0 && dt < 800) {
          this.drawPulseRing(ctx, eyeFocus.x, eyeFocus.y, Math.min(w, h) * 0.4, accent, dt / 800, 4);
        }
      }
    } else if (elapsed < breakdownStart) {
      this.drawSlowMo(c, 0.4, {
        scale: 1.16,
        focusX: eyeFocus.x,
        focusY: eyeFocus.y,
        filter: 'contrast(130%) brightness(92%) saturate(85%)',
      });
      this.drawVignette(ctx, w, h, 0.48);
    } else if (elapsed < profile.dropTime) {
      // QUIET breakdown -> RISER build
      const span = Math.max(1, profile.dropTime - breakdownStart);
      const prog = clamp01((elapsed - breakdownStart) / span);
      const riser = clamp01((elapsed - riserStart) / Math.max(1, profile.dropTime - riserStart));
      const quiet = 1 - riser;
      const roll = 1 - Math.abs(prog * 2 - 1);
      const sat = Math.round(65 - quiet * roll * 50 + riser * 80);
      const bright = Math.round(90 - roll * 12 + riser * 12);
      const contrast = Math.round(126 + roll * 14 + riser * 12);
      const slowOptions: ZoomedCoverOptions = {
        scale: 1.06 + prog * prog * 0.18 + riser * riser * 0.12 + Math.sin(elapsed * 0.02) * 0.006,
        focusX: eyeFocus.x,
        focusY: eyeFocus.y,
        shakeX: Math.sin(elapsed * 0.085) * riser * 6,
        shakeY: Math.cos(elapsed * 0.11) * riser * 5,
        filter: `saturate(${sat}%) contrast(${contrast}%) brightness(${bright}%)`,
      };
      this.drawSlowMo(c, 0.3, slowOptions);

      // Sparse quiet pulses from the ambient stabs
      const pulses = profile.breakdownPulses ?? [];
      for (const pulse of pulses) {
        const dt = elapsed - pulse;
        if (dt >= 0 && dt < 900) {
          this.drawPulseRing(ctx, eyeFocus.x, eyeFocus.y, Math.min(w, h) * 0.36, accent, dt / 900, 3);
        }
      }

      // Riser: accelerating chromatic glitch bursts
      if (riser > 0) {
        const period = Math.max(150, 650 - riser * 500);
        const within = (elapsed - riserStart) % period;
        if (within < 65) {
          const pair = getFramePairAtTime(frames, c.sessionStartTime + elapsed * 0.3);
          const gf = pair.a || latest;
          const offset = 4 + riser * 22;
          this.drawZoomedCover(ctx, gf, w, h, isMirrored, {
            ...slowOptions, dx: -offset, alpha: 0.3 + riser * 0.25, composite: 'screen',
            filter: 'hue-rotate(70deg) contrast(160%) brightness(130%)',
          });
          this.drawZoomedCover(ctx, gf, w, h, isMirrored, {
            ...slowOptions, dx: offset, alpha: 0.3 + riser * 0.25, composite: 'screen',
            filter: 'hue-rotate(-70deg) contrast(160%) brightness(130%)',
          });
          this.drawColorWash(ctx, w, h, '#ffffff', 0.05 + riser * 0.1, 'screen');
        }
      }

      this.drawSynthWash(ctx, w, h, accent, '#4c1d95', 0.08 + roll * 0.05 + riser * 0.14);
      this.drawVignette(ctx, w, h, 0.45 + roll * 0.22);

      const remain = profile.dropTime - elapsed;
      if (remain < 320 && remain > 0) {
        const rise = 1 - remain / 320;
        if (Math.floor(elapsed / 45) % 2 === 0) {
          ctx.save();
          ctx.fillStyle = `rgba(255, 255, 255, ${0.05 + rise * 0.2})`;
          ctx.fillRect(0, 0, w, h);
          ctx.restore();
        }
      }
    } else if (mainGroove && elapsed >= mainGroove.end) {
      // OUTRO: smooth slow-mo back to natural color
      const t = clamp01((elapsed - profile.outroStart) / Math.max(1, totalDuration - profile.outroStart));
      const smooth = 0.5 - 0.5 * Math.cos(Math.PI * t);
      this.drawSlowMo(c, 0.8, {
        scale: 1.06 - smooth * 0.06,
        focusX: eyeFocus.x,
        focusY: eyeFocus.y,
        filter: `contrast(${Math.round(136 - smooth * 36)}%) brightness(${Math.round(97 + smooth * 3)}%) saturate(${Math.round(118 - smooth * 18)}%)`,
      });
      this.drawSynthWash(ctx, w, h, accent, ice, 0.1 * (1 - smooth));
      this.drawVignette(ctx, w, h, 0.35 * (1 - smooth));
    } else {
      // METAMORPHOSIS drop gap: hero chromatic pop before cut grid starts
      const t = clamp01((elapsed - profile.dropTime) / Math.max(1, (mainGroove?.start ?? profile.dropTime) - profile.dropTime));
      const pair = getFramePairAtTime(frames, c.sessionStartTime + elapsed * 0.5);
      const frame = pair.a || latest;
      const gapScale = 1.3 - t * 0.12;
      this.drawZoomedCover(ctx, frame, w, h, isMirrored, {
        scale: gapScale,
        focusX: eyeFocus.x,
        focusY: eyeFocus.y,
        filter: 'contrast(142%) brightness(98%) saturate(125%)',
      });
      const gapSplit = 12 * (1 - t * 0.4);
      this.drawZoomedCover(ctx, frame, w, h, isMirrored, {
        scale: gapScale, focusX: eyeFocus.x, focusY: eyeFocus.y, dx: -gapSplit,
        alpha: 0.35 * (1 - t * 0.4), composite: 'screen',
        filter: 'hue-rotate(80deg) contrast(150%) brightness(120%)',
      });
      this.drawZoomedCover(ctx, frame, w, h, isMirrored, {
        scale: gapScale, focusX: eyeFocus.x, focusY: eyeFocus.y, dx: gapSplit,
        alpha: 0.35 * (1 - t * 0.4), composite: 'screen',
        filter: 'hue-rotate(-80deg) contrast(150%) brightness(120%)',
      });
      this.drawSynthWash(ctx, w, h, accent, '#38bdf8', 0.22);
      this.drawVignette(ctx, w, h, 0.5);
    }
  }

  private startFullTrackEdit(options: EditRenderOptions, profile: FullTrackEditProfile) {
    const { canvas, isMirrored = false, onComplete, onDropImpact } = options;
    const ctx = canvas.getContext('2d', { willReadFrequently: false });
    if (!ctx) return;

    const startTime = options.startTime ?? performance.now();
    const totalDuration = options.durationMs ?? profile.outroStart + 4000;
    const sessionStartTime = options.sessionStartTime ?? startTime;

    const state: FullTrackFrameState = {
      prevCutFrame: null,
      lastCutIdx: -1,
      lastFrame: null,
    };

    let dropFired = false;
    const targetWin = (canvas.ownerDocument && canvas.ownerDocument.defaultView) ? canvas.ownerDocument.defaultView : window;
    this.currentTargetWin = targetWin;
    let lastRenderTime = 0;

    const renderLoop = (now: number) => {
      if (!this.isRendering) return;
      const elapsed = now - startTime;

      if (elapsed >= profile.dropTime && !dropFired) {
        dropFired = true;
        onDropImpact();
      }

      const w = canvas.width;
      const h = canvas.height;
      ctx.save();
      ctx.fillStyle = '#050508';
      ctx.fillRect(0, 0, w, h);

      const frames = this.getValidSessionFrames(options, sessionStartTime);
      const latest = frames.length > 0 ? frames[frames.length - 1] : null;
      const liveEye = options.getCurrentEyeCenter ? options.getCurrentEyeCenter() : undefined;
      const eye = liveEye || options.eyeCenter;
      const eyeFocus = { x: eye ? eye.x * w : w / 2, y: eye ? eye.y * h : h * 0.40 };

      const frameCtx: FullTrackFrameCtx = {
        ctx,
        options,
        profile,
        frames,
        latest,
        w,
        h,
        elapsed,
        totalDuration,
        sessionStartTime,
        isMirrored,
        eyeFocus,
        pattern: CUT_SLOT_PATTERN,
        state,
      };

      if (latest) {
        if (profile.style === 'ghost') this.renderGhostFrame(frameCtx);
        else if (profile.style === 'snaps') this.renderSnapsFrame(frameCtx);
        else if (profile.style === 'manga') this.renderMangaFrame(frameCtx);
        else this.renderStrobeFrame(frameCtx);
      }

      for (let i = 0; i < profile.impacts.length; i++) {
        const dt = elapsed - profile.impacts[i];
        if (dt >= 0 && dt <= 1050) {
          this.drawImpactFlash(ctx, w, h, profile.accentColor, dt);
          this.drawTitleSlam(ctx, w, h, profile.title, profile.subtitle, profile.accentColor, dt, i);
        }
      }

      const hudAlpha = elapsed < profile.outroStart ? 1 : Math.max(0, 1 - (elapsed - profile.outroStart) / 600);
      if (hudAlpha > 0.01) {
        const fadeIn = clamp01(elapsed / 250);
        this.drawEditHud(ctx, w, h, profile, clamp01(elapsed / totalDuration), hudAlpha * fadeIn);
      }

      if (elapsed < 180) {
        ctx.fillStyle = `rgba(0, 0, 0, ${1 - clamp01(elapsed / 180)})`;
        ctx.fillRect(0, 0, w, h);
      }

      if (elapsed > totalDuration - 400) {
        const t = clamp01((elapsed - (totalDuration - 400)) / 400);
        ctx.fillStyle = `rgba(0, 0, 0, ${t * 0.92})`;
        ctx.fillRect(0, 0, w, h);
      }

      ctx.restore();

      if (elapsed >= totalDuration) {
        this.stop();
        onComplete();
      }
    };

    const onWorkerTick = (now: number) => {
      if (!this.isRendering) return;
      if (now - lastRenderTime < 13) return;
      lastRenderTime = now;
      renderLoop(now);
    };

    const onRafTick = (now: number) => {
      if (!this.isRendering) return;
      unthrottledDriver.recordRafTick(now);
      if (now - lastRenderTime < 13) {
        this.animFrameId = targetWin.requestAnimationFrame(onRafTick);
        return;
      }
      lastRenderTime = now;
      renderLoop(now);
      if (this.isRendering) {
        this.animFrameId = targetWin.requestAnimationFrame(onRafTick);
      }
    };

    this.unregisterWorkerTick = unthrottledDriver.register(onWorkerTick);
    this.animFrameId = targetWin.requestAnimationFrame(onRafTick);
  }

  public stop() {
    this.isRendering = false;
    if (this.unregisterWorkerTick) {
      this.unregisterWorkerTick();
      this.unregisterWorkerTick = null;
    }
    if (this.animFrameId) {
      const win = this.currentTargetWin || window;
      win.cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
    this.currentTargetWin = null;
  }
}

export const sigmaEditRenderer = new SigmaEditRenderer();
