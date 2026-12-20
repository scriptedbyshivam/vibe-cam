
import React, { useEffect, useRef, useState } from 'react';
import { Camera, Zap } from 'lucide-react';

import {
  TriggerMode,
  FaceData,
  PhonkTrackId,
  FrameRecord,
  EditPresetId
} from './types';

import { cameraManager } from './services/cameraManager';
import { frameBuffer } from './services/frameBuffer';
import { visionDetector } from './services/visionDetector';
import { phonkAudio } from './services/phonkAudioEngine';
import { sigmaEditRenderer } from './services/sigmaEditRenderer';
import { clipRecorder } from './services/clipRecorder';
import { draw3dTargetCube } from './services/cube3dRenderer';
import { unthrottledDriver } from './services/unthrottledDriver';
import { mobileDetector } from './services/mobileDetector';

import { PipPlayer, PipState } from './components/PipPlayer';
import { ControlsBar } from './components/ControlsBar';
import { SoundboardModal } from './components/SoundboardModal';

export const App: React.FC = () => {
  // Application states
  const [pipState, setPipState] = useState<PipState>('STANDBY');

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isMirrored, setIsMirrored] = useState(true);
  const [triggerMode, setTriggerMode] = useState<TriggerMode>('both');
  const [selectedPreset, setSelectedPreset] =
    useState<EditPresetId>('ghost_trail_impact');
  const [sensitivity, setSensitivity] = useState(1.0);

  // Audio states
  const [soundMuted, setSoundMuted] = useState(false);
  const [selectedTrack, setSelectedTrack] =
    useState<PhonkTrackId>('montagem_tomada');
  const [isSoundboardOpen, setIsSoundboardOpen] = useState(false);
  const [hasDownloadableClip, setHasDownloadableClip] = useState(false);
  const [isConvertingMp4, setIsConvertingMp4] = useState(false);

  // Playback configuration
  const streamTakeoverMode: 'pip' | 'fullscreen' = 'fullscreen';

  // Default face data
  const defaultFace: FaceData = {
    detected: false,
    box: {
      x: 0.25,
      y: 0.2,
      width: 0.5,
      height: 0.6
    },
    pitch: 0,
    yaw: 0,
    roll: 0,
    mouthCenter: { x: 0.5, y: 0.65 },
    noseBridge: { x: 0.5, y: 0.45 },
    leftEye: { x: 0.4, y: 0.4 },
    rightEye: { x: 0.6, y: 0.4 },
    confidence: 0
  };

  const faceDataRef = useRef<FaceData>(defaultFace);

  // DOM references
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const editCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const activeReplayFramesRef = useRef<FrameRecord[] | null>(null);
  const animFrameRef = useRef<number | null>(null);

  // Preload audio and initialize recorder listener
  useEffect(() => {
    phonkAudio.preloadTomadaAudio();
    phonkAudio.preloadMoggedAudio();
    phonkAudio.preloadMoggerAudio();

    clipRecorder.setOnStateChange((converting) => {
      setIsConvertingMp4(converting);
    });
  }, []);

  // Handle canvas resizing
  useEffect(() => {
    const handleResize = () => {
      const canvas = liveCanvasRef.current;

      if (canvas) {
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
      }
    };

    window.addEventListener('resize', handleResize);
    handleResize();

    return () => {
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  // Main camera and AI processing loop
  useEffect(() => {
    let active = true;
    let isProcessing = false;

    let lastProcessTime = 0;
    let lastBufferPushTime = 0;
    let lastAiDetectTime = 0;

    const processLoop = async (now: number) => {
      if (!active) return;

      const video = videoRef.current;
      const liveCanvas = liveCanvasRef.current;

      if (!video || video.readyState < 2) return;

      if (video.paused) {
        video.play().catch(() => {});
      }

      const vw = video.videoWidth;
      const vh = video.videoHeight;

      if (vw <= 0 || vh <= 0) return;

      // 1. Camera frame buffering
      const bufferPushInterval =
        mobileDetector.getBufferPushIntervalMs();

      if (now - lastBufferPushTime >= bufferPushInterval) {
        lastBufferPushTime = now;
        frameBuffer.pushFrame(video);
      }

      // 2. AI face detection
      const aiDetectInterval =
        mobileDetector.getAiDetectIntervalMs();

      if (now - lastAiDetectTime >= aiDetectInterval) {
        lastAiDetectTime = now;

        const result = visionDetector.detect(
          video,
          now,
          triggerMode
        );

        faceDataRef.current = result.face;
      }

      const currentFace = faceDataRef.current;

      // 3. Fullscreen live canvas rendering
      if (liveCanvas) {
        const cw = liveCanvas.width || window.innerWidth;
        const ch = liveCanvas.height || window.innerHeight;

        const ctx =
          liveCtxRef.current || liveCanvas.getContext('2d');

        if (ctx) {
          if (!liveCtxRef.current) {
            liveCtxRef.current = ctx;
          }

          ctx.save();
          ctx.clearRect(0, 0, cw, ch);

          const scale = Math.max(cw / vw, ch / vh);

          const sw = cw / scale;
          const sh = ch / scale;

          let sx = (vw - sw) / 2;
          let sy = (vh - sh) / 2;

          // Face-aware framing
          if (currentFace.detected) {
            const rawFaceX =
              (currentFace.leftEye.x + currentFace.rightEye.x) / 2;

            const rawFaceY =
              (currentFace.leftEye.y + currentFace.rightEye.y) / 2;

            const facePixelX = rawFaceX * vw;
            const facePixelY = rawFaceY * vh;

            if (vw > sw) {
              sx = Math.max(
                0,
                Math.min(vw - sw, facePixelX - sw / 2)
              );
            }

            if (vh > sh) {
              sy = Math.max(
                0,
                Math.min(vh - sh, facePixelY - sh * 0.38)
              );
            }
          }

          if (isMirrored) {
            ctx.translate(cw, 0);
            ctx.scale(-1, 1);
          }

          ctx.drawImage(
            video,
            sx,
            sy,
            sw,
            sh,
            0,
            0,
            cw,
            ch
          );

          ctx.fillStyle = 'rgba(0, 255, 102, 0.02)';
          ctx.fillRect(0, 0, cw, ch);

          ctx.restore();

          // 4. Draw 3D face tracking target
          if (currentFace.detected) {
            draw3dTargetCube(
              ctx,
              currentFace,
              cw,
              ch,
              isMirrored,
              {
                sx,
                sy,
                sw,
                sh,
                dx: 0,
                dy: 0,
                dw: cw,
                dh: ch,
                vw,
                vh
              }
            );
          }
        }
      }
    };

    // Frame execution
    const runFrame = async (now: number) => {
      if (!active) return;

      if (now - lastProcessTime < 13) return;

      lastProcessTime = now;

      if (isProcessing) return;

      isProcessing = true;

      try {
        await processLoop(now);
      } catch (err) {
        console.error('[processLoop error]:', err);
      } finally {
        isProcessing = false;
      }
    };

    // Worker callback
    const onWorkerTick = (now: number) => {
      runFrame(now);
    };

    // Native animation frame loop
    const onMainRaf = (now: number) => {
      if (!active) return;

      unthrottledDriver.recordRafTick(now);
      runFrame(now);

      animFrameRef.current =
        requestAnimationFrame(onMainRaf);
    };

    const unregisterWorker =
      unthrottledDriver.register(onWorkerTick);

    animFrameRef.current =
      requestAnimationFrame(onMainRaf);

    return () => {
      active = false;

      unregisterWorker();

      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, [isMirrored, triggerMode]);

  // Camera initialization
  const startCamera = async () => {
    setCameraError(null);

    if (!videoRef.current) return;

    try {
      phonkAudio.preloadMoggedAudio();
      phonkAudio.startKeepAlive();

      await cameraManager.init(videoRef.current);

      setCameraActive(true);
      setIsMirrored(cameraManager.getIsMirrored());

      if (liveCanvasRef.current) {
        liveCanvasRef.current.width = window.innerWidth;
        liveCanvasRef.current.height = window.innerHeight;
      }

      await visionDetector.initialize();

    } catch (err) {
      console.error('Camera startup error:', err);

      setCameraError(
        'Webcam access was denied or not found. Please allow camera permissions to continue.'
      );
    }
  };

  // Switch camera
  const handleSwitchCamera = async () => {
    try {
      await cameraManager.toggleFacingMode();
      setIsMirrored(cameraManager.getIsMirrored());
    } catch (err) {
      console.warn('Switch camera error:', err);
    }
  };

  // Select preset
  const handleSelectPreset = (preset: EditPresetId) => {
    setSelectedPreset(preset);
  };

  // Download clip
  const handleDownloadClip = async () => {
    const filename = `sigma_mog_edit_${Date.now()}.mp4`;
    await clipRecorder.downloadLastClip(filename);
  };

  return (
    <div className="relative w-screen h-screen overflow-hidden font-mono text-white bg-black select-none">

      {/* Camera source video */}
      <video
        ref={videoRef}
        playsInline
        muted
        autoPlay
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: '4px',
          height: '4px',
          opacity: 0.01,
          pointerEvents: 'none',
          zIndex: -9999
        }}
      />

      {/* Camera welcome screen */}
      {!cameraActive && (
        <div className="absolute inset-0 z-50 flex items-center justify-center p-4 bg-black/95">
          <div className="max-w-lg w-full p-6 bg-[#0a0d14] border border-cyber-green rounded-lg flex flex-col items-center text-center gap-4">

            <div className="flex items-center justify-center w-16 h-16 border rounded-full bg-cyber-green/10 border-cyber-green text-cyber-green">
              <Camera className="w-8 h-8" />
            </div>

            <h1 className="text-2xl font-bold tracking-wider font-cyber text-cyber-green">
              CONFIDENCE BOOSTER AI
            </h1>

            {cameraError ? (
              <div className="w-full p-3 text-xs text-red-300 border border-red-500 rounded bg-red-950/60">
                <p>{cameraError}</p>

                <button
                  onClick={startCamera}
                  className="w-full py-2 mt-3 text-white bg-red-600 rounded"
                >
                  RETRY CAMERA
                </button>
              </div>
            ) : (
              <>
                <p className="text-xs text-gray-400">
                  VIRAL PHONK WEBCAM • 3D FACE TRACKING
                </p>

                <button
                  onClick={startCamera}
                  className="w-full py-3 font-bold text-black rounded bg-cyber-green"
                >
                  <Zap className="inline w-4 h-4 mr-2" />
                  INITIALIZE TACTICAL CAM
                </button>
              </>
            )}

          </div>
        </div>
      )}

      {/* Live camera canvas */}
      <canvas
        ref={liveCanvasRef}
        className="block object-cover w-full h-full"
      />

      {/* Camera status */}
      {cameraActive && (
        <div className="absolute z-40 top-4 left-4">
          <div className="px-3 py-1.5 rounded-full text-xs font-bold border bg-black/85 text-cyber-green border-cyber-green/60">
            <span className="inline-block w-2 h-2 mr-2 rounded-full bg-cyber-green" />
            CONFIDENCE CAM • 60 FPS
          </div>
        </div>
      )}

      {/* Video player */}
      {cameraActive && (
        <PipPlayer
          state={pipState}
          editCanvasRef={editCanvasRef}
          onSkip={() => {}}
          onDownload={handleDownloadClip}
          canDownload={hasDownloadableClip}
          isConverting={isConvertingMp4}
          takeoverMode={streamTakeoverMode}
        />
      )}

      {/* Controls */}
      {cameraActive && (
        <ControlsBar
          onSwitchCamera={handleSwitchCamera}
          onToggleMirror={() =>
            setIsMirrored(cameraManager.toggleMirror())
          }
          isMirrored={isMirrored}
          soundMuted={soundMuted}
          onToggleSound={() => {
            const next = !soundMuted;
            setSoundMuted(next);
            phonkAudio.setMuted(next);
          }}
          onOpenSoundboard={() => setIsSoundboardOpen(true)}
          triggerMode={triggerMode}
          onChangeTriggerMode={setTriggerMode}
          selectedPreset={selectedPreset}
          onChangePreset={handleSelectPreset}
          onForceTrigger={() => {}}
          onDownloadClip={handleDownloadClip}
          hasDownloadableClip={hasDownloadableClip}
          isConverting={isConvertingMp4}
          sensitivity={sensitivity}
          onChangeSensitivity={(v) => {
            setSensitivity(v);
            visionDetector.setSensitivity(v);
          }}
          isEditing={pipState !== 'STANDBY'}
        />
      )}

      {/* Soundboard */}
      <SoundboardModal
        isOpen={isSoundboardOpen}
        onClose={() => setIsSoundboardOpen(false)}
        selectedTrack={selectedTrack}
        onSelectTrack={setSelectedTrack}
        volume={phonkAudio.getVolume()}
        onVolumeChange={(v) => phonkAudio.setVolume(v)}
      />

    </div>
  );
};

export default App;
