# AgriPak final security audit

Phase 11.2.1 reviewed the working local prototype and ran targeted tests. The review covered application controls and the live schema verifier. It did not include destructive testing, external account configuration changes or a production penetration test.

## Controls and evidence

| Area | Implemented controls | Verification and limits |
| --- | --- | --- |
| Supabase Auth, verification and recovery | The React SDK handles signup, PKCE, recovery and session refresh. The Axios client limits bearer attachment to the configured AgriPak API. Nest verifies bearer claims and delegates token verification to the configured Supabase Auth endpoint. It requires a matching UUID and confirmed email. | Isolated tests rejected malformed and revoked fixture tokens and unverified users. Supabase dashboard email settings and a fresh real recovery were outside this run. Browser session storage remains exposed to script running on the application origin. |
| Permanent Owner and team access | Phase 11 binds the Owner to a verified server-side UUID. The database protects owner membership from reassignment and demotion. Team decisions are owner-only and transactional. Pending and suspended status and fresh sign-in are checked at the API. | The isolated suite exercised concurrent approval, owner protection, session status changes and direct API denial. Earlier live verification established the existing owner’s five farm memberships. This audit made no real account changes. |
| Roles, frontend and agricultural APIs | The workspace filters navigation by role. API guards and service queries enforce current farm memberships and use field scopes where required. Finance permissions differ from budget approval. | The isolated API tests cover supervisor field access, accountant finance access and budget approval denial. Frontend visibility is a usability measure. Resource-specific restrictions depend on the backend checks. |
| Inputs and SQL | Nest validates and transforms DTOs and rejects extra fields. Reviewed services bind query values. Dynamic SQL identifiers in the reviewed resource paths come from server-controlled choices. | Isolated tests cover malformed fields, cross-farm IDs, manipulated tool inputs and unauthorized writes. No universal proof of query safety is implied. |
| XSS, CORS and headers | React escapes ordinary text. Copilot Markdown skips HTML and suppresses clickable links and images. Nest configures a CORS origin allowlist and authenticated API responses use no-store. | The existing Copilot regression checks unsafe rendering. The live health and readiness responses lacked CSP, frame policy, nosniff and HSTS. CORS and TLS termination for a hosted deployment remain to be validated. |
| Database | TypeORM disables schema synchronization and verifies database TLS certificates. The application supports a separate runtime connection. The live verifier checks RLS enablement and private schema and table grants. | TLS 1.3, migration history through 0016 and private-table checks passed. RLS does not establish isolation for queries made with privileged connections. Effective authorization also depends on transaction-scoped checks and the deployed database role. |
| Copilot and uploads | An allowlisted read-only tool registry checks farm permissions and scope before publishing grounded results. History is reauthorized. Image files are count and size limited, decoded and re-encoded with a pixel limit and metadata removed. Copilot uses user limits, timeouts and concurrency guards. | Isolated tests covered cross-account access, authorization changes, malformed and oversized uploads and delivery of grounded responses. This audit sent no live Gemini requests. |

## Findings and deployment prerequisites

| Severity | Status | Finding and proposed action |
| --- | --- | --- |
| High | Confirmed prior exposure outside Git | A previous UI capture showed local database and AI/geocoding credentials. Rotation is deferred for the university prototype. Rotate the exposed database password and Gemini and Geoapify credentials before public deployment. Review all provider keys and replace any others whose exposure cannot be ruled out. |
| High | Potential deployment weakness | A separate least-privilege runtime database connection is supported. Prove its effective grants before exposure and keep migration privileges separate. A privileged fallback can bypass row policies, so RLS cannot substitute for service authorization. |
| Moderate | Confirmed hardening gap | The local app lacks an application-wide security-header configuration and the probed API responses did not carry CSP, frame policy, nosniff or HSTS. Configure and test the relevant headers on the hosted origin and HTTPS edge. Restrict public Swagger access as appropriate. [OWASP HTTP security headers](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html) |
| Moderate | Confirmed hardening gap | API-wide throttling was not found. Copilot and image limits are in-process. Add shared rate and request-size limits at the deployment boundary. Confirm Supabase signup and recovery rate limits independently. |
| Moderate | Potential timing gap | Account status is verified when a request enters the API. Some operations continue asynchronously. Verify that a suspension during an already-started long response revokes access at the required point before production. |
| Low | Confirmed mail limitation | The existing Resend owner-notification test had provider acceptance. The application's testing sender is restricted to the Resend account address. Verify a sending domain for applicant delivery and confirm a real approval and rejection message in a controlled inbox. [Resend testing sender guidance](https://resend.com/changelog/v0-integration) |

No exploitable application vulnerability was demonstrated in this review. The prior credential exposure and the confirmed deployment gaps remain separate from the local checkpoint decision.

## Verification and remaining gaps

- Frontend and backend production builds passed. The targeted isolated auth, Copilot, grounding, weather and resource run passed 48 tests. The live health and readiness endpoints returned HTTP 200. The database verifier passed.
- Chrome and Edge at 390 px both loaded the public homepage and redirected a signed-out Weather visit to sign-in without horizontal overflow. Full authenticated multi-browser role coverage is still open.
- Resource Management fixture inspection confirmed the Phase 11.1 errors have a fixture explanation. The shared shell requests notifications, but the fixture stops before the weather migration. It also omits the Copilot module. Proposed fixture-only correction: load the weather and Copilot dependencies and give the fixture its own Vite cache before rerunning the management screens. The fixture was left unchanged pending approval.
- Manager and supervisor permissions were covered by isolated API tests. Their signed-in dashboard layouts remain open. Proposed fixture coverage: check both roles at desktop and mobile widths with a supervisor assigned to one of two fields, verify navigation after changing farms, and check authorized direct routes.
- Reviewed the Weather recovery from the prior task. React and Recharts are prebundled together, Weather has local error boundaries, and its browser fixture uses a separate Vite cache. That task verified all five live owner farms and the unmapped field. This phase reran the weather service regression and checked the signed-out route in two browsers.
- The npm advisory audit of the current workspace returned zero findings at all severities. This result is limited to the audit service and the checked dependency state.

## Secret audit and checkpoint

Before staging, the repository was on an unborn `main` branch with an empty index, no Git commits and no remotes. The scan compared checkpoint candidates against local credential values in memory and checked secret signatures without printing matched values. The database URI matches in `backend/.env.example` and `backend/test/copilot-evaluation.test.mjs` are placeholders and synthetic test data. The 475 text blobs in the pre-existing Git object store, including unreachable objects, produced no secret matches. Seven binary or oversized blobs were outside that text scan.

Ignore rules exclude live environment files, dependency folders, build output, browser state, test output, screenshots and common database dump formats. The seven binary working-tree candidates are the application’s six agricultural images and hero video. No browser session files, database dumps or sensitive screenshots were identified among checkpoint candidates. Known historical credential exposure outside Git remains documented above.

This audit is included in the local Phase 11.2.1 checkpoint on `main`. The repository has no remote. Application code and service configuration were reviewed without edits.
