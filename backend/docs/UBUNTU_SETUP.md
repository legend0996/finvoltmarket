# Ubuntu VPS Setup

## Requirements
- Ubuntu 22.04/24.04
- Node.js 20+
- PostgreSQL 14+
- Nginx
- A DNS record pointing to the VPS

## Install
```bash
sudo apt update
sudo apt install -y nodejs npm postgresql nginx
sudo -u postgres psql -c "CREATE USER finvolt WITH PASSWORD 'change_me';"
sudo -u postgres createdb -O finvolt finvoltmarketplace
cp .env.example .env
npm install
npm run db:migrate
npm run db:seed-admin
npm run start
```

Set `DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGINS`, and `PUBLIC_BASE_URL` in `.env`. Generate a strong JWT secret with `openssl rand -hex 48`.

## PM2
```bash
sudo npm install -g pm2
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup systemd
```
The server process includes the campaign worker. Keep `instances: 1` unless the worker is moved to one dedicated process, to prevent duplicate processing. PostgreSQL row locking provides extra protection if multiple workers are used.

## Nginx
```nginx
server {
    listen 80;
    server_name api.example.com;

    client_max_body_size 12M;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 90s;
    }
}
```
Enable HTTPS with `sudo certbot --nginx -d api.example.com`.

## Security and operations
- Never commit `.env` or `baileys_sessions/`.
- Restrict PostgreSQL and session directories to the application OS user.
- Back up PostgreSQL and the Baileys session directory.
- Restart the server after changing environment variables: `pm2 restart finvolt-marketplace`.
- Baileys sessions are restored from `baileys_sessions/<user-id>/` after a restart.
- For cloud storage, replace local Multer handling with Cloudflare R2/S3-compatible storage and store the object key instead of an absolute filesystem path.

## Cloudflare R2
Create an R2 bucket and API token, then set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, and `R2_PUBLIC_URL`. `R2_PUBLIC_URL` is optional; if unset, the API stores the R2 key only and media is fetched server-side for WhatsApp.
