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

public async initialize(): Promise<void> {
  if (this.isLoaded || this.isLoading) return;
  this.isLoading = true;

  try {
    const vision = await FilesetResolver.forVisionTasks(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm'
    );

    const isMobile = mobileDetector.isMobile();

    this.faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
        delegate: 'GPU'
      },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFacialTransformationMatrixes: true
    });

    this.handLandmarker = await HandLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
        delegate: 'GPU'
      },
      runningMode: 'VIDEO',
      numHands: isMobile ? 1 : 2
    });

    this.isLoaded = true;
    console.log('MediaPipe Vision AI models loaded successfully!');
  } catch (err) {
    console.warn('MediaPipe GPU load failed, falling back to CPU or heuristics:', err);
  } finally {
    this.isLoading = false;
  }
}


return {
  face: faceData,
  hands: handData,
  metrics,
  triggeredAction: null
};