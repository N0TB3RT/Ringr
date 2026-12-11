import React, { useState, useRef } from 'react';
import { Youtube, UploadCloud, Link2, Loader2, Music, AlertCircle } from 'lucide-react';
import { AudioSession } from '../types';

interface SourceInputProps {
  onImportSuccess: (session: AudioSession) => void;
  onLoadingChange: (isLoading: boolean, message: string) => void;
  isLoading?: boolean;
  loadingMessage?: string;
}

export const SourceInput: React.FC<SourceInputProps> = ({
  onImportSuccess,
  onLoadingChange,
  isLoading = false,
  loadingMessage = '',
}) => {
  const [activeTab, setActiveTab] = useState<'youtube' | 'upload'>('youtube');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleYouTubeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!youtubeUrl.trim() || isLoading) return;

    setError(null);
    onLoadingChange(true, 'Fetching audio from YouTube...');

    try {
      const res = await fetch('/api/import/youtube', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: youtubeUrl.trim() }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.detail || 'Failed to import YouTube video');
      }

      const session: AudioSession = await res.json();
      onImportSuccess(session);
    } catch (err: any) {
      setError(err.message || 'An error occurred while importing YouTube audio.');
    } finally {
      onLoadingChange(false, '');
    }
  };

  const handleFileUpload = async (file: File) => {
    if (!file || isLoading) return;

    setError(null);
    onLoadingChange(true, 'Processing audio file...');

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('title', file.name.replace(/\.[^/.]+$/, ''));

      const res = await fetch('/api/import/upload', {
        method: 'POST',
        body: formData,
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.detail || 'Failed to upload audio file');
      }

      const session: AudioSession = await res.json();
      onImportSuccess(session);
    } catch (err: any) {
      setError(err.message || 'An error occurred while uploading file.');
    } finally {
      onLoadingChange(false, '');
    }
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileUpload(e.dataTransfer.files[0]);
    }
  };

  return (
    <div className={`glass-card p-6 sm:p-8 w-full max-w-3xl mx-auto transition-opacity duration-300 ${isLoading ? 'opacity-80' : ''}`}>
      {/* Tab Selector — sliding pill */}
      <div className="relative flex gap-2 p-1.5 bg-obsidian-900/80 rounded-2xl border border-white/5 mb-6">
        {/* Sliding active indicator */}
        <div
          className="absolute top-1.5 bottom-1.5 rounded-xl bg-gradient-to-r from-violet-500/80 to-fuchsia-500/80 shadow-lg shadow-fuchsia-500/25 transition-[left] duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)]"
          style={{
            left: activeTab === 'youtube' ? '6px' : 'calc(50% + 4px)',
            width: 'calc(50% - 10px)',
          }}
        />
        <button
          onClick={() => !isLoading && setActiveTab('youtube')}
          disabled={isLoading}
          className={`relative z-10 flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-sm font-semibold transition-colors duration-300 ${
            activeTab === 'youtube'
              ? 'text-white'
              : 'text-cream-400 hover:text-cream-200'
          } ${isLoading ? 'opacity-60 cursor-not-allowed' : ''}`}
        >
          <Youtube className={`w-4 h-4 transition-transform duration-300 ${activeTab === 'youtube' ? 'scale-110' : ''}`} />
          YouTube Link
        </button>
        <button
          onClick={() => !isLoading && setActiveTab('upload')}
          disabled={isLoading}
          className={`relative z-10 flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-sm font-semibold transition-colors duration-300 ${
            activeTab === 'upload'
              ? 'text-white'
              : 'text-cream-400 hover:text-cream-200'
          } ${isLoading ? 'opacity-60 cursor-not-allowed' : ''}`}
        >
          <UploadCloud className={`w-4 h-4 transition-transform duration-300 ${activeTab === 'upload' ? 'scale-110' : ''}`} />
          Local File
        </button>
      </div>

      {/* Inline loading banner */}
      {isLoading && (
        <div className="mb-4 p-4 rounded-xl bg-violet-500/10 border border-violet-400/25 flex items-center gap-3">
          <Loader2 className="w-5 h-5 text-violet-400 animate-spin shrink-0" />
          <div>
            <p className="text-sm font-semibold text-violet-200">{loadingMessage || 'Processing...'}</p>
            <p className="text-xs text-cream-400/70">This may take a few seconds for longer tracks.</p>
          </div>
        </div>
      )}

      {error && (
        <div className="mb-4 p-3.5 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm flex items-start gap-2.5">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {activeTab === 'youtube' ? (
        <form onSubmit={handleYouTubeSubmit} className="space-y-4">
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-cream-400/60">
              <Link2 className="w-5 h-5" />
            </div>
            <input
              type="url"
              value={youtubeUrl}
              onChange={(e) => setYoutubeUrl(e.target.value)}
              placeholder="Paste YouTube video link (e.g. https://youtube.com/watch?v=...)"
              className="input-studio pl-12 pr-4 py-3.5 text-base"
              required
              disabled={isLoading}
            />
          </div>
          <button type="submit" className="btn-primary w-full py-3.5 text-base" disabled={isLoading}>
            {isLoading ? (
              <span className="flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                Importing...
              </span>
            ) : (
              'Extract Audio & Open Studio'
            )}
          </button>
          <p className="text-xs text-center text-cream-400/50">
            Supports YouTube, SoundCloud, and other yt-dlp compatible media links.
          </p>
        </form>
      ) : (
        <div
          onDragOver={(e) => { e.preventDefault(); if (!isLoading) setIsDragging(true); }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={onDrop}
          onClick={() => !isLoading && fileInputRef.current?.click()}
          className={`border-2 border-dashed rounded-2xl p-10 text-center transition-all duration-200 ${
            isLoading
              ? 'border-white/5 bg-obsidian-900/40 cursor-wait'
              : isDragging
                ? 'border-violet-400/50 bg-violet-500/5 scale-[1.01] cursor-pointer'
                : 'border-white/10 hover:border-white/20 bg-obsidian-900/40 cursor-pointer'
          }`}
        >
          <input
            type="file"
            ref={fileInputRef}
            className="hidden"
            accept="audio/*,.mp3,.wav,.m4a,.flac,.ogg,.opus"
            onChange={(e) => e.target.files && handleFileUpload(e.target.files[0])}
          />
          <div className="w-14 h-14 mx-auto rounded-2xl bg-white/5 flex items-center justify-center mb-4 text-cream-300">
            {isLoading ? (
              <Loader2 className="w-7 h-7 animate-spin text-violet-400" />
            ) : (
              <Music className="w-7 h-7" />
            )}
          </div>
          <h3 className="text-base font-semibold text-cream-50 mb-1">
            {isLoading ? 'Processing your audio...' : 'Drop audio file here or click to browse'}
          </h3>
          <p className="text-sm text-cream-400/70">
            MP3, WAV, M4A, FLAC, OGG, OPUS supported (Max 100MB)
          </p>
        </div>
      )}
    </div>
  );
};
