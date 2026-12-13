# AgriPak Postman guide

1. In Postman, select **Import** and add `AgriPak.postman_collection.json` and `AgriPak-Local.postman_environment.json`.
2. Select **AgriPak Local** in the environment selector. Its base URL is `http://localhost:3000/api`.
3. If the application is stopped, run `npm run dev` from the AgriPak repository root. Send **Health** and **Readiness** individually from **Public diagnostics**. Both should return HTTP 200 on a ready local instance.
4. For a protected read, sign into the local application with an approved account. In that browser’s Developer Tools, open **Network**, select an existing request to the AgriPak API such as `/api/farms`, and locate its `Authorization` request header. Copy only the short-lived access token from your own session into the **local value** of `access_token` in Postman. Leave the shared or exported value empty. The collection adds the Bearer prefix. Use a local or personal workspace and keep the value out of screenshots, examples, command history and repositories. Clear it after testing. [Postman local and shared variable values](https://learning.postman.com/docs/use/send-requests/variables/variables/)
5. Send **Current profile** and **List my farms**. For a field read, copy an ID from a farm you can access into the local `farm_id` value, then send **List fields**. Add other scoped identifiers locally only as needed.
6. To demonstrate authorization failure, send **Missing bearer** or **Invalid bearer**. These requests explicitly override inherited authentication and expect 401. A verified account blocked by approval or role policies can receive 403. A farm or field outside the authorized scope can receive 404.

## Disposable requests

The **Disposable environment only** folder includes all writes, the Copilot provider calls, and weather requests with provider or cache side effects. Its requests use a separate, empty `fixture_base_url`. A prerequest script also gates these requests and the template sets `allow_fixture_mutations` to `false`. Use a current Postman runtime with `pm.execution.skipRequest()`. Set `fixture_base_url` to a disposable backend with mocked providers, use that environment’s token and IDs, and enable the flag locally only for that exercise. Leave the fixture URL empty and the flag off for any real backend. Use fresh operation identifiers for new stock movements and payment-style idempotent operations. Existing isolated Node test fixtures are the documented method for exercising writes and role changes. They do not publish a persistent Postman fixture server.

Run the public folder alone in Collection Runner or Newman. Use **Send** for individual authorized reads. Success is normally 200 for a read or update, 201 for many POST actions, and 204 for empty responses. A bad request is 400, a conflict is 409, and a usage limit can return 429. A streamed response can be HTTP 200 and still end in an NDJSON error event.

## Safe viva sequence

1. Show the private collection environment with its token field hidden. Run Health and Readiness.
2. Run **Missing bearer** and show HTTP 401.
3. In a preconfigured local session, show a sanitized **Current profile** or **List my farms** response. Run **List fields** for a permitted farm only if the displayed records may be shared.
4. Open the saved fixture examples for writes, multipart upload and Copilot streaming. Use the isolated results for the CRUD and access-denial demonstration. [API test evidence](../API_TEST_RESULTS.md)
