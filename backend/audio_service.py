import asyncio
import json
import math
import os
import re
import shutil
import struct
import subprocess
import time
import urllib.request
import uuid
import wave
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import quote, urlparse

from mutagen.id3 import ID3, COMM, TIT2, TPE1, TALB

# Directories
BASE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BASE_DIR.parent

# FFmpeg & FFprobe paths
FFMPEG_CANDIDATES = [
    PROJECT_ROOT / "tools" / "ffmpeg" / "ffmpeg.exe",
    Path("ffmpeg"),
    Path("/usr/bin/ffmpeg"),
]

FFPROBE_CANDIDATES = [
    PROJECT_ROOT / "tools" / "ffmpeg" / "ffprobe.exe",
    Path("ffprobe"),
    Path("/usr/bin/ffprobe"),
]

UPLOADS_DIR = BASE_DIR / "static" / "uploads"
WAVEFORMS_DIR = BASE_DIR / "static" / "waveforms"
EXPORTS_DIR = BASE_DIR / "static" / "exports"

for d in [UPLOADS_DIR, WAVEFORMS_DIR, EXPORTS_DIR]:
    d.mkdir(parents=True, exist_ok=True)

# Active audio session cache in memory
ACTIVE_SESSIONS: Dict[str, Dict[str, Any]] = {}


def find_executable(candidates: List[Path]) -> str:
    for c in candidates:
        if c.is_file():
            return str(c)
        resolved = shutil.which(str(c))
        if resolved:
            return resolved
    # Fallback default
    return str(candidates[-1])


FFMPEG_PATH = find_executable(FFMPEG_CANDIDATES)
FFPROBE_PATH = find_executable(FFPROBE_CANDIDATES)


def get_ffmpeg_version() -> str:
    try:
        res = subprocess.run([FFMPEG_PATH, "-version"], capture_output=True, text=True, timeout=5)
        line = res.stdout.splitlines()[0] if res.stdout else "FFmpeg"
        return line
    except Exception:
        return "FFmpeg Ready"


def get_audio_metadata(file_path: Path) -> Dict[str, Any]:
    """Extract duration, sample rate, channels, bitrate using ffprobe."""
    cmd = [
        FFPROBE_PATH,
        "-v", "quiet",
        "-print_format", "json",
        "-show_format",
        "-show_streams",
        str(file_path),
    ]
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=15)
        data = json.loads(res.stdout) if res.stdout else {}
    except Exception:
        data = {}

    duration = 0.0
    sample_rate = 44100
    channels = 2
    bitrate = 128000
    codec = "mp3"

    # Check format duration
    fmt = data.get("format", {})
    try:
        if fmt.get("duration"):
            duration = float(fmt["duration"])
    except (ValueError, TypeError):
        pass

    # Inspect audio streams
    streams = data.get("streams", [])
    for s in streams:
        if s.get("codec_type") == "audio":
            codec = s.get("codec_name", codec)
            try:
                if s.get("duration") and float(s["duration"]) > duration:
                    duration = float(s["duration"])
            except (ValueError, TypeError):
                pass
            try:
                sample_rate = int(s.get("sample_rate", sample_rate))
            except (ValueError, TypeError):
                pass
            try:
                channels = int(s.get("channels", channels))
            except (ValueError, TypeError):
                pass
            try:
                if s.get("bit_rate"):
                    bitrate = int(s["bit_rate"])
                elif fmt.get("bit_rate"):
                    bitrate = int(fmt["bit_rate"])
            except (ValueError, TypeError):
                pass
            break

    return {
        "duration": round(duration, 3),
        "sample_rate": sample_rate,
        "channels": channels,
        "bitrate": bitrate,
        "codec": codec,
    }


