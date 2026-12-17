
import React from 'react';
import { Maximize, Camera } from 'lucide-react';

interface ControlsBarProps {
  isEditing: boolean;
  onSwitchCamera: () => void;
}

export const ControlsBar: React.FC<ControlsBarProps> = ({
  isEditing,
  onSwitchCamera
}) => {
  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  return (
    <div className="fixed bottom-3 md:bottom-4 left-1/2 -translate-x-1/2 z-30 max-w-5xl w-[96%] md:w-auto">
      <div className="bg-[#0b0f17]/95 border border-cyber-green/40 backdrop-blur-lg px-2.5 py-2 md:px-5 md:py-2.5 rounded-2xl md:rounded-full shadow-2xl shadow-black/80 flex flex-wrap items-center justify-center gap-1.5 md:gap-3 text-white">

        {/* Controls Bar Header */}
        <div className="flex items-center gap-2 px-3 py-1">
          <span className="font-mono text-xs font-bold tracking-wider text-cyber-green">
            CONTROLS
          </span>

          <span className="text-[10px] text-gray-400 font-mono">
            {isEditing ? 'EDITING...' : 'READY'}
          </span>
        </div>

        <div className="hidden sm:block h-5 w-[1px] bg-cyber-green/30" />

        {/* Camera Switch Button */}
        <button
          onClick={onSwitchCamera}
          className="p-2 text-gray-300 transition-all bg-gray-900 border border-gray-700 rounded-full hover:bg-gray-800 hover:border-cyber-green hover:text-cyber-green"
          title="Switch front / rear camera"
        >
          <Camera className="w-4 h-4" />
        </button>

        <div className="hidden sm:block h-5 w-[1px] bg-cyber-green/30" />

        {/* Fullscreen Toggle */}
        <button
          onClick={toggleFullscreen}
          className="p-2 text-gray-300 transition-all bg-gray-900 border border-gray-700 rounded-full hover:bg-gray-800 hover:border-cyber-green hover:text-white"
          title="Toggle Fullscreen"
        >
          <Maximize className="w-4 h-4" />
        </button>

      </div>
    </div>
  );
};
