import { Radio, RotateCcw } from 'lucide-react';
import type { AppMode } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarProps {
  mode: AppMode;
  onSelectMode: (mode: AppMode, section?: 'zoom-capture' | 'youtube-dual') => void;
  onReset: () => void;
}

export function TopBar({ mode, onSelectMode, onReset }: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => onSelectMode('zoom', 'zoom-capture')}
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
        >
          VaniStream
        </button>

        <nav className="flex items-center gap-3 sm:gap-6 text-xs sm:text-sm font-medium text-slate-600 overflow-x-auto">
          <button
            type="button"
            onClick={() => onSelectMode('zoom', 'zoom-capture')}
            className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'zoom'
                ? 'border-red-600 text-slate-900'
                : 'border-transparent hover:text-slate-900 hover:border-slate-300'
            }`}
          >
            Zoom Screen Studio
          </button>
          <button
            type="button"
            onClick={() => onSelectMode('zoom', 'youtube-dual')}
            className="hidden sm:inline-flex py-1 border-b-2 border-transparent hover:text-slate-900 hover:border-slate-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Dual YouTube Broadcast
          </button>
          <button
            type="button"
            onClick={() => onSelectMode('direct')}
            className={`inline-flex items-center gap-1.5 py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'direct'
                ? 'border-red-600 text-slate-900'
                : 'border-transparent hover:text-slate-900 hover:border-slate-300'
            }`}
          >
            <Radio
              className={`w-3.5 h-3.5 ${mode === 'direct' ? 'text-red-600' : 'text-slate-400'}`}
              aria-hidden="true"
            />
            <span>Direct Live</span>
          </button>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton />
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-2 px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Reset Session</span>
          </button>
        </div>
      </div>
    </header>
  );
}