def generate_waveform_peaks(file_path: Path, num_points: int = 1200) -> List[float]:
    """
    Extract normalized waveform peaks (0.0 to 1.0) using ffmpeg raw PCM pipe.
    Falls back to a simulated waveform if ffmpeg extraction fails.
    """
    # Target samples per second for peak extraction (e.g. 200 Hz = 200 samples/sec)
    # For 1200 points across a 60s song: ~20 points/sec. We extract 400 samples/sec then bucket.
    target_rate = 8000  # 8kHz mono 16-bit PCM

    cmd = [
        FFMPEG_PATH,
        "-hide_banner",
        "-loglevel", "error",
        "-i", str(file_path),
        "-ac", "1",
        "-ar", str(target_rate),
        "-f", "s16le",
        "pipe:1",
    ]

    try:
        proc = subprocess.run(cmd, capture_output=True, timeout=30)
        raw_bytes = proc.stdout
        if len(raw_bytes) < 100:
            raise ValueError("Insufficient PCM data")

        # Unpack 16-bit signed little endian integers
        num_samples = len(raw_bytes) // 2
        samples = struct.unpack(f"<{num_samples}h", raw_bytes[: num_samples * 2])

        # Calculate duration
        duration_sec = num_samples / float(target_rate)
        if duration_sec <= 0:
            raise ValueError("Zero duration")

        # Bucket samples into num_points buckets and compute max absolute amplitude
        bucket_size = max(1, num_samples // num_points)
        peaks: List[float] = []

        for i in range(num_points):
            start_idx = i * bucket_size
            end_idx = min(num_samples, (i + 1) * bucket_size)
            if start_idx >= num_samples:
                peaks.append(0.0)
                continue

            chunk = samples[start_idx:end_idx]
            if not chunk:
                peaks.append(0.0)
                continue

            max_val = max(abs(s) for s in chunk)
            # Normalize 16-bit PCM (-32768 to 32767) to 0.0 - 1.0
            norm = min(1.0, max_val / 32767.0)
            # Apply slight curve for visual aesthetic (emphasize lower amplitudes)
            peaks.append(round(math.pow(norm, 0.75), 3))

        return peaks
    except Exception as e:
        print(f"Waveform extraction warning: {e}")
        # Graceful fallback: generate smooth synthetic waveform
        return [round(0.3 + 0.4 * math.sin(i * 0.08) * math.sin(i * 0.013), 3) for i in range(num_points)]


def save_waveform_to_disk(audio_id: str, peaks: List[float]) -> None:
    wf_path = WAVEFORMS_DIR / f"{audio_id}.json"
    with open(wf_path, "w", encoding="utf-8") as f:
        json.dump({"peaks": peaks}, f)


def get_waveform_peaks(audio_id: str) -> List[float]:
    wf_path = WAVEFORMS_DIR / f"{audio_id}.json"
    if wf_path.exists():
        try:
            with open(wf_path, "r", encoding="utf-8") as f:
                data = json.load(f)
                return data.get("peaks", [])
        except Exception:
            pass
    return []


def sanitize_filename(name: str) -> str:
    # Keep alphanumeric, spaces, dashes, underscores
    clean = re.sub(r"[^a-zA-Z0-9_\-\s]", "", name).strip()
    clean = re.sub(r"\s+", "_", clean)
    return clean[:60] if clean else "ringtone"


def detect_source(url: str) -> str:
    """Classify a media URL by hostname."""
    try:
        host = urlparse(url.strip()).netloc.lower()
    except Exception:
        return "generic"
    if "spotify" in host:
        return "spotify"
    if "music.apple.com" in host:
        return "apple_music"
    if "youtube.com" in host or "youtu.be" in host:
        return "youtube"
    if "tiktok.com" in host:
        return "tiktok"
    if "soundcloud.com" in host:
        return "soundcloud"
    return "generic"


def _http_get_json(url: str, timeout: int = 15) -> Optional[Dict[str, Any]]:
    req = urllib.request.Request(url, headers={"User-Agent": "Ringr/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8", "replace"))


def _http_get_text(url: str, timeout: int = 15) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; Ringr/1.0)"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", "replace")


