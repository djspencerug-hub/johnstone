import React from 'react';
import { Pause, Play, Square, Volume2 } from 'lucide-react';
import { useAudioPlayer } from '../context/AudioContext';

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function AudioPlayerBar() {
  const { currentTrack, isPlaying, currentTime, duration, playTrack, pause, stop, seek } =
    useAudioPlayer();

  if (!currentTrack) return null;

  const pct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  return (
    <div
      role="region"
      aria-label="Audio preview player"
      className="fixed bottom-0 inset-x-0 z-40 border-t border-[#232734] bg-[#111217]/95 backdrop-blur-md"
    >
      <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2.5 sm:px-6">
        <button
          type="button"
          onClick={() => (isPlaying ? pause() : playTrack(currentTrack))}
          aria-label={isPlaying ? 'Pause preview' : 'Resume preview'}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white hover:bg-blue-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        >
          {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-0.5" />}
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Volume2 className="h-3.5 w-3.5 shrink-0 text-blue-400" />
              <span className="truncate font-semibold text-zinc-100">{currentTrack.title}</span>
              <span className="hidden sm:inline text-zinc-500">· {currentTrack.subtitle}</span>
            </div>
            <span className="font-mono-tabular shrink-0 text-[11px] text-zinc-400">
              {formatTime(currentTime)} / {formatTime(duration)}
            </span>
          </div>

          <div
            onClick={(e) => {
              if (duration <= 0) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              seek(ratio * duration);
            }}
            className="mt-1.5 h-1 w-full cursor-pointer overflow-hidden rounded-full bg-[#232734]"
          >
            <div className="h-full bg-blue-500 transition-[width] duration-100" style={{ width: `${pct}%` }} />
          </div>
        </div>

        <button
          type="button"
          onClick={stop}
          aria-label="Stop and close preview"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#232734] bg-[#171922] text-zinc-300 hover:border-zinc-500 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <Square className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
