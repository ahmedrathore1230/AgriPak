# AgriPak development status

## Phase 1 · Foundation complete

- Implemented the root Git repository and npm workspaces, React and NestJS scaffolds, Tailwind and Vite configuration, environment examples, development CORS, and root commands.
- Implemented the health endpoint, Swagger contract, and responsive starter page with a live request and retry.
- Installed dependencies and verified both production builds on Windows with Node.js 24.12.0 and npm 11.6.2. The final install audit reported zero known vulnerabilities.
- Verified that `npm run dev` started both apps, `GET /api/health` returned HTTP 200 with the expected payload, the CORS allowlist worked, and Swagger included the endpoint.
- Verified in Edge at a 390px viewport that the starter page connected to the live API, reported a simulated request failure, and recovered after retrying.

## Phase 2 · Database foundation implemented and verified

- Applied `AgriPakFoundation1796900000000` and `OptionalFieldBoundary1796900000001` to Supabase through the Session Pooler. Verified 20 application tables plus private migration history, 27 foreign keys, 36 check constraints, RLS on all application tables, and denied access for Supabase API roles.
- Verified client-to-pooler TLS 1.3 with certificate and hostname validation using the Windows trust store. PostgreSQL reported that the pooler-to-database session did not use TLS. The Supabase SSL Enforcement setting was left unchanged.
- Both production builds passed. After restarting the development servers, the frontend, `GET /api/health`, and `GET /api/ready` all returned HTTP 200. Swagger includes readiness, and Git ignores `backend/.env`.
- On disposable PostgreSQL, tested migration retry, untrusted certificate rejection, readiness before and after migration, denied anonymous access, and rejection of cross-farm and invalid quantity writes. The Pakistani demo seed was tested with fixture Auth users, including repeat runs and rejection of unknown users. Supabase demo seeding is deferred to Phase 3.
- See the [database design, ERD, SQL reference and verification steps](DATABASE_DESIGN.md).

## Phase 3 · Authentication and farm authorization

- Implemented Supabase email signup, confirmation, password sign-in and recovery, SDK session restoration and refresh, protected dashboard, and profile editing.
- Implemented verified bearer access, idempotent profiles, transactional farm creation, membership management, and worker-specific assignment access. Both production builds and the isolated NestJS/PostgreSQL and Edge browser suites passed.
- Read-only live verification confirmed email signups are enabled, email confirmation is required, and both Session Pooler connection legs use TLS 1.3. Production account and mailbox flows were tested only with isolated provider responses. The live project received no demo users or agricultural seed records in this phase.
- [Authentication setup, test coverage and demo instructions](AUTHENTICATION_SECURITY.md)

## Phase 4 · Public site and application workspace

- Built the public homepage with a cinematic hero, responsive navigation, editorial farm management sections, and clearly labeled Farm Vision and AI previews. All six photographs and the original video come from the supplied local assets. Desktop playback includes a pause control. Mobile, reduced-motion, data-saving, and playback-error states use the static field image.
- Redesigned the account flows with split-screen photography and added a protected workspace with live profile and farm membership data, a farm selector, responsive sidebar, profile menu, logout, and a notification preview. Upcoming module routes use shared layouts and empty states.
- Added GSAP scroll reveals, image masks and parallax, plus Motion transitions. Both production builds passed. Edge checks at 1440px and 390px verified all seven assets, responsive layout, video fallback, and the account and protected workspace flows with isolated Auth responses. The checked pages had no unexpected console errors or external decorative asset requests. Live health and readiness returned HTTP 200.
- Live registration, confirmation and manual login were verified by the user. Operational module records, notifications, real mapping, live weather, and AI analysis are pending.

### Phase 4 quality assurance · 11 December 2026

- Tested the live homepage and signed-out account pages in Edge at 320×568, 390×844, 430×932, 768×1024, 1024×768, 1366×768, 1920×1080 and 2560×1440. The fixture-authenticated workspace passed layout checks at the same sizes. Visual review caught the secondary hero action below the fold at 320×568 and a tight farm selector on the smallest workspace layout. Adjusted spacing and preserved keyboard focus when closing the mobile navigation.
- The browser suites exercised video playback, the static fallback, local asset decoding, GSAP scrolling and parallax, reduced motion, account flows, navigation and logout. The isolated account suite also covered resend limits, recipient restrictions, and stale callback errors. The backend PostgreSQL fixture confirmed profile provisioning and farm authorization. Production builds passed and live health and readiness returned HTTP 200.
- Supabase's live dashboard displayed a Site URL on port 3000, no allowed redirects, and the built-in email service capped at two messages per hour. Historical signup and resend returned HTTP 200. Delivery of the reported message is unverified. Dashboard configuration steps are in the [authentication guide](AUTHENTICATION_SECURITY.md#findings-from-the-local-qa-pass).

