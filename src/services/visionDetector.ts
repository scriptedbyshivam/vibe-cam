import { FaceLandmarker, HandLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { FaceData, HandData, TriggerMetrics, TriggerMode } from '../types';
import { mobileDetector } from './mobileDetector';

export class VisionDetector {
  private faceLandmarker: FaceLandmarker | null = null;
  private handLandmarker: HandLandmarker | null = null;
  private isLoaded = false;
  private isLoading = false;
  private lastTriggerTime = 0;
  private triggerCooldownMs = 4500;

  private sensitivity = 1.0;

  private downscaleCanvas: HTMLCanvasElement | null = null;
  private downscaleCtx: CanvasRenderingContext2D | null = null;
  private lastDownscaleW = 0;
  private lastDownscaleH = 0;

  public isModelReady(): boolean {
    return this.isLoaded;
  }
}

export const visionDetector = new VisionDetector();