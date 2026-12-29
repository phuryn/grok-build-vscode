# saas-authorization: receipts

Each heading is a rule from `SKILL.md` or a reference, with the case that taught it.

## Decide who may act on what across every tenant boundary.

- `Undated`: The rules were learned building several products with coding agents on Next.js (App Router) + Supabase Postgres + Clerk + Netlify. Among them were a live Q&A product with an anonymous audience and a monitoring product with API tokens and background workers. They appear here only as examples, named by kind.

## Everything belongs to a workspace, and the product keys on its own row.

- `2026-10-31`, an evals product left authorship out of its first version because this rule gave it no recipe.

## Check permissions, not roles.

- `2026-09-16`, a control was shown under one permission while its action checked another.

## What a screen *says* is gated too.

- `2026-09-17`, two lifecycle states promised the second role actions reserved for the first.

## Invariants are database constraints, not application code.

- `2026-09-16`, a missing quota is an error, never an entitlement. A defaulted quota parameter hid every caller that forgot to pass it.

- `2026-09-03`, building plan limits for a live Q&A product. A limit of N is a lock and a count, and then every write must go through the function.

## A same-origin check must survive the headers a real browser sends, not a clean `Origin`.

- `2026-10-03`, every real sign-in through an embedded panel was refused on production, and the unit test's clean `Origin` is why it passed.

## A refusal through an RPC is asserted by HTTP status, error code and message together.

- `2026-09-16`, written into a product's deny-all proof so a missing function could not pass for an ownership check that worked.

## A gateway rejection is not proof of database denial.

- `2026-09-16`, a stale key let the RLS suite pass without reaching Postgres.

## The individual shape on this stack.

- `2026-10-11`, a product on this stack proved the individual shape without billing.
- `Undated`: Billing in the individual shape (Clerk's User Plans tab) has not been built yet.

## Inside another product's cross-site frame

- `2026-09-20`, a live Q&A product's first build embedded in two meeting vendors' side panels: designed in from the start, not found by an incident.

## Deterministic code decides whatever crosses a trust boundary or can't be taken back.

- `Undated`: The rule was written for embedded agents.

## Issue that cookie from a route handler, never a Server Action.

- `2026-09-25`, a live Q&A product measured a bootstrap response still open after 20 s.

## Organization management is the identity provider's own UI

- `2026-09-20`, a live Q&A product retired its own invitation form once Clerk's role picker offered its custom role.

## A sessionless anonymous action consuming a member's plan

- `2026-11-07`, a live Q&A product: read in its code, anonymous actions consumed a resource allowance stamped from a member's verified read.

## take each subscribed plan's features from the provider's plan list, matched by plan id

- `2026-10-23`, in a monitoring product's test-card drill, the copy embedded in the Clerk subscription carried only the features shown on the pricing table, so with the gated features hidden every API-token call on a paid workspace read as free.

## A caller with no session

- `2026-10-06`, a live Q&A product's API-token entitlements; the mechanics: `clerk-production § Billing`.

## A background worker with no session that must know a workspace's plan

- `2026-10-24`, a monitoring product: its probes had no session, so they treated every monitor as free, and a location only the paid plan checks from would have checked nothing. A review then found that a failed read would have stored the free plan for a paying workspace.

## Roles and entitlements never touch.

- `2026-09-03`, building organizations, roles and plans for a live Q&A product; `clerk-production`.

## Every protected page and every action checks for itself

- `2026-08-27`, building the first slice with sign-in and data.

## Why a helper, and not the schema or the framework:

- `2026-10-11`, the first review round of a product on this stack, on the need for a body-reading helper with its own byte ceiling.

## An edge-refused Server Action never returns its `{ error }`.

- `2026-09-14`, building the edge-rule stage.

## Verify on the deploy, because nothing runs locally.

- `2026-09-17` and `2026-09-18`, across deploys of byte-identical configuration, the same Netlify rule enforced, stopped enforcing and enforced again.

## An app trusts one client-IP source for limits, audit records and evidence.

- `2026-10-01`, a live Q&A product's anonymous start limits.
- `2026-12-03`, a static audit found that an e-signature product's signing evidence attributed the request to a caller-controlled IP.

## A secret shown once dies with the dialog that shows it

- `2026-09-20`, a live Q&A product: one Escape inside Clerk's organization modal closed it and destroyed a shown-once token.
- `2026-11-03`, an evals product's owner could not find how to close such a dialog and chose a close button with a warning.

## A comment that states an invariant about a credential protects only the file it is written in.

- `2026-09-22`, a live Q&A product's install route kept such an invariant. The page next to it broke the invariant on a fresh install, in production.

## Until that handling exists, turn off the identity provider's own deletion paths

- `2026-10-21` and `2026-10-24`, a monitoring product turned both off on each instance; on Clerk: `clerk-production § Webhooks and personal data`.

## A receipt per unit of work

- `2026-10-23`, a monitoring product's alert sender, on a one-minute cron.

## Only variables marked public (`NEXT_PUBLIC_*`) reach the browser.

- `2026-10-10`, a product's `.env` held the Clerk secret key in the publishable variable; caught before anything was built with it.

## A planned rotation runs the other way round

- `2026-10-24`, a monitoring product rotated its identity provider's production secret on the app's host while a separately deployed worker still held the old key. It still worked, so nothing failed: half done, and set to break the worker's email the moment the old key was deleted.

## Connect to the address you checked.

- `2026-10-30`, an evals product: calls to customer-supplied base URLs were day-one work, and no skill covered them.

## A runtime that only accepts the secret need not be able to read it.

- `2026-10-31`, an evals product built it this way. The web app sealed the secret to the worker's public key.
