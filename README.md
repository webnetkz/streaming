# Web Screen Streaming (P2P)

A minimal WebRTC screen‑sharing app where **hosts share their screen** and **viewers pick from a live list**. The server only handles signaling via WebSocket; media flows **peer‑to‑peer**.

![Desktop UI](./screenshots/home-desktop.png)

![Mobile UI](./screenshots/home-mobile.png)

## Features
- WebRTC P2P screen streaming
- Live host list and one‑click watch
- Works across modern browsers on macOS, Windows, Android
- Simple Node.js signaling server (WebSocket)

## Quick Start (Local)
```bash
npm install
npm start
```
Open: `http://localhost:3000`

### How to Use
- **Host**: enter name → `Start sharing`
- **Viewer**: enter name → pick a host → `Watch`

## Deployment (Node + Nginx)
### 1) Run Node server
```bash
node /var/www/html/index.js
```
Or with PM2:
```bash
pm2 start /var/www/html/index.js --name web-screen
pm2 save
```

### 2) Nginx reverse proxy (WebSocket required)
```nginx
server {
  listen 80;
  server_name your-domain.com;

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_read_timeout 3600;
  }
}
```

### 3) HTTPS is required for screen capture
`getDisplayMedia()` works only on **https** (except `localhost`). Use Let’s Encrypt or your TLS provider.

## Notes
- For internet usage across NAT, add a TURN server to the WebRTC config in `public/app.js`.
- iOS/Safari may require a user tap to start video playback.

## License
MIT
