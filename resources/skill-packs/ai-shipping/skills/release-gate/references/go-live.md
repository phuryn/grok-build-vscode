# Going live, guards, rollback

The first promotion, the monitor that watches it, the two rules about guards and hosted CI, and how each kind of change goes back.

## Go live

**Go-live is the first promotion to production.** The product opens to customers beyond the owner's test site. Enter it when the owner says the product is ready for a real audience — after the front door and its legal pages are live (`app-lifecycle` has where this sits on the path).

1. **Separate production resources from development.** Propose signing out or revoking full development logins now. Apply `environments` for scoped, time-boxed access.
   - the domain, set up in its order (where the domain already serves something, or one site still serves the test build, it goes on the host in step 3), and the agent's provider tokens scoped and recorded (`environments`, `references/domain-and-provider-access.md`);
   - an identity provider **production** instance with its own keys, its email DNS records, and express consent to the legal documents required at sign-up (on Clerk, *Require express consent to legal documents* — `clerk-production`);
   - a real payment account connected to the billing provider when the product bills;
   - **Choose both production regions in the go-live plan.** Choose compute and database regions that meet the product's data residency requirements. Verify that the host plan supports the functions region and record both choices and their costs. For Netlify, check `netlify.md` § Functions and database regions.
   - a production database project, created empty. Its migrations wait for the go, like every production migration, and are applied in step 3 (checklist § 3);
   - the production values ready for the host, with **generated secrets generated afresh, never copied from development** (`environments`, `references/variables.md`). They go into the host's production environment only in step 3, after the product branch is pinned to development values and the production branch exists: a shared site could otherwise connect its next test build to the production database.

   Each dashboard change gets its screenshot.
2. **Review the whole product before creating the production branch.** Follow the checklist's § 1–2. Start the review with `--subject HEAD`, which includes the first commit (`independent-review` § The subject). Its brief says nothing is live yet, so every finding is INTRODUCED. Once the review series meets its bar, run all three audits on the whole repository and give their fixes a fresh independent review round.

   Run the paid-launch check on the exact commit before production billing exists (§ The paid-launch check).
3. **On the owner's go, creating the production branch is the promotion.** In this order, from a clean checkout at `<cleared>`, the commit the round cleared:

   1. **Apply every migration**, checklist § 3's apply, and read the ledger again. A new project takes every file in one push.
   2. **Pin the product branch to development values** — on Netlify, its branch deploy-context values, or a separate test site building only that branch on demand (`netlify.md § The site`). **Production gets a site of its own when testers were ever given this one's address**: that address keeps serving development, and after the switch you open every shared address and check that it does. From here it never builds with production's values, or it starts writing to production.
   3. **Create the production branch**, a push of `<cleared>` and nothing else, and point the host's production deploys at it:

      ```sh
      git push --no-follow-tags origin <cleared>:refs/heads/<product>-prod && git branch <product>-prod <cleared>
      ```

   4. **Put the production values in the host's production environment, then start a fresh production deploy.** A variable change takes effect only on a new deploy, and a public build-time value only on a rebuild (`environments`, `references/variables.md`), so any deploy started by branch creation lacks them. The fresh deploy is the build that goes live; check that it is the one serving before § 4 (a failed build leaves the previous deploy live).
   5. **On Netlify, make the production site public and open it signed out** (`netlify.md` § The site): a new project may start private, where customers and webhooks meet a login page.
   6. **Attach the custom domain to the production site** if it isn't there yet, wait for its certificate, and check the fresh deploy serves on it (`environments`, `references/domain-and-provider-access.md`, step 3). Repointing a record that already serves something (the apex, `www`, a host the owner's site or mail uses) is named in the go/no-go and waits for that go.

   Then the checklist's § 4. (Both branch names were written into the release doc at the first push.)
4. **Propose hosted CI** as its own change (§ Guards and hosted CI), now that there is an audience.
5. **Done when** the production URL serves the reviewed commit (the added-and-removed probe), every runtime beside the app runs production's build on production's keys, `/health` answers ok, the served pages carry the identity provider's production publishable key (`pk_live_` on Clerk), a stranger can sign up on a phone with the legal consent shown and that account is read back in production's identity instance and database, every token belongs to one environment, is scoped and recorded, the time-boxed ones revoked and the identity provider's CLI signed out, and production's secret keys made for the setup are deleted, or, where it used production's own, those are rotated (`environments`, `references/domain-and-provider-access.md` § Before the first users), nothing sold is unbuilt (production billing waits until that holds), the legal pages match the code, their test green and their text approved by the owner (`legal-pages`), no doc still describes production as unbuilt (swept by phrase, checklist § 1), and the environments doc records the verified production mapping with its date.
6. **Then propose the uptime monitor** on production (§ The health route and the uptime monitor). A public status page's footer link is its own change, reviewed and released like any other once the page's address exists.

## The paid-launch check