def _fetch_spotify_meta(url: str) -> Optional[Dict[str, str]]:
    """Spotify oEmbed (no auth) gives us title + artist for the YouTube search."""
    try:
        data = _http_get_json(f"https://open.spotify.com/oembed?url={quote(url, safe='')}")
        title = (data or {}).get("title", "")
        artist = (data or {}).get("author_name", "")
        if title:
            return {"title": title, "artist": artist}
    except Exception:
        pass
    return None


def _fetch_apple_music_meta(url: str) -> Optional[Dict[str, str]]:
    """Apple Music pages embed schema.org JSON-LD with the track name + artist."""
    try:
        html = _http_get_text(url)
        for block in re.findall(r'<script[^>]*type="application/ld\+json"[^>]*>(.*?)</script>', html, re.S):
            try:
                data = json.loads(block.strip())
            except Exception:
                continue
            candidates = data if isinstance(data, list) else [data]
            for item in candidates:
                if not isinstance(item, dict):
                    continue
                t = str(item.get("@type", ""))
                by_artist = item.get("byArtist") or item.get("artist") or {}
                if isinstance(by_artist, list):
                    by_artist = by_artist[0] if by_artist else {}
                artist = by_artist.get("name", "") if isinstance(by_artist, dict) else ""
                name = item.get("name", "")
                if name and ("Music" in t or by_artist or artist):
                    return {"title": name, "artist": artist or ""}
    except Exception:
        pass
    return None


def resolve_stream_url(url: str) -> str:
    """
    DRM-protected sources (Spotify, Apple Music) can't be downloaded directly.
    Resolve their metadata, then return a yt-dlp 'ytsearch' query so the normal
    pipeline fetches the matching audio from YouTube. Other URLs pass through.
    """
    source = detect_source(url)
    meta = None
    if source == "spotify":
        meta = _fetch_spotify_meta(url)
    elif source == "apple_music":
        meta = _fetch_apple_music_meta(url)

    if source in ("spotify", "apple_music"):
        if not meta:
            raise ValueError(
                "Couldn't read track info from that link — try pasting a YouTube, TikTok or SoundCloud link instead."
            )
        query = f"{meta['title']} {meta['artist']}".strip()
        return f"ytsearch1:{query}"
    return url


def download_stream_audio(url: str, audio_id: str, source: Optional[str] = None) -> Tuple[Path, Dict[str, Any]]:
    """
    Download best audio from a media URL using yt-dlp (YouTube, TikTok,
    SoundCloud, ytsearch queries, and other yt-dlp compatible sites).
    Returns (file_path, metadata_dict).
    """
    output_template = str(UPLOADS_DIR / f"{audio_id}.%(ext)s")

    ydl_opts = {
        "format": "bestaudio/best",
        "outtmpl": output_template,
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "socket_timeout": 30,
        "retries": 3,
        # YouTube's JS challenge (EJS) needs a JS runtime (deno) + remote solver
        "remote_components": {"ejs": "github"},
        "postprocessors": [
            {
                "key": "FFmpegExtractAudio",
                "preferredcodec": "mp3",
                "preferredquality": "192",
            }
        ],
    }

    # ffmpeg_location only when our bundled tools dir actually exists (Windows dev);
    # on Linux servers ffmpeg is on PATH and yt-dlp finds it automatically.
    bundled_ffmpeg_dir = PROJECT_ROOT / "tools" / "ffmpeg"
    if bundled_ffmpeg_dir.is_dir():
        ydl_opts["ffmpeg_location"] = str(bundled_ffmpeg_dir)

    # Optional cookies file for YouTube bot-check mitigation (YTDLP_COOKIES env var)
    cookies_path = os.environ.get("YTDLP_COOKIES", "").strip()
    if cookies_path and Path(cookies_path).exists():
        ydl_opts["cookiefile"] = cookies_path

    import yt_dlp

    info: Dict[str, Any] = {}
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(url, download=True)

    # Locate resulting file
    ext = "mp3"
    possible_path = UPLOADS_DIR / f"{audio_id}.{ext}"
    if not possible_path.exists():
        # Check other possible extensions
        for f in UPLOADS_DIR.glob(f"{audio_id}.*"):
            if f.suffix.lower() in [".mp3", ".m4a", ".webm", ".opus", ".wav"]:
                possible_path = f
                break

    if not possible_path.exists():
        raise FileNotFoundError("Audio file was not created after yt-dlp download")

    title = info.get("title", "Stream Audio")
    uploader = info.get("uploader") or info.get("channel") or info.get("uploader_id") or "Unknown"
    thumbnail = info.get("thumbnail", "")
    duration = info.get("duration", 0.0)

    meta = {
        "title": title,
        "uploader": uploader,
        "thumbnail": thumbnail,
        "duration": float(duration) if duration else 0.0,
        "source": source or detect_source(url),
        "original_url": url,
    }

    return possible_path, meta


