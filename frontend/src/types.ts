export interface AudioSession {
  id: string;
  title: string;
  filename: string;
  file_path: string;
  source: 'youtube' | 'upload';
  thumbnail: string;
  uploader: string;
  original_url: string;
  duration: number;
  sample_rate: number;
  channels: number;
  bitrate: number;
  codec: string;
  stream_url: string;
  waveform_url: string;
}

export interface WaveformData {
  peaks: number[];
  duration: number;
}

export interface ExportOptions {
  audio_id: string;
  title: string;
  start_time: number;
  duration: number;
  volume_db: number;
  fade_in: number;
  fade_out: number;
  platform: 'android' | 'ios';
  media_type: 'ringtones' | 'alarms' | 'notifications';
}

export interface ExportResult {
  success: boolean;
  download_url: string;
  filename: string;
  file_size_bytes: number;
  duration: number;
  format: string;
  platform: string;
  media_type: string;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info' | 'loading';
  title: string;
  message?: string;
}
