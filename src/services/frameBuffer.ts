
import { FrameRecord } from '../types';
import { mobileDetector } from './mobileDetector';
import { FrameRecord, MultiTakeClips } from '../types';

export class RollingFrameBuffer {
  private buffer: FrameRecord[] = [];
  private isCapturing = true;
  private isPushing = false;

  private protectedBitmaps = new Set<ImageBitmap>();

  public getFrameCount(): number {
    return this.buffer.length;
  }

  public setCapturing(val: boolean): void {
    this.isCapturing = val;
  }

  public clear(): void {
    for (const item of this.buffer) {
      if (!this.protectedBitmaps.has(item.bitmap)) {
        try {
          item.bitmap.close();
        } catch {
          // Already closed
        }
      }
    }

    this.buffer = [];
  }
}

export const frameBuffer = new RollingFrameBuffer();



public async pushFrame(video: HTMLVideoElement): Promise<void> {
  if (
    this.isPushing ||
    !this.isCapturing ||
    video.readyState < 2 ||
    video.videoWidth === 0 ||
    video.videoHeight === 0
  ) {
    return;
  }

  this.isPushing = true;

  try {
    const maxW = mobileDetector.getBufferTargetWidth();
    const targetWidth = Math.min(video.videoWidth, maxW);
    const targetHeight = Math.round(
      targetWidth * (video.videoHeight / video.videoWidth)
    );

    if (targetWidth <= 0 || targetHeight <= 0) return;

    let bitmap: ImageBitmap;

    try {
      bitmap = await createImageBitmap(video, {
        resizeWidth: targetWidth,
        resizeHeight: targetHeight,
        resizeQuality: 'medium'
      });
    } catch {
      bitmap = await createImageBitmap(video);
    }

    const now = performance.now();

    const frameRecord: FrameRecord = {
      bitmap,
      timestamp: now
    };

    this.buffer.push(frameRecord);

    const maxDuration = mobileDetector.getMaxBufferDurationMs();
    const cutoff = now - maxDuration;

    while (
      this.buffer.length > 0 &&
      this.buffer[0].timestamp < cutoff
    ) {
      const oldFrame = this.buffer.shift();

      if (
        oldFrame &&
        !this.protectedBitmaps.has(oldFrame.bitmap)
      ) {
        oldFrame.bitmap.close();
      }
    }
  } catch {
    // Ignore frame capture errors
  } finally {
    this.isPushing = false;
  }
}

public getReplayClip(durationMs = 4500): FrameRecord[] {
  if (this.buffer.length === 0) return [];

  const now = performance.now();
  const cutoff = now - durationMs;

  const filtered = this.buffer.filter(
    f => f.timestamp >= cutoff &&
         f.bitmap &&
         f.bitmap.width > 0
  );

  const clip = filtered.length > 0
    ? filtered
    : this.buffer.filter(
        f => f.bitmap && f.bitmap.width > 0
      );

  for (const f of clip) {
    this.protectedBitmaps.add(f.bitmap);
  }

  return [...clip];
}

public releaseClip(frames: FrameRecord[]): void {
  if (!frames || frames.length === 0) return;

  for (const f of frames) {
    this.protectedBitmaps.delete(f.bitmap);

    const stillInBuffer = this.buffer.some(
      b => b.bitmap === f.bitmap
    );

    if (!stillInBuffer) {
      try {
        f.bitmap.close();
      } catch {
        // Already closed
      }
    }
  }
}

public getMultiTakeClips(
  preRollDurationMs = 5000
): MultiTakeClips {
  const valid = this.buffer.filter(
    f => f.bitmap && f.bitmap.width > 0
  );

  if (valid.length === 0) {
    return {
      setup: [],
      motion: [],
      climax: [],
      allAction: []
    };
  }

  const now = performance.now();
  const cutoff = now - preRollDurationMs;

  const allAction = valid.filter(
    f => f.timestamp >= cutoff
  );

  const pool = allAction.length >= 10
    ? allAction
    : valid;

  const len = pool.length;

  const setupEnd = Math.max(
    1,
    Math.floor(len * 0.35)
  );

  const motionEnd = Math.max(
    setupEnd + 1,
    Math.floor(len * 0.75)
  );

  const setup = pool.slice(0, setupEnd);
  const motion = pool.slice(setupEnd, motionEnd);
  const climax = pool.slice(motionEnd);

  for (const f of pool) {
    this.protectedBitmaps.add(f.bitmap);
  }

  return {
    setup: setup.length > 0 ? setup : pool,
    motion: motion.length > 0 ? motion : pool,
    climax: climax.length > 0 ? climax : pool,
    allAction: pool
  };
}

public releaseMultiTakes(takes: MultiTakeClips): void {
  if (!takes) return;

  if (takes.allAction) this.releaseClip(takes.allAction);
  if (takes.setup) this.releaseClip(takes.setup);
  if (takes.motion) this.releaseClip(takes.motion);
  if (takes.climax) this.releaseClip(takes.climax);
}
