# Architecture

```mermaid
flowchart LR
  TMS[TMS NDR webhook + paginated poll] --> API[Node HTTP orchestrator]
  API --> RULES[Multilingual rules + confirmation]
  RULES --> CHAT[Customer web chat]
  RULES --> WRITE[TMS client: 30/min, retry, idempotency]
  WRITE --> TMS
  API --> STORE[Local pilot state + timeline]
  STORE --> OPS[Ops console and takeover]
```

`src/tms.js` serializes outbound TMS calls, spaces them by 2.1 seconds, handles 429 with `Retry-After`, retries transient errors, and follows `next_page`. All writes send a deterministic `Idempotency-Key` derived from NDR, AWB, action and payload; a lost response is retried with the same key. `src/service.js` keeps the operation pending until a response succeeds. It records proposed, pending, success and failure events in the shipment timeline.

`src/agent.js` classifies intent and parses slots and addresses without sending PII to an LLM. It uses the customer's script or preferred language to choose replies. Mutations need a second-turn confirmation. Invalid or uncertain details are clarified, and abuse or no reply goes to ops. A single reminder is recorded after 30 minutes, followed by ops handoff after another hour. The browser chat polls for updates.

The pilot store is a single-process JSON file under `DATA_DIR`. Each conversation stores AWB, NDR reason, status, customer messages, pending proposal and timeline. The key used for that conversation is encrypted with a key derived from `OPS_TOKEN`; the operations API requires the same token. The console masks phone numbers. Local state is written atomically. It is suitable for a one-instance pilot, not horizontal scaling. For production, migrate to Postgres transactions, a queue for polling/reminders/writes, a secret manager and authenticated customer-channel delivery.

The webhook route requires `WEBHOOK_SECRET`; polling is the reconciliation path. The TMS sandbox does not document a webhook signature in the supplied screenshot, so the shared-secret header is an application-side gate. The evaluation endpoints are present only with `EVAL_ENABLED=true`.

Trade-offs: deterministic language rules avoid external PII transfer and make writes auditable, but novel phrasing needs ops. The web chat demonstrates the channel without WhatsApp provider approval. A failed write remains visible instead of claiming a shipment was changed.