def register_audio_session(
    audio_id: str,
    file_path: Path,
    title: str,
    source: str,
    thumbnail: Optional[str] = None,
    uploader: Optional[str] = None,
    original_url: Optional[str] = None,
) -> Dict[str, Any]:
    """Analyze audio file and create/return session details."""
    meta = get_audio_metadata(file_path)
    duration = meta["duration"]

    # Generate waveform if not already present
    peaks = get_waveform_peaks(audio_id)
    if not peaks:
        peaks = generate_waveform_peaks(file_path, num_points=1400)
        save_waveform_to_disk(audio_id, peaks)

    session = {
        "id": audio_id,
        "title": title,
        "filename": file_path.name,
        "file_path": str(file_path),
        "source": source,
        "thumbnail": thumbnail or "",
        "uploader": uploader or "Local Audio",
        "original_url": original_url or "",
        "duration": duration,
        "sample_rate": meta["sample_rate"],
        "channels": meta["channels"],
        "bitrate": meta["bitrate"],
        "codec": meta["codec"],
        "stream_url": f"/api/audio/{audio_id}/stream",
        "waveform_url": f"/api/audio/{audio_id}/waveform",
        "created_at": time.time(),
    }

    ACTIVE_SESSIONS[audio_id] = session
    return session


def apply_audio_filters(
    input_path: Path,
    output_path: Path,
    start_time: float,
    duration: float,
    volume_db: float,
    fade_in: float,
    fade_out: float,
    target_format: str = "mp3",
    media_type: str = "ringtones",
) -> None:
    """
    Render trimmed, faded, volume-adjusted audio clip using FFmpeg.
    target_format: 'mp3' (Android) or 'm4r' (iOS)
    media_type: 'ringtones', 'alarms', 'notifications'
    """
    # Clamp parameters
    start_time = max(0.0, round(start_time, 3))
    duration = max(1.0, min(600.0, round(duration, 3)))
    volume_db = max(-30.0, min(12.0, round(volume_db, 2)))
    fade_in = max(0.0, min(min(10.0, duration / 2), round(fade_in, 3)))
    fade_out = max(0.0, min(min(10.0, duration / 2), round(fade_out, 3)))

    # Build audio filter chain
    filters = []

    # Volume filter
    if abs(volume_db) > 0.01:
        filters.append(f"volume={volume_db}dB")

    # Fade in
    if fade_in > 0.01:
        filters.append(f"afade=t=in:st=0:d={fade_in}")

    # Fade out: start fade at (duration - fade_out)
    if fade_out > 0.01:
        fade_out_start = max(0.0, duration - fade_out)
        filters.append(f"afade=t=out:st={fade_out_start}:d={fade_out}")

    filter_str = ",".join(filters) if filters else "anull"
    # asetpts=PTS-STARTPTS guarantees fade timings are relative to the trimmed stream
    # even if the demuxer leaves non-zero timestamps after input seeking.
    filter_str = f"asetpts=PTS-STARTPTS,{filter_str}"

    cmd = [
        FFMPEG_PATH,
        "-y",
        "-ss", str(start_time),
        "-t", str(duration),
        "-i", str(input_path),
        "-af", filter_str,
        "-vn",  # Strip video
    ]

    # Encoding settings based on target format
    if target_format == "m4r":
        # Explicitly declare ipod / MPEG-4 muxer for .m4r
        cmd.extend([
            "-f", "ipod",
            "-c:a", "aac",
            "-b:a", "256k",
            "-ar", "44100",
            "-ac", "2",
        ])
        if not str(output_path).lower().endswith(".m4r"):
            output_path = output_path.with_suffix(".m4r")
        else:
            output_path = output_path
    else:
        # MP3 encoding with libmp3lame
        cmd.extend([
            "-c:a", "libmp3lame",
            "-b:a", "320k",
            "-ar", "44100",
            "-ac", "2",
        ])
        if not str(output_path).lower().endswith(".mp3"):
            output_path = output_path.with_suffix(".mp3")
        else:
            output_path = output_path

    cmd.append(str(output_path))

    res = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
    if res.returncode != 0:
        print(f"FFmpeg export failed.\nCommand: {' '.join(str(c) for c in cmd)}\nStderr: {res.stderr}")
        raise RuntimeError(f"FFmpeg export failed: {res.stderr}")

    # Apply Metadata Tags using mutagen
    try:
        if output_path.suffix.lower() == ".mp3":
            audio = ID3(str(output_path))
            audio.add(TIT2(encoding=3, text="Ringr Sound"))
            audio.add(TPE1(encoding=3, text="Ringr Studio"))
            audio.add(COMM(encoding=3, lang="eng", desc="media_type", text=media_type))
            audio.save()
        elif output_path.suffix.lower() in [".m4a", ".m4r"]:
            from mutagen.mp4 import MP4
            audio = MP4(str(output_path))
            audio["\xa9nam"] = ["Ringr Sound"]
            audio["\xa9ART"] = ["Ringr Studio"]
            audio["----:com.apple.iTunes:MEDIA_TYPE"] = [media_type.encode()]
            audio.save()
    except Exception as meta_err:
        print(f"Metadata tagging notice: {meta_err}")


