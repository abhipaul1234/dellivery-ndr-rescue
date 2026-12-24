# Dellivery NDR rescue pilot

Reason-specific, multilingual NDR chat with TMS write-back, timeline and operations takeover. Built from the supplied client brief, kickoff transcript, sandbox route screenshot and 300 sample conversations.

## Setup

Requires Node.js 20+; there are no package dependencies. Copy `.env.example` to `.env` and set `TMS_API_KEY`, a long random `OPS_TOKEN`, and `WEBHOOK_SECRET` if accepting webhooks. Export the variables in your shell or load `.env` with your process manager (Node itself does not load it automatically). Run `npm start` and open `http://localhost:3000`. The operations token is the pilot test login. Customer chat links are `/chat?id=<conversation_id>`; the console shows the link for each shipment.

For a sandbox tenant, call `POST https://d2fx6o52qv8n2b.cloudfront.net/v1/sandbox/tenants` with `{"name":"pilot"}` and use the returned key as `TMS_API_KEY`. In the console, choose **Sync open NDRs** to import the paginated feed. If polling is enabled, the app reconciles the feed every `POLL_INTERVAL_MS`; a webhook can call `POST /api/webhooks/ndr` with `X-Webhook-Secret` and the NDR JSON body. The TMS API is limited to 30 requests/minute per key, so full sync may take around two minutes. Do not run multiple instances against the same key with this local limiter.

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

Implemented: M1–M6 pilot flows, pincode validation, Hindi and Tamil script replies, sample evaluation harness, ops filtering/takeover, one reminder and STOP. Human ops replies are visible in the web chat. Actual WhatsApp or outbound voice transport, brand configuration, and a public deployment require service accounts/credentials. The single-process JSON store is a pilot constraint. No refunds, discounts or free delivery are promised.

## Deployment

Deploy this Node app as one persistent instance with a writable `DATA_DIR`, `PORT`, `TMS_BASE_URL`, `TMS_API_KEY`, `OPS_TOKEN`, `WEBHOOK_SECRET`, `EVAL_ENABLED=true`, and `PUBLIC_BASE_URL`. Use HTTPS and restrict console access. Run `npm start`; `/health` is the health check. For Render/Railway/Fly, attach persistent storage before accepting customers. The public GitHub repository and live URL must be created in an account with authenticated publishing access. Do not commit `.env`, local data or the pilot ZIP. A single instance is required until the store and rate limiter move to shared infrastructure.

## AI usage log

AI assistance was used to draft and revise the application, documentation and tests. The customer-facing agent uses deterministic rules; it makes no LLM API calls and sends no customer PII to a model provider. The 300-case harness and unit tests were used to check and revise the implementation.
