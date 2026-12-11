import asyncio
import os
import time
import uuid
from collections import defaultdict, deque
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, HttpUrl

from audio_service import (
    ACTIVE_SESSIONS,
    BASE_DIR,
    EXPORTS_DIR,
    PROJECT_ROOT,
    UPLOADS_DIR,
    apply_audio_filters,
    detect_source,
    download_stream_audio,
    find_executable,
    FFMPEG_PATH,
    FFPROBE_PATH,
    get_ffmpeg_version,
    get_waveform_peaks,
    register_audio_session,
    sanitize_filename,
    resolve_stream_url,
)

app = FastAPI(
    title="Ringr API",
    description="Audio Ringtone & Notification Studio Backend",
    version="1.0.0",
)

# CORS: same-origin by default (frontend is served by this app).
# Set ALLOWED_ORIGINS="https://example.com,https://app.example.com" for extra origins.
_allowed = os.environ.get("ALLOWED_ORIGINS", "")
_allow_origins = [o.strip() for o in _allowed.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allow_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "X-API-Key"],
)

# Mount static folders for direct audio streaming and exports
app.mount("/static/uploads", StaticFiles(directory=str(UPLOADS_DIR)), name="uploads")
app.mount("/static/exports", StaticFiles(directory=str(EXPORTS_DIR)), name="exports")

# Optional API key gate for expensive endpoints (set RINGR_API_KEY env var to enable)
RINGR_API_KEY = os.environ.get("RINGR_API_KEY", "").strip()


async def require_api_key(request: Request) -> None:
    if RINGR_API_KEY and request.headers.get("X-API-Key") != RINGR_API_KEY:
        raise HTTPException(status_code=401, detail="Invalid or missing API key")


# Simple in-memory rate limiter: IMPORT_RATE_LIMIT requests per IMPORT_RATE_WINDOW seconds per IP
IMPORT_RATE_LIMIT = int(os.environ.get("IMPORT_RATE_LIMIT", "30"))
IMPORT_RATE_WINDOW = int(os.environ.get("IMPORT_RATE_WINDOW", "3600"))
_import_hits: Dict[str, deque] = defaultdict(deque)


def rate_limit_import(request: Request) -> None:
    ip = request.client.host if request.client else "unknown"
    now = time.time()
    hits = _import_hits[ip]
    while hits and now - hits[0] > IMPORT_RATE_WINDOW:
        hits.popleft()
    if len(hits) >= IMPORT_RATE_LIMIT:
        raise HTTPException(
            status_code=429,
            detail=f"Too many imports. Limit: {IMPORT_RATE_LIMIT} per hour. Try again later.",
        )
    hits.append(now)


class YouTubeImportRequest(BaseModel):
    url: str


class ImportUrlRequest(BaseModel):
    url: str


class ExportRequest(BaseModel):
    audio_id: str
    title: str = "My Ringtone"
    start_time: float = 0.0
    duration: float = 30.0
    volume_db: float = 0.0
    fade_in: float = 0.5
    fade_out: float = 1.0
    platform: str = "android"  # 'android' or 'ios'
    media_type: str = "ringtones"  # 'ringtones', 'alarms', 'notifications'


@app.get("/")
def root():
    # Serve the built frontend when available; otherwise API info (dev mode)
    index_file = DIST_DIR / "index.html"
    if index_file.exists():
        return FileResponse(str(index_file))
    return {
        "app": "Ringr API",
        "version": "1.0.0",
        "status": "healthy",
        "ffmpeg": get_ffmpeg_version(),
    }


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "ffmpeg_path": FFMPEG_PATH,
        "ffprobe_path": FFPROBE_PATH,
        "active_sessions": len(ACTIVE_SESSIONS),
    }


@app.post("/api/import/url")
async def import_url(request: ImportUrlRequest, http_request: Request):
    """Import audio from any yt-dlp compatible URL (YouTube, TikTok, SoundCloud, ...).
    Spotify/Apple Music links are resolved to a YouTube search automatically."""
    await require_api_key(http_request)
    rate_limit_import(http_request)
    url = request.url.strip()
    if not url:
        raise HTTPException(status_code=400, detail="URL cannot be empty")

    audio_id = str(uuid.uuid4())[:12]
    source = detect_source(url)

    try:
        # Run in threadpool to prevent blocking async event loop during network/ffmpeg download
        dl_url = await asyncio.to_thread(resolve_stream_url, url)
        file_path, meta = await asyncio.to_thread(download_stream_audio, dl_url, audio_id, source)

        session = await asyncio.to_thread(
            register_audio_session,
            audio_id=audio_id,
            file_path=file_path,
            title=meta["title"],
            source=source,
            thumbnail=meta.get("thumbnail"),
            uploader=meta.get("uploader"),
            original_url=url,
        )

        return JSONResponse(status_code=200, content=session)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        # Clean up partial files if error
        for p in UPLOADS_DIR.glob(f"{audio_id}.*"):
            try:
                p.unlink()
            except Exception:
                pass
        raise HTTPException(status_code=500, detail=f"Failed to import audio: {str(e)}")


