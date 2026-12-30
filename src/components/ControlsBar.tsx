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
    <div className="fixed bottom-2 left-1/2 z-30 w-[calc(100%-1rem)] max-w-[920px] -translate-x-1/2 md:bottom-4">
      <div className="overflow-hidden rounded-xl border border-white/10 bg-[#111315]/95 text-white shadow-[0_18px_60px_rgba(0,0,0,0.75)] backdrop-blur-xl">
        <div className="flex items-center justify-between border-b border-white/10 bg-[#1a1c1e] px-3 py-2 md:px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-cyber-amber/40 bg-cyber-amber/10 font-cyber text-[10px] font-black text-cyber-amber">
              VC
            </div>
            <div className="min-w-0 leading-none">
              <div className="truncate font-cyber text-[10px] font-bold tracking-[0.2em] text-white md:text-xs">VIBE CAM <span className="text-gray-500">PLAYER</span></div>
              <div className="mt-1 text-[8px] tracking-[0.18em] text-gray-500 md:text-[9px]">FX DECK · 01</div>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded border border-cyber-green/20 bg-black/40 px-2 py-1 font-mono text-[9px] tracking-wider text-gray-400">
            <span className="h-1.5 w-1.5 rounded-full bg-cyber-green shadow-[0_0_8px_#00ff66]" />
            {isEditing ? <span className="text-cyber-amber">EDITING</span> : <span className="text-cyber-green">LIVE</span>}
            <span className="hidden text-gray-600 sm:inline">·</span>
            <span className="hidden sm:inline">60 FPS</span>
          </div>
        </div>

        <div className="grid gap-2 p-2.5 md:grid-cols-[minmax(0,1fr)_auto] md:gap-3 md:p-3">
          <div className="min-w-0 rounded-lg border border-white/[0.07] bg-[#090b0d] p-2">
            <div className="mb-1.5 flex items-center justify-between px-1">
              <span className="font-mono text-[8px] font-bold tracking-[0.2em] text-gray-500 md:text-[9px]">SELECT FX / EDIT STYLE</span>
              <span className="font-mono text-[8px] tracking-widest text-cyber-amber/70">BANK A</span>
            </div>
            <div className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {PRESET_OPTIONS.map((opt, index) => {
                const isActive = activePreset === opt.id;
                return (
                  <button
                    key={opt.id}
                    onClick={() => onChangePreset(opt.id)}
                    disabled={isEditing}
                    aria-pressed={isActive}
                    className={`flex min-w-[62px] flex-1 flex-col items-center gap-1 rounded-md border px-2 py-2 font-mono transition-all disabled:cursor-not-allowed disabled:opacity-40 md:min-w-[70px] ${
                      isActive
                        ? 'border-cyber-amber/70 bg-cyber-amber/[0.12] text-white shadow-[inset_0_0_16px_rgba(255,183,3,0.08)]'
                        : 'border-white/[0.06] bg-[#17191b] text-gray-500 hover:border-white/20 hover:text-gray-200'
                    }`}
                    title={opt.title}
                  >
                    <span className={`text-[8px] tracking-wider ${isActive ? 'text-cyber-amber' : 'text-gray-600'}`}>{String(index + 1).padStart(2, '0')}</span>
                    <span className="whitespace-nowrap text-[9px] font-bold tracking-wide md:text-[10px]">{opt.label}</span>
                    <span className={`h-1 w-1 rounded-full ${isActive ? 'bg-cyber-amber shadow-[0_0_6px_#ffb703]' : 'bg-gray-700'}`} />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-stretch gap-2 md:min-w-[218px] md:grid-cols-1">
            <button
              onClick={onForceTrigger}
              disabled={isEditing}
              className={`group flex min-h-12 items-center justify-center gap-2 rounded-lg border border-red-400/30 px-3 font-cyber text-[10px] font-bold tracking-wider text-white shadow-lg transition-all hover:brightness-110 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40 md:min-h-0 md:py-2 ${forceDrop.className}`}
              title="Trigger edit immediately (Shortcut: SPACEBAR)"
            >
              <Zap className="h-4 w-4 shrink-0 fill-current text-yellow-300 transition-transform group-hover:scale-110" />
              <span className="truncate">{forceDrop.label}</span>
              <span className="hidden rounded border border-white/20 bg-black/25 px-1.5 py-0.5 font-mono text-[8px] font-normal lg:inline">SPACE</span>
            </button>
            <div className="hidden min-h-12 items-center justify-center gap-1.5 rounded-lg border border-white/[0.07] bg-[#090b0d] px-3 md:flex">
              <span className="font-mono text-[8px] tracking-widest text-gray-600">CUE</span>
              <div className="flex h-5 items-center gap-[2px]" aria-hidden="true">
                {[3, 5, 8, 4, 10, 6, 3, 7, 11, 5, 3, 8, 4, 6, 2, 5, 9, 4, 7, 3, 5, 8, 4, 2].map((height, index) => (
                  <span key={index} className={`w-[2px] rounded-full ${index > 16 ? 'bg-cyber-amber/40' : 'bg-cyber-green/65'}`} style={{ height: `${height}px` }} />
                ))}
              </div>
              <span className="font-mono text-[8px] tracking-widest text-gray-600">FX</span>
            </div>
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-1.5 border-t border-white/[0.07] pt-2 md:col-span-2 md:gap-2">
            <span className="mr-0.5 hidden font-mono text-[8px] tracking-[0.18em] text-gray-600 sm:inline">TRIGGER</span>
            <div className="flex items-center rounded-md border border-white/[0.08] bg-[#090b0d] p-0.5 font-mono text-[9px]">
              <button onClick={() => onChangeTriggerMode('both')} aria-pressed={triggerMode === 'both'} className={`rounded px-2.5 py-1.5 transition-colors ${triggerMode === 'both' ? 'bg-cyber-green text-black font-bold' : 'text-gray-500 hover:text-white'}`} title="Auto-detect Drink Sip OR Glasses adjust">BOTH</button>
              <button onClick={() => onChangeTriggerMode('drink')} aria-pressed={triggerMode === 'drink'} className={`flex items-center gap-1 rounded px-2 py-1.5 transition-colors ${triggerMode === 'drink' ? 'bg-cyber-green text-black font-bold' : 'text-gray-500 hover:text-white'}`} title="Detect Drink Sip only"><Coffee className="h-3 w-3" /><span className="hidden sm:inline">DRINK</span></button>
              <button onClick={() => onChangeTriggerMode('glasses')} aria-pressed={triggerMode === 'glasses'} className={`flex items-center gap-1 rounded px-2 py-1.5 transition-colors ${triggerMode === 'glasses' ? 'bg-cyber-green text-black font-bold' : 'text-gray-500 hover:text-white'}`} title="Detect Glasses adjust only"><Eye className="h-3 w-3" /><span className="hidden sm:inline">GLASSES</span></button>
            </div>

            <div className="mx-0.5 hidden h-6 w-px bg-white/10 sm:block" />

            <div className="flex items-center gap-1">
              <button onClick={onSwitchCamera} className="flex h-8 w-8 items-center justify-center rounded-md border border-white/[0.08] bg-[#191b1d] text-gray-400 transition-colors hover:border-cyber-green/50 hover:text-cyber-green" title="Switch front / rear camera" aria-label="Switch camera">
                <Camera className="h-4 w-4" />
              </button>
              <button onClick={onToggleMirror} aria-pressed={isMirrored} className={`flex h-8 w-8 items-center justify-center rounded-md border transition-colors ${isMirrored ? 'border-cyber-green/60 bg-cyber-green/10 text-cyber-green' : 'border-white/[0.08] bg-[#191b1d] text-gray-400 hover:text-white'}`} title="Toggle mirror horizontal flip" aria-label="Toggle mirror">
                <FlipHorizontal className="h-4 w-4" />
              </button>
              <button onClick={onToggleSound} className={`flex h-8 w-8 items-center justify-center rounded-md border transition-colors ${soundMuted ? 'border-red-500/50 bg-red-950/50 text-red-400' : 'border-white/[0.08] bg-[#191b1d] text-gray-400 hover:border-cyber-green/50 hover:text-cyber-green'}`} title={soundMuted ? 'Unmute audio' : 'Mute audio'} aria-label={soundMuted ? 'Unmute audio' : 'Mute audio'}>
                {soundMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
              <button onClick={onOpenSoundboard} className="flex h-8 items-center gap-1.5 rounded-md border border-white/[0.08] bg-[#191b1d] px-2.5 font-mono text-[9px] font-bold tracking-wide text-cyber-pink transition-colors hover:border-cyber-pink/50" title="Phonk soundtracks & audio volume">
                <Music className="h-3.5 w-3.5" /><span>TRACKS</span>
              </button>
            </div>

            <button
              onClick={() => {
                const next = sensitivity === 1.0 ? 1.5 : sensitivity === 1.5 ? 2.0 : 1.0;
                onChangeSensitivity(next);
              }}
              className="ml-auto flex h-8 items-center gap-1.5 rounded-md border border-white/[0.08] bg-[#191b1d] px-2.5 font-mono text-[9px] text-gray-400 transition-colors hover:border-cyber-green/40"
              title="Cycle detection sensitivity (Normal / High / Hyper)"
            >
              <Sliders className="h-3.5 w-3.5 text-cyber-green" />
              <span className="hidden sm:inline">SENS</span>
              <span className="font-bold text-cyber-green">{sensitivity === 1.0 ? 'NORM' : sensitivity === 1.5 ? 'HIGH' : 'HYPER'}</span>
            </button>

            {hasDownloadableClip && (
              <button
                onClick={onDownloadClip}
                disabled={isConverting}
                className={`flex h-8 items-center gap-1.5 rounded-md px-2.5 font-cyber text-[9px] font-bold tracking-wide transition-all disabled:cursor-wait ${
                  isConverting ? 'bg-amber-400/80 text-black' : 'bg-cyber-green text-black hover:bg-white'
                }`}
                title={isConverting ? 'Processing fast-start MP4...' : 'Download recorded clip in universal MP4 format'}
              >
                {isConverting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                <span className="hidden sm:inline">{isConverting ? 'CONVERTING' : 'MP4'}</span>
              </button>
            )}

            <button onClick={toggleFullscreen} className="hidden h-8 w-8 items-center justify-center rounded-md border border-white/[0.08] bg-[#191b1d] text-gray-400 transition-colors hover:border-cyber-green/50 hover:text-white md:flex" title="Toggle Fullscreen" aria-label="Toggle fullscreen">
              <Maximize className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
