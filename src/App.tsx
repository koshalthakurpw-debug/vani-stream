import { useState } from 'react';
import { TopBar } from './components/TopBar';
import { ZoomLiveStudio } from './components/ZoomLiveStudio';
import { DirectLiveStudio } from './components/DirectLiveStudio';
import { ParticipantRoomView } from './components/ParticipantRoomView';
import { OfflineIndicator } from './components/OfflineIndicator';
import type { AppMode } from './types';

function readInitialJoinRoom(): string {
  if (typeof window === 'undefined') return '';
  const raw = new URLSearchParams(window.location.search).get('join') || '';
  return raw.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '').slice(0, 40);
}

function readInitialMode(): AppMode {
  if (typeof window === 'undefined') return 'zoom';
  return new URLSearchParams(window.location.search).get('mode') === 'direct' ? 'direct' : 'zoom';
}

export default function App() {
  const [joinRoomId] = useState<string>(() => readInitialJoinRoom());
  const [mode, setMode] = useState<AppMode>(() => readInitialMode());
  const [sessionKey, setSessionKey] = useState(0);

  if (joinRoomId) {
    return (
      <>
        <ParticipantRoomView roomId={joinRoomId} />
        <OfflineIndicator />
      </>
    );
  }

  const handleSelectMode = (nextMode: AppMode, section?: 'zoom-capture' | 'youtube-dual') => {
    setMode(nextMode);
    if (nextMode === 'zoom' && section) {
      window.setTimeout(() => {
        const el = document.getElementById(section);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 30);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <TopBar
        mode={mode}
        onSelectMode={handleSelectMode}
        onReset={() => setSessionKey((k) => k + 1)}
      />

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6">
        {mode === 'direct' ? (
          <DirectLiveStudio key={`direct-${sessionKey}`} />
        ) : (
          <ZoomLiveStudio key={`zoom-${sessionKey}`} />
        )}
      </main>

      <OfflineIndicator />
    </div>
  );
}
