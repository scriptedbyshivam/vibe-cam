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
}> = [
  {
    id: 'ghost_trail_impact',
    label: 'GHOST',
    title: 'Phonk Ghost-Trail & Beat Impact (Montagem Tomada)',
  },
  {
    id: 'sigma_hard_snaps',
    label: 'SIGMA',
    title: 'Sigma Hard Snaps & Wasted Mog (Marlon Mogged)',
  },
  {
    id: 'dark_manga_strobe',
    label: 'MANGA',
    title: 'Dark Manga Invert & Strobe Glitch (Mogger Phonk)',
  },
  {
    id: 'void_ghost_trails',
    label: 'VOID',
    title: 'Void Ghost Trails - Full Track Edit (Void Phonk)',
  },
  {
    id: 'worth_it_snaps',
    label: 'WORTH IT',
    title: 'Worth It Heartbeat Build & Snaps - Full Track Edit (Worth It Phonk)',
  },
  {
    id: 'bare_minimum_manga',
    label: 'BARE',
    title: 'Bare Minimum Manga Invert - Full Track Edit (Bare Minimum Phonk)',
  },
  {
    id: 'metamorphosis_strobe',
    label: 'META',
    title: 'Metamorphosis Slow Burn & Strobe Drop - Full Track Edit (Metamorphosis)',
  },
];

