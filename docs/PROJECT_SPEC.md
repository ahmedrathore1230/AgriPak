# AgriPak project specification

AgriPak is a precision agriculture and farm operations platform for managing seasonal work and reviewing farm performance across multiple farms.

## Planned features

| Area | Planned capabilities |
| --- | --- |
| Accounts and authorization | Secure Supabase Auth sign-in, server-side JWT verification, role-based access, and farm membership checks. |
| Farms and fields | Manage multiple farms and their fields. View field boundaries and operational information on interactive maps. |
| Crops and seasons | Plan planting and track crop lifecycle milestones across growing seasons. |
| Field schedules | Schedule irrigation, fertilizer, and pesticide work. Track completion against planned dates. |
| Resources | Assign equipment and workforce to farm work. Manage seed and fertilizer stock and inventory movements. |
| Harvest and production | Record and review yields and production by crop, field, and season. |
| Finances | Track financial records and visualize costs, revenue, and trends. |
| Weather | Integrate live weather and notify users about relevant weather conditions. |
| Crop diagnostics | Use a vision-capable external AI API through NestJS to classify symptoms from crop images. |
| Yield estimation | Use an external AI API through NestJS to assist with estimating crop yields using relevant farm data. |
| Dashboards | Provide interactive charts, maps, and operational summaries for desktop, tablet, and mobile. |
| Delivery | Maintain Swagger REST API documentation and add GitHub Actions for CI/CD. |

## Visual and technical direction

Use the AgriPak forest, leaf, lime, cream, and white palette with cinematic agricultural photography, editorial typography, and responsive layouts. Use animated statistics, transitions, parallax, interactive charts, and loading states where they support tasks. Support reduced motion and keyboard input.

Use React, TypeScript, and Vite for the frontend. Use a modular NestJS backend with Supabase PostgreSQL via TypeORM. Environment-driven configuration and server-side access controls apply to integrations. Keep AI provider credentials server-side and use a hosted API for AI features.

## Phase 1 acceptance

The workspace contains both apps, a reproducible package install, local development and build commands, environment examples, and project documentation. The frontend loads on port 5173 and displays the result of a live request to the backend health endpoint on port 3000. The API documents the health contract in Swagger and starts without Supabase or AI credentials.
