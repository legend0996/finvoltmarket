# Finvoltmarketplace Frontend

React/Vite client for the Finvoltmarketplace Express backend.

## Configuration

```bash
cp .env.example .env
```

Leave `VITE_API_BASE_URL` empty for local development so all API calls use `/api` through the Vite dev proxy:

```env
VITE_API_BASE_URL=
```

Set it only when the frontend and backend are served from different origins:

```env
VITE_API_BASE_URL=https://api.example.com
```

The dev proxy target defaults to `http://localhost:3000` and can be overridden with `VITE_API_PROXY_TARGET`.

## Run locally

Start the backend from `../backend` first:

```bash
npm start
```

Then run the frontend:

```bash
npm install
npm run dev -- --host 0.0.0.0
```

Open `http://localhost:5173`. The browser must use `localhost:5173` or another origin listed in backend `CORS_ORIGINS`; mixing `localhost` and `127.0.0.1` without the matching CORS entry causes login requests to fail with `Failed to fetch`.

## Build for production

```bash
npm run build
```

Deploy `dist/` through Nginx and configure the Nginx location fallback to `index.html` for React Router routes. For a separate API origin, set `VITE_API_BASE_URL` before building and include the deployed frontend origin in backend `CORS_ORIGINS`.

## Checks

```bash
npm run lint
```