## Phase 5 · Farms, fields and Farm Vision

- Shipped dedicated farm and field management pages, contextual farm selection, and real dashboard counts. Owners can delete farms without linked records. Owners and managers can edit farm and field records. Workers can view records for their farms.
- Shipped the interactive MapLibre workspace with Terra Draw editing, Turf acreage calculation, saved GeoJSON, field details and a basemap failure state. Applied the additive soil-notes migration in Supabase. The editor saves one closed exterior ring per field and displays legacy multipart boundaries. [OpenStreetMap tile usage policy](https://operations.osmfoundation.org/policies/tiles/)
- Both production builds passed. Isolated NestJS/PostgreSQL and Edge tests verified farm and field persistence, cross-farm access denial, desktop and mobile map interactions, and the failed-tile state. The homepage and account regression suites passed. The live OpenStreetMap tile probe returned HTTP 200.

### Phase 5.1 · Global field occupancy

- Farm Vision shows nearby registered claims and farm display names, with a separate style for the selected farm and a read-only view for other claims. Draft intersections appear in red and block saving.
- Applied a PostGIS spatial index and a transaction-locked boundary guard. New boundaries can share edges and corners. Positive-area intersections, including duplicates and containment, are rejected across farms and users. The GeoJSON storage and acreage calculations remain in use. [PostGIS spatial relationships](https://postgis.net/docs/using_postgis_query.html)
- The read-only audit found six overlapping pairs across four mapped fields and zero invalid mapped geometries. Existing claims remain intact and are flagged for manual review. [Field occupancy audit](FIELD_OCCUPANCY_AUDIT.md)
- Both builds passed. Isolated PostgreSQL tests verified overlap cases, edge adjacency, unauthorized edits, concurrency and legacy data preservation. Edge verified farm labels, red draft feedback, blocked saving and retained map position when switching farms. The Phase 5 desktop and mobile map regression also passed.

## Phase 6 · Crops, seasons and activity scheduling

- Added farm crop types, Rabi and Kharif seasons, field assignments, planting and expected-harvest dates, and crop lifecycle stages. PostgreSQL rejects overlapping non-cancelled cycles on the same field and dates outside the selected season.
- Added calendar and list views for irrigation, fertilizer and pesticide activities with quantities, units, notes, completion status and upcoming or overdue filters. Owners and managers can manage records. Workers see activities assigned to them.
- The dashboard shows active crop counts and upcoming work for the selected farm. Farm Vision shows active crops, crop-specific boundary colours and upcoming field activities.
- Both production builds and the targeted PostgreSQL API and 390px Edge smoke tests passed. Applied and verified the Phase 6 migration on Supabase. Test records were confined to the disposable database.

## Phase 7 · Equipment, workforce and inventory

- Added farm-scoped catalogs with database-generated resource codes, equipment maintenance, workforce records, and field or activity assignments. Active bookings reject overlapping windows and unavailable resources. Linked workforce accounts stay under farm membership management.
- Added inventory thresholds, low-stock indicators, and a stock ledger with quantities, units and optional unit costs. PostgreSQL protects stock balances and rejects repeat deductions for the same completed activity and item. The scheduler links to each activity’s resources, and the dashboard shows selected-farm counts.
- Both production builds passed. Isolated NestJS and PostgreSQL tests covered allocation conflicts and adjacency, farm permissions, persistence, stock deductions and request retries. Edge checks passed at 1366 × 768 and 390 × 844. The additive migration was applied and verified on Supabase.

### Phase 7.1 · Advanced resource management

- Added sectioned equipment and workforce registration and details. Farm owners can access full worker registration and payroll estimates. Ordinary workforce views show masked CNICs.
- Added consumables, equipment assets and stock history tabs, weighted-average costing and charts based on saved records. Historical stock uses an opening average from priced receipts. Recorded rental costs without a date appear in totals only.
- Applied and verified the Supabase migration. Seeded Rathore Farm, Hamza Farms, Bilal Farm and Ali's Farm with 10 fictional workers, 14 equipment assets, 16 consumable items and 18 stock movements each. Added one equipment allocation and one worker assignment to each of the first three farms, and two of each to Ali's Farm. A second run verified the same counts without inserting duplicates.
- Both production builds passed. Targeted isolated tests verified persistence, sensitive-data permissions, costing and equipment synchronization. Edge smoke tests passed at 1366 × 768 and 390 × 844.

### Phase 7.2 · Resource cleanup and demo data integrity

- Removed charts and aggregate financial summaries from the Equipment, Workforce and Inventory pages. Individual costs, salaries, allocations and histories remain available. Analytics services and chart components remain available for Phase 8.
- Corrected 40 tracked demo worker identities and 56 equipment serials across four farms without changing resource IDs, bookings or stock history. Each farm retains 10 workers, 14 equipment records, 16 consumables and 18 transactions. The four farms retain five equipment allocations and five worker assignments in total.
- The Supabase audit found no duplicate demo names, normalized CNICs, generated codes or serials and no invalid booking links. A seed rerun made zero corrections. Farm-scoped database indexes enforce normalized CNIC and manufacturer/serial uniqueness.
- Both production builds passed. Targeted API tests verified duplicate protections and allowed distinct machines of the same model. Edge verified farm switching across all three resource pages at desktop and mobile widths using isolated records.

### Phase 7.3 · Transportation and resource requests

- Transportation equipment now has conditional vehicle identification, owner, fuel and capacity fields. Existing purchase, rental, condition and maintenance fields still apply.
- Added Request Form for farm equipment and supplies, with sequential IDs, itemized estimates, owner-only approval and request history. Approval leaves equipment and stock untouched. Fulfillment uses existing allocation and stock checks and records partial or full fulfillment with actual costs.
- Applied and verified the additive Supabase migration. Both production builds passed. Isolated tests covered persistence, pricing, approval permissions, duplicate fulfillment, equipment conflicts and insufficient stock. Desktop and mobile Edge smoke tests verified the request form and dependent item controls.

## Phase 8 · Harvest, production and finances

- Added harvest records with unit conversion, acreage-based yield, and produce sales. Sale creation locks harvested stock and posts revenue once per sale. Owners can settle unpaid sales in Transactions & Reports.
- Added six finance views for owners, including selected-farm and consolidated reports, a read-only field map, budgets and request costs, loan schedules, analytics and CSV exports. Operating reports separate inventory purchases, financing and current asset values. Payroll is estimated from compensation records.
- Applied and verified the additive Supabase migration. Each of the four demo farms has one tracked harvest, two sales, two budgets, one resource request, three financial transactions, one loan and two repayments. Historical demo prerequisites were created where needed, without adding geographic claims. A seed rerun verified the same counts.
- Both production builds passed. Isolated tests covered harvest conversion, sales limits and idempotency, budget permissions and disbursements, loan balances and farm isolation. Desktop and mobile Edge smoke tests verified harvest details, field selection, chart loading and loan repayment history.

## Phase 9 · Live weather intelligence

- Added farm and field weather for saved boundaries. The farm overview uses its largest valid mapped field. Open-Meteo supplies model weather, hourly and seven-day forecasts, and agricultural variables. Geoapify resolves approximate coordinates server-side and caches locality labels. [Open-Meteo Forecast API](https://open-meteo.com/en/docs) · [Geoapify reverse geocoding](https://www.geoapify.com/reverse-geocoding-api/)
- The additive Supabase migration adds bounded latest-location snapshots and notification deduplication to existing tables. Current weather refreshes after 30 minutes and the full forecast after 60 minutes. Manual refresh is limited to once every five minutes per location. A failed provider request can return the last successful snapshot with a stale label.
- The scheduler checks eligible activities over the next 72 hours every 30 minutes while the backend runs. Set `WEATHER_BACKGROUND=false` to disable background checks. Threshold overrides use `WEATHER_<NAME>_THRESHOLD`. Defaults are `RAIN=60` percent probability, `WIND=25` km/h sustained or gust speed, `FROST=2` °C, `HEAT=38` °C and `DRY=0.15` m³/m³ modelled moisture at 3–9 cm.
- Live verification returned 168 hourly and seven daily periods in Asia/Karachi for Rathore Farm and Hamza Farms. The two tested field points are 971 m apart. Geoapify resolved Dhoke Munnawar and Rohtas in Jhelum District, Punjab, Pakistan.
- Both production builds passed. Isolated tests covered parsing, cache sharing, stale fallback, refresh limits, farm authorization and notification deduplication. Desktop and mobile Edge smoke tests verified farm and field switching, forecast controls, overlay toggling and notification links. Overlay texture updates are capped at about 12 frames per second and stop under reduced motion.

## Phase 10.1 · AgriPak Copilot foundation

- Added the AI Crop Intelligence workspace and a shared floating assistant. The workspace has independent conversation history, a mobile drawer, Markdown rendering and a separate light/dark theme. The existing AgriPak sidebar is unchanged.
- The official Google Gen AI SDK uses `gemini-3.5-flash-lite` by default. Configure the model with `GEMINI_MODEL` and keep `GEMINI_API_KEY` server-side. The database migration adds private conversations and messages with per-user ownership and farm-membership checks. Copilot sends conversation text and generic page context, with no farm records or database tools.
- Live synthetic prompts produced streamed English, Urdu and Roman Urdu answers. The contextual Urdu follow-up was accepted. The classifier declined the unrelated example and flagged the override example. This was a small evaluation set. [Gemini API models](https://ai.google.dev/gemini-api/docs/models)
- Both production builds passed, and the Supabase migration and schema checks passed. The existing Git branch has no commits and the working tree contains untracked project files, so no checkpoint was created.
- Isolated tests passed for ownership, persistence, streamed replies, cancellation, redaction, rate and quota handling, and domain checks. Desktop and mobile Edge checks verified floating-to-full chat continuity, independent sidebar collapse, and the mobile history drawer. Dashboard, Weather and Finances smoke checks passed.

## Phase 10.2 · Authorized Copilot reports

- Connected the existing Copilot to a validated read-only registry covering farms, acreage, crops, schedules, requests, equipment, workforce summaries, stock, production, sales, finances, budgets, loans and weather. Financial metrics reuse the existing Finances service. Explicit farm names take precedence over the selected farm after membership and role checks. Date and chart follow-ups retain the previous report scope.
- Gemini structured output extracts reporting intent and entities. Function calling selects one bounded registry tool. The server formats retrieved figures and chart points directly. Private financial results and employee details are kept out of provider prompts. Farm names are replaced with aliases in classification context. Workforce outputs contain aggregate counts only. Google's unpaid-service terms prohibit submitting confidential data. [Gemini data-use terms](https://aistudio.google.com/docs/terms)
- Applied the additive report-metadata migration. Historical reports are reauthorized on read and before new generation. Added Enter-to-send with composition handling, compact message bubbles, icon actions and theme-matching scrollbars.
- Both production builds and targeted API and entity tests passed. Desktop/mobile Edge checks passed for keyboard behavior and shared floating/full conversation state. Limited live Gemini calls and nine read-only demo-database report checks passed, including Bilal revenue, Rathore sales, profitability comparison, loan balances, availability, stock shortages and weather. Revenue matched the existing financial service values.
- Current limits include one reporting tool per reply, up to 12 farms, and 18 displayed result rows. Operational report headings use English with multilingual routing and localized source labels. Crop-specific finance questions request field clarification. General guidance continues to stream from Gemini, while numerical reports use deterministic server formatting.

## Phase 10.3 · Business intelligence and financial scenarios

- Added owner-authorized business reports for sales and cost opportunities, historical crop margins, land and harvest utilization, stock thresholds, budgets and loan obligations. Reports reuse the Finances operating ledger and label demonstration data when present. The six-month plan prioritizes baseline verification, a pilot and measured follow-through.
- Added deterministic pricing, production, cost, acreage, loss-recovery, growth-target, equipment and break-even calculations. Responses label assumptions and show historical and projected figures, changes and chart values. Equipment payback uses cash assumptions and excludes financing, resale, taxes and discounting. Recorded figures and calculations stay server-side. [Break-even method](https://www.extension.colostate.edu/docs/pubs/farmmgt/03759.pdf)
- The Copilot registry uses the existing conversation history and chart renderer. Scenario inputs must come from the user or prior confirmed assumptions. Historical crop margins include attributed ledger entries. Growth potential requires market and capacity evidence beyond the historical farm comparison.
- Both production builds passed. Targeted tests passed for scenario arithmetic, missing inputs, follow-up routing, authorized chart persistence and desktop/mobile chat scrolling. Seven prompts ran against existing demo records with two live Gemini routing and function calls. Rathore revenue and Bilal profit chart values matched the Finances baselines and requested projections.

## Phase 10.4 · Crop photo analysis and yield prediction

- Added Disease Analysis and Yield Prediction to the existing Copilot workspace. Full and floating chat share validated photo attachments and conversation context. Gemini returns structured observations, possible conditions and inspection guidance. Images are metadata-stripped and discarded after analysis. The applied `0015` migration adds structured analysis results and makes the photo key optional. Predictions use the existing history table.
- Yield estimates use median net harvest per acre from comparable completed cycles. Fewer than two comparable cycles require a user baseline. Observed bounds require at least three cycles. Calculations support kilograms, tonnes and Pakistani maunds. Projected sales revenue uses a recorded weighted price or a user price and is labeled as gross revenue. Weather and farm records provide risk context.
- Both production builds and five targeted tests passed, including isolated authorization and persistence checks and desktop/mobile browser checks for attachments, histories, charts and chat scrolling. One live Gemini request returned a structured healthy wheat assessment. A single sample cannot establish diagnostic accuracy. [CC0 wheat photo](https://commons.wikimedia.org/wiki/File:Wheat_on_filed.jpeg)

## Phase 10.5 · AI evaluation, security and reliability

- Added a repeatable evaluation suite and published the [AI evaluation report](AI_EVALUATION_REPORT.md). Both production builds passed. The final local run passed 195 tests, including desktop/mobile Edge checks, with 14 additional live Gemini cases and nine read-only Supabase demo checks passing.
- Fixed domain decisions bypassed by report routing, disclosure of saved inventory valuations after a role downgrade, grounded replies emitted before reauthorization, operating scenario baseline filtering, and missing loan installment histories. No new migration or dependency was needed.
- Live vision checks verified response format and crop evidence handling. Independent disease accuracy, a live adversarial image corpus and load testing remain unmeasured.

## Phase 11 · Registration and team access

- Bound the existing permanent owner after verifying ownership of all five farms. Applied and verified migration 0016. Confirmed registration now queues for approval, with scoped roles, administrative history, suspension and restoration in Team Management.
- Both production builds and 48 targeted tests passed, including desktop and mobile Edge checks. Verified Team Management in the active live browser session. Backend health and database readiness passed.
- The notification outbox is implemented. Live application email needs a verified sender and provider credentials. See [registration and role security](ROLE_MANAGEMENT_SECURITY.md).

## Phase 11.1 · Read-only UI/UX audit

- Audited public routes at five widths and ran isolated browser checks for Team Management, Copilot, planning, weather and resources. Recorded two minor Team Management findings and one moderate Resource Management verification gap. No critical issues surfaced in the exercised paths.
- Audit scope, findings and proposed fixes are in [UI/UX final review](UI_UX_FINAL_REVIEW.md).

## Phase 11.2.1 · Local checkpoint and final security review

- Reviewed secrets before staging, verified builds and 48 isolated tests, and checked live readiness and database protections. The dependency audit returned zero advisories. See [final security audit](FINAL_SECURITY_AUDIT.md) for the checkpoint, findings and public deployment prerequisites.
- Resource fixture corrections and manager/supervisor browser coverage remain separate follow-up work. Credential rotation is deferred for the prototype and required before public deployment.

## Phase 11.2.2 · Private GitHub repository setup

- GitHub verified [ahmedrathore1230/AgriPak](https://github.com/ahmedrathore1230/AgriPak) as a private repository with Pages disabled. The upload scope is the sanitized `main` branch.
- Moved the owner email to private backend configuration and replaced the single unpublished checkpoint. The recovery bundle is stored outside the repository. The final scan checks all reachable objects, with the seven unchanged agricultural media files covered by the preceding visual and metadata review.
- Both production builds and all four targeted tests passed. The existing browser session loaded Team Management and showed access to all five farms. The owner UUID, memberships and applied migration were verified by read-only checks. Registration approval and mail routing passed in isolated fixtures. Frontend, API health and database readiness returned HTTP 200.

## Phase 11.2.3 · GitHub Actions CI and delivery preparation

- Added AgriPak CI for pushes and pull requests on `main` and manual runs. The clean local install, both production builds, 201 isolated tests and artifact check passed.
- GitHub confirmed the first hosted run passed and produced both production artifacts. The repository remains private, GitHub Pages stays disabled, and deployment is deferred. [GitHub Actions run](https://github.com/ahmedrathore1230/AgriPak/actions/runs/49137732343) [CI and delivery guide](CI_CD_GUIDE.md)

## Phase 11.2.4 · REST API documentation and Postman

- Documented 86 NestJS API operations and exported a 51-request Postman collection with a local environment template. Added safeguards for disposable-only mutation and provider requests. [API documentation](API_DOCUMENTATION.md) [Postman guide](postman/README.md)
- Swagger UI and the OpenAPI export returned HTTP 200. The Postman schema and environment validation passed. Newman passed both public requests, and all 49 targeted isolated tests passed. [API test evidence](API_TEST_RESULTS.md)

## Pending phases

- Analytics and production deployment.

Further phases require explicit direction.