# ---------------------------------------------------------------------------
# Housekeeping: delete stale uploads/exports/waveforms and evict dead sessions
# ---------------------------------------------------------------------------

FILE_TTL_SECONDS = int(os.environ.get("FILE_TTL_SECONDS", str(24 * 3600)))


def cleanup_old_files() -> int:
    """Delete generated files older than FILE_TTL_SECONDS and evict stale sessions.
    Returns number of files removed."""
    removed = 0
    now = time.time()

    for directory in (UPLOADS_DIR, EXPORTS_DIR, WAVEFORMS_DIR):
        try:
            for f in directory.iterdir():
                if not f.is_file():
                    continue
                try:
                    if now - f.stat().st_mtime > FILE_TTL_SECONDS:
                        f.unlink()
                        removed += 1
                except OSError:
                    pass
        except OSError:
            pass

    # Evict sessions whose source file is gone or older than TTL
    stale_ids = []
    for audio_id, session in ACTIVE_SESSIONS.items():
        fp = Path(session.get("file_path", ""))
        created = float(session.get("created_at", now))
        if not fp.exists() or (now - created > FILE_TTL_SECONDS):
            stale_ids.append(audio_id)
    for audio_id in stale_ids:
        ACTIVE_SESSIONS.pop(audio_id, None)
        for directory in (UPLOADS_DIR, WAVEFORMS_DIR):
            for f in directory.glob(f"{audio_id}.*"):
                try:
                    f.unlink()
                except OSError:
                    pass

    return removed


# Run once at import (startup) — safe no-op locally
try:
    cleanup_old_files()
except Exception:
    pass
