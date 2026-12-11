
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
