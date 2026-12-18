
import React from 'react';

export type PipState = 'STANDBY' | 'EDITING' | 'PLAYING';

interface PipPlayerProps {
  state: PipState;
  editCanvasRef: React.RefObject<HTMLCanvasElement>;
  onSkip: () => void;
  onDownload: () => void;
  canDownload: boolean;
  isConverting?: boolean;
  takeoverMode?: 'pip' | 'fullscreen';
}

export const PipPlayer: React.FC<PipPlayerProps> = ({
  state,
  editCanvasRef,
  onSkip,
  onDownload,
  canDownload,
  isConverting = false,
  takeoverMode = 'fullscreen'
}) => {
  return (
    <div className="absolute top-4 right-4 w-52 h-36 bg-[#05080e]/90 border border-cyber-green/80 rounded-sm z-20">
      <canvas
        ref={editCanvasRef}
        className="object-contain w-full h-full"
      />
    </div>
  );
};
