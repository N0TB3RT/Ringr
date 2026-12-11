import React, { useEffect, useState } from 'react';
import { Smartphone, X, Download, BellRing, Music2 } from 'lucide-react';
import { isNativeApp } from '../native';

const STORAGE_KEY = 'ringr-apk-promo';
const RESHOW_AFTER_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export const ApkPromo: React.FC = () => {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (isNativeApp()) return; // never promo the app inside itself
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const dismissedAt = raw ? Number(raw) : 0;
      if (Date.now() - dismissedAt > RESHOW_AFTER_MS) {
        setVisible(true);
      }
    } catch {
      setVisible(true);
    }
  }, []);

  const dismiss = () => {
    try {
      localStorage.setItem(STORAGE_KEY, String(Date.now()));
    } catch {}
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-obsidian-950/80 backdrop-blur-sm animate-in fade-in duration-300"
      onClick={dismiss}
    >
      <div
        className="glass-card w-full max-w-sm p-6 sm:p-8 text-center space-y-5 relative animate-in zoom-in-95 duration-300"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={dismiss}
          className="absolute top-3 right-3 text-cream-400 hover:text-cream-50 transition-colors p-1"
          aria-label="Close"
        >
          <X className="w-4 h-4" />
        </button>

        <img
          src="/logo.png"
          alt="Ringr"
          className="w-16 h-16 rounded-full object-cover ring-1 ring-white/10 shadow-xl shadow-violet-500/25 mx-auto"
        />

        <div className="space-y-2">
          <h2 className="text-xl font-extrabold text-cream-50">
            Get the <span className="text-gradient-animated">Ringr app</span>
          </h2>
          <p className="text-sm text-cream-300/80 leading-relaxed">
            Set ringtones, alarms and notifications on your phone with <strong>one tap</strong> —
            no file manager, no folder hunting.
          </p>
        </div>

        <ul className="text-xs text-cream-400/80 space-y-1.5 text-left">
          <li className="flex items-center gap-2">
            <BellRing className="w-3.5 h-3.5 text-violet-400 shrink-0" />
            One-tap ringtone / alarm / notification setup
          </li>
          <li className="flex items-center gap-2">
            <Music2 className="w-3.5 h-3.5 text-violet-400 shrink-0" />
            Same studio — trim, fades, loudness
          </li>
          <li className="flex items-center gap-2">
            <Smartphone className="w-3.5 h-3.5 text-violet-400 shrink-0" />
            Works anywhere — loads the live site
          </li>
        </ul>

        <div className="space-y-2 pt-1">
          <a
            href="/ringr.apk?v=2"
            download
            className="btn-primary w-full py-3 text-sm flex items-center justify-center gap-2"
          >
            <Download className="w-4 h-4" />
            Download APK
          </a>
          <button
            onClick={dismiss}
            className="btn-secondary w-full py-2.5 text-xs"
          >
            Continue in browser
          </button>
        </div>

        <p className="text-[10px] text-cream-400/50">
          Android only · ~5 MB · free
        </p>
      </div>
    </div>
  );
};