**Sell only what runs.** One list in code marks each area of the product live or not yet. Every page that sells or promises reads it, including the plan table and its lines and labels, checkout, terms, privacy policy and footer. What isn't live says *Coming soon*, can't be configured, and shows no sample data that pretends it runs. Hold each legal sentence to the code in both states of every flag (apply `legal-pages` for the pages' unit test).

A test fails while anything sold or promised as live is unbuilt. It runs **outside the normal suite**, as its own command, so no environment variable or skip can turn it off, and it passes on the exact commit before production billing exists and at every promotion after (checklist § 1). **The flag flips the day the thing goes live**, with every "not yet" sentence about it, because a lagging flag lies the other way. Moving an area to "not yet" is a product decision, with its pages to update. What a screen may claim is the `ui-design` skill.

## The health route and the uptime monitor

`/health` from the first deploy; the monitor proposed at step 6, once step 5's done-when holds, and not before, since development has nothing to watch. The principle: an external probe of one route that proves **configuration and database together**.

- **`/health` answers `200 {"status":"ok","database":"ok"}` only when the configuration parsed *and* the database replied, and `503` otherwise.** It returns a count, never a row. It and a separate deploy-check route (below) are the only routes an origin seal would have to exempt (`netlify.md`). Keep it at `/health` and in that shape: a monitoring service that reads the site finds it there and suggests the check itself (the collection's default service does: the `uptime-monitoring` skill's adapter).
- **The host's deploy check reads only what a deploy breaks: configuration and the database.** When `/health` also asserts a job's or queue's age, give the deploy check its own route without that assertion, exempt from an origin seal as `/health` is. Otherwise an outage elsewhere fails every deploy, its fix's included.
- **The monitor: apply the `uptime-monitoring` skill.** A check on `https://<host>/health` that asserts on the `database` field, not the status code alone, confirmed from a second location, a heartbeat for every scheduled job, and an alert route proven by a controlled failure. Until that drill has run, the monitor is reported as not yet proven.
- **The backups: the first restore drill runs once production's backups hold real users' data** (`environments`, § Backups and restore). Production starts empty, so there is nothing to restore before then. Until a drill passes, every go message says the backups are *not verified*.
- **The status page** is the owner's call, public, members-only or none, decided before the monitoring service creates one; the monitor is needed either way. A public one is linked from the site footer, in a new tab.
- **Screenshot the monitor's settings, and the status page if there is one**, link them from the integrations doc, and record the status page URL when there is one: what it probes and who it pages live in the monitoring service's dashboard, not in the repository, so that record is the only place the next reader can learn them.
- **Re-point it** if the custom domain arrives after it.

## Guards and hosted CI

- **Never ship a new fail-closed guard in the same change as the product it guards.** A check that has never passed is indistinguishable from a broken build, and the host may silently keep serving the previous deploy. Land the product, confirm it, then wire the guard as its own change.
- **The build is deliberately not gated on hosted CI.** The local gate plus a human **go** is the whole gate. Propose hosted CI at go-live, or when a second person starts pushing to the product branch: it runs what the gate runs except the authenticated mile (`test-harness`), and it is wired as its own change after its secrets exist, never bundled with a product release. **Where hosted CI runs, read its result after every push to the main branch.** Red goes unnoticed for as long as nobody looks, and a failure only the slower machine shows is a real race.

## Rollback

**Each runtime has its own way back, planned before it is needed, and a rollback never rehearsed is named in the go/no-go** of a release that might need it: its first use is its test. Fixing forward through the checklist is the default.

- **Code:** redeploy the previous deploy from the host's deploy list **once it is known to have been built with production's values and to run against the current schema**. When no such deploy exists, as on the first promotion, fix forward or take the site down; a development build never serves production. Migrations are forward-only, so if one removed a column or function signature the older build calls, a forward migration tested on development restores it first. Then fix forward on the product branch. Read the deploy list after the next production push: whether a hand-published deploy survives it is the host's behaviour, not yours.
- **A runtime the push does not build** (a worker box, an edge, a serverless worker): often only a revert, released through the checklist and then deployed. A box may keep no previous bundle, and a deploy guard that accepts only the release tip refuses an older commit by design — lift it deliberately, for one deploy, or release the revert. A worker platform's own rollback (Wrangler's `wrangler rollback`, for one) returns the previous version without a build.
- **Schema:** forward-only. Never edit an applied migration; write a compensating one (`supabase-production`).
- **Configuration:** restore the last known-good value, and **rebuild when it is a `NEXT_PUBLIC_*` or other build-time value** — it was compiled into the bundle, so changing the variable alone changes nothing. A screenshot records the intended configuration, not the live value.
- **A suspected leaked key:** the four steps in `environments` § Rotating, done at once; if the key is being used against you, revoke first and accept that every holder fails until it has the new value. Either way, update **every copy a deploy reads** — the host's environment, and the `.env` of each operator checkout a worker's deploy uploads its secrets from, or that deploy puts the old value back — redeploy every runtime that holds the key, and write it down in the environments doc's log (`environments`).
