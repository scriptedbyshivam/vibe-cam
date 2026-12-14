
import {
  FrameRecord,
  EditPresetId,
  MultiTakeClips,
  PostTriggerMoments
} from '../types';
import { unthrottledDriver } from './unthrottledDriver';

export interface EditRenderOptions {
  canvas: HTMLCanvasElement;
  frames?: FrameRecord[];
  actionFrames?: FrameRecord[];
  multiTakes?: MultiTakeClips;
  sessionStartTime?: number;
  getPostTriggerMoments?: (
    nowTimestamp: number
  ) => PostTriggerMoments;
  getSessionFrames?: () => FrameRecord[];
  getCurrentEyeCenter?: () => { x: number; y: number } | undefined;
  actionType: 'drink' | 'glasses' | 'manual';
  eyeCenter?: { x: number; y: number };
  isMirrored?: boolean;
  startTime?: number;
  durationMs?: number;
  preset?: EditPresetId;
  onComplete: () => void;
  onDropImpact: () => void;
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
      console.warn('Failed to load MoggedPng, checking alternative paths...');

      const fallbackImg = new Image();
      fallbackImg.src = '/src/pngs/MoggedPng.jpeg';

      fallbackImg.onload = () => {
        this.moggedImage = fallbackImg;
        this.moggedImageLoaded = true;
      };
    };
  }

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

    const scale = Math.max(destW / img.width, destH / img.height);
    const sw = Math.min(img.width, destW / scale);
    const sh = Math.min(img.height, destH / scale);
    const sx = Math.max(0, (img.width - sw) / 2);
    const sy = Math.max(0, (img.height - sh) / 2);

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

    // Preset dispatch will be added in later commits.

    if (!this.moggedImageLoaded) {
      this.loadMoggedPng();
    }

    // Insert the original base rendering implementation here.
    // Preserve its three phases:
    // 1. Slow-motion build-up
    // 2. GTA Wasted / Mogged effect
    // 3. Live camera and hard beat snaps

    // Include the original render loop, worker tick,
    // requestAnimationFrame loop and completion handling.
  }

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

    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = 'rgba(16, 14, 20, 0.12)';
    ctx.fillRect(x, y, width, height);

    ctx.globalCompositeOperation = 'soft-light';

    const toneGrad = ctx.createLinearGradient(x, y, x, y + height);
    toneGrad.addColorStop(0, 'rgba(255, 200, 150, 0.16)');
    toneGrad.addColorStop(0.42, 'rgba(255, 180, 130, 0.09)');
    toneGrad.addColorStop(1, 'rgba(12, 14, 22, 0.20)');

    ctx.fillStyle = toneGrad;
    ctx.fillRect(x, y, width, height);

    ctx.globalCompositeOperation = 'source-over';

    const cx = x + width / 2;
    const cy = y + height * 0.44;

    const vignette = ctx.createRadialGradient(
      cx, cy,
      Math.min(width, height) * 0.32,
      cx, cy,
      Math.max(width, height) * 0.70
    );

    vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vignette.addColorStop(0.55, 'rgba(0, 0, 0, 0.08)');
    vignette.addColorStop(0.82, 'rgba(0, 0, 0, 0.32)');
    vignette.addColorStop(1, 'rgba(0, 0, 0, 0.60)');

    ctx.fillStyle = vignette;
    ctx.fillRect(x, y, width, height);

    ctx.restore();
  }

  // Keep renderPopUpZoomTakeover() from your original code here.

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
/**
 * PHONK GHOST-TRAIL & BEAT IMPACT ENGINE
 */
private startGhostTrailImpact(options: EditRenderOptions) {
  if (
  options.preset === 'ghost_trail_impact' ||
  options.preset === 'parallax_dual_speed'
) {
  this.startGhostTrailImpact(options);
  return;
}}

/**
 * Preset 3: Dark Manga Invert & Strobe Glitch
 */
private startDarkMangaStrobe(options: EditRenderOptions) {

  public stop() {
    if (options.preset === 'dark_manga_strobe') {
  this.startDarkMangaStrobe(options);
  return;
}
  }
}

private getLastKickIndex(
  beatKicks: number[],
  elapsed: number
): number {
  for (let i = beatKicks.length - 1; i >= 0; i--) {
    if (elapsed >= beatKicks[i]) return i;
  }

  return -1;
}

/**
 * HARD CUT JUMP EFFECTS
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
  // Copy the complete original method body here.
}
