# AgriPak API test evidence

The live probes used `http://localhost:3000/api`. Authentication and CRUD scenarios used the existing NestJS fixtures with disposable PGlite databases, synthetic accounts and mocked providers. Live agricultural data, account permissions and external service credentials were not changed.

| Test | Endpoint | Scenario | Expected | Observed | Result | Environment |
| --- | --- | --- | --- | --- | --- | --- |
| API-01 | `GET /health` | Application health without a bearer | 200 operational | 200, `{"application":"AgriPak","status":"operational"}` | Pass | Live HTTP and Newman |
| API-02 | `GET /ready` | Backend readiness | 200 ready | 200, `{"application":"AgriPak","status":"ready"}` | Pass | Live HTTP and Newman |
| API-03 | `GET /farms` | Missing bearer | 401 | 401, `{"message":"Unauthorized","statusCode":401}` | Pass | Live HTTP |
| API-04 | `GET /farms` | Synthetic invalid bearer | 401 | 401 with the same error shape | Pass | Live HTTP |
| API-05 | `GET /auth/me` | Authorized profile read | 200 and verified profile | 200 for fixture owner, manager and worker. The edited display name was returned on a later read. | Pass | Isolated authorization fixture |
| API-06 | `PATCH /auth/profile` | Unknown `role` property | 400 | 400 | Pass | Isolated authorization fixture |
| API-07 | `POST /farms/{farmId}/fields` | Worker attempts field creation | 403 | 403 | Pass | Isolated authorization fixture |
| API-08 | `GET /farms/{farmId}/fields` | User has no farm membership | 404 | 404 | Pass | Isolated authorization fixture |
| API-09 | `GET /farms/{farmId}/fields/{fieldId}` | Supervisor requests an unassigned field | 404 | 404. The list returned only the assigned field. | Pass | Isolated authorization fixture |
| API-10 | `GET /auth/me`, `GET /farms` | Verified applicant is pending | Pending status and 403 for farms | Profile returned `status: "pending"`. Farm access returned 403. | Pass | Isolated authorization fixture |
| API-11 | `GET /farms/{farmId}/fields` | Suspended account | 403 until restored | 403 when suspended, 200 after restoration | Pass | Isolated authorization fixture |
| API-12 | `GET /copilot/crop/{farm}/options` | Malformed farm UUID | 400 | 400 | Pass | Isolated Copilot fixture |
| API-13 | `GET /farms/{farmId}` | Read after a disposable farm is deleted | 404 | 404 | Pass | Isolated authorization fixture |
| API-14 | `POST /farms/{farmId}/fields`, `GET/PATCH/DELETE /farms/{farmId}/fields/{fieldId}` | Disposable mapped field lifecycle | 201, 200, 200, 204 | Created with 201, returned the saved boundary on read, updated with 200, deleted with 204. The field list was then empty. | Pass | Isolated authorization fixture |
| API-15 | `POST /team/{id}/decision` | Two concurrent approvals | One 201 and one 409 | 201 and 409 | Pass | Isolated authorization fixture |
| API-16 | `POST /copilot/conversations/{id}/stream` | Successful response using fixture provider | 200 with NDJSON ending in `done` | 200 and terminal `done` | Pass | Isolated Copilot fixture |
| API-17 | `POST /copilot/crop/{farm}/disease` | Oversized multipart file | 413 | 413 | Pass | Isolated Copilot fixture |
| API-18 | `GET /docs`, `GET /docs-json` | Swagger UI and OpenAPI export | 200 for both | 200 for both. OpenAPI 3.0.0 enumerated 86 operations. | Pass | Live HTTP |

## Execution summary

- Node's existing authorization, team-owner, planning, resource and Copilot suites reported **49 passed, zero failed or skipped**. The table identifies representative assertions from that run. The fixtures exercise role changes and CRUD on disposable data.
- Newman executed the collection’s **Public diagnostics** folder against the live API. Both requests and all **four assertions** passed. No protected read, mutation or provider request was executed via Newman. Postman Desktop was not used.
- The collection passed the official Postman Collection v2.1 schema. The environment template passed structural checks for variable names, types, uniqueness and parity with collection defaults. The bearer and fixture base URL are empty, fixture execution is disabled, and documented method/path pairs were checked against live Swagger routes.
- Swagger coverage limitations are described in the [API documentation](API_DOCUMENTATION.md). Authorized reads and negative scope tests were verified with synthetic users, without extracting any live session token.
