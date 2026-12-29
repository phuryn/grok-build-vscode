# supabase-production: receipts

Each heading is a rule from `SKILL.md` or a reference, with the case that taught it.

## Where Supabase's defaults or quickstarts contradict this skill, this skill wins.

- `Undated`: They were learned on Next.js (App Router) + Supabase Postgres + Clerk + Netlify, across several products. Among them were a live Q&A product with an anonymous audience and a monitoring product that runs Workers and worker boxes beside the app, named here only by kind.

## RLS is on with zero policies on every table: deny-all for every role that cannot bypass it.

- `2026-09-16`, a review round pinned legacy grants separately from new objects.

## The target must be stated rather than inherited.

- `2026-10-23`, a monitoring product found `db push --linked --project-ref <production ref>` writing to the linked development project.

- `2026-10-25`, a probe of CLI 2.122.0 saw the first request of `db push`, `migration list` and `db query` go to the typed ref.

- `2026-11-02`, until this date this skill kept the CLI linked to development.

- `2026-09-16`, the MCP config named production while the product's rules still blessed migration writes through it.
- `2026-10-23`, a monitoring product's review found its production migration command could silently target the linked development project.
- `2026-11-02`, until this date the skill reached only production by URL and linked the CLI to development.

## Know whether a push applies migrations; never assume either way.

- `2026-09-16`, three migrations were absent from production through a handoff that called the release verified.

- `2026-10-24`, a monitoring product found the integration attached to production with branching on; its five promotions that day found nothing pending, because each had applied by hand first.
- `2026-10-25`, read in Supabase's docs: with *Deploy to production* on, a push or merge to the branch production tracks applies new migrations.

## Keep new schema compatible with every build still serving.

- `2026-09-21` and `2026-10-11`, one action failed in each product until the build finished.

- `2026-10-22`, a monitoring product: a grant revocation sat beside the additive migration, so one push would have applied both while its worker boxes still needed the grants.
- `2026-09-03`, building plan limits, widening a function's return type required dropping the exact signature first.
- `2026-09-21`, a live Q&A product: one of ten migrations refused a call the deployed code still made, so one action failed until the build finished.
- `2026-10-11`, a second product: a migration renamed a column the running build still read, so one action failed on a hosted development environment until its deploy finished.

## Separate development and production projects, each with its own key set.

- `2026-09-15`: the former development project was promoted to production and a new development branch created.

## Assert scheduled jobs through the catalog suite's available route.

- `2026-11-07`, a live Q&A product whose catalog suite reads through the data API. The scheduler's role was read in its database.
- `2026-11-07`, observed through the data API: the service role saw neither the jobs nor `cron`.

## Give it an outside witness.

- `2026-11-07`, a live Q&A product: its adoption pass found a deletion job absent from the catalog suite and external monitoring.

## Apply development without asking only when nobody else depends on it.

- `2026-10-22`, a monitoring product's owner, about a development project only they used: "This is dev. Nobody uses it."

## Choose function and database regions together before creating the project.

- `2026-12-03`, an e-signature product's defaults put the database in Oregon and functions in Ohio. The first byte took 1.6–1.9 seconds, a measurement of the full request path before the response began.

## Use management access for provisioning and never link the CLI.

- `2026-12-28`, Windows, Supabase CLI 3.8.0 refused an agent-started login and directed the owner to their own terminal. The browser login grants full account access. The project and key commands were read in the CLI docs, untried after login.

- `2026-10-31`, an evals product's owner, asked for a token so the CLI could be linked: "what for?". Every command its build needed took `--db-url`.

## Make scheduled SQL safe on every database its migration reaches.

- `2026-11-07`, read: a pg_cron job runs as its scheduler (`cron.job.username`).

## Install and vendor the skills instead of relying on API memory.

- `2026-08`, observed: the Supabase dashboard's *Connect → MCP* page offered `npx skills add supabase/agent-skills`.

## Stream authorized downloads within the host's response limit.

- `2026-12-03`, an e-signature product: a hosted run with a 17.9 MB file passed after the product replaced the buffered path.

## Revoke Postgres's global default of EXECUTE to PUBLIC on new functions

- `2026-10-22`, a monitoring product's third migration revoked the global default that its first migration's schema-level revoke had left in place.

## The platform's own roles hold grants your migrations never wrote.

- `2026-10-24`, a monitoring product's catalog read on development.

## Its functions are `security definer`

- `2026-10-31`, an evals product: `oid::regprocedure::text` gave `worker.claim_job(uuid,uuid,text)` with no spaces.

## Tightening an existing runtime's privileges is expand and contract

- `2026-10-22`, a monitoring product: its worker boxes moved from table grants to seven definer functions, then lost every table grant; its later Workers each got a private schema of wrappers. By `2026-10-24` it had five components, each with its own group role and logins, and its catalog suite pinned seventeen definer functions in `public` by signature.

## A gateway rejection is not proof of database denial.

- `2026-09-16`, a stale key let the RLS suite pass without reaching Postgres.

## A refusal through an RPC is asserted by HTTP status, SQLSTATE and message together.

