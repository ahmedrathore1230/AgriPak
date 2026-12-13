# AgriPak CI and delivery preparation

[AgriPak CI](https://github.com/ahmedrathore1230/AgriPak/actions/workflows/ci.yml) checks changes to the npm workspace and packages the compiled output. It runs on pushes to `main`, pull requests targeting `main`, and manual dispatches. Builds stay in the private repository as GitHub Actions artifacts for seven days. Production deployment and GitHub Pages are deferred.

## Installation and checks

The workflow uses a GitHub-hosted Ubuntu runner with Node.js 24.12.0. It runs `npm ci` at the repository root and caches npm downloads by the root lockfile. It builds the NestJS backend first because the test files import from `backend/dist`, runs the isolated tests, then builds the Vite frontend. A failed step fails the job. The run summary records build, test and artifact outcomes.

The test selection covers authorization, owner privacy, registration and mail routing, planning, resources, weather, Copilot, grounding, business scenarios, crop intelligence and the offline AI evaluation matrix. PGlite supplies disposable databases. The fixtures use synthetic authentication and mock external services. The standalone live Gemini suite and the PostGIS occupancy test are kept outside this job. The latter expects a configured PostGIS connection. Browser fixtures currently target an installed Microsoft Edge and remain local checks for this phase.

## Artifacts and secrets

`agripak-frontend` contains the Vite entry point and compiled assets. `agripak-backend` contains compiled JavaScript and migration SQL. The workflow uploads only those paths after successful checks. It scans build directories for private file types and credential signatures and excludes backend source maps from the archive.

The workflow uses GitHub's built-in read-only repository token for checkout and ordinary Actions artifact access. It uses no custom Actions secrets or live application environment. The frontend build is an unconfigured CI artifact. A future deployment needs a build with the intended public frontend settings and a backend supplied with private runtime configuration. Provision deployment credentials in a protected environment, add an explicit approval step and decide separately how migrations will be reviewed and run.

## Verified results

The clean local checkout passed `npm ci`, both production builds, all 201 selected tests and the artifact check. `actionlint` validated the workflow. GitHub independently confirmed a successful first push run on commit `de6ea82`. The hosted backend build, isolated tests, frontend build and artifact scan passed, and GitHub listed both artifacts. [First successful AgriPak CI run](https://github.com/ahmedrathore1230/AgriPak/actions/runs/49137732343)

## Rerunning

Open **Actions → AgriPak CI** in the private repository. Select an existing run and use **Re-run all jobs** or **Re-run failed jobs**. To run the workflow against a branch manually, use **Run workflow** and select the branch. GitHub requires appropriate repository and Actions access to rerun or dispatch jobs. [GitHub Actions reruns](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs)
