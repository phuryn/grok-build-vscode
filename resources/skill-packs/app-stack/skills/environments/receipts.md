# environments: receipts

Each heading is a rule from `SKILL.md` or a reference, with the case that taught it.

## Keep the principle and swap the mechanism on another stack.

- `Undated`: The rules were learned on Next.js (App Router) + Supabase + Clerk + Netlify, by several products: a live Q&A product, a monitoring product that also runs Workers and worker boxes, and others, named here only by kind.

## The owner signs up and approves access for development setup.

- `2026-12-28`, owner decision after Windows CLI trials. For a new or single-product account the owner signs in and the agent provisions development. Shared accounts get a choice. Full access ends before real customers.

## The target is stated, never inferred.

- `2026-09-16`, an MCP configuration named production while the product's instructions still blessed migration writes through it.

- `2026-10-23`, a monitoring product found `db push --linked` with production's ref writing to the linked development project; `2026-10-25`, a probe of the current CLI saw the first request go to the typed ref instead.

## Separate development and production resources and key sets.

- `2026-10-24`, a monitoring product's inventory found the same DNS-provider token, cloud token and root SSH key in both.

## Record each environment's verified resources, check date and proving command.

- `2026-09-15`, a product's former development database was promoted to production and a new development branch created.

## Every new environment variable gets three things in the same change.

- `2026-10-10`, a product's `.env` held the Clerk secret key in the publishable variable; caught before anything was built with it.

## A planned rotation revokes last.

- `2026-10-24`, a monitoring product rotated its identity provider's production secret on the app's host only. Its alert-sending Worker kept the old key, which still worked, and the production operator files most likely held it too, so a redeploy would have uploaded it again. Deleting the old key would have stopped members' alert email with nothing to notice it.

## A database backup is not the system.

- `2026-10-24`, a monitoring product's infrastructure pass found operator files, plain-text keys and DNS that existed nowhere but their one holder.

## Schedule a separate same-region bucket copy before go-live when files are records.

- `2026-12-03`, an e-signature product kept its PDFs in one bucket and the database backup carried only their metadata.

## Every other runtime needs its own outside check

- `2026-10-24`, a monitoring product's top-ranked risk: nothing outside watched production, and its watchdog read only its own probes.

## Guide one approval at a time.

- `2026-12-28`, on Windows with `railway login --browserless`: in 68 seconds the agent created a project, two environments with separate secrets and two live addresses.

## Record each token when it is made

- `2026-10-28`, a monitoring product's account of its setup: its DNS provider's token had been widened over several sessions until it reached every zone in the account, and its records did not say who had made or widened which token.

## It queries each record on the new provider's own nameservers before the switch

- `2026-12-04`, Cloudflare's import missed an email provider's DKIM record, whose selector a scan cannot guess, and proxied its Return-Path CNAME.

## The host's custom domain, on the site that will serve production.

- `2026-10-28`, a monitoring product: Netlify's certificate came within the hour after the records verified.

## A hostname minutes old fails for some third parties.

- `2026-10-28`, a monitoring product: a chat platform's webhook registration failed for about twenty minutes after its hostname was created, and one customer's resolver held a negative answer for an hour.

## A proxied hostname can get the zone's own `robots.txt`

- `2026-10-29`, a developer-tool product: the served `robots.txt` opened with Cloudflare’s managed AI crawler block while the repository's said everything may be crawled.

## What the defaults leave open is decided by the owner, not left, and each change below is applied on the owner's go

- `2026-10-28`, a monitoring product's account of its setup: minimum TLS 1.0, HTTPS not forced, no HSTS, no CAA record, DNSSEC off and DMARC at `p=none`, all left at their defaults.

## Never pair one environment's identity instance with the other's database

- `2026-10-23`, a monitoring product: while its production site ran on development identity keys, nobody was allowed to sign in there.

## A background job that runs against the development database is scoped away from the test suites' data

- `2026-10-22`, a monitoring product's development worker boxes were checking the suites' fixtures, about 90 real checks per gate run, until they were limited to named workspaces.

## the mapping becomes an inventory

