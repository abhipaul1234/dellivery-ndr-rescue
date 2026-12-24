# Architecture

```mermaid
flowchart LR
  TMS[TMS NDR webhook + paginated poll] --> API[Node HTTP orchestrator]
  API --> RULES[Multilingual rules + confirmation]
  RULES --> CHAT[Customer web chat]
  RULES --> WRITE[TMS client: 30/min, retry, idempotency]
  WRITE --> TMS
  API --> STORE[Postgres on Vercel or local pilot state]
  STORE --> OPS[Ops console and takeover]
```

`src/tms.js` serializes outbound TMS calls, spaces them by 2.1 seconds, handles 429 with `Retry-After`, retries transient errors, and follows `next_page`. All writes send a deterministic `Idempotency-Key` derived from NDR, AWB, action and payload; a lost response is retried with the same key. `src/service.js` keeps the operation pending until a response succeeds. It records proposed, pending, success and failure events in the shipment timeline.

`src/agent.js` classifies intent and parses slots and addresses without sending PII to an LLM. It uses the customer's script or preferred language to choose replies. Mutations need a second-turn confirmation. Invalid or uncertain details are clarified, and abuse or no reply goes to ops. A single reminder is recorded after 30 minutes, followed by ops handoff after another hour. The browser chat polls for updates.

Locally, the pilot store is a single-process JSON file under `DATA_DIR`. On Vercel, `src/pg-store.js` stores that state in Neon Postgres in a transaction. A database advisory lock serializes requests while they read, act and commit, so two function instances cannot book the same shipment twice. This global lock is simple and safe for a small pilot, but limits throughput; a production system needs per-shipment rows and locks, a queue and a shared secrets manager. Each conversation stores AWB, NDR reason, status, customer messages, pending proposal and timeline. Its TMS key is encrypted with a key derived from `OPS_TOKEN`; the operations API requires the same token. The console masks phone numbers.

The webhook route requires `WEBHOOK_SECRET` as a header or URL query token; the latter allows registration with the sandbox's URL-only webhook endpoint. A Vercel Schedule invokes `/api/jobs/tick` every 15 minutes to run reminders and reconcile polling, authorized with `CRON_SECRET`. The TMS sandbox does not document a webhook signature in the supplied screenshot. The evaluation endpoints are present only with `EVAL_ENABLED=true`.

Trade-offs: deterministic language rules avoid external PII transfer and make writes auditable, but novel phrasing needs ops. The web chat demonstrates the channel without WhatsApp provider approval. A failed write remains visible instead of claiming a shipment was changed. `src/voice.js` can make one outbound call after no chat reply when Twilio credentials and a publicly hosted, pre-recorded Sound reminder are configured. An uncertain call is not retried to avoid calling the customer twice.
