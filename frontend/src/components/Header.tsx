import React, { useEffect, useState } from 'react';
import { Sparkles, Download, Smartphone } from 'lucide-react';
import { canInstall, onInstallStateChange, promptInstall } from '../pwa';

// APK served by the backend at /ringr.apk; VITE_APK_URL overrides (e.g. GitHub Release)
const APK_URL: string = import.meta.env.VITE_APK_URL || '/ringr.apk?v=2';

export const Header: React.FC = () => {
  const [installable, setInstallable] = useState(canInstall());

  useEffect(() => onInstallStateChange(() => setInstallable(canInstall())), []);

  const handleInstall = async () => {
    await promptInstall();
  };

  return (
    <header className="sticky top-0 z-40 w-full border-b border-white/5 bg-obsidian-950/70 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <img
            src="/logo.png"
            alt="Ringr logo"
            className="w-10 h-10 rounded-full object-cover ring-1 ring-white/10 shadow-lg shadow-violet-500/20 transition-transform duration-300 hover:scale-105 hover:-rotate-3"
          />
          <div>
            <h1 className="text-lg font-bold tracking-tight text-cream-50 flex items-center gap-2">
              Ringr
              <span className="inline-flex items-end gap-[3px] h-4 text-violet-400" aria-hidden>
                <span className="eq-bar" />
                <span className="eq-bar" />
                <span className="eq-bar" />
                <span className="eq-bar" />
              </span>
            </h1>
            <p className="text-[11px] text-cream-400/60 -mt-0.5">Craft custom ringtones & notifications</p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-4">
          <div className="hidden sm:flex items-center gap-2 text-xs text-cream-300/80 bg-white/5 px-3 py-1.5 rounded-full border border-white/5">
            <Sparkles className="w-3.5 h-3.5 text-violet-400" />
            <span>Android & iOS Ready</span>
          </div>

          {APK_URL && (
            <a
              href={APK_URL}
              className="btn-secondary text-xs py-2 px-3 flex items-center gap-1.5"
              title="Download Android app"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Get APK</span>
            </a>
          )}

          {installable && (
            <button
              onClick={handleInstall}
              className="btn-primary text-xs py-2 px-4 flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Install</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
