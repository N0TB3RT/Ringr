# Ringr — Free Deployment Guide ($0/month)

Host Ringr anywhere with: **Oracle Cloud Always Free VM + DuckDNS + Let's Encrypt + GitHub Releases**.

## Architecture

```
Phone (browser / PWA / APK) ──HTTPS──► Oracle VM (nginx :443)
                                        └─► uvicorn :8000
                                              ├─ /api/*   FastAPI
                                              ├─ /static/* audio files
                                              └─ /*        built React app
```

One service serves frontend + API. Everything below is free.

---

## 1. Oracle Cloud VM (Always Free)

1. Sign up at https://cloud.oracle.com (card required for identity, **never charged** on Always Free).
2. Create instance: **Compute → Instances → Create**
   - Shape: `VM.Standard.A1.Flex` (Ampere ARM, Always Free: up to 4 OCPU / 24GB RAM)
   - Image: Ubuntu 24.04 (aarch64)
   - Networking: default VCN, assign public IPv4
   - If "out of capacity": try another AD/region or retry later — common on free tier.
3. Open ports **80 and 443** in the subnet Security List (and iptables/ufw on the VM).
4. Note the **public IP**.

## 2. Free domain (DuckDNS)

1. https://www.duckdns.org → sign in with Google/GitHub → create subdomain e.g. `ringr-yourname.duckdns.org` → point it at your VM's public IP.
2. This gives you a stable free hostname for HTTPS.

## 3. Deploy

SSH into the VM (`ssh ubuntu@<ip>`), then:

```bash
# Get the setup script onto the VM
curl -fsSL https://raw.githubusercontent.com/N0TB3RT/Ringr/main/deploy/setup.sh -o setup.sh
sudo DOMAIN=ringr-yourname.duckdns.org EMAIL=you@email.com bash setup.sh
```

The script installs nginx/certbot/node/python-venv/ffmpeg, clones the repo to `/opt/ringr`, builds the frontend, installs the `ringr` systemd service, configures nginx, and issues a Let's Encrypt cert.

**Optional env vars** — create `/opt/ringr/.env` before first run (or edit + `sudo systemctl restart ringr`):

```bash
RINGR_API_KEY=some-secret        # if set, app requires X-API-Key on import/export
YTDLP_COOKIES=/opt/ringr/cookies.txt   # Netscape cookies.txt for YouTube bot-checks
ALLOWED_ORIGINS=https://ringr-yourname.duckdns.org
```

## 4. Verify

- `https://ringr-yourname.duckdns.org` loads the app
- Upload a local audio file → waveform → export MP3 → downloads
- Chrome on Android shows **Install** prompt (PWA)

## 5. PWA install (no APK needed)

On Android Chrome: open site → menu → **Install app** / "Add to Home screen". Done — icon, fullscreen, no browser UI.

## 6. Bubblewrap APK (optional — real .apk download)

Requires: JDK 17, Android SDK, Node (already have for frontend).

```bash
npm install -g @bubblewrap/cli
bubblewrap init --manifest https://ringr-yourname.duckdns.org/manifest.webmanifest
# accept defaults; when asked for signing key, let it generate one (save it!)
bubblewrap build
# APK lands in app-release-signed.apk (or similar) inside the generated project
```

**Digital Asset Links** — Android requires `/.well-known/assetlinks.json`:

1. Bubblewrap prints your app's SHA-256 fingerprint — put it in `backend/static/assetlinks.json`:

```json
[{
  "relation": ["delegate_permission/common.handle_all_urls"],
  "target": {
    "namespace": "android_app",
    "package_name": "com.yourdomain.ringr",
    "sha256_cert_fingerprints": ["AA:BB:CC:..."]
  }
}]
```

2. Commit + push, then on the VM: `cd /opt/ringr && git pull && sudo systemctl restart ringr`
3. Verify: `curl https://ringr-yourname.duckdns.org/.well-known/assetlinks.json`

**Host the APK:** create a [GitHub Release](https://github.com/N0TB3RT/Ringr/releases) → upload `app-release-signed.apk`.

**Show the download button:** rebuild frontend with the release URL:

```bash
cd frontend
VITE_APK_URL=https://github.com/N0TB3RT/Ringr/releases/download/v1.0.0/app-release-signed.apk npm run build
# then redeploy (git push or rebuild on server)
```

The Header then shows a **Get APK** button.

---

## YouTube imports on a server — the honest caveat

Datacenter IPs get bot-checked by YouTube more often than home IPs. If imports start failing with "Sign in to confirm you're not a bot":

1. On your PC, install a "Get cookies.txt" browser extension, export YouTube cookies.
2. Upload `cookies.txt` to the VM at `/opt/ringr/cookies.txt`.
3. Set `YTDLP_COOKIES=/opt/ringr/cookies.txt` in `/opt/ringr/.env` and restart.

Local file upload always works regardless.

## Maintenance

- Updates: `cd /opt/ringr && git pull && cd frontend && npm ci && npm run build && cd .. && sudo systemctl restart ringr`
- Logs: `sudo journalctl -u ringr -f` and `sudo tail -f /var/log/nginx/error.log`
- Disk: uploads/exports auto-delete after 24h (`FILE_TTL_SECONDS` in `.env`)