- `2026-09-16`, written into a product's deny-all proof so that a missing function could not pass for an ownership check that worked.

## On Windows, hand the CLI multi-line SQL through a temp file, never as an argument.

- `2026-10-11`, a product's first catalog run.

## Read the gotchas before writing a query, a migration or a connection string.

- `Undated`: Each one failed silently, or looked like a different problem, the first time.
- `2026-08-27`, building the first slice: an ambiguous PostgREST embed caused a 500 on a public page.
- `2026-10-31`, an evals product hit the npm install-script failure with `npx supabase`.

## Its reads are never cached.

- `2026-08-27`, building the first slice: a row was written and missing from the very next render.

## A local stand-in on another major is no evidence about the hosted project.

- `2026-10-21`, a local rehearsal on Postgres 18 raised a false alarm against a development project on 17.11.

## Raise your own conflicts as `PT409`, never `40001`.

- `2026-11-01`, an evals product, on the hosted project. A function that raised `40001` reached supabase-js with no `code` at all, so the product's "changed in another tab" mapping never fired.

## `P0002` (no_data_found) reaches the client as a `500`, not a `404`.

- `2026-09-16`, a live Q&A product's new not-found paths took `PT404`; its older `P0002` ones still answer `500`.

## A plpgsql loop variable named like a table alias in a query inside the loop

- `2026-11-01`, an evals product: a retention job failed on the alias the first time a test ran it, and cost a debugging round.

## node-postgres sends a JavaScript array as a Postgres array

- `2026-11-01`, the same product: a `jsonb` write failed on the array, and cost a debugging round.

## Let unexpected errors escape a validator and test true and false directly.

- `2026-11-18`, a live Q&A product's catch-all made the `->` and `-` grouping bug reject every input. A review caught the `->` and `@>` grouping bug before the migration was applied.

## Say so at the call site, deliberately, rather than loosening the generated file.

- `2026-10-23`, a monitoring product: three regenerations in one day each had calls that pass `null` on purpose, and each replaced a hand-written overlay.

## Run the host's Node major locally

- `2026-10-10`, a product's first integration run failed on a Node 20 machine.

## From such a machine, use the session pooler:

- `2026-10-23`, a monitoring product: its login checks failed from the operator's machine, which had no IPv6, and passed through the session pooler.

## Verify the session pooler's certificate with Supabase's CA in Node `pg`.

- `2026-12-03`, an e-signature product: Claude Code auto mode refused `rejectUnauthorized: false`. The CA configuration connected with verification through the session pooler on Postgres 17.12.

## Then turn enforcement on.

- `2026-10-24`, a monitoring product: a read-only check found enforcement off on both projects, and two of its components, including the operator commands that set login passwords, connecting in clear.

## Search the whole red log for `<html`, `supabase.co` and `Ray ID`

- `2026-09-22`, a live Q&A product: seven gate runs before the cause was read out of the log body, and a cause written down after two runs had to be deleted after the third.

## A migration you do not mean to run yet is not in `supabase/migrations/`.

- `2026-10-22`, a monitoring product: a revocation sat beside the additive migration it depended on, so the next push would have applied both while two worker boxes still needed the grants.

## An unapplied file whose timestamp sorts before one already applied takes a new timestamp after it.

- `2026-10-22`, a monitoring product: a migration from one branch had a later file from another already applied to development.

## After any `--project-ref` command, delete the link file and check it is gone.

- `2026-11-18`, a live Q&A product's `branches list --project-ref` read linked the CLI to production.

## Check the connection string inside the command that uses it.

- `2026-11-18`, a live Q&A product's CLI jumped a major version mid-phase.

## Hold it in a script

- `2026-10-23`, a monitoring product's wrapper after the migration target review, then still on the link.

## If nobody has read it, treat it as on.

- `2026-10-24`, a monitoring product: production's project had branching on, tracking the production git branch, and every push there carried a passing *Supabase Preview* check; the option had never been read, so the product treats it as on.

## Tightening privileges under a running consumer has the same shape.

- `2026-10-22`, a monitoring product moved its worker boxes from table grants to functions this way on development: the additive migration, both boxes redeployed in turn, then the revocation.

## Never pair one environment's identity instance with the other's database

- `2026-10-23`, a monitoring product: while its production site ran on development identity keys, nobody signed in there, because each sign-in would have created production rows keyed to development's user ids.

## Record which ref is development and which is production, with the date it was checked and the command that showed it.

- `2026-09-15`: the former development project was promoted to production and a new development branch created. Every remembered mapping was wrong from that moment.

## Read the posture; don't assume it.

- `2026-10-24`, a monitoring product read daily backups and no point-in-time recovery on both projects.

## A restored project starts its cron jobs at once, so the copy can reach real customers.

- `2026-12-12`, a live Q&A product's drill through Database → Backups → Restore to new project, a beta: healthy in about five minutes and deleted two minutes later, about $0.02 of compute billed hourly. Its one job reached nothing outside and was unscheduled within a minute.

## Schedule a separate same-region copy before go-live when files are records.

- `2026-12-03`, an e-signature product stored its PDFs at immutable paths with hashes, and still needed a second copy.
