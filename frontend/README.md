# Finvoltmarketplace Frontend

React/Vite client for the Finvoltmarketplace Express backend.

## Configuration

```bash
cp .env.example .env
```

Set:

```env
VITE_API_BASE_URL=http://localhost:3000
```

Use the public backend URL in production.

## Run locally

```bash
npm install
npm run dev
```

## Build for production

```bash
npm run build
```

Deploy `dist/` through Nginx and configure the Nginx location fallback to `index.html` for React Router routes.
