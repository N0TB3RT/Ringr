import React, { useState, useCallback, useRef } from 'react';
import { Header } from './components/Header';
import { SourceInput } from './components/SourceInput';
import { WaveformStudio } from './components/WaveformStudio';
import { ExportStudio } from './components/ExportStudio';
import { Toast } from './components/Toast';
import { ApkPromo } from './components/ApkPromo';
import { AudioSession, WaveformData, ExportResult, ToastMessage } from './types';
import { getWaveform } from './api';

export const App: React.FC = () => {
  // Audio Session & Waveform state
  const [session, setSession] = useState<AudioSession | null>(null);
  const [waveform, setWaveform] = useState<WaveformData | null>(null);

  // Trim & FX state
  const [trimStart, setTrimStart] = useState(0);
  const [trimDuration, setTrimDuration] = useState(30);
  const [volumeDb, setVolumeDb] = useState(0);
  const [fadeIn, setFadeIn] = useState(0.5);
  const [fadeOut, setFadeOut] = useState(1.0);

  // UI state
  const [isLoading, setIsLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState('');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const loadingToastIdRef = useRef<string | null>(null);

  const addToast = useCallback((type: ToastMessage['type'], title: string, message?: string) => {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts((prev) => [...prev, { id, type, title, message }]);
    return id;
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const handleLoadingChange = useCallback((loading: boolean, msg: string) => {
    setIsLoading(loading);
    setLoadingMessage(msg);
    if (loading) {
      const id = addToast('loading', 'Processing Audio', msg);
      loadingToastIdRef.current = id;
    } else if (loadingToastIdRef.current) {
      dismissToast(loadingToastIdRef.current);
      loadingToastIdRef.current = null;
    }
  }, [addToast, dismissToast]);

  const handleImportSuccess = useCallback(async (newSession: AudioSession) => {
    setSession(newSession);
    setTrimStart(0);
    setTrimDuration(Math.min(30, newSession.duration || 30));
    setVolumeDb(0);
    setFadeIn(0.5);
    setFadeOut(1.0);

    addToast('success', 'Audio Loaded', `"${newSession.title}" ready in studio.`);

    // Fetch waveform data
    try {
      const wf = await getWaveform(newSession.id);
      setWaveform(wf);
    } catch (err) {
      console.error('Failed to fetch waveform:', err);
      // Fallback waveform if backend waveform endpoint fails
      setWaveform({
        peaks: Array.from({ length: 800 }, (_, i) => 0.3 + 0.5 * Math.abs(Math.sin(i * 0.05))),
        duration: newSession.duration,
      });
    }
  }, [addToast]);

  const handleTrimChange = useCallback((start: number, dur: number) => {
    setTrimStart(start);
    setTrimDuration(dur);
  }, []);

  const handleEffectsChange = useCallback((vol: number, fin: number, fout: number) => {
    setVolumeDb(vol);
    setFadeIn(fin);
    setFadeOut(fout);
  }, []);

  const handleExportComplete = useCallback((result: ExportResult) => {
    addToast(
      'success',
      'Export Successful!',
      `${result.filename} (${(result.file_size_bytes / 1024).toFixed(1)} KB) downloaded.`
    );
  }, [addToast]);

  const handleReset = () => {
    setSession(null);
    setWaveform(null);
    setTrimStart(0);
    setTrimDuration(30);
    setVolumeDb(0);
    setFadeIn(0.5);
    setFadeOut(1.0);
  };

  return (
    <div className="min-h-screen bg-obsidian-950 relative flex flex-col overflow-hidden">
      {/* Animated festival gradient orbs */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none z-0">
        <div className="orb orb-violet" />
        <div className="orb orb-magenta" />
        <div className="orb orb-cyan" />
        <div className="orb orb-amber" />
      </div>
      <div className="noise-overlay" />

      <div className="relative z-10 flex flex-col min-h-screen">
        <Header />

        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
          {!session ? (
            /* Step 1: Source Input View */
            <div className={`flex flex-col items-center justify-center min-h-[60vh] space-y-6 transition-opacity duration-300 ${isLoading ? 'opacity-60 pointer-events-none' : ''}`}>
              <img
                src="/logo.png"
                alt="Ringr"
                className="w-20 h-20 sm:w-24 sm:h-24 rounded-full object-cover ring-1 ring-white/10 shadow-2xl shadow-violet-500/25 mx-auto mb-2"
              />
              <div className="text-center max-w-2xl space-y-3 mb-4">
                <span className="inline-block px-3 py-1 rounded-full text-xs font-semibold bg-violet-500/10 text-violet-300 border border-violet-400/25 tracking-wide uppercase">
                  Audio Studio
                </span>
                <h2 className="text-3xl sm:text-4xl font-extrabold text-cream-50 tracking-tight">
                  Craft your perfect <span className="text-gradient-animated">sound</span>
                </h2>
                <p className="text-cream-300/70 text-sm sm:text-base leading-relaxed">
                  Extract crystal-clear audio from YouTube or upload local tracks. Trim to exact seconds, tune fades, and export production-ready ringtones for Android and iOS.
                </p>
              </div>

              <SourceInput
                onImportSuccess={handleImportSuccess}
                onLoadingChange={handleLoadingChange}
                isLoading={isLoading}
                loadingMessage={loadingMessage}
              />
            </div>
          ) : (
            /* Step 2 & 3: Studio Editor & Export View */
            <div className="space-y-8">
              {/* Top Action Bar */}
              <div className="flex items-center justify-end">
                <button
                  onClick={handleReset}
                  className="btn-secondary text-xs flex items-center gap-1.5"
                >
                  ← Import New Track
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                {/* Waveform Editor (Left / Main Column) */}
                <div className="lg:col-span-7 space-y-6">
                  {waveform && (
                    <WaveformStudio
                      session={session}
                      waveform={waveform}
                      onTrimChange={handleTrimChange}
                      onEffectsChange={handleEffectsChange}
                    />
                  )}
                </div>

                {/* Export Panel (Right Column) */}
                <div className="lg:col-span-5">
                  <ExportStudio
                    session={session}
                    startTime={trimStart}
                    duration={trimDuration}
                    volumeDb={volumeDb}
                    fadeIn={fadeIn}
                    fadeOut={fadeOut}
                    onExportComplete={handleExportComplete}
                  />
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* APK promo — first visit on web only */}
      <ApkPromo />

      {/* APK promo — first visit on web only */}
      <ApkPromo />

      {/* Toast Notifications */}
      <div className="fixed bottom-6 right-6 z-50 space-y-3">
        {toasts.map((toast) => (
          <Toast key={toast.id} toast={toast} onDismiss={dismissToast} />
        ))}
      </div>
    </div>
  );
};
