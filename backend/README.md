# Finvoltmarketplace Backend

A modular Express/PostgreSQL/Baileys backend for account management, WhatsApp linking, campaigns, staggered group delivery, and administration.

## Main API areas

- `POST /api/auth/register`, `POST /api/auth/login`
- Client: `/api/client/profile`, `/whatsapp/*`, `/campaigns`
- Admin: `/api/admin/stats`, `/users`, `/campaigns`, `/message-logs`

Protected routes require `Authorization: Bearer <JWT>`.

## Campaign input

`POST /api/client/campaigns` is multipart/form-data:

- `image`: JPEG, PNG, WebP, or GIF
- `caption`: campaign text
- `target_type`: `status`, `all_groups`, or `selected_groups`
- `scheduled_start`: ISO timestamp or `HH:mm`
- `selected_group_ids`: JSON array, only for `selected_groups`

Groups are staggered by two minutes. Restricted/announce-only groups are marked `skipped` rather than sent.

## Setup

1. Copy `.env.example` to `.env`.
2. Create PostgreSQL database and set `DATABASE_URL`.
3. Set `CORS_ORIGINS` to the frontend origin(s). For local development include both hostnames:
   ```env
   CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
   ```
4. Run `npm install` in `backend/`.
5. Run `npm run db:migrate` and `npm run db:seed-admin`.
6. Run `npm start` or use `pm2 start ecosystem.config.cjs`.

The local API listens on `http://localhost:3000` by default. The frontend dev server proxies `/api` to it; see `../frontend/README.md` for the matching frontend commands.

Ubuntu deployment and Nginx guidance are in `docs/UBUNTU_SETUP.md`. The ordered schema migrations are in `migrations/`.

## Campaign Images

Campaign images are uploaded to Cloudflare R2 in memory and stored by `image_key`/`image_url`. Configure `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, and optional `R2_PUBLIC_URL`. Worker delivery fetches each image from R2 at execution time.

## Saved libraries

- Photos: `GET/POST /api/client/photos` and `DELETE /api/client/photos/:id`. Each account has a 10 MiB R2-backed photo quota. Campaigns reference saved photos, so deleting a campaign does not remove a reusable photo.
- Captions: `GET/POST /api/client/captions`, `PATCH/DELETE /api/client/captions/:id`.
- Campaign creation accepts `photo_id`, `caption_mode=static|random_library`, and optional `caption_ids` (JSON array). With `random_library`, an empty `caption_ids` uses all saved captions; selected IDs use only that subset. Worker rotates captions and avoids immediate repeats when alternatives exist.
- A photo used by pending campaign deliveries cannot be deleted until those targets have completed or been removed.
