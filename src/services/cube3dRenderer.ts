import { mobileDetector } from './mobileDetector';

export interface CubeFaceData {
  detected: boolean;
  pitch: number;
  yaw: number;
  roll: number;
  noseBridge: { x: number; y: number };
  leftEye: { x: number; y: number };
  rightEye: { x: number; y: number };
  box: { x: number; y: number; width: number; height: number };
}

export interface RenderTransform {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  vw: number;
  vh: number;
}

/**
 * Renders a true 3D wireframe target cube around the user's face with perspective projection
 * Accurately aligns when camera is mirrored or non-mirrored, across both mobile and desktop screens!
 */
