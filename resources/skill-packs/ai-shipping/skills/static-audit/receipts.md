# static-audit: receipts

## A product's first release runs all three audits on the whole repository.

- `2026-12-07`, an e-signature product's first release: whole-repository audits found issues a 30-round review series had missed. The owner required security, performance and legal audits alongside review at go-live.

## Check the owner's facts record for every provider the code reaches.

- `2026-12-07`, an e-signature product's policy claimed its host's agreement before the owner signed it. The agreement bound only once signed.

## Verify a usable MX record and delivery for every published mailbox.

- `2026-12-07`, an e-signature product published `contact@` and `abuse@` on every legal page and email footer at go-live, with no MX record for its domain.

## Name and verify the provider plan behind each plan-dependent claim.

- `2026-12-07`, an e-signature product's seven-day backup claim held only on the database provider's paid plan.

## Verify every residency claim against the full provider inventory.

- `2026-12-03`, an e-signature product promised EU hosting while its proposed production database was in the US, until corrected.

## Keep promotion out of messages to people who are not customers.

- `2026-12-07`, an e-signature product dropped a promotional line from the completion email to its signers.

## Check each legal page for the content its kind requires.

- `2026-12-08`, an e-signature product's accurate policy lacked a legal basis per purpose and transfer safeguards, and Google's branding review rejected it.

## The owner may accept a finding as a dated risk; the audit still reports it.

- `2026-12-07`, an e-signature product's owner accepted a missing MX record until the mailboxes were created, before the product was promoted.

## Run every subagent on the strongest model available

- `2026-12-29`, the author chose GPT-6.3 Astra at `xhigh` for the performance and legal audits, through the `delegation` skill.

## Fix confirmed performance issues now when the fix takes minutes and preserves behavior.

- `2026-12-03`, three partial indexes for an e-signature product took minutes to add and all 69 integration tests passed.

## Run the security audit as two passes on two model families.

- `2026-12-12`, the default pair for the security audit was the newest Claude Opus and Gemini 4 Neon, both at `xhigh`.
- `2026-12-13`, the author runs Gemini 4 Neon alone.
- `2026-12-07`, two passes on an e-signature product's whole repository at one commit found 8 and 13 issues, with 3 in common. One alone found the only High. The other alone found two integrity bugs in code a 30-round review series had cleared.

## A pass that refused, read no file or was stopped by the platform did not run.

- `2026-12-12`, on a developer tool's audit, GPT-6.3 Astra refused all five clusters within a minute without reading a file, and `codex.py` exited 0 each time. OpenAI's platform then ended three GPT-6.2 Sol clusters as a possible cybersecurity risk, while Gemini 4 Neon ran all five.

## Trace client IPs used for audit, evidence and limits to a trusted source.

- `2026-12-03`, a static audit after independent review rounds found that an e-signature product recorded the caller-controlled leftmost `X-Forwarded-For` value in its signing evidence.
