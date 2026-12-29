# transactional-email: receipts

Each heading is a rule from `SKILL.md` or a reference, with the case that taught it.

## Apply these mechanics to any provider with an HTTP send API.

- `Undated`: It was learned on a monitoring product that sends alert email (an incident opened, an incident resolved, a test) through Postmark, over its HTTP API with plain `fetch`, from a scheduled sender, named here only by kind.

## The event and its pending message commit together.

- `2026-10-22`, a monitoring product: its incidents table's trigger adds the alert to an outbox. Its writers were the owner of its definer functions and the server's secret key, which could already insert the outbox, so they needed no change and gained no privilege. A restricted writer needs a definer trigger: `references/delivery.md § The outbox`.

## Ask only after the lease has run out.

- `2026-10-22`, a monitoring product's drill against the real API to the discard address: a message first appeared 4 to 10 seconds after acceptance, then answered found and not found by turns for a few seconds more. An earlier version of the drill asked as soon as the message first appeared, got "not found" on the next call, and sent a second copy.

## There is no exactly-once. Name what remains.

- `Undated`: The product's notes identified two possible failures that it had never seen, acceptance beyond the lease or idempotency key's lifetime and a search not settled when asked. Neither is impossible.

## Mail scanners open links.

- `2026-10-22`, a monitoring product: a review found the one-click route acting on a `POST` without RFC 8058's body; it now refuses one.

## One provider server (or account, or project) and token per environment by default.

- `2026-10-24`, a monitoring product gave production its own Postmark server and token at go-live.

## Development provider sends default to the discard address, and production refuses that setting.

- `2026-10-23`, a monitoring product's backlog: nothing refused its redirect in a production build or the production sender's deploy, and its pre-go-live box for it was still unchecked a day later.

## Verify the sender domain in the provider before the first send.

- `2026-10-24`, a monitoring product's infrastructure pass listed its monitoring-only DMARC among the defaults to tighten.
- `2026-12-18`, a live Q&A product's first production send through Postmark, from a `notify.` subdomain. Postmark's DNS page listed DKIM and the return-path only, so no DMARC record was published, and neither `_dmarc` name resolved. Gmail's `Authentication-Results` passed both DKIM signatures and SPF on the return path, with no `dmarc=` clause. Show original's summary still read `DMARC: 'FAIL'`. The product then published `p=none` at the subdomain only, leaving the main domain's own mail untouched.

## Read a real message's source before customers get one.

- `2026-12-18`, the same send: the message carried two `DKIM-Signature` headers. Postmark's own, `d=pm.mtasv.net`, signed from, to, subject, date, the MIME headers, sender, cc and message-id, and no unsubscribe header. The sending subdomain's listed `list-unsubscribe:list-unsubscribe-post` in its `h=`. Gmail's Android app had no Show original; web Gmail has it in the message's ⋮ menu.

## Drill the provider's real API before production, using only discard addresses.

- `2026-10-22`, a monitoring product's drill found the search's flicker this way.

## Run production's own drill before customers rely on it.

- `2026-10-24`, the same product listed "production's alert path never drilled" as a top risk: the first real incident would otherwise be the first test of delivery.

## Where the provider takes an idempotency key, send one.

- `2026-10-25`, read in Resend's docs: an `Idempotency-Key` is kept for 24 hours, and a retry with the same key and body returns the first answer.

## Without idempotency keys, search the provider before sending again.

- `2026-10-25`, read in Postmark's support article: Postmark has no idempotency key.

## A new provider account may be restricted.

- `2026-10-22`, observed: Postmark refused mail to other domains with error 412 until the account was approved.

## if the first ended `failed`, the follow-up never sends

- `2026-10-23`, a monitoring product: a chat opening whose answer was lost was marked failed, and its recovery could then arrive alone; its review accepted that as Low, with skipping as the fix.

## Share a provider server only when its account limit forces an owner-approved exception.

- `2026-12-03`, an e-signature product's owner accepted a shared server to stay within the account's limit. The build replaced a Clerk key-prefix check that blocked live-mail tests on hosted development.