@app.post("/api/import/youtube")
async def import_youtube(request: YouTubeImportRequest, http_request: Request):
    """Backwards-compatible alias for /api/import/url."""
    return await import_url(ImportUrlRequest(url=request.url), http_request)


@app.post("/api/import/upload")
async def import_upload(
    http_request: Request,
    file: UploadFile = File(...),
    title: Optional[str] = Form(None),
):
    """Import local audio file via multipart upload."""
    await require_api_key(http_request)
    rate_limit_import(http_request)
    if not file.filename:
        raise HTTPException(status_code=400, detail="No file provided")

    allowed_extensions = {".mp3", ".wav", ".m4a", ".flac", ".ogg", ".opus", ".aac", ".wma"}
    suffix = Path(file.filename).suffix.lower()
    if suffix not in allowed_extensions:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported audio format '{suffix}'. Supported: {', '.join(allowed_extensions)}"
        )

    audio_id = str(uuid.uuid4())[:12]
    safe_name = sanitize_filename(Path(file.filename).stem)
    dest_filename = f"{audio_id}_{safe_name}{suffix}"
    dest_path = UPLOADS_DIR / dest_filename

    try:
        # Save uploaded file to disk
        content = await file.read()
        with open(dest_path, "wb") as f:
            f.write(content)

        track_title = title.strip() if title and title.strip() else Path(file.filename).stem

        session = await asyncio.to_thread(
            register_audio_session,
            audio_id=audio_id,
            file_path=dest_path,
            title=track_title,
            source="upload",
            uploader="Local Upload",
        )

        return JSONResponse(status_code=200, content=session)
    except Exception as e:
        if dest_path.exists():
            try:
                dest_path.unlink()
            except Exception:
                pass
        raise HTTPException(status_code=500, detail=f"Failed to process uploaded audio: {str(e)}")


@app.get("/api/audio/{audio_id}/stream")
def stream_audio(audio_id: str, request: Request):
    """Stream audio file for HTML5 audio element playback (with Range support for seeking)."""
    session = ACTIVE_SESSIONS.get(audio_id)
    if not session:
        raise HTTPException(status_code=404, detail="Audio session not found")

    file_path = Path(session["file_path"])
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Audio file missing on disk")

    # Determine media type
    suffix = file_path.suffix.lower()
    media_types = {
        ".mp3": "audio/mpeg",
        ".wav": "audio/wav",
        ".m4a": "audio/mp4",
        ".flac": "audio/flac",
        ".ogg": "audio/ogg",
        ".opus": "audio/opus",
        ".aac": "audio/aac",
        ".webm": "audio/webm",
    }
    media_type = media_types.get(suffix, "application/octet-stream")

    file_size = file_path.stat().st_size
    range_header = request.headers.get("range")

    if range_header:
        # Parse "bytes=start-end" (end optional)
        try:
            unit, rng = range_header.split("=", 1)
            if unit.strip() != "bytes":
                raise ValueError
            start_s, _, end_s = rng.partition("-")
            start = int(start_s) if start_s else 0
            end = int(end_s) if end_s else file_size - 1
            end = min(end, file_size - 1)
            if start > end or start >= file_size:
                raise ValueError
            length = end - start + 1

            def iter_file():
                with open(file_path, "rb") as f:
                    f.seek(start)
                    remaining = length
                    while remaining > 0:
                        chunk = f.read(min(1024 * 256, remaining))
                        if not chunk:
                            break
                        remaining -= len(chunk)
                        yield chunk

            from starlette.responses import StreamingResponse
            return StreamingResponse(
                iter_file(),
                status_code=206,
                media_type=media_type,
                headers={
                    "Content-Range": f"bytes {start}-{end}/{file_size}",
                    "Accept-Ranges": "bytes",
                    "Content-Length": str(length),
                },
            )
        except (ValueError, IndexError):
            pass  # Fall through to full-file response

    return FileResponse(
        path=str(file_path),
        media_type=media_type,
        filename=file_path.name,
        headers={"Accept-Ranges": "bytes"},
    )


@app.get("/api/audio/{audio_id}/waveform")
def get_waveform(audio_id: str):
    """Get pre-computed waveform peaks for canvas rendering."""
    session = ACTIVE_SESSIONS.get(audio_id)
    if not session:
        raise HTTPException(status_code=404, detail="Audio session not found")

    peaks = get_waveform_peaks(audio_id)
    if not peaks:
        raise HTTPException(status_code=404, detail="Waveform data not available")

    return {"peaks": peaks, "duration": session["duration"]}


