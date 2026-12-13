# AgriPak authentication and farm access

## Run and configure

Start both apps from the repository root with `npm run dev`. Use the same browser origin throughout an email flow. The local sign-in page is `http://localhost:5173/login`. The NestJS API listens at `http://127.0.0.1:3000/api`.

| Environment | Variables | Purpose |
| --- | --- | --- |
| Frontend | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase project URL and browser-safe publishable key |
| Frontend | `VITE_API_BASE_URL` | NestJS base URL including `/api` |
| Backend | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Trusted Auth endpoint for bearer verification |
| Backend | `DATABASE_URL`, optional `DB_SSL_CA_FILE` | Verified PostgreSQL Session Pooler connection |
| Backend | optional `RUNTIME_DATABASE_URL` | Override for a separately provisioned database login with appropriate grants and RLS access. Migrations continue to use `DATABASE_URL`. |
| Backend | `CORS_ORIGINS` | Exact permitted frontend origins, comma-separated |

Keep both local environment files out of Git. Use only publishable credentials in the Vite environment. The app requires no Supabase admin key. Keep the Data API disabled.

### Supabase dashboard

1. Open **Authentication → Sign In / Providers → Email**. Enable the email provider, allow new sign-ups, and enable **Confirm email**. Set the server password minimum to at least eight characters to match the registration form.
2. Open **Authentication → URL Configuration**. Set the local Site URL to `http://localhost:5173`. Add the exact redirect URLs `http://localhost:5173/verify-email` and `http://localhost:5173/reset-password`. Add the equivalent `127.0.0.1` entries only if using that origin. Use HTTPS and exact deployment URLs in production.
3. Keep the default confirmation and recovery templates using `{{ .ConfirmationURL }}` for PKCE redirects. If you use custom direct token-hash templates at the configured Site URL, use `{{ .SiteURL }}/verify-email?token_hash={{ .TokenHash }}&type=email` for **Confirm signup** and `{{ .SiteURL }}/reset-password?token_hash={{ .TokenHash }}&type=recovery` for **Reset password**.
4. If messages do not reach the intended test inbox, check **Authentication → Logs**, the email rate limits, and the project's SMTP configuration. Use a mailbox you control. [Supabase password authentication](https://supabase.com/docs/guides/auth/passwords) · [Redirect URL configuration](https://supabase.com/docs/guides/auth/redirect-urls)

### Findings from the local QA pass

