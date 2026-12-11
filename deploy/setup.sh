#!/usr/bin/env bash
# Ringr — Oracle Cloud Always Free VM setup script (Ubuntu 22.04/24.04, ARM or x86)
# Run as root or with sudo on a fresh VM:
#   curl -fsSL https://raw.githubusercontent.com/N0TB3RT/Ringr/main/deploy/setup.sh | sudo bash
#   — or — clone the repo and run: sudo bash deploy/setup.sh
set -euo pipefail

REPO_URL="https://github.com/N0TB3RT/Ringr.git"
APP_DIR="/opt/ringr"
DOMAIN="${DOMAIN:-}"   # e.g. ringr.duckdns.org — used for certbot
EMAIL="${EMAIL:-}"     # Let's Encrypt email (optional but recommended)

echo "==> Installing system packages"
apt-get update
apt-get install -y --no-install-recommends \
  nginx certbot python3 python3-venv python3-pip ffmpeg git curl unzip

# Deno — required by yt-dlp's EJS challenge solver for YouTube
if ! command -v deno >/dev/null 2>&1; then
  curl -fsSL https://deno.land/install.sh | DENO_INSTALL=/usr/local sh
fi

# Node.js 20 (for building the frontend on the server)
if ! command -v node >/dev/null 2>&1; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi

echo "==> Deploying application to $APP_DIR"
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" pull --ff-only
else
  git clone "$REPO_URL" "$APP_DIR"
fi

cd "$APP_DIR"
python3 -m venv .venv
.venv/bin/pip install --upgrade pip
.venv/bin/pip install -r requirements.txt

cd frontend
npm ci
npm run build
cd ..

echo "==> Opening firewall ports 80/443 (Oracle images REJECT non-SSH by default)"
# Insert ACCEPT rules before the catch-all REJECT, then persist across reboots
iptables -C INPUT -p tcp --dport 80 -j ACCEPT 2>/dev/null || iptables -I INPUT 5 -p tcp --dport 80 -j ACCEPT
iptables -C INPUT -p tcp --dport 443 -j ACCEPT 2>/dev/null || iptables -I INPUT 5 -p tcp --dport 443 -j ACCEPT
apt-get install -y iptables-persistent
netfilter-persistent save

echo "==> Adding 2G swap (recommended on VM.Standard.E2.1.Micro / 1GB RAM shapes)"
if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "==> Installing systemd service"
cp deploy/ringr.service /etc/systemd/system/ringr.service
mkdir -p backend/static/uploads backend/static/exports backend/static/waveforms
systemctl daemon-reload
systemctl enable --now ringr

echo "==> Configuring nginx"
# Inject the domain so certbot's nginx installer can find the server block
sed "s/server_name _;/server_name ${DOMAIN:-_};/" deploy/nginx.conf > /etc/nginx/sites-available/ringr
ln -sf /etc/nginx/sites-available/ringr /etc/nginx/sites-enabled/ringr
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx

if [ -n "$DOMAIN" ]; then
  echo "==> Requesting TLS certificate for $DOMAIN"
  certbot --nginx -d "$DOMAIN" ${EMAIL:+--email "$EMAIL"} --agree-tos --no-eff-email --redirect
  # Keep certs renewed
  systemctl enable --now certbot.timer 2>/dev/null || true
else
  echo "!! DOMAIN not set — skipping TLS. Re-run with DOMAIN=your.domain to enable HTTPS."
  echo "   Until then the app is reachable over plain HTTP on port 80."
fi

echo "==> Done. Ringr is running at http://$(hostname -I | awk '{print $1}')"
systemctl status ringr --no-pager | head -5
