import React, { useState, useEffect } from 'react';
import {
  Smartphone,
  Apple,
  Download,
  Bell,
  AlarmClock,
  Music,
  CheckCircle2,
  Loader2,
  FileAudio,
  Share2,
} from 'lucide-react';
import { AudioSession, ExportOptions, ExportResult } from '../types';
import { exportAudio } from '../api';
import { isNativeApp } from '../native';
import { Capacitor } from '@capacitor/core';
import { RingrTones } from '../plugins';
import { Filesystem, Directory } from '@capacitor/filesystem';

interface ExportStudioProps {
  session: AudioSession;
  startTime: number;
  duration: number;
  volumeDb: number;
  fadeIn: number;
  fadeOut: number;
  onExportComplete: (result: ExportResult) => void;
}

export const ExportStudio: React.FC<ExportStudioProps> = ({
  session,
  startTime,
  duration,
  volumeDb,
  fadeIn,
  fadeOut,
  onExportComplete,
}) => {
  const [platform, setPlatform] = useState<'android' | 'ios'>('android');
  const [mediaType, setMediaType] = useState<'ringtones' | 'alarms' | 'notifications'>('ringtones');
  const [customTitle, setCustomTitle] = useState(session.title || 'My Ringtone');
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportResult, setExportResult] = useState<ExportResult | null>(null);
  const [canShareFile, setCanShareFile] = useState(false);
  const [isSettingRingtone, setIsSettingRingtone] = useState(false);
  const native = isNativeApp();

  const handleExport = async () => {
    setExportError(null);
    setExportResult(null);
    setIsExporting(true);

    const options: ExportOptions = {
      audio_id: session.id,
      title: customTitle.trim() || 'Ringr Sound',
      start_time: startTime,
      duration: platform === 'ios' ? Math.min(duration, 30) : duration,
      volume_db: volumeDb,
      fade_in: fadeIn,
      fade_out: fadeOut,
      platform,
      media_type: mediaType,
    };

    try {
      const result = await exportAudio(options);
      setExportResult(result);
      onExportComplete(result);

      // Trigger automatic browser download
      const link = document.createElement('a');
      link.href = result.download_url;
      link.download = result.filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err: any) {
      setExportError(err.message || 'Failed to export audio.');
    } finally {
      setIsExporting(false);
    }
  };

  // Detect whether the browser can share files (Android Chrome, Safari 15+)
  useEffect(() => {
    if (!exportResult) return;
    try {
      const probe = new File(['x'], exportResult.filename, { type: 'audio/mpeg' });
      setCanShareFile(!!(navigator.canShare && navigator.canShare({ files: [probe] })));
    } catch {
      setCanShareFile(false);
    }
  }, [exportResult]);

  const handleShare = async () => {
    if (!exportResult) return;
    try {
      const res = await fetch(exportResult.download_url);
      const blob = await res.blob();
      const file = new File([blob], exportResult.filename, {
        type: blob.type || 'audio/mpeg',
      });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: exportResult.filename });
      }
    } catch {
      // User cancelled share sheet or share failed — non-fatal
    }
  };

  // Native app: register export in MediaStore and open the system picker
  const handleSetAsSound = async () => {
    if (!exportResult || isSettingRingtone) return;
    if (!Capacitor.isPluginAvailable('RingrTones')) {
      setExportError('RingrTones plugin missing — reinstall the latest APK.');
      return;
    }
    setIsSettingRingtone(true);
    try {
      const res = await fetch(exportResult.download_url);
      const blob = await res.blob();
      const base64 = await blobToBase64(blob);
      const cachePath = `ringr_exports/${exportResult.filename}`;
      await Filesystem.writeFile({
        path: cachePath,
        data: base64,
        directory: Directory.Cache,
        recursive: true,
      });
      await RingrTones.setRingtone({
        path: cachePath,
        fileName: exportResult.filename,
        category: mediaType,
      });
      onExportComplete({
        ...exportResult,
        filename: exportResult.filename,
      });
    } catch (err: any) {
      setExportError(err?.message || 'Failed to set sound. Try Download instead.');
    } finally {
      setIsSettingRingtone(false);
    }
  };

  const blobToBase64 = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = reader.result as string;
        resolve(result.split(',')[1] || '');
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });

  return (
    <div className="glass-card p-6 sm:p-8 w-full space-y-6">
      {/* Section Heading */}
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-bold flex items-center gap-2">
            <Smartphone className="w-5 h-5 text-violet-400" />
            <span className="text-gradient-animated">Export &amp; Deploy</span>
          </h3>
          <p className="text-xs text-cream-400/70 mt-0.5">
            Render studio-quality audio and install directly on your device.
          </p>
        </div>
      </div>

      {/* Filename Input */}
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-cream-300">Sound Name</label>
        <input
          type="text"
          value={customTitle}
          onChange={(e) => setCustomTitle(e.target.value)}
          placeholder="Enter ringtone name"
          className="input-studio text-sm"
        />
      </div>

      {/* Platform Selection */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Android Card */}
        <button
          onClick={() => setPlatform('android')}
          className={`p-4 rounded-xl border text-left transition-all duration-200 ${
            platform === 'android'
              ? 'bg-violet-400/10 border-violet-400/40 shadow-violet-500/25'
              : 'bg-obsidian-900/40 border-white/5 hover:border-white/15'
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <Smartphone className={`w-5 h-5 ${platform === 'android' ? 'text-violet-400' : 'text-cream-400'}`} />
              <span className={`font-semibold text-sm ${platform === 'android' ? 'text-cream-50' : 'text-cream-300'}`}>
                Android
              </span>
            </div>
            {platform === 'android' && <CheckCircle2 className="w-4 h-4 text-violet-400" />}
          </div>
          <p className="text-xs text-cream-400/70 leading-relaxed">
            High-fidelity MP3 (320kbps) with automatic media type tagging.
          </p>
        </button>

        {/* iOS Card */}
        <button
          onClick={() => setPlatform('ios')}
          className={`p-4 rounded-xl border text-left transition-all duration-200 ${
            platform === 'ios'
              ? 'bg-violet-400/10 border-violet-400/40 shadow-violet-500/25'
              : 'bg-obsidian-900/40 border-white/5 hover:border-white/15'
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <Apple className={`w-5 h-5 ${platform === 'ios' ? 'text-violet-400' : 'text-cream-400'}`} />
              <span className={`font-semibold text-sm ${platform === 'ios' ? 'text-cream-50' : 'text-cream-300'}`}>
                iPhone / iPad
              </span>
            </div>
            {platform === 'ios' && <CheckCircle2 className="w-4 h-4 text-violet-400" />}
          </div>
          <p className="text-xs text-cream-400/70 leading-relaxed">
            Strict 30s limit. Encoded in standard .m4r format.
          </p>
        </button>
      </div>

      {/* Android Media Category — only meaningful in the native app */}
      {native && platform === 'android' && (
        <div className="space-y-2.5 p-4 rounded-xl bg-obsidian-900/40 border border-white/5">
          <label className="text-xs font-medium text-cream-300">Target Sound Category</label>
          <div className="grid grid-cols-3 gap-2">
            <button
              onClick={() => setMediaType('ringtones')}
              className={`flex flex-col items-center justify-center gap-1.5 p-3 rounded-lg border text-xs font-medium transition-all ${
                mediaType === 'ringtones'
                  ? 'bg-violet-400/15 border-violet-400/40 text-violet-400'
                  : 'bg-white/5 border-white/5 text-cream-400 hover:bg-white/10'
              }`}
            >
              <Music className="w-4 h-4" />
              <span>Ringtone</span>
            </button>
            <button
              onClick={() => setMediaType('alarms')}
              className={`flex flex-col items-center justify-center gap-1.5 p-3 rounded-lg border text-xs font-medium transition-all ${
                mediaType === 'alarms'
                  ? 'bg-violet-400/15 border-violet-400/40 text-violet-400'
                  : 'bg-white/5 border-white/5 text-cream-400 hover:bg-white/10'
              }`}
            >
              <AlarmClock className="w-4 h-4" />
              <span>Alarm</span>
            </button>
            <button
              onClick={() => setMediaType('notifications')}
              className={`flex flex-col items-center justify-center gap-1.5 p-3 rounded-lg border text-xs font-medium transition-all ${
                mediaType === 'notifications'
                  ? 'bg-violet-400/15 border-violet-400/40 text-violet-400'
                  : 'bg-white/5 border-white/5 text-cream-400 hover:bg-white/10'
              }`}
            >
              <Bell className="w-4 h-4" />
              <span>Notification</span>
            </button>
          </div>
        </div>
      )}

      {/* Error Alert */}
      {exportError && (
        <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm">
          {exportError}
        </div>
      )}

      {/* Action Button */}
      <button
        onClick={handleExport}
        disabled={isExporting}
        className="btn-primary w-full py-4 text-base flex items-center justify-center gap-2.5"
      >
        {isExporting ? (
          <>
            <Loader2 className="w-5 h-5 animate-spin" />
            <span>Rendering Audio with FFmpeg...</span>
          </>
        ) : (
          <>
            <Download className="w-5 h-5" />
            <span>Export {platform === 'android' ? 'MP3' : 'M4R'} Sound</span>
          </>
        )}
      </button>

      {/* Export Result Panel */}
      {exportResult && (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-400/25 space-y-3">
          <div className="flex items-center gap-2 text-emerald-300">
            <CheckCircle2 className="w-4 h-4" />
            <span className="text-sm font-semibold">Export ready</span>
            <span className="text-xs text-cream-400/70 font-mono ml-auto truncate">
              {(exportResult.file_size_bytes / 1024).toFixed(0)} KB
            </span>
          </div>
          <p className="text-xs text-cream-400/80 font-mono break-all">{exportResult.filename}</p>

          {/* Native app: one-tap register + system picker */}
          {native && platform === 'android' && (
            <button
              onClick={handleSetAsSound}
              disabled={isSettingRingtone}
              className="btn-primary w-full py-3 text-sm flex items-center justify-center gap-2"
            >
              {isSettingRingtone ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Smartphone className="w-4 h-4" />
              )}
              {isSettingRingtone
                ? 'Registering...'
                : `Set as ${mediaType === 'ringtones' ? 'Ringtone' : mediaType === 'alarms' ? 'Alarm' : 'Notification'}`}
            </button>
          )}
          {native && platform === 'android' && (
            <p className="text-[11px] text-cream-400/60 -mt-1">
              Registers the sound, then opens the picker (Sound settings on Xiaomi) — confirm to finish.
            </p>
          )}

          <div className="grid grid-cols-2 gap-2">
            <a
              href={exportResult.download_url}
              download={exportResult.filename}
              className="btn-secondary text-xs py-2.5 flex items-center justify-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Download
            </a>
            {canShareFile && (
              <button
                onClick={handleShare}
                className="btn-secondary text-xs py-2.5 flex items-center justify-center gap-1.5"
              >
                <Share2 className="w-3.5 h-3.5" />
                Share to phone
              </button>
            )}
          </div>
          {platform === 'android' && !native && (
            <p className="text-[11px] text-cream-400/60">
              Get the <a href="/ringr.apk?v=2" className="text-violet-300 underline">Ringr app</a> for one-tap setup.
            </p>
          )}
        </div>
      )}

      {/* Post-export guidance */}
      {platform === 'ios' ? (
        <div className="p-4 rounded-xl bg-obsidian-900/60 border border-white/5 text-xs text-cream-400/80 space-y-2">
          <h4 className="font-semibold text-cream-200 flex items-center gap-1.5">
            <FileAudio className="w-4 h-4 text-violet-400" />
            How to install on your iPhone:
          </h4>
          <ol className="list-decimal list-inside space-y-1 text-cream-400/70">
            <li>Connect your iPhone to your computer and open <strong className="text-cream-200">Finder</strong> (or iTunes).</li>
            <li>Drag the downloaded <strong className="text-cream-200">.m4r</strong> file into your iPhone under <strong className="text-cream-200">Tones</strong>.</li>
            <li>On your iPhone, go to <strong className="text-cream-200">Settings &gt; Sounds &amp; Haptics &gt; Ringtone</strong> to select it.</li>
          </ol>
        </div>
      ) : !native ? (
        <div className="p-4 rounded-xl bg-violet-400/10 border border-violet-400/25 text-xs text-cream-300/80 space-y-2">
          <h4 className="font-semibold text-cream-100 flex items-center gap-1.5">
            <Smartphone className="w-4 h-4 text-violet-400" />
            Want one-tap setup?
          </h4>
          <p>
            The <strong>Ringr app</strong> registers this sound and sets it as your ringtone
            in two taps.{' '}
            <a href="/ringr.apk?v=2" download className="text-violet-300 underline font-medium">
              Download the APK
            </a>
          </p>
        </div>
      ) : null}
    </div>
  );
};