@app.post("/api/export")
async def export_audio(request: ExportRequest, http_request: Request):
    """
    Export selected audio segment with fades and volume into Android/iOS compatible file.
    """
    await require_api_key(http_request)
    session = ACTIVE_SESSIONS.get(request.audio_id)
    if not session:
        raise HTTPException(status_code=404, detail="Audio session not found or expired")

    input_file = Path(session["file_path"])
    if not input_file.exists():
        raise HTTPException(status_code=404, detail="Source audio file not found")

    # Validate trimming range
    total_duration = float(session.get("duration", 0.0))
    start_time = max(0.0, min(float(request.start_time), max(0.0, total_duration - 1.0)))
    duration = max(1.0, float(request.duration))

    # If requested duration exceeds available remaining audio, clamp it
    max_possible_duration = total_duration - start_time
    if max_possible_duration > 0 and duration > max_possible_duration:
        duration = round(max_possible_duration, 3)

    # Determine target extension and format code
    platform = request.platform.lower()
    if platform == "ios":
        target_format = "m4r"
        ext = ".m4r"
        # iOS ringtones strictly cannot exceed 30 seconds (Apple limitation)
        duration = min(duration, 30.0)
        media_cat = "ringtones"
    else:
        target_format = "mp3"
        ext = ".mp3"
        media_cat = request.media_type.lower()
        if media_cat not in ["ringtones", "alarms", "notifications"]:
            media_cat = "ringtones"

    # Generate unique export file name
    export_token = str(uuid.uuid4())[:8]
    clean_title = sanitize_filename(request.title)
    export_filename = f"{clean_title}_{export_token}{ext}"
    output_file = EXPORTS_DIR / export_filename

    try:
        await asyncio.to_thread(
            apply_audio_filters,
            input_path=input_file,
            output_path=output_file,
            start_time=start_time,
            duration=duration,
            volume_db=float(request.volume_db),
            fade_in=float(request.fade_in),
            fade_out=float(request.fade_out),
            target_format=target_format,
            media_type=media_cat,
        )

        # Verify output duration
        from audio_service import get_audio_metadata
        out_meta = await asyncio.to_thread(get_audio_metadata, output_file)

        download_url = f"/api/download/{export_filename}"

        return JSONResponse(
            status_code=200,
            content={
                "success": True,
                "download_url": download_url,
                "filename": export_filename,
                "file_size_bytes": output_file.stat().st_size if output_file.exists() else 0,
                "duration": out_meta.get("duration", duration),
                "format": target_format,
                "platform": platform,
                "media_type": media_cat,
            },
        )
    except Exception as e:
        if output_file.exists():
            try:
                output_file.unlink()
            except Exception:
                pass
        raise HTTPException(status_code=500, detail=f"Export failed: {str(e)}")


@app.get("/api/download/{filename}")
def download_export(filename: str):
    """Download exported ringtone file with proper headers."""
    # Security: ensure filename doesn't contain path traversal
    clean_filename = Path(filename).name
    file_path = EXPORTS_DIR / clean_filename

    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Export file not found")

    suffix = file_path.suffix.lower()
    media_type = "audio/mpeg" if suffix == ".mp3" else "audio/mp4"

    return FileResponse(
        path=str(file_path),
        media_type=media_type,
        filename=clean_filename,
        headers={
            "Content-Disposition": f'attachment; filename="{clean_filename}"'
        },
    )


@app.get("/ringr.apk")
def download_apk():
    """Serve the Android APK for direct download (Capacitor build)."""
    apk_path = BASE_DIR / "static" / "ringr.apk"
    if not apk_path.exists():
        raise HTTPException(status_code=404, detail="APK not available yet")
    return FileResponse(
        path=str(apk_path),
        media_type="application/vnd.android.package-archive",
        filename="ringr.apk",
        headers={"Cache-Control": "no-store"},
    )


@app.get("/.well-known/assetlinks.json")
def assetlinks():
    """Android TWA verification — serve ASSETLINKS_JSON env var or static file."""
    env_json = os.environ.get("ASSETLINKS_JSON", "").strip()
    if env_json:
        from fastapi.responses import Response
        return Response(content=env_json, media_type="application/json")
    file_path = BASE_DIR / "static" / "assetlinks.json"
    if file_path.exists():
        return FileResponse(str(file_path), media_type="application/json")
    raise HTTPException(status_code=404, detail="assetlinks.json not configured")


# Serve the built React frontend (production). In dev, dist may not exist — skip gracefully.
DIST_DIR = PROJECT_ROOT / "frontend" / "dist"
if DIST_DIR.exists():
    app.mount("/", StaticFiles(directory=str(DIST_DIR), html=True), name="frontend")


@app.exception_handler(404)
async def spa_fallback(request: Request, exc):
    """Serve index.html for unknown non-API paths (SPA client-side routing)."""
    path = request.url.path
    if DIST_DIR.exists() and not path.startswith(("/api/", "/static/")):
        return FileResponse(str(DIST_DIR / "index.html"))
    return JSONResponse(status_code=404, content={"detail": "Not Found"})


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=int(os.environ.get("PORT", "8000")), reload=True)
