
import React from 'react';
import { X, Music } from 'lucide-react';

interface SoundboardModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SoundboardModal: React.FC<SoundboardModalProps> = ({
  isOpen,
  onClose
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md">

      <div className="bg-[#0b0f17] border border-cyber-green/50 rounded-md max-w-lg w-full p-5 shadow-2xl shadow-cyber-green/20 flex flex-col gap-4 text-white font-mono">

        {/* Soundboard Header */}
        <div className="flex items-center justify-between pb-3 border-b border-cyber-green/30">

          <div className="flex items-center gap-2">
            <Music className="w-5 h-5 text-cyber-green" />

            <h2 className="text-sm font-bold tracking-wider font-cyber text-cyber-green text-glow-green">
              PHONK SOUNDBOARD & SOUNDTRACKS
            </h2>
          </div>

          {/* Close Button */}
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-gray-400 transition-colors rounded-sm hover:text-white hover:bg-gray-800"
            aria-label="Close soundboard"
          >
            <X className="w-5 h-5" />
          </button>

        </div>

        {/* Soundboard Content */}
        <div className="flex flex-col gap-2">
          <p className="text-xs tracking-wider text-gray-400 uppercase">
            Welcome to the Phonk Soundboard
          </p>
        </div>

      </div>
    </div>
  );
};