- `2026-10-24`, a monitoring product's infrastructure pass read its inventory from four providers' APIs, and found credentials shared between environments that no doc had mentioned.

## Run two sites by default, the test site and production's, each building only its own branch

- `2026-10-23`, a monitoring product chose two sites; both were created through the API, with `skip_prs` and `allowed_branches` applied after creation.

## Production's checkout sits at the production branch's tip

- `2026-10-24`, a monitoring product: a deploy from the production checkout shipped the previous release's code, and its status check, run against the same old tree, still read current.

## No production default.

- `2026-10-24`, a monitoring product: both environments share one DNS zone, and an operator configuration naming no host would have repointed production's records.

## Refuse any option a command does not read

- `2026-10-24`, a monitoring product: `sender-deploy --dry-run` ignored the flag and deployed development's Worker for real; a later review found one shared list of allowed options let `--project-ref <other>` through a command that never read it.

## Never echo a value

- `2026-10-24`, a review of a monitoring product's operator tooling flagged the risk of echoing `--name=value`, including a connection string's password.

## never put it into a deployed runtime's configuration

- `2026-10-24`, a monitoring product's development Worker had been deployed with a tunnel address as its link base.

## In both cases, production's migration ledger is read before every promotion, and pending migrations are applied by CLI after the owner's go and before the push

- `2026-10-24`, a monitoring product found Supabase's GitHub integration attached to production with branching on; all five promotions that day found nothing pending, because each had applied by hand first.

## A revoked grant is a drop too.

- `2026-10-22`, a monitoring product moved its worker boxes from table grants to functions on development this way: the additive migration, both boxes redeployed in turn, then the revocation.

## The contracting migration waits outside the migrations directory

- `2026-10-22`, a monitoring product: the revocation first sat beside the additive migration, so one push would have applied both while both boxes still needed the grants; a review caught it, and it waited in a separate directory until both had moved.

## Name the window, anything that breaks inside it, and any one-time data effect in the go/no-go

- `2026-09-21`, a live Q&A product: one of ten migrations refused a call the deployed code still made, so one action failed until the build finished.
- `2026-10-11`, a second product: a migration renamed a column the running build still read, so one action failed on a hosted development environment until its deploy finished.

## Once the product runs more than its host builds, keep a runbook for rebuilding from nothing

- `2026-10-24`, a monitoring product wrote its runbook after production went live, and found that the creation of production's boxes and their SSH host keys came from a script outside the repository.

## keep a copy off the operator's machine

- `2026-10-24`, a monitoring product's inventory found three irreplaceable keys stored as *plain* variables on its production site, and every other copy on one laptop.

## The production build and the production deploy of every runtime refuse a non-empty value

- `2026-10-23`, a monitoring product's backlog: nothing refused its email redirect in a production build or a Worker's production deploy, and the pre-go-live box for it was still unchecked on `2026-10-24`.

## A local eval switch that must work under a production build is a distinct case:

- `2026-11-07`, a live Q&A product: its routing evals needed a production build, and its adoption pass found an any-caller flag guarded only by a comment and a docs row.

## Read a provider's variables by name, never by value.

- `2026-12-04`, an e-signature product: one unfiltered read put a document service's password, part of a cron secret and the identity provider's development secret key into the coordinator's output.

## A secret never goes on a command line.

- `2026-10-23` and `2026-10-24`, a monitoring product: two development login passwords printed by a session and by an operator command, both rotated; a command that put a password on the command line was replaced.

## Use approved CLI access for development setup.

- `2026-10-24`, a monitoring product: a seven-day host token, removed when the work was done; the session's dumps of both sites' variables deleted.

## Every holder keeps its own copy of a secret.

- `2026-10-24`, a monitoring product: the table it wrote listed about two dozen secrets spread over its host, its Workers, its boxes and three operator files, with production's operator files all on one laptop.

## Before any provider login, check which account that CLI is already signed in to.

- `2026-12-28`, a setup test signed in to Railway with a test account on a computer where another product's session used the owner's sign-in. The CLI keeps one per user, so that session lost production until the owner signed in again. The test had pointed the home folder elsewhere, and this CLI ignored it (the `windows-agent-shell` skill).
