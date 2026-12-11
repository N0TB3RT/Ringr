import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.ringr.app',
  appName: 'Ringr',
  webDir: 'dist',
  // The app loads the live site — backend (yt-dlp/ffmpeg) stays on the server.
  // Works anywhere the server is reachable; always in sync with web deploys.
  server: {
    url: 'https://ringr.duckdns.org',
    androidScheme: 'https',
  },
};

export default config;
