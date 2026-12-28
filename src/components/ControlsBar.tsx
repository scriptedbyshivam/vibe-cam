import React from 'react';
import { 
  Camera, 
  FlipHorizontal, 
  Volume2, 
  VolumeX, 
  Zap, 
  Download, 
  Sliders, 
  Maximize, 
  Music,
  Eye,
  Coffee,
  Loader2
} from 'lucide-react';
import { TriggerMode, EditPresetId } from '../types';

const PRESET_OPTIONS: Array<{
  id: EditPresetId;
  label: string;
  title: string;
  activeClass: string;
}> = [
  {
    id: 'ghost_trail_impact',
    label: '👻 GHOST TRAILS',
    title: 'Phonk Ghost-Trail & Beat Impact (Montagem Tomada)',
    activeClass: 'bg-gradient-to-r from-cyan-500 to-blue-600 text-white font-bold shadow-md shadow-cyan-500/40',
  },
  {
    id: 'sigma_hard_snaps',
    label: '🗿 SIGMA SNAPS',
    title: 'Sigma Hard Snaps & Wasted Mog (Marlon Mogged)',
    activeClass: 'bg-gradient-to-r from-purple-600 to-pink-600 text-white font-bold shadow-md shadow-pink-500/40',
  },
  {
    id: 'dark_manga_strobe',
    label: '⚡ DARK MANGA',
    title: 'Dark Manga Invert & Strobe Glitch (Mogger Phonk)',
    activeClass: 'bg-gradient-to-r from-red-600 via-neutral-900 to-cyan-500 text-white font-bold shadow-md shadow-red-500/40 border border-red-500/40',
  },
  {
    id: 'void_ghost_trails',
    label: '🌑 VOID TRAILS',
    title: 'Void Ghost Trails - Full Track Edit (Void Phonk)',
    activeClass: 'bg-gradient-to-r from-indigo-500 to-slate-900 text-white font-bold shadow-md shadow-indigo-500/40 border border-indigo-400/40',
  },
  {
    id: 'worth_it_snaps',
    label: '💎 WORTH IT SNAPS',
    title: 'Worth It Heartbeat Build & Snaps - Full Track Edit (Worth It Phonk)',
    activeClass: 'bg-gradient-to-r from-amber-500 to-orange-600 text-white font-bold shadow-md shadow-amber-500/40',
  },
  {
    id: 'bare_minimum_manga',
    label: '🦴 BARE MINIMUM',
    title: 'Bare Minimum Manga Invert - Full Track Edit (Bare Minimum Phonk)',
    activeClass: 'bg-gradient-to-r from-zinc-200 via-zinc-500 to-zinc-900 text-white font-bold shadow-md shadow-zinc-500/40 border border-zinc-300/40',
  },
  {
    id: 'metamorphosis_strobe',
    label: '🦋 METAMORPHOSIS',
    title: 'Metamorphosis Slow Burn & Strobe Drop - Full Track Edit (Metamorphosis)',
    activeClass: 'bg-gradient-to-r from-fuchsia-600 via-purple-700 to-cyan-600 text-white font-bold shadow-md shadow-fuchsia-500/40',
  },
];

const FORCE_DROP_CONFIG: Record<'ghost_trail_impact' | 'sigma_hard_snaps' | 'dark_manga_strobe' | 'void_ghost_trails' | 'worth_it_snaps' | 'bare_minimum_manga' | 'metamorphosis_strobe', { label: string; className: string }> = {
  ghost_trail_impact: {
    label: 'FORCE GHOST DROP',
    className: 'bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white shadow-cyan-500/30',
  },
  sigma_hard_snaps: {
    label: 'FORCE SIGMA DROP',
    className: 'bg-gradient-to-r from-red-600 to-cyber-pink hover:from-red-500 hover:to-pink-500 text-white shadow-cyber-pink/40',
  },
  dark_manga_strobe: {
    label: 'FORCE MANGA DROP',
    className: 'bg-gradient-to-r from-red-600 to-zinc-900 hover:from-red-500 hover:to-zinc-800 text-white shadow-red-500/40 border border-red-500/30',
  },
  void_ghost_trails: {
    label: 'FORCE VOID DROP',
    className: 'bg-gradient-to-r from-indigo-500 to-slate-900 hover:from-indigo-400 hover:to-slate-800 text-white shadow-indigo-500/40 border border-indigo-400/30',
  },
  worth_it_snaps: {
    label: 'FORCE WORTH IT DROP',
    className: 'bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 text-white shadow-amber-500/40',
  },
  bare_minimum_manga: {
    label: 'FORCE BARE DROP',
    className: 'bg-gradient-to-r from-zinc-200 via-zinc-500 to-zinc-900 hover:from-zinc-100 hover:via-zinc-400 hover:to-zinc-800 text-white shadow-zinc-500/40 border border-zinc-300/40',
  },
  metamorphosis_strobe: {
    label: 'FORCE METAMORPHOSIS',
    className: 'bg-gradient-to-r from-fuchsia-600 via-purple-700 to-cyan-600 hover:from-fuchsia-500 hover:via-purple-600 hover:to-cyan-500 text-white shadow-fuchsia-500/40',
  },
};

