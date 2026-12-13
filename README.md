# AgriPak — Precision Agriculture and Farm Operations Management Platform

AgriPak is a university semester project for precision agriculture and farm operations management. Phase 1 provides a React starter page backed by a NestJS health endpoint.

## Run locally

From the repository root in PowerShell, using Node.js 24.12.0 and npm 11.6.2:

```powershell
npm run install:all
npm run dev
```

- Frontend · `http://127.0.0.1:5173/`
- Health endpoint · `http://127.0.0.1:3000/api/health`
- Database readiness · `http://127.0.0.1:3000/api/ready`
- Swagger UI · `http://127.0.0.1:3000/api/docs`

The starter page checks the API when it loads. **Check again** requests a fresh health response. Both development servers bind to the local machine. Press `Ctrl+C` in the development terminal to stop them.

## Environment configuration

The defaults work on a clean checkout without credentials. To override them, copy the examples and edit the local copies:

```powershell
Copy-Item frontend/.env.example frontend/.env
Copy-Item backend/.env.example backend/.env
```

| Variable | Use |
| --- | --- |
| `VITE_API_BASE_URL` | Browser-accessible API URL, including `/api`. Defaults to `http://127.0.0.1:3000/api`. |
| `PORT` | Backend listening port. Defaults to `3000`. |
| `CORS_ORIGINS` | Comma-separated frontend origins. Defaults to `http://127.0.0.1:5173,http://localhost:5173`. |

Restart development servers after environment changes. Phase 2 database commands use the Session Pooler `DATABASE_URL` in `backend/.env`. See the [database design and migration guide](docs/DATABASE_DESIGN.md). Keep credentials server-side and out of source control. Vite exposes `VITE_` values to the browser.

## Authentication

Use [Sign in](http://localhost:5173/login) or [Register](http://localhost:5173/register). Configure the matching Supabase project URL and publishable key in each workspace's ignored environment file. The [authentication guide](docs/AUTHENTICATION_SECURITY.md) covers email redirects, profile access, farm permissions, isolated tests and demo provisioning.

## Build and verify

```powershell
npm run build
npm run build -w frontend
npm run build -w backend
npm run test:auth -w backend
npm run test:auth -w frontend
Invoke-RestMethod http://127.0.0.1:3000/api/health
```

The final command requires a running backend and should return `{"application":"AgriPak","status":"operational"}`. For reproducible installs from the lockfile, use `npm ci` at the root.

## Structure and stack

| Path | Purpose |
| --- | --- |
| `frontend/` | React, TypeScript, Vite, Tailwind CSS, React Router, Motion, Lucide React, and Axios. GSAP and Recharts are available for later UI work. |
| `backend/` | NestJS, TypeScript, Swagger, TypeORM, Supabase bearer verification, and transactional farm authorization. |
| `docs/` | [Project specification](docs/PROJECT_SPEC.md) and [development status](docs/DEVELOPMENT_STATUS.md). |
| `AGENTS.md` | Project architecture and development conventions. |
