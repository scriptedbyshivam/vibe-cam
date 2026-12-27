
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
 * Renders a camera-style square detection frame around the user's face.
 * Accurately aligns when camera is mirrored or non-mirrored,
 * across both mobile and desktop screens!
 */
export function draw3dTargetCube(
  ctx: CanvasRenderingContext2D,
  face: CubeFaceData,
  canvasWidth: number,
  canvasHeight: number,
  isMirrored = false,
  transform?: RenderTransform
) {
  if (!face.detected) {
    return;
  }

  const rawEyeX = (face.leftEye.x + face.rightEye.x) / 2;
  const rawEyeY = (face.leftEye.y + face.rightEye.y) / 2;
  const rawCenterY = rawEyeY * 0.75 + face.noseBridge.y * 0.25;

  let cx: number;
  let cy: number;
  let baseDimension: number;

  if (transform && transform.sw > 0 && transform.sh > 0) {
    const { sx, sy, sw, sh, dx, dy, dw, dh, vw, vh } = transform;
    const pixelX = rawEyeX * vw;
    const pixelY = rawCenterY * vh;

    const relX = (pixelX - sx) / sw;
    const relY = (pixelY - sy) / sh;

    const effectiveRelX = isMirrored ? (1 - relX) : relX;
    cx = dx + effectiveRelX * dw;
    cy = dy + relY * dh;
    baseDimension = dw * (vw / sw);
  } else {
    const eyeCenterX = isMirrored ? (1 - rawEyeX) : rawEyeX;
    cx = eyeCenterX * canvasWidth;
    cy = rawCenterY * canvasHeight;
    baseDimension = canvasWidth;
  }

  // Camera detection square size proportional to face
  const halfWidth = Math.max(45, face.box.width * baseDimension * 0.43);
  const halfHeight = halfWidth * 1.15;
  const cornerLength = halfWidth * 0.28;

  const left = cx - halfWidth;
  const right = cx + halfWidth;
  const top = cy - halfHeight;
  const bottom = cy + halfHeight;

  ctx.save();

  ctx.strokeStyle = '#F5F5F5';
  ctx.lineWidth = 3.0;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const isMobile = mobileDetector.isMobile();

  if (!isMobile) {
    ctx.shadowColor = '#F5F5F5';
    ctx.shadowBlur = 6;
  }

  // Camera square - 4 corner brackets
  ctx.beginPath();

  // Top-left corner
  ctx.moveTo(left, top + cornerLength);
  ctx.lineTo(left, top);
  ctx.lineTo(left + cornerLength, top);

  // Top-right corner
  ctx.moveTo(right - cornerLength, top);
  ctx.lineTo(right, top);
  ctx.lineTo(right, top + cornerLength);

  // Bottom-right corner
  ctx.moveTo(right, bottom - cornerLength);
  ctx.lineTo(right, bottom);
  ctx.lineTo(right - cornerLength, bottom);

  // Bottom-left corner
  ctx.moveTo(left + cornerLength, bottom);
  ctx.lineTo(left, bottom);
  ctx.lineTo(left, bottom - cornerLength);

  ctx.stroke();

  // Center subtle crosshair
  ctx.shadowBlur = 0;

  ctx.beginPath();
  ctx.moveTo(cx - 8, cy);
  ctx.lineTo(cx + 8, cy);
  ctx.moveTo(cx, cy - 8);
  ctx.lineTo(cx, cy + 8);

  ctx.stroke();

  // Find lowest point for text label
  const maxY = bottom;

  // Text label: SUBJECT: [LOCKED]
  ctx.fillStyle = '#F5F5F5';
  ctx.font = 'bold 12px "Share Tech Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('SUBJECT: [LOCKED]', cx, maxY + 20);

  ctx.restore();
}
