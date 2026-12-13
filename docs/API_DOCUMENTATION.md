# AgriPak REST API

AgriPak serves its NestJS API at `http://localhost:3000/api`. React calls the API through its shared Axios client, which restricts bearer forwarding to the configured API origin and path. NestJS validates requests, applies account and resource permissions, and reads or writes data in PostgreSQL. Swagger UI is available at [API docs](http://localhost:3000/api/docs) and the generated contract at [OpenAPI JSON](http://localhost:3000/api/docs-json).

Supabase Auth handles registration, email confirmation, password sign-in, PKCE callbacks, token refresh, password recovery and sign-out. AgriPak does not expose NestJS login, signup or token refresh endpoints. Protected requests carry `Authorization: Bearer <Supabase access JWT>`. Nest verifies the bearer against the configured Supabase project and checks the subject, token claims and verified email. Use a local session access token, never a refresh token or provider key. [Authentication and security](AUTHENTICATION_SECURITY.md)

The configured UUID identifies the permanent owner. A confirmed non-owner remains blocked from agricultural endpoints while pending, rejected or suspended. `GET /auth/me` remains available to a verified bearer so the account can check its status. A newly approved account must sign in with its password again. Team decisions and role assignments are restricted to the permanent owner. [Role management](ROLE_MANAGEMENT_SECURITY.md)

| Role | Main scope |
| --- | --- |
| Owner | Owned farms, Team Management, financial and operational actions, budget approvals |
| Farm manager | Operations on assigned farms, without owner-only approvals |
| Accountant | Assigned financial records and approved disbursements, without final budget approval |
| Field supervisor | Assigned fields and scoped crop, weather, activity, production and request operations |
| Legacy worker or viewer | Existing membership scopes. Worker task access is assignment-dependent. |

Farm and field restrictions are enforced server-side. A role shown in the UI does not grant access. A missing membership or a field outside the caller’s scope can return HTTP 404, including when the object exists for another user.

## Request and response conventions

- JSON requests use `Content-Type: application/json`. Path identifiers generally use UUIDs. Dates use `YYYY-MM-DD` and activity timestamps include an ISO 8601 timezone.
- DTO validation rejects undeclared fields. HTTP 400 covers invalid types, identifiers and inputs. HTTP 401 covers missing or invalid bearers. HTTP 403 covers a verified account or role that lacks permission. HTTP 404 covers absent or deliberately undisclosed records. HTTP 409 covers conflicts such as overlapping fields, duplicate names or invalid state transitions.
- Ordinary reads and updates use HTTP 200. Many POST actions use Nest’s HTTP 201 default even when changing status. Declared deletes and certain Copilot updates use HTTP 204 with an empty body. Individual endpoints can return HTTP 413 on oversized uploads and HTTP 429 on usage limits.
- Responses can be objects, arrays, empty bodies or NDJSON. They have no universal success envelope. A live missing-bearer response was `{"message":"Unauthorized","statusCode":401}`. Validation errors may have a `message` array.

## Representative requests

The examples use synthetic data. Responses described as excerpts show selected real fields. Mutation and provider examples are for disposable environments only. The Postman collection supplies bodies, sample responses and assertions.

| Module | Method and relative path | Permission and parameters | Representative contract |
| --- | --- | --- | --- |
| Health | `GET /health`, `GET /ready` | Public | 200 `{"application":"AgriPak","status":"operational"}` or 200 with `"status":"ready"`. Readiness depends on backend services. |
| Account | `GET /auth/me`, `PATCH /auth/profile` | Verified bearer for profile status. Profile change requires approval and accepts `displayName`. | 200 with `id`, `displayName` and `email`. Managed accounts also return `status`, `owner`, `managed` and `signInRequired`. |
| Farms | `GET /farms`, `POST /farms` | Approved session for the list. Permanent owner for creation with `name`, `district`, `province`. | List returns 200 and an array of memberships with farm details and `fieldCount`. Create returns 201 with the farm and owner role. |
| Fields and map | `GET /farms/{farmId}/fields/{fieldId}`, `GET /field-occupancy` | Farm/field scope for details. Occupancy requires `west`, `south`, `east`, `north` and accepts optional `farmId`. | Details return `id`, `farmId`, `name`, `areaHa`, `soilNotes`, `boundary`. Occupancy returns `{"truncated":false,"claims":[]}` when empty. Occupancy claims are registrations. |
| Crop planning | `GET /farms/{farmId}/crops`, `POST /farms/{farmId}/crop-types` | Scoped farm read. Owner or manager creates a crop type with `name`. | 200 `{"cropTypes":[],"seasons":[],"cycles":[]}`. Creation returns 201 with the saved identifier and crop code. |
| Activities | `POST /farms/{farmId}/activities`, `PATCH /farms/{farmId}/activities/{id}/progress` | Owner/manager creates with `fieldId`, `kind`, `status`, `startsAt`, `endsAt`. Owner, manager or scoped supervisor changes progress using `status`. | Creation returns 201 with an identifier. Progress returns 200 with an identifier. |
| Resource requests | `GET /farms/{farmId}/requests`, `POST /farms/{farmId}/requests/{id}/actions` | List uses current farm role and record scope. For approval use the farm owner and `{"action":"approve"}`. | 200 array. Approval returns 201 with `id` and `"status":"approved"`. |
| Equipment, workforce, inventory | `GET /farms/{farmId}/resources/{kind}` | Owner or manager. `kind` is `equipment`, `workforce` or `inventory`. Bookings use `equipment` or `workforce`. | 200 with `records` plus `bookings` for equipment/workforce or `movements` for inventory. Payroll and private worker details are restricted. |
| Stock receipt | `POST /farms/{farmId}/resources/inventory/movements` | Owner or manager. Include `itemId`, distinct UUID `requestId`, `direction`, `quantity` and `occurredAt`. | 201 with `id`. A conflicting request or insufficient stock can return 409. |
| Harvest and finance | `GET /farms/{farmId}/harvests`, `GET /farms/{farmId}/finances` | Harvest follows farm and field scope, with sales visibility restricted. Finance requires owner or accountant and accepts `from`, `to`, `fieldId` and `seasonId`. | 200 harvest array. Finance contains `rows`, `budgets`, `requests`, `equipment`, `inventory`, `workforce`, `production` and `loans`. |
| Weather and notifications | `GET /farms/{farmId}/weather`, `GET /notifications` | Weather requires farm/field access and accepts optional `field` UUID. Notifications are scoped to the recipient. | Weather can return 200 with `weather:null` for an unmapped location. It can call providers, update cache and create notifications. Empty notifications return `{"entries":[],"unread":0}`. |
| Team management | `GET /team`, `POST /team/{id}/decision` | Permanent owner. Approval requires an appropriate `role` and `farmIds`. Supervisor approval requires assigned `fieldIds` too. | Queue returns 200 with `accounts`, `fields` and `audit`. Approval returns 201 `{"status":"approved"}` and can queue a message. |

### Copilot and crop intelligence

`POST /copilot/conversations/{id}/stream` accepts JSON with `text`, optional `page` and optional Boolean `regenerate`. An image turn uses multipart form data with an `images` file part for each image and optional text. Multipart fields arrive as strings. Leave `regenerate` out of multipart requests and use JSON when requesting regeneration. Conversation ownership and current farm/tool permissions apply.

Once the server writes its first event, the response is HTTP 200 and uses `application/x-ndjson; charset=utf-8`. Read each line as a JSON object. Earlier authentication or validation failures can return ordinary JSON errors. A 200 stream can still end in an `error` event. A successful fixture stream has this shape.

```ndjson
{"type":"delta","text":"Check soil moisture."}
{"type":"done"}
```

`POST /copilot/crop/{farm}/disease` accepts multipart `fieldId`, optional `cycleId`, `symptoms`, `durationDays`, `affectedPercent` and one to three `images` files. Each file is limited to 4 MB and must decode as JPEG, PNG or WebP. The server checks dimensions and strips metadata. The 201 result includes a saved assessment when the selected scope permits it. `POST /copilot/crop/{farm}/yield` accepts JSON with `fieldId` and `cycleId`, with optional date filters and assumptions. It can return 201 with `status: "insufficient"` when history is inadequate. The collection uses provider-dependent requests only in the disposable folder.

## Swagger coverage

Swagger UI and `/api/docs-json` both returned HTTP 200. The OpenAPI 3.0 export lists 86 operations. Only one operation declared a response body schema in the observed export. Some DTOs lack exposed property definitions and error schemas are sparse. The team controller enforces owner access but its methods omit bearer metadata in Swagger. Streaming appears as HTTP 201 JSON in the export, while its controller emits HTTP 200 NDJSON. Multipart image parts also lack upload schema documentation. This phase supplements Swagger without changing its source.

## Complete route inventory

Each listed method on a path counts as one operation. Parameter names below follow the live OpenAPI export. Health and readiness are included. Swagger itself is a tooling route outside this inventory.

| Path relative to `/api` | Implemented methods and handler names |
| --- | --- |
| `/health` | GET getHealth |
| `/ready` | GET readiness |
| `/auth/me` | GET me |
| `/auth/profile` | PATCH edit |
| `/team` | GET list |
| `/team/{id}/decision` | POST decide |
| `/team/email/{id}/resend` | POST resend |
| `/farms` | GET list, POST create |
| `/farms/{farmId}` | GET detail, PATCH update, DELETE deleteFarm |
| `/farms/{farmId}/members` | GET members |
| `/farms/{farmId}/members/{userId}` | PUT setRole, DELETE remove |
| `/farms/{farmId}/my-assignments` | GET myAssignments |
| `/farms/{farmId}/my-assignments/{assignmentId}/status` | PATCH updateAssignedStatus |
| `/farms/{farmId}/fields` | GET list, POST create |
| `/farms/{farmId}/fields/{fieldId}` | GET detail, PATCH update, DELETE remove |
| `/field-occupancy` | GET nearby |
| `/farms/{farmId}/occupancy-check` | POST preview |
| `/farms/{farmId}/crops` | GET crops |
| `/farms/{farmId}/activities` | GET schedule, POST createActivity |
| `/farms/{farmId}/activities/{id}` | GET activityById, PUT updateActivity, DELETE removeActivity |
| `/farms/{farmId}/operations-summary` | GET summary |
| `/farms/{farmId}/activities/{id}/progress` | PATCH progress |
| `/farms/{farmId}/crop-types` | POST createCropType |
| `/farms/{farmId}/crop-types/{id}` | PUT updateCropType, DELETE removeCropType |
| `/farms/{farmId}/seasons` | POST createSeason |
| `/farms/{farmId}/seasons/{id}` | PUT updateSeason, DELETE removeSeason |
| `/farms/{farmId}/crop-cycles` | POST createCycle |
| `/farms/{farmId}/crop-cycles/{id}` | PUT updateCycle, DELETE removeCycle |
| `/farms/{farmId}/resources/summary` | GET summary |
| `/farms/{farmId}/resources/{kind}` | GET list, POST create |
| `/farms/{farmId}/resources/workforce/{id}/private` | GET privateWorker |
| `/farms/{farmId}/resources/{kind}/{id}` | PUT update, DELETE remove |
| `/farms/{farmId}/resources/{kind}/bookings` | POST book |
| `/farms/{farmId}/resources/{kind}/bookings/{id}` | PUT updateBooking, DELETE removeBooking |
| `/farms/{farmId}/resources/inventory/movements` | POST move |
| `/farms/{farmId}/requests/catalog` | GET catalog |
| `/farms/{farmId}/requests` | GET list, POST create |
| `/farms/{farmId}/requests/{id}` | PUT update |
| `/farms/{farmId}/requests/{id}/actions` | POST action |
| `/farms/{farmId}/requests/{id}/assets/{lineId}` | GET assets |
| `/farms/{farmId}/requests/{id}/fulfill` | POST fulfill |
| `/farms/{farmId}/harvests` | GET harvests, POST harvest |
| `/farms/{farmId}/harvests/{id}` | PUT editHarvest |
| `/farms/{farmId}/harvests/{id}/sales` | POST sale |
| `/farms/{farmId}/finances` | GET snapshot |
| `/farms/{farmId}/finances/fields/{id}` | GET field |
| `/farms/{farmId}/finances/transactions` | POST transaction |
| `/farms/{farmId}/finances/transactions/{id}/settle` | POST settle |
| `/farms/{farmId}/finances/budgets` | POST budget |
| `/farms/{farmId}/finances/budgets/{id}/actions` | POST budgetAction |
| `/farms/{farmId}/finances/loans` | POST loan |
| `/farms/{farmId}/finances/installments/{id}/payments` | POST payment |
| `/finances` | GET snapshot |
| `/farms/{farmId}/weather` | GET get |
| `/farms/{farmId}/weather/refresh` | POST refresh |
| `/notifications` | GET list |
| `/notifications/{id}` | PATCH update |
| `/copilot/conversations` | GET list, POST create |
| `/copilot/conversations/{id}` | GET read, PATCH rename, DELETE remove |
| `/copilot/conversations/{id}/stream` | POST stream |
| `/copilot/crop/{farm}/options` | GET options |
| `/copilot/crop/{farm}/disease` | GET diseaseHistory, POST disease |
| `/copilot/crop/{farm}/yield` | GET yieldHistory, POST predict |
