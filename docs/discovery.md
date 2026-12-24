# Dellivery NDR rescue pilot: discovery

## Users and current workflow

The 40-person Gurugram NDR desk calls customers from a spreadsheet after a failed cash-on-delivery attempt. They reach roughly 35%; by then the courier may already have marked the parcel for return. The courier needs a correct next action in the TMS, while the brand needs fewer costly returns. Customers need short messages in English, Hindi, Hinglish or Tamil and a clear way to stop contact. Ritu, the ops head, needs queue visibility, handoff and outcome metrics. Karan owns the flaky, rate-limited TMS.

## Pilot scope

Ingest `ndr.created` webhooks and reconcile by paginated polling. Open a reason-specific chat, collect a confirmed re-attempt slot, full address and landmark, prepaid switch, or return. Validate six-digit pincodes through TMS serviceability. Write the action with a stable idempotency key. Show messages, TMS operations and failures on a per-shipment timeline. Give ops a filtered queue and manual takeover. Send one reminder, then hand no-reply cases to ops. Respect STOP immediately and record the TMS opt-out. The rules engine handles the common phrases represented in the pilot pack and hands ambiguous cases to ops.

Out of scope for this five-day pilot: actual WhatsApp provisioning, payments or collecting card details, promises about refunds or discounts, production identity integration, and automatic action on unconfirmed or ambiguous customer text. The web chat is the channel used here; external message delivery needs channel credentials and consent. An optional outbound voice reminder can be configured for non-replies, but real calls need a provider and verified numbers. A real rollout requires a queue and per-shipment database locks before broad scale.

## Measures and week-one checks

Baseline: 18% of COD first attempts fail; pilot-brand RTO rate is 31%; each RTO costs brands ₹150–₹200. Four-week targets: RTO below 24%, re-attempt success above 70%, median time to resolve below two hours. Measure time from TMS failed-attempt timestamp to first delivered message (target under 30 minutes), contact and reply rates, confirmed rescue actions, TMS write success and duplicate-action count (target zero), re-attempt completion, opt-outs, human takeover, language-level failures and cost per rescued shipment. Report RTO by brand and NDR reason against a comparable holdout, so seasonality does not masquerade as improvement. In week one, audit a sample of address corrections and reschedules with Fatima; review unreachable customers, pincode rejections and write failures daily.

## Risks and controls

Lost TMS write responses may hide a successful reschedule: retry only with the same `Idempotency-Key`, and expose pending errors for ops. Rate limit is 30/minute per key: the client spaces requests and honors `Retry-After`. Webhooks can drop: poll the NDR feed too. Wrong date or Sunday booking: validate in IST before write. Wrong or unserviceable pincode: check before write. False customer intent: require explicit confirmation and hand unclear messages to ops. PII: no external model is called; application logs omit message bodies, local operations data is access-controlled, and the TMS key is encrypted at rest. STOP suppresses local outgoing messages immediately, even if the TMS is temporarily down.
