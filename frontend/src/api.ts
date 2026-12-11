import { AudioSession, WaveformData, ExportOptions, ExportResult } from './types';

const API_BASE = '/api';

async function fetchJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, options);
  if (!res.ok) {
    let errorMsg = `Request failed with status ${res.status}`;
    try {
      const errData = await res.json();
      if (errData.detail) {
        errorMsg = typeof errData.detail === 'string' ? errData.detail : JSON.stringify(errData.detail);
      }
    } catch {
      // ignore json parse error
    }
    throw new Error(errorMsg);
  }
  return res.json() as Promise<T>;
}

export async function importFromYouTube(url: string): Promise<AudioSession> {
  return fetchJson<AudioSession>(`${API_BASE}/import/youtube`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
}

export async function importFromUpload(file: File, title?: string): Promise<AudioSession> {
  const formData = new FormData();
  formData.append('file', file);
  if (title) {
    formData.append('title', title);
  }
  return fetchJson<AudioSession>(`${API_BASE}/import/upload`, {
    method: 'POST',
    body: formData,
  });
}

export async function getWaveform(audioId: string): Promise<WaveformData> {
  return fetchJson<WaveformData>(`${API_BASE}/audio/${audioId}/waveform`);
}

export async function exportAudio(options: ExportOptions): Promise<ExportResult> {
  return fetchJson<ExportResult>(`${API_BASE}/export`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options),
  });
}

export function getDownloadUrl(filename: string): string {
  return `${API_BASE}/download/${filename}`;
}

export function formatTime(seconds: number, showMs = true): string {
  if (!isFinite(seconds) || seconds < 0) seconds = 0;
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 100);

  const minsStr = mins.toString().padStart(2, '0');
  const secsStr = secs.toString().padStart(2, '0');

  if (showMs) {
    return `${minsStr}:${secsStr}.${ms.toString().padStart(2, '0')}`;
  }
  return `${minsStr}:${secsStr}`;
}