The dashboard showed Site URL `http://localhost:3000`, an empty redirect allowlist, and the built-in email service with a project-wide limit of two emails per hour. Historical signup and resend requests returned HTTP 200 for `http://localhost:5173/verify-email`. Those responses do not prove a message was sent or delivered. Supabase can also return a success response for an existing confirmed account. The built-in sender restricts delivery to Supabase organization members. [Supabase email testing limits](https://supabase.com/docs/guides/auth/testing-auth-flows) · [Supabase signup behavior](https://supabase.com/docs/reference/javascript/auth-signup)

1. In **Authentication → URL Configuration**, set the Site URL to `http://localhost:5173` and allow `http://localhost:5173/verify-email` and `http://localhost:5173/reset-password`. Use the same browser profile and exact origin that started the request. `localhost` and `127.0.0.1` have separate browser storage.
2. In **Authentication → Emails → SMTP Settings**, enable custom SMTP for delivery to non-team addresses. Use a transactional provider's verified sender address, SMTP host, port, username, and password. Save in Supabase and review the email limit under **Authentication → Rate Limits**. Keep **Confirm email** enabled. [Supabase custom SMTP setup](https://supabase.com/docs/guides/auth/auth-smtp)
3. After the configuration is saved, make one resend request for a genuinely unconfirmed account. For an already-confirmed account, use sign-in. If delivery still fails, correlate the timestamp with the Auth logs and the sender's delivery log. Check the rejection code, recipient eligibility, or provider delivery outcome before retrying.

## Authentication flow

React submits signup, password sign-in, recovery and password changes directly to Supabase through its JavaScript SDK. Registration passes the full name as metadata. The browser exchanges confirmation and recovery codes once and removes callback data from the URL. Open PKCE links in the browser that initiated the request. A successful reset ends the local session and returns the user to sign in.

The SDK persists the session in origin-scoped browser storage and handles refresh tokens. The React provider listens for SDK session changes. A protected route waits for restoration, then loads the verified profile from NestJS. The authenticated Axios instance attaches the current access token only to the configured API origin and base path. Logout signs out the current browser session. An issued access token can remain valid until expiry. Keep secrets, tokens, authorization headers and form bodies out of diagnostics. [Supabase session and sign-out behavior](https://supabase.com/docs/reference/javascript/auth-signout)

NestJS requires a bearer token on the account and farm controllers. It checks the configured project's issuer, authenticated audience and role, UUID subject, expiration and optional not-before time. It then sends the same bearer token to the configured Supabase Auth `/auth/v1/user` endpoint over HTTPS. Authorization requires a successful response, a matching subject, a confirmed email, and a non-anonymous account. This uses the Auth server's signature verification and supports the project's signing-key rotation. User metadata supplies only the initial display name. [Supabase authenticated user verification](https://supabase.com/docs/reference/javascript/auth-getuser)

`GET /api/auth/me` creates the verified user's profile transactionally on first access. The primary key matches Supabase Auth's UUID, and repeat requests preserve edits. `PATCH /api/auth/profile` accepts only a trimmed display name of 1–100 characters. No profile endpoint accepts a target user ID. Passwords are handled by Supabase Auth.

## Farm authorization

| Role | Access in this phase |
| --- | --- |
| Owner | Read and rename the farm, list members, add existing AgriPak profiles, change non-owner roles and remove non-owner members. The reusable financial permission is owner-only. |
| Manager | Read and rename assigned farms. The operations permission supports future farm-scoped resource routes. |
| Worker | Read the assigned farm, list personal assignments, and move those assignments from planned to in progress to completed. |
| Viewer | Read the farm summary for an existing membership. This preserves Phase 2's database role. |

`POST /api/farms` creates a new farm and inserts the authenticated creator's owner membership in the same transaction. Existing farm access comes from an owner's grant. The role-management endpoint accepts manager, worker or viewer. It protects existing ownership. `GET /api/farms` lists only the caller's farms.

Farm-specific routes use `AuthGuard`, `FarmMembershipGuard`, and an explicit `@RequireFarm` permission. Services recheck the current membership under a row lock in the transaction that reads or changes the resource. Non-members receive 404 for farm-specific lookups. Members lacking a permission receive 403. Invalid credentials receive 401, malformed input receives 400, and an ownership conflict or invalid task transition receives 409.

The existing workers table has no profile foreign key. To preserve the schema, AgriPak reserves the exact per-farm worker code `auth:<verified-profile-uuid>` for an account-linked workforce record. Assigning a worker membership provisions that record. Future workforce APIs must keep this namespace server-controlled. Personal assignment routes require an active worker with this code, a current permitted membership, and matching farm IDs across joined tables. Updating a personal assignment leaves the parent activity and other workers' progress independent.

| Route under `/api` | Operation |
| --- | --- |
| `GET /farms/:farmId`, `PATCH /farms/:farmId` | Read a farm or update its name |
| `GET /farms/:farmId/members` | List membership details for owners |
| `PUT /farms/:farmId/members/:userId` | Assign a non-owner role to an existing profile |
| `DELETE /farms/:farmId/members/:userId` | Remove a non-owner membership |
| `GET /farms/:farmId/my-assignments` | List the caller's assigned tasks |
| `PATCH /farms/:farmId/my-assignments/:assignmentId/status` | Update the caller's task status |

Swagger documents the live routes and bearer scheme at `/api/docs`. The health and database readiness probes are public. Frontend routes are `/login`, `/register`, `/verify-email`, `/resend-verification`, `/forgot-password`, `/reset-password`, `/dashboard`, `/profile` and `/unauthorized`, plus a fallback page.

## Development demo

1. Create three dedicated accounts using **Register** and confirm each mailbox. Alternatively, invite dedicated demo users through **Supabase → Authentication → Users** and complete confirmation. Sign each user in and visit their profile.
2. Copy the three membership IDs from their AgriPak profiles. In ignored `backend/.env`, set `NODE_ENV=development` and assign the three distinct UUIDs to `DEMO_OWNER_ID`, `DEMO_MANAGER_ID`, and `DEMO_WORKER_ID`.
3. From the repository root run `npm run db:seed:demo -w backend`. The seed requires confirmed Auth users, checks existing ownership, and provisions the named demo manager and worker on the designated owner's deterministic Faisalabad farm. Conflicting assignments roll back the transaction. The legacy `DEMO_USER_IDS` list still creates independent owner demos when none of the three role variables is set.
4. Sign in as each demo account to inspect memberships. To exercise role enforcement through Swagger, authorize with that account's current bearer in a private local session. Keep tokens out of logs and shared screenshots.

## Verification

Run `npm run test:auth -w backend` and `npm run test:auth -w frontend`. The browser suite requires locally installed Microsoft Edge. The backend suite exercises real NestJS guards, controllers, DTO validation, and SQL with disposable PostgreSQL and an isolated Auth verifier. The browser suite uses the real Supabase SDK and form components with isolated Auth/API responses.

The suites exercise signup, confirmation, login, wrong-password rejection, recovery, logout, protected routes, session restoration and refresh, profile creation/editing, membership isolation, assignment access and role escalation denial. Live checks cover Auth settings, TLS, schema readiness and unauthenticated API behavior. Live account creation, mailbox delivery and demo seeding were deferred in accordance with the decision to use isolated accounts.
