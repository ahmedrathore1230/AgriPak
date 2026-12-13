# AgriPak project instructions

## Architecture

- Keep the npm workspace at the repository root. `frontend/` contains the Vite React application and `backend/` contains the NestJS REST API. Use the root lockfile and run npm commands from the root unless a workspace command requires otherwise.
- Use TypeScript in both applications. The backend uses native Node ESM, so include `.js` extensions on relative imports in backend source. Organize features into Nest modules with controllers for HTTP, services for business rules, and DTOs for validated input. Keep HTTP routes under `/api` and maintain their Swagger contracts.
- Keep shared frontend transport in `frontend/src/api/`. Build UI with React, React Router, Tailwind, Motion, GSAP where needed, Lucide React, and Recharts. Keep dependencies justified by current work or the specified platform stack.
- Use TypeORM and versioned migrations when Supabase PostgreSQL is integrated. Plan farm-scoped constraints and server-side access checks. Keep production schema synchronization disabled.
- Integrate external AI through NestJS. Keep provider keys, requests, and response validation server-side. Use no local models or Python runtime for AI.

## Design

- The official application name is AgriPak.
- Store all website images, videos, fonts, textures, logos and animation assets locally under `frontend/public/assets/`. Avoid external image URLs and runtime CDN dependencies for visual assets. Prefer optimized WebP images and compressed videos.
- Use GSAP and Motion for cinematic transitions and animations. If specific imagery or video is needed, provide an asset manifest with filenames, dimensions, purposes and suggested licensed download sources. Reference asset paths only after the files exist.

- Use forest `#142D22`, leaf `#477A46`, lime `#B8D978`, cream `#F4F3EA`, and white `#FFFFFF` as the visual foundation.
- Use editorial typography and agricultural imagery where they support the experience. Design for phone, tablet, and desktop. Provide keyboard access, visible focus states, and readable loading, empty, success, and error states.
- Use motion selectively for feedback and transitions. Respect `prefers-reduced-motion`, including any GSAP effects added later.

## Security and workflow

- Use the Supabase Auth SDK in React for sessions, refresh, PKCE and recovery. Keep authenticated requests on the restricted NestJS Axios client.
- Protect account and farm controllers with the server AuthGuard. Scope every farm resource operation to an authorized membership in the same transaction. Use the farm permission guard on farm-specific routes. Reserve worker codes beginning with `auth:` for server-managed profile links.
- Keep operating-system CA verification enabled. Use dedicated confirmed users for development demos and isolated fixtures for automated account tests. See [Authentication and security](docs/AUTHENTICATION_SECURITY.md).

- Keep `.env` files, tokens, database credentials, and AI keys out of Git and logs. Commit placeholder-only `.env.example` files. Treat every `VITE_` variable as public.
- Restrict CORS to configured origins. Validate request DTOs at the API boundary. When authentication is implemented, verify Supabase-issued JWTs server-side and enforce farm membership and role checks on protected operations.
- Preserve existing workspace files and keep changes within the requested phase. Run `npm run build` and verify affected behavior before updating `docs/DEVELOPMENT_STATUS.md`. Obtain explicit direction before starting a new phase.
