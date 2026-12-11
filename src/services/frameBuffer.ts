
import { FrameRecord } from '../types';
import { mobileDetector } from './mobileDetector';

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
