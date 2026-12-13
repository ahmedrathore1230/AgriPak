# AgriPak registration and team access

Phase 11 binds the permanent Owner to the verified Supabase Auth UUID configured as `AGRIPAK_OWNER_ID`. Migration 0016 checks that the UUID matches the confirmed login configured privately as `AGRIPAK_OWNER_EMAIL` and that no other user owns a farm. On a database with farms, the verified UUID must already own at least one farm. On a fresh database with no farms, the verified owner can create the first farm after migration. The migration aborts on a mismatch. Existing verified members retain access under their recorded roles. A database trigger protects owner membership from reassignment or demotion.

Email confirmation adds the applicant to the pending queue and creates an email outbox entry in the same transaction. Only the permanent owner can approve, reject, change assignments, suspend, restore or retry mail. Approval requires a valid role and scope. The decision locks the applicant row and commits the memberships, field scope, audit event and decision email together. Newly approved accounts need a password sign-in dated after approval. Existing workforce records are separate. [Supabase authentication method claims](https://supabase.com/docs/guides/auth/jwt-fields)

| Role | Access |
| --- | --- |
| Owner | Owned farms, team decisions, budgets and all modules |
| Farm Manager | Assigned farm operations, equipment, workforce, inventory, harvest, weather and operational Copilot |
| Accountant | Assigned farm accounting, sales, repayments, disbursements, requests and financial Copilot |
| Field Supervisor | Assigned field details, crop plans, activity progress, requests, production, local weather, and scoped Copilot |

Legacy workers and viewers retain their existing memberships and capabilities. The API verifies session identity and account status for protected endpoints. Resource checks use current memberships. Supervisor reports are rejected when previously covered fields are revoked.

## Email

Supabase continues to send verification and password recovery messages. Transactional application notices use Resend and the backend environment variables `RESEND_API_KEY`, `TEAM_EMAIL_FROM` (a verified sender), and `TEAM_APP_URL` (an address recipients can access). Pending notices go to the private `AGRIPAK_OWNER_EMAIL` setting. Approval and rejection notices go to the applicant. The outbox persists independently of delivery. The worker uses bounded retries and a stable idempotency key. A sent row means provider acceptance. Inbox delivery requires confirmation. [Resend email API](https://resend.com/docs/api-reference/emails/send-email) [Resend idempotency keys](https://resend.com/docs/dashboard/emails/idempotency-keys)

## Recovery and rollout

Before migration, verify that the configured UUID is the only current owner and review the Supabase backup or point-in-time recovery available to the project. The migration CLI runs within a transaction. Any SQL failure rolls back the migration and its history entry. Record the verified schema status before restarting the API. If owner login fails after deployment, preserve the new records and restore the local configuration to the verified UUID. Check TLS, Supabase project alignment and the stored UUID binding. Keep the API offline during a security rollback and use the Supabase recovery process if the database itself needs restoration. Migration 0016 has no destructive down script.

## Manual end-to-end verification

1. Register with a real secondary email in a separate browser profile. Open the confirmation link in the same browser profile and origin used to register.
2. Open the workspace and verify that Pending Approval shows Check Status and Sign Out. Confirm the applicant cannot open farm data.
3. In the existing owner session, open Team Management and review the applicant. If email is configured, confirm receipt of the pending email in the owner inbox.
4. Approve the applicant with one farm and the intended role. For a supervisor, choose a field. Confirm receipt of the decision email where configured. Check Status, sign out and sign in again as the applicant.
5. Confirm the account sees only its assigned scopes. For a supervisor, try an unassigned field. For an accountant, verify financial access and the absence of budget approval actions. Suspend and restore through the owner session and check access again.

Application mail was unconfigured at the initial inspection. No real secondary account was created.

## Verification results

- Applied migration 0016 after verifying the existing owner and all five farm ownerships. The live schema verification passed, including private access and row-level security for the five new tables.
- Both production builds and 48 isolated tests passed. Tests covered duplicate approvals, prohibited owner changes, pending and suspended sessions, fresh sign-in, assignment and budget boundaries, and existing planning, resources and Copilot authorization.
- Edge smoke tests exercised Team Management, direct access denial and the pending page at 1440 × 900 and 390 × 844. The active live browser session opened Team Management. Frontend, API health and database readiness returned HTTP 200.
- Real secondary-email registration and inbox delivery were not verified. The isolated tests verified the pending queue and outbox.
