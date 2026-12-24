# Dellivery NDR rescue pilot

Reason-specific, multilingual NDR chat with TMS write-back, timeline and operations takeover. Built from the supplied client brief, kickoff transcript, sandbox route screenshot and 300 sample conversations.

## Setup

Requires Node.js 20+. Run `npm install`, copy `.env.example` to `.env`, and set `TMS_API_KEY`, a long random `OPS_TOKEN`, and `WEBHOOK_SECRET` if accepting webhooks. Export the variables in your shell or load `.env` with your process manager (Node itself does not load it automatically). Run `npm start` and open `http://localhost:3000`. The operations token is the pilot test login. Customer chat links are `/chat?id=<conversation_id>`; the console shows the link for each shipment.

For a sandbox tenant, call `POST https://d2fx6o52qv8n2b.cloudfront.net/v1/sandbox/tenants` with `{"name":"pilot"}` or use the ops-protected `/api/ops/sandbox-tenant` route. Use the returned key as `TMS_API_KEY`. In the console, choose **Sync open NDRs** to import the paginated feed. Locally, polling is enabled with `POLL_ENABLED=true`; on Vercel, a 15-minute Schedule calls `/api/jobs/tick`. Register a webhook URL such as `https://YOUR-APP.vercel.app/api/webhooks/ndr?token=YOUR_WEBHOOK_SECRET`. The TMS API is limited to 30 requests/minute per key, so full sync may take around two minutes. The Vercel adapter persists the rate budget across function invocations.

## Evaluation hooks

Set `EVAL_ENABLED=true` on the deployment. The routes are exactly:

```text
POST /api/eval/conversations              {"awb":"...","tms_api_key":"..."}
POST /api/eval/conversations/{id}/messages {"text":"..."}
```

The first route fetches the NDR from TMS and returns `{"conversation_id":"...","messages":[{"text":"..."}]}`. The second returns agent replies after the TMS action has finished. TMS write retries reuse the same idempotency key. Keep the flag off for public production traffic because the evaluation route accepts a caller-supplied TMS key.

## Tests and sample evaluation

Run `npm test`. Extract the provided pilot ZIP into `pilot/`, then run `npm run eval`. The eval script replays all 300 examples against a fake TMS and checks write payloads, confirmation, safety replies and no-reply handling. Its mock serviceability check is a substitute for the sandbox pincode service; live serviceability is checked through `GET /v1/pincodes/{pincode}`. Sample data and local state are gitignored. Model cost is ₹0 because no LLM is called. Set `MESSAGE_COST_INR` and `OPS_TAKEOVER_COST_INR` to show an estimated cost per rescued shipment in the console; include infrastructure in those amounts for a finance-grade estimate.

## Feature status

Implemented: M1–M6 pilot flows, pincode validation, Hindi and Tamil script replies, sample evaluation harness, ops filtering/takeover, one reminder and STOP. Human ops replies are visible in the web chat. The voice fallback places one Twilio call after no reply when `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` and a public HTTPS `VOICE_AUDIO_URL` are set. No call is made without all four. The trial only supports verified destination numbers. Actual WhatsApp transport and brand configuration remain out of scope. No refunds, discounts or free delivery are promised.

## Deployment

Deploy to Vercel Hobby with Neon Free Postgres from the Vercel Marketplace. The `vercel.json` file provides the API rewrites and 15-minute schedule. Set `POSTGRES_URL` (or `DATABASE_URL`) from Neon, `OPS_TOKEN`, `TMS_BASE_URL`, `TMS_API_KEY`, `WEBHOOK_SECRET`, `CRON_SECRET`, and `EVAL_ENABLED=true` in Vercel project settings. Vercel's filesystem is read-only, so the app uses Postgres there; locally it uses the JSON file. `/health` is the health check. The schedule requires `CRON_SECRET` and Vercel forwards it as a bearer token. Keep `.env`, local data and the pilot ZIP out of Git. For a production rollout, replace the single JSON state row and global lock with per-shipment tables and a queue.

## AI usage log

AI assistance was used to draft and revise the application, documentation and tests. The customer-facing agent uses deterministic rules; it makes no LLM API calls and sends no customer PII to a model provider. The 300-case harness and unit tests were used to check and revise the implementation.
