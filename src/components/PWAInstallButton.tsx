import { useState } from 'react';
import { Download, ExternalLink, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const isEmbeddedIframe =
    typeof window !== 'undefined' &&
    (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

  const handleClick = () => {
    if (isInstallable) {
      void install();
    } else {
      setShowGuide(true);
    }
  };

  const standaloneUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/?mode=direct` : '/?mode=direct';

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-3.5 h-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">Install App</span>
        <span className="sm:hidden">Install</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="VaniStream"
                  className="w-10 h-10 rounded-xl shrink-0"
                />
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900">
                    Install VaniStream Live Studio
                  </h3>
                  <p className="text-xs text-slate-500">
                    Standalone desktop studio app for Windows, Mac & mobile
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Close install instructions"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="list-decimal list-inside space-y-2 text-xs text-slate-700 leading-relaxed">
                <li>Tap the <strong>Share</strong> button in Safari.</li>
                <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                <li>Launch <strong>VaniStream</strong> directly from your home screen.</li>
              </ol>
            ) : (
              <div className="space-y-3">
                <ol className="list-decimal list-inside space-y-2 text-xs text-slate-700 leading-relaxed">
                  <li>
                    {isEmbeddedIframe
                      ? 'Open VaniStream in its own Chrome or Edge tab using the button below.'
                      : 'Click the Install icon inside the Chrome/Edge address bar (top-right).'}
                  </li>
                  <li>
                    Or open browser menu (<strong>⋮</strong>) → <strong>Cast, save, and share</strong> → <strong>Install VaniStream Live Studio</strong>.
                  </li>
                  <li>
                    It installs as a dedicated desktop app with its own taskbar/desktop icon and opens directly in <strong>Direct Live</strong> mode.
                  </li>
                </ol>
                {typeof window !== 'undefined' && /^ais-(dev|pre)-/i.test(window.location.hostname) && (
                  <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-[11px] text-amber-900 leading-relaxed">
                    <strong>Installing on other studio PCs?</strong> Publish this app in AI Studio first and open the public published URL on those PCs so they don&apos;t hit Google 403.
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              {!isIOS && isEmbeddedIframe && (
                <a
                  href={standaloneUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors"
                >
                  <span>Open Full Tab</span>
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              )}
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