const FORCE_DROP_CONFIG: Record<'ghost_trail_impact' | 'sigma_hard_snaps' | 'dark_manga_strobe' | 'void_ghost_trails' | 'worth_it_snaps' | 'bare_minimum_manga' | 'metamorphosis_strobe', { label: string }> = {
  ghost_trail_impact: {
    label: 'Trigger Ghost',
  },
  sigma_hard_snaps: {
    label: 'Trigger Sigma',
  },
  dark_manga_strobe: {
    label: 'Trigger Manga',
  },
  void_ghost_trails: {
    label: 'Trigger Void',
  },
  worth_it_snaps: {
    label: 'Trigger Worth It',
  },
  bare_minimum_manga: {
    label: 'Trigger Bare',
  },
  metamorphosis_strobe: {
    label: 'Trigger Meta',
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
    <div className="fixed bottom-3 left-1/2 z-30 w-[calc(100%-1.25rem)] max-w-[850px] -translate-x-1/2 md:bottom-5">
      <div className="rounded-2xl border border-white/15 bg-[#181818]/95 p-2 text-white shadow-[0_12px_40px_rgba(0,0,0,0.55)] backdrop-blur-xl md:p-3">
        <div className="flex items-center justify-between px-1 pb-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <Camera className="h-4 w-4 shrink-0 text-gray-400" />
            <span className="font-sans text-xs font-semibold tracking-wide text-gray-100">Vibe Cam</span>
            <span className="h-4 w-px bg-white/15" />
            <span className="truncate font-sans text-xs text-gray-400">{PRESET_OPTIONS.find((option) => option.id === activePreset)?.label}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 font-sans text-[10px] text-gray-400">
            <span className={`h-1.5 w-1.5 rounded-full ${isEditing ? 'bg-cyber-amber' : 'bg-cyber-green'}`} />
            {isEditing ? 'Editing' : 'Camera on'}
          </div>
        </div>

        <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_auto]">
          <div className="min-w-0 rounded-xl bg-black/25 p-1">
            <div className="flex gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {PRESET_OPTIONS.map((option) => {
                const isActive = activePreset === option.id;
                return (
                  <button
                    key={option.id}
                    onClick={() => onChangePreset(option.id)}
                    disabled={isEditing}
                    aria-pressed={isActive}
                    className={`min-h-10 flex-1 whitespace-nowrap rounded-lg px-2.5 font-sans text-[11px] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                      isActive
                        ? 'bg-[#34312b] text-[#ffd27a]'
                        : 'text-gray-400 hover:bg-white/[0.06] hover:text-gray-100'
                    }`}
                    title={option.title}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            onClick={onForceTrigger}
            disabled={isEditing}
            className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#f4b64c]/50 bg-[#f4b64c] px-4 font-sans text-xs font-semibold text-[#21180a] transition-colors hover:bg-[#ffca70] active:bg-[#e2a63e] disabled:cursor-not-allowed disabled:opacity-45 md:min-w-[160px]"
            title="Trigger edit immediately (Shortcut: SPACEBAR)"
          >
            <Zap className="h-4 w-4" />
            <span>{forceDrop.label}</span>
            <span className="hidden rounded border border-black/15 px-1.5 py-0.5 font-mono text-[9px] font-normal lg:inline">SPACE</span>
          </button>
        </div>

        <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5 border-t border-white/10 px-1 pt-2">
          <div className="flex items-center gap-1 rounded-lg bg-black/25 p-0.5 font-sans text-[10px]">
            <button onClick={() => onChangeTriggerMode('both')} aria-pressed={triggerMode === 'both'} className={`rounded-md px-2.5 py-1.5 transition-colors ${triggerMode === 'both' ? 'bg-white/15 text-white' : 'text-gray-400 hover:text-white'}`} title="Auto-detect Drink Sip OR Glasses adjust">Both</button>
            <button onClick={() => onChangeTriggerMode('drink')} aria-pressed={triggerMode === 'drink'} className={`flex items-center gap-1 rounded-md px-2 py-1.5 transition-colors ${triggerMode === 'drink' ? 'bg-white/15 text-white' : 'text-gray-400 hover:text-white'}`} title="Detect Drink Sip only"><Coffee className="h-3.5 w-3.5" /><span className="hidden sm:inline">Drink</span></button>
            <button onClick={() => onChangeTriggerMode('glasses')} aria-pressed={triggerMode === 'glasses'} className={`flex items-center gap-1 rounded-md px-2 py-1.5 transition-colors ${triggerMode === 'glasses' ? 'bg-white/15 text-white' : 'text-gray-400 hover:text-white'}`} title="Detect Glasses adjust only"><Eye className="h-3.5 w-3.5" /><span className="hidden sm:inline">Glasses</span></button>
          </div>

          <span className="mx-0.5 hidden h-5 w-px bg-white/10 sm:block" />

          <div className="flex items-center gap-0.5">
            <button onClick={onSwitchCamera} className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-white/[0.07] hover:text-white" title="Switch front / rear camera" aria-label="Switch camera">
              <Camera className="h-4 w-4" />
            </button>
            <button onClick={onToggleMirror} aria-pressed={isMirrored} className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-white/[0.07] ${isMirrored ? 'text-[#ffd27a]' : 'text-gray-400 hover:text-white'}`} title="Toggle mirror horizontal flip" aria-label="Toggle mirror">
              <FlipHorizontal className="h-4 w-4" />
            </button>
            <button onClick={onToggleSound} className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-white/[0.07] ${soundMuted ? 'text-red-400' : 'text-gray-400 hover:text-white'}`} title={soundMuted ? 'Unmute audio' : 'Mute audio'} aria-label={soundMuted ? 'Unmute audio' : 'Mute audio'}>
              {soundMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
            <button onClick={onOpenSoundboard} className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-[10px] font-sans text-gray-400 transition-colors hover:bg-white/[0.07] hover:text-white" title="Phonk soundtracks & audio volume">
              <Music className="h-4 w-4" /><span>Tracks</span>
            </button>
          </div>

          <button
            onClick={() => {
              const next = sensitivity === 1.0 ? 1.5 : sensitivity === 1.5 ? 2.0 : 1.0;
              onChangeSensitivity(next);
            }}
            className="ml-auto flex h-8 items-center gap-1.5 rounded-lg px-2 font-sans text-[10px] text-gray-400 transition-colors hover:bg-white/[0.07] hover:text-white"
            title="Cycle detection sensitivity (Normal / High / Hyper)"
          >
            <Sliders className="h-3.5 w-3.5" />
            <span>Sensitivity</span>
            <span className="font-medium text-gray-200">{sensitivity === 1.0 ? 'Normal' : sensitivity === 1.5 ? 'High' : 'Hyper'}</span>
          </button>

          {hasDownloadableClip && (
            <button
              onClick={onDownloadClip}
              disabled={isConverting}
              className={`flex h-8 items-center gap-1.5 rounded-lg px-2.5 font-sans text-[10px] font-medium transition-colors disabled:cursor-wait ${
                isConverting ? 'text-[#ffd27a]' : 'text-gray-300 hover:bg-white/[0.07] hover:text-white'
              }`}
              title={isConverting ? 'Processing fast-start MP4...' : 'Download recorded clip in universal MP4 format'}
            >
              {isConverting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
              <span>{isConverting ? 'Converting' : 'Save clip'}</span>
            </button>
          )}

          <button onClick={toggleFullscreen} className="hidden h-8 w-8 items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-white/[0.07] hover:text-white md:flex" title="Toggle Fullscreen" aria-label="Toggle fullscreen">
            <Maximize className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