const normalizePreset = (preset: EditPresetId): keyof typeof FORCE_DROP_CONFIG =>
  preset === 'parallax_dual_speed' ? 'ghost_trail_impact' : preset;

interface ControlsBarProps {
  onSwitchCamera: () => void;
  onToggleMirror: () => void;
  isMirrored: boolean;
  soundMuted: boolean;
  onToggleSound: () => void;
  onOpenSoundboard: () => void;
  triggerMode: TriggerMode;
  onChangeTriggerMode: (mode: TriggerMode) => void;
  selectedPreset: EditPresetId;
  onChangePreset: (preset: EditPresetId) => void;
  onForceTrigger: () => void;
  onDownloadClip: () => void;
  hasDownloadableClip: boolean;
  isConverting?: boolean;
  sensitivity: number;
  onChangeSensitivity: (val: number) => void;
  isEditing: boolean;
}

export const ControlsBar: React.FC<ControlsBarProps> = ({
  onSwitchCamera,
  onToggleMirror,
  isMirrored,
  soundMuted,
  onToggleSound,
  onOpenSoundboard,
  triggerMode,
  onChangeTriggerMode,
  selectedPreset,
  onChangePreset,
  onForceTrigger,
  onDownloadClip,
  hasDownloadableClip,
  isConverting = false,
  sensitivity,
  onChangeSensitivity,
  isEditing
}) => {
  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  const activePreset = normalizePreset(selectedPreset);
  const forceDrop = FORCE_DROP_CONFIG[activePreset];

  return (
    <div className="fixed bottom-3 md:bottom-4 left-1/2 -translate-x-1/2 z-30 max-w-5xl w-[96%] md:w-auto">
      <div className="bg-[#0b0f17]/95 border border-cyber-green/40 backdrop-blur-lg px-2.5 py-2 md:px-5 md:py-2.5 rounded-2xl md:rounded-full shadow-2xl shadow-black/80 flex flex-wrap items-center justify-center gap-1.5 md:gap-3 text-white">
        
        {/* Style Preset Selector (7 presets, horizontal scroll strip) */}
        <div className="flex items-center bg-gray-900/90 p-0.5 rounded-full border border-gray-700 text-[11px] font-mono overflow-x-auto max-w-[calc(100vw-2.5rem)] md:max-w-[560px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {PRESET_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              onClick={() => onChangePreset(opt.id)}
              disabled={isEditing}
              className={`shrink-0 whitespace-nowrap px-3 py-1 rounded-full transition-all flex items-center gap-1.5 ${
                activePreset === opt.id
                  ? opt.activeClass
                  : 'text-gray-400 hover:text-white'
              }`}
              title={opt.title}
            >
              <span className="tracking-wide">{opt.label}</span>
            </button>
          ))}
        </div>

        <div className="hidden sm:block h-5 w-[1px] bg-cyber-green/30" />

        {/* Force Drop Manual Override */}
        <button
          onClick={onForceTrigger}
          disabled={isEditing}
          className={`flex items-center gap-1.5 font-cyber font-bold text-xs md:text-sm px-3.5 py-1.5 rounded-full shadow-lg transition-all disabled:opacity-40 disabled:pointer-events-none ${forceDrop.className} hover:scale-105 active:scale-95`}
          title="Trigger edit immediately (Shortcut: SPACEBAR)"
        >
          <Zap className="w-4 h-4 text-yellow-300 fill-current animate-pulse" />
          <span>{forceDrop.label}</span>
          <span className="hidden lg:inline text-[10px] bg-black/40 px-1.5 py-0.5 rounded font-mono font-normal">
            SPACE
          </span>
        </button>

        <div className="hidden sm:block h-5 w-[1px] bg-cyber-green/30" />

        {/* Trigger Mode Selector */}
        <div className="flex items-center bg-gray-900/80 p-0.5 rounded-full border border-gray-700/80 text-[11px] font-mono">
          <button
            onClick={() => onChangeTriggerMode('both')}
            className={`px-2.5 py-1 rounded-full transition-all flex items-center gap-1 ${
              triggerMode === 'both' ? 'bg-cyber-green text-black font-bold' : 'text-gray-400 hover:text-white'
            }`}
            title="Auto-detect Drink Sip OR Glasses adjust"
          >
            <span>BOTH</span>
          </button>
          <button
            onClick={() => onChangeTriggerMode('drink')}
            className={`px-2.5 py-1 rounded-full transition-all flex items-center gap-1 ${
              triggerMode === 'drink' ? 'bg-cyber-green text-black font-bold' : 'text-gray-400 hover:text-white'
            }`}
            title="Detect Drink Sip only"
          >
            <Coffee className="w-3 h-3" />
            <span className="hidden md:inline">DRINK</span>
          </button>
          <button
            onClick={() => onChangeTriggerMode('glasses')}
            className={`px-2.5 py-1 rounded-full transition-all flex items-center gap-1 ${
              triggerMode === 'glasses' ? 'bg-cyber-green text-black font-bold' : 'text-gray-400 hover:text-white'
            }`}
            title="Detect Glasses adjust only"
          >
            <Eye className="w-3 h-3" />
            <span className="hidden md:inline">GLASSES</span>
          </button>
        </div>


        <div className="hidden sm:block h-5 w-[1px] bg-cyber-green/30" />

        {/* Camera Switch & Mirror Controls */}
        <div className="flex items-center gap-1">
          <button
            onClick={onSwitchCamera}
            className="p-2 text-gray-300 transition-all bg-gray-900 border border-gray-700 rounded-full hover:bg-gray-800 hover:border-cyber-green hover:text-cyber-green"
            title="Switch front / rear camera"
          >
            <Camera className="w-4 h-4" />
          </button>

          <button
            onClick={onToggleMirror}
            className={`p-2 rounded-full border transition-all ${
              isMirrored
                ? 'bg-cyber-green/20 border-cyber-green text-cyber-green'
                : 'bg-gray-900 border-gray-700 text-gray-400 hover:text-white'
            }`}
            title="Toggle mirror horizontal flip"
          >
            <FlipHorizontal className="w-4 h-4" />
          </button>
        </div>

        <div className="hidden sm:block h-5 w-[1px] bg-cyber-green/30" />

        {/* Audio & Soundboard */}
        <div className="flex items-center gap-1">
          <button
            onClick={onToggleSound}
            className={`p-2 rounded-full border transition-all ${
              soundMuted
                ? 'bg-red-950/60 border-red-500 text-red-400'
                : 'bg-gray-900 border-gray-700 hover:border-cyber-green text-gray-300 hover:text-cyber-green'
            }`}
            title={soundMuted ? 'Unmute audio' : 'Mute audio'}
          >
            {soundMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            onClick={onOpenSoundboard}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-gray-900 hover:bg-gray-800 border border-gray-700 hover:border-cyber-pink text-xs font-mono text-cyber-pink transition-all"
            title="Phonk soundtracks & audio volume"
          >
            <Music className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">TRACKS</span>
          </button>

        </div>

        <div className="hidden sm:block h-5 w-[1px] bg-cyber-green/30" />

        {/* Sensitivity Toggle */}
        <button
          onClick={() => {
            const next = sensitivity === 1.0 ? 1.5 : sensitivity === 1.5 ? 2.0 : 1.0;
            onChangeSensitivity(next);
          }}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-gray-900 hover:bg-gray-800 border border-gray-700 hover:border-cyber-green text-xs font-mono text-gray-300 transition-all"
          title="Cycle detection sensitivity (Normal / High / Hyper)"
        >
          <Sliders className="w-3.5 h-3.5 text-cyber-green" />
          <span className="hidden sm:inline">SENS:</span>
          <span className="font-bold text-cyber-green">{sensitivity === 1.0 ? 'NORM' : sensitivity === 1.5 ? 'HIGH' : 'HYPER'}</span>
        </button>

        {/* Download Clip (if available) */}
        {hasDownloadableClip && (
          <button
            onClick={onDownloadClip}
            disabled={isConverting}
            className={`flex items-center gap-1.5 font-cyber font-bold text-xs px-3 py-1.5 rounded-full transition-all shadow-md ${
              isConverting
                ? 'bg-amber-400/80 text-black animate-pulse cursor-wait shadow-amber-400/20'
                : 'bg-cyber-green text-black hover:bg-white shadow-cyber-green/30'
            }`}
            title={isConverting ? 'Processing fast-start MP4...' : 'Download recorded clip in universal MP4 format'}
          >
            {isConverting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>CONVERTING...</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5" />
                <span>DOWNLOAD MP4</span>
              </>
            )}
          </button>
        )}

        {/* Fullscreen Toggle */}
        <button
          onClick={toggleFullscreen}
          className="hidden p-2 text-gray-300 transition-all bg-gray-900 border border-gray-700 rounded-full md:block hover:bg-gray-800 hover:border-cyber-green hover:text-white"
          title="Toggle Fullscreen"
        >
          <Maximize className="w-4 h-4" />
        </button>

      </div>
    </div>
  );
};
