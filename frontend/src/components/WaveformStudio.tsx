import React, { useRef, useEffect, useState, useCallback } from 'react';
import {
  Play,
  Pause,
  Repeat,
  Volume2,
  SkipBack,
  SkipForward,
  ChevronLeft,
  ChevronRight,
  Scissors,
  RotateCcw,
  Music,
} from 'lucide-react';
import { AudioSession, WaveformData } from '../types';

interface WaveformStudioProps {
  session: AudioSession;
  waveform: WaveformData;
  onTrimChange: (startTime: number, duration: number) => void;
  onEffectsChange: (volumeDb: number, fadeIn: number, fadeOut: number) => void;
}

export const WaveformStudio: React.FC<WaveformStudioProps> = ({
  session,
  waveform,
  onTrimChange,
  onEffectsChange,
}) => {
  // Audio playback refs
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const fadeGainRef = useRef<GainNode | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const animFrameRef = useRef<number | null>(null);

  // Canvas ref
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Playback state
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(session.duration);
  const [isLooping, setIsLooping] = useState(true);

  // Trim state (in seconds)
  const [trimStart, setTrimStart] = useState(0);
  const [trimDuration, setTrimDuration] = useState(Math.min(30, session.duration));

  // Audio effects state
  const [volumeDb, setVolumeDb] = useState(0);
  const [fadeIn, setFadeIn] = useState(0.5);
  const [fadeOut, setFadeOut] = useState(1.0);

  // Drag state
  const [isDraggingStart, setIsDraggingStart] = useState(false);
  const [isDraggingEnd, setIsDraggingEnd] = useState(false);
  const [isDraggingPlayhead, setIsDraggingPlayhead] = useState(false);
  const [isDraggingWaveform, setIsDraggingWaveform] = useState(false);

  // Initialize audio element & Web Audio API
  useEffect(() => {
    const audio = new Audio(`/api/audio/${session.id}/stream`);
    audio.crossOrigin = 'anonymous';
    audio.preload = 'auto';
    audioRef.current = audio;

    const handleLoadedMetadata = () => {
      if (audio.duration && isFinite(audio.duration)) {
        setDuration(audio.duration);
        setTrimDuration((prev) => Math.min(prev, audio.duration));
      }
    };

    audio.addEventListener('loadedmetadata', handleLoadedMetadata);

    return () => {
      audio.pause();
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata);
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, [session.id]);

  // Setup Web Audio chain lazily on first play
  const ensureAudioContext = useCallback(async () => {
    if (!audioCtxRef.current && audioRef.current) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;

      const source = ctx.createMediaElementSource(audioRef.current);
      const gain = ctx.createGain();
      const fadeGain = ctx.createGain();

      // Chain: source -> volume gain -> fade gain -> destination
      source.connect(gain);
      gain.connect(fadeGain);
      fadeGain.connect(ctx.destination);

      sourceNodeRef.current = source;
      gainNodeRef.current = gain;
      fadeGainRef.current = fadeGain;
    }

    if (audioCtxRef.current?.state === 'suspended') {
      await audioCtxRef.current.resume();
    }
  }, []);

  // Sync volume to gain node
  useEffect(() => {
    if (gainNodeRef.current) {
      const linear = Math.pow(10, volumeDb / 20);
      gainNodeRef.current.gain.setTargetAtTime(linear, audioCtxRef.current?.currentTime || 0, 0.05);
    }
    onEffectsChange(volumeDb, fadeIn, fadeOut);
  }, [volumeDb, fadeIn, fadeOut, onEffectsChange]);

  // Compute fade gain at a given position inside the clip (0..trimDuration)
  const gainAt = useCallback(
    (pos: number, dur: number, fi: number, fo: number) => {
      let v = 1;
      if (fi > 0.01 && pos < fi) v = Math.min(v, pos / fi);
      const foStart = Math.max(fi, dur - fo);
      if (fo > 0.01 && pos > foStart) {
        v = Math.min(v, Math.max(0, (dur - pos) / Math.max(0.01, dur - foStart)));
      }
      return Math.max(0, Math.min(1, v));
    },
    []
  );

  // Schedule fade automation on the fade GainNode for the remaining playback
  const scheduleFades = useCallback(() => {
    const audio = audioRef.current;
    const ctx = audioCtxRef.current;
    const fadeGain = fadeGainRef.current;
    if (!audio || !ctx || !fadeGain) return;

    const now = ctx.currentTime;
    const pos = Math.max(0, Math.min(trimDuration, audio.currentTime - trimStart));
    const remaining = trimDuration - pos;
    if (remaining <= 0.01) {
      fadeGain.gain.setValueAtTime(0, now);
      return;
    }

    const fi = Math.min(Math.max(fadeIn, 0), trimDuration);
    const fo = Math.min(Math.max(fadeOut, 0), trimDuration);

    // Build a gain curve for the remaining clip portion
    const N = 128;
    const curve = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const p = pos + (i / (N - 1)) * remaining;
      curve[i] = gainAt(p, trimDuration, fi, fo);
    }

    const g = fadeGain.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(curve[0], now);
    g.setValueCurveAtTime(curve, now, remaining);
  }, [trimStart, trimDuration, fadeIn, fadeOut, gainAt]);

  // Handle Play / Pause
  const handlePlayPause = async () => {
    if (!audioRef.current) return;
    const audio = audioRef.current;

    if (audio.paused) {
      // If at end of selection or outside selection, reset to trimStart
      if (audio.currentTime < trimStart || audio.currentTime >= trimStart + trimDuration) {
        audio.currentTime = trimStart;
      }
      await ensureAudioContext();
      scheduleFades();
      audio.play().catch((e) => console.error('Playback error:', e));
      setIsPlaying(true);
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  };

  // Replay: jump back to trim start and play the selection again
  const handleReplay = async () => {
    if (!audioRef.current) return;
    const audio = audioRef.current;
    audio.currentTime = trimStart;
    await ensureAudioContext();
    scheduleFades();
    audio.play().catch((e) => console.error('Playback error:', e));
    setIsPlaying(true);
  };

  // Animation loop & playback boundary check
  useEffect(() => {
    const animate = () => {
      if (audioRef.current) {
        const t = audioRef.current.currentTime;
        setCurrentTime(t);

        // Loop within trim selection
        if (isPlaying && isLooping && t >= trimStart + trimDuration) {
          audioRef.current.currentTime = trimStart;
          scheduleFades();
        }
        // Stop if outside selection and not looping
        if (isPlaying && !isLooping && (t < trimStart || t >= trimStart + trimDuration)) {
          audioRef.current.pause();
          setIsPlaying(false);
        }
      }
      animFrameRef.current = requestAnimationFrame(animate);
    };

    animFrameRef.current = requestAnimationFrame(animate);
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [isPlaying, isLooping, trimStart, trimDuration, scheduleFades]);

  // Re-schedule fades if effects change mid-playback
  useEffect(() => {
    if (isPlaying) scheduleFades();
  }, [fadeIn, fadeOut, trimStart, trimDuration, isPlaying, scheduleFades]);

  // Canvas drawing
  const drawWaveform = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = container.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const { peaks, duration: totalDuration } = waveform;
    const midY = height / 2;

    // Calculate trim selection pixel bounds
    const selStartX = (trimStart / totalDuration) * width;
    const selEndX = ((trimStart + trimDuration) / totalDuration) * width;

    // 1. Draw dim background outside selection
    ctx.fillStyle = 'rgba(13, 11, 18, 0.4)';
    ctx.fillRect(0, 0, selStartX, height);
    ctx.fillRect(selEndX, 0, width - selEndX, height);

    // 2. Draw waveform bars
    const barWidth = Math.max(1, width / peaks.length);
    const centerColor = '#a78bfa'; // violet-400
    const edgeColor = '#ec4899'; // fuchsia-500

    for (let i = 0; i < peaks.length; i++) {
      const x = (i / peaks.length) * width;
      const peak = peaks[i];
      const barHeight = Math.max(2, peak * (height * 0.85));
      const isSelected = x >= selStartX && x <= selEndX;

      const grad = ctx.createLinearGradient(x, midY - barHeight / 2, x, midY + barHeight / 2);
      if (isSelected) {
        grad.addColorStop(0, '#c4b5fd');
        grad.addColorStop(0.5, centerColor);
        grad.addColorStop(1, edgeColor);
      } else {
        grad.addColorStop(0, 'rgba(139, 92, 246, 0.25)');
        grad.addColorStop(0.5, 'rgba(139, 92, 246, 0.35)');
        grad.addColorStop(1, 'rgba(236, 72, 153, 0.25)');
      }

      ctx.fillStyle = grad;
      ctx.fillRect(x, midY - barHeight / 2, barWidth + 0.5, barHeight);
    }

    // 3. Draw fade curve overlays inside the selection
    const selWidth = selEndX - selStartX;
    if (selWidth > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(selStartX, 0, selWidth, height);
      ctx.clip();

      // Fade-in gradient: dark at start -> transparent
      const fiDur = Math.min(fadeIn, trimDuration);
      if (fiDur > 0.01) {
        const fiW = (fiDur / trimDuration) * selWidth;
        const gradIn = ctx.createLinearGradient(selStartX, 0, selStartX + fiW, 0);
        gradIn.addColorStop(0, 'rgba(13, 11, 18, 0.7)');
        gradIn.addColorStop(1, 'rgba(13, 11, 18, 0)');
        ctx.fillStyle = gradIn;
        ctx.fillRect(selStartX, 0, fiW, height);
      }

      // Fade-out gradient: transparent -> dark at end
      const foDur = Math.min(fadeOut, trimDuration);
      if (foDur > 0.01) {
        const foW = (foDur / trimDuration) * selWidth;
        const gradOut = ctx.createLinearGradient(selEndX - foW, 0, selEndX, 0);
        gradOut.addColorStop(0, 'rgba(13, 11, 18, 0)');
        gradOut.addColorStop(1, 'rgba(13, 11, 18, 0.7)');
        ctx.fillStyle = gradOut;
        ctx.fillRect(selEndX - foW, 0, foW, height);
      }

      ctx.restore();
    }

    // 4. Draw selection bounding box
    ctx.strokeStyle = 'rgba(167, 139, 250, 0.6)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(selStartX, 2, selWidth, height - 4);

    // 5. Draw playhead
    const playheadX = (currentTime / totalDuration) * width;
    ctx.strokeStyle = '#f59e0b'; // amber-500
    ctx.lineWidth = 2;
    ctx.shadowColor = '#f59e0b';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(playheadX, 0);
    ctx.lineTo(playheadX, height);
    ctx.stroke();
    ctx.shadowBlur = 0;

    // 6. Draw trim handles (large, glowing, touch-friendly)
    const handleWidth = 7;
    const drawHandle = (x: number, isActive: boolean) => {
      const grad = ctx.createLinearGradient(x - handleWidth / 2, 0, x + handleWidth / 2, 0);
      grad.addColorStop(0, 'rgba(167, 139, 250, 0.3)');
      grad.addColorStop(0.5, isActive ? '#f0abfc' : '#a78bfa');
      grad.addColorStop(1, 'rgba(167, 139, 250, 0.3)');

      ctx.fillStyle = grad;
      // Pill-shaped handle spanning full height
      ctx.beginPath();
      ctx.roundRect(x - handleWidth / 2, 0, handleWidth, height, 4);
      ctx.fill();

      // Grip dots
      ctx.fillStyle = 'rgba(13, 11, 18, 0.6)';
      for (let dy = height * 0.3; dy < height * 0.75; dy += 8) {
        ctx.beginPath();
        ctx.arc(x, dy, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    drawHandle(selStartX, isDraggingStart);
    drawHandle(selEndX, isDraggingEnd);
  }, [waveform, trimStart, trimDuration, currentTime, isDraggingStart, isDraggingEnd, fadeIn, fadeOut]);

  useEffect(() => {
    drawWaveform();
  }, [drawWaveform]);

  // Handle canvas resize
  useEffect(() => {
    const handleResize = () => drawWaveform();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [drawWaveform]);

  // Convert mouse/touch X coordinate to time
  const getTimeFromX = (clientX: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return 0;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const percentage = Math.max(0, Math.min(1, x / rect.width));
    return percentage * waveform.duration;
  };

  // Pointer events for dragging
  const handlePointerDown = (e: React.PointerEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const clickTime = getTimeFromX(e.clientX);
    const selStartX = trimStart;
    const selEndX = trimStart + trimDuration;
    const threshold = (waveform.duration / 100) * 2; // 2% threshold

    // Check if clicking near handles (generous 28px touch area)
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const startHandleX = (selStartX / waveform.duration) * rect.width;
    const endHandleX = (selEndX / waveform.duration) * rect.width;
    const HANDLE_HIT = 28; // px touch target

    if (Math.abs(x - startHandleX) < HANDLE_HIT) {
      setIsDraggingStart(true);
      canvas.setPointerCapture(e.pointerId);
    } else if (Math.abs(x - endHandleX) < HANDLE_HIT) {
      setIsDraggingEnd(true);
      canvas.setPointerCapture(e.pointerId);
    } else {
      // Check if grabbing the playhead (generous hit zone for touch)
      const playheadX = (currentTime / waveform.duration) * rect.width;
      if (Math.abs(x - playheadX) < 18) {
        setIsDraggingPlayhead(true);
        canvas.setPointerCapture(e.pointerId);
        if (audioRef.current) {
          audioRef.current.currentTime = Math.max(0, Math.min(waveform.duration, clickTime));
        }
      } else {
        // Click on waveform to seek
        if (audioRef.current) {
          audioRef.current.currentTime = Math.max(0, Math.min(waveform.duration, clickTime));
        }
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const newTime = getTimeFromX(e.clientX);

    if (isDraggingStart) {
      const newStart = Math.max(0, Math.min(newTime, trimStart + trimDuration - 1));
      setTrimStart(newStart);
      onTrimChange(newStart, trimDuration);
    } else if (isDraggingEnd) {
      const newEnd = Math.max(trimStart + 1, Math.min(newTime, waveform.duration));
      setTrimDuration(newEnd - trimStart);
      onTrimChange(trimStart, newEnd - trimStart);
    } else if (isDraggingPlayhead) {
      if (audioRef.current) {
        audioRef.current.currentTime = Math.max(0, Math.min(waveform.duration, newTime));
      }
    }
  };

  const handlePointerUp = () => {
    setIsDraggingStart(false);
    setIsDraggingEnd(false);
    setIsDraggingPlayhead(false);
  };

  // Nudge handlers (0.5s steps)
  const nudgeStart = (delta: number) => {
    const newStart = Math.max(0, Math.min(trimStart + delta, trimStart + trimDuration - 1));
    setTrimStart(newStart);
    onTrimChange(newStart, trimDuration);
    if (audioRef.current) audioRef.current.currentTime = newStart;
  };

  const nudgeEnd = (delta: number) => {
    const newEnd = Math.max(trimStart + 1, Math.min(trimStart + trimDuration + delta, waveform.duration));
    setTrimDuration(newEnd - trimStart);
    onTrimChange(trimStart, newEnd - trimStart);
  };

  const setPreset = (seconds: number) => {
    const newDur = Math.min(seconds, waveform.duration - trimStart);
    setTrimDuration(newDur);
    onTrimChange(trimStart, newDur);
  };

  const formatTime = (time: number) => {
    const mins = Math.floor(time / 60);
    const secs = Math.floor(time % 60);
    const ms = Math.floor((time % 1) * 10);
    return `${mins}:${secs.toString().padStart(2, '0')}.${ms}`;
  };

  const sourceLabels: Record<string, string> = {
    youtube: 'YouTube',
    tiktok: 'TikTok',
    soundcloud: 'SoundCloud',
    spotify: 'Spotify',
    apple_music: 'Apple Music',
    upload: 'Upload',
  };
  const sourceLabel = sourceLabels[session.source] || 'Link';

  return (
    <div className="glass-card p-5 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-base font-bold"><span className="text-gradient-animated">Waveform Studio</span></h3>
          <p className="text-xs text-cream-400/60">Drag handles to trim • Click to preview</p>
        </div>
        <div className="flex items-center gap-2 text-xs font-mono text-cream-400 bg-white/5 px-3 py-1 rounded-full border border-white/5">
          <Scissors className="w-3.5 h-3.5 text-violet-400" />
          {formatTime(trimStart)} → {formatTime(trimStart + trimDuration)} ({trimDuration.toFixed(1)}s)
        </div>
      </div>

      {/* Track info */}
      <div className="flex items-center gap-3 p-3 rounded-xl bg-white/5 border border-white/5">
        {session.thumbnail ? (
          <img
            src={session.thumbnail}
            alt=""
            className="w-11 h-11 rounded-lg object-cover shrink-0 ring-1 ring-white/10"
          />
        ) : (
          <div className="w-11 h-11 rounded-lg bg-violet-500/15 flex items-center justify-center shrink-0">
            <Music className="w-5 h-5 text-violet-400" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-cream-50 truncate">{session.title}</p>
          <p className="text-xs text-cream-400/60 truncate">
            {session.uploader}
            {session.uploader && sourceLabel ? ' · ' : ''}
            {sourceLabel}
          </p>
        </div>
        {session.original_url && (
          <a
            href={session.original_url}
            target="_blank"
            rel="noreferrer"
            className="text-[11px] text-violet-300/80 hover:text-violet-200 shrink-0"
          >
            Source ↗
          </a>
        )}
      </div>

      {/* Waveform Canvas */}
      <div
        ref={containerRef}
        className="relative w-full h-36 sm:h-44 bg-obsidian-900/60 rounded-xl border border-white/5 overflow-hidden touch-none select-none"
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          className="w-full h-full cursor-crosshair"
        />
      </div>

      {/* Playback Controls */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <button
            onClick={handlePlayPause}
            className="btn-primary w-12 h-12 rounded-full flex items-center justify-center shadow-lg shadow-violet-500/30"
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? (
              <Pause className="w-5 h-5 text-obsidian-950 fill-obsidian-950" />
            ) : (
              <Play className="w-5 h-5 text-obsidian-950 fill-obsidian-950 ml-0.5" />
            )}
          </button>

          <button
            onClick={handleReplay}
            className="btn-icon w-10 h-10 bg-white/5 text-cream-300 border border-white/5 hover:text-violet-300 hover:border-violet-400/40"
            title="Replay selection"
            aria-label="Replay selection"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            onClick={() => setIsLooping(!isLooping)}
            className={`btn-icon w-10 h-10 ${isLooping ? 'bg-violet-500/20 text-violet-300 border border-violet-400/30' : 'bg-white/5 text-cream-400 border border-white/5'}`}
            title={isLooping ? 'Looping selection' : 'Play once'}
          >
            <Repeat className="w-4 h-4" />
          </button>
        </div>

        {/* Time Display */}
        <div className="font-mono text-xs sm:text-sm text-cream-300 flex items-center gap-2">
          <span className="text-amber-400">{formatTime(currentTime)}</span>
          <span className="text-cream-500">/</span>
          <span>{formatTime(duration)}</span>
        </div>
      </div>

      {/* Trim Nudge Controls (touch-friendly) */}
      <div className="grid grid-cols-2 gap-3">
        <div className="bg-white/5 rounded-xl p-3 border border-white/5 space-y-2">
          <span className="text-[11px] font-semibold text-cream-400 uppercase tracking-wider">Start</span>
          <div className="flex items-center gap-2">
            <button onClick={() => nudgeStart(-0.5)} className="btn-icon w-11 h-11 bg-obsidian-800 text-cream-200 border border-white/10" title="Start -0.5s">
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button onClick={() => nudgeStart(0.5)} className="btn-icon w-11 h-11 bg-obsidian-800 text-cream-200 border border-white/10" title="Start +0.5s">
              <ChevronRight className="w-5 h-5" />
            </button>
            <span className="font-mono text-xs text-violet-300 ml-auto">{formatTime(trimStart)}</span>
          </div>
        </div>
        <div className="bg-white/5 rounded-xl p-3 border border-white/5 space-y-2">
          <span className="text-[11px] font-semibold text-cream-400 uppercase tracking-wider">End</span>
          <div className="flex items-center gap-2">
            <button onClick={() => nudgeEnd(-0.5)} className="btn-icon w-11 h-11 bg-obsidian-800 text-cream-200 border border-white/10" title="End -0.5s">
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button onClick={() => nudgeEnd(0.5)} className="btn-icon w-11 h-11 bg-obsidian-800 text-cream-200 border border-white/10" title="End +0.5s">
              <ChevronRight className="w-5 h-5" />
            </button>
            <span className="font-mono text-xs text-fuchsia-300 ml-auto">{formatTime(trimStart + trimDuration)}</span>
          </div>
        </div>
      </div>

      {/* Duration Presets */}
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-xs text-cream-400">Quick length:</span>
        {[15, 30, 45].map((sec) => (
          <button
            key={sec}
            onClick={() => setPreset(sec)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all duration-200 btn-icon ${
              Math.abs(trimDuration - sec) < 0.5
                ? 'bg-gradient-to-r from-violet-500 to-fuchsia-500 text-white shadow-md shadow-fuchsia-500/30'
                : 'bg-white/5 text-cream-300 border border-white/5 hover:bg-white/10'
            }`}
          >
            {sec}s
          </button>
        ))}
      </div>

      {/* Audio Effects Sliders */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-white/5">
        {/* Volume */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <label className="text-cream-300 font-medium flex items-center gap-1.5">
              <Volume2 className="w-3.5 h-3.5 text-violet-400" /> Volume
            </label>
            <span className="font-mono text-violet-300">{volumeDb > 0 ? `+${volumeDb}` : volumeDb} dB</span>
          </div>
          <input
            type="range"
            min={-12}
            max={6}
            step={0.5}
            value={volumeDb}
            onChange={(e) => setVolumeDb(parseFloat(e.target.value))}
            className="slider-studio"
          />
        </div>

        {/* Fade In */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <label className="text-cream-300 font-medium">Fade In</label>
            <span className="font-mono text-fuchsia-300">{fadeIn.toFixed(1)}s</span>
          </div>
          <input
            type="range"
            min={0}
            max={3}
            step={0.1}
            value={fadeIn}
            onChange={(e) => setFadeIn(parseFloat(e.target.value))}
            className="slider-studio"
          />
        </div>

        {/* Fade Out */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <label className="text-cream-300 font-medium">Fade Out</label>
            <span className="font-mono text-amber-300">{fadeOut.toFixed(1)}s</span>
          </div>
          <input
            type="range"
            min={0}
            max={3}
            step={0.1}
            value={fadeOut}
            onChange={(e) => setFadeOut(parseFloat(e.target.value))}
            className="slider-studio"
          />
        </div>
      </div>
    </div>
  );
};
