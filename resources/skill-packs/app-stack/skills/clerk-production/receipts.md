# clerk-production: receipts

Each heading is a rule from `SKILL.md`, with the case that taught it.

## Where Clerk's defaults or quickstarts contradict this skill, this skill wins.

- `Undated`: They were learned on Next.js (App Router, Next 16, where middleware is `proxy.ts`) + Clerk Core 3 (`@clerk/nextjs` v7) + Supabase + Netlify, building several products with coding agents. Among them were a live Q&A product with organizations, a moderator role and paid plans, and a monitoring product with paid plans and API tokens, named here only by kind.

## Authorization lives with the data, not in a path list.

- `2026-08-27`, building the first slice with sign-in and data.

## Never attach a feature to a Clerk permission.

- `2026-09-03`, building plans for a live Q&A product.

## Clerk's wording is not part of your contract.

- `2026-09-20`, a vendor rewording broke six specs at once.

## Read the gotchas before touching Clerk.

- `Undated`: Each failed silently, or looked like a different problem, the first time.

## Install Clerk's current skills for the frameworks the product uses.

- `2026-12-03`, `npx skills add clerk/skills` installed skills for all Clerk frameworks in an e-signature product.

## Require first and last names when creating the first organization automatically.

- `2026-12-03`, an e-signature product's development instance produced `My Organization` with `{{user.first_name}} {{user.last_name}}`.

## The agent can make four setup changes through the Backend API.

- `2026-10-31`, an evals product updated admin deletion, its second role and Test mode this way while its owner was away from the machine.
- `2026-12-03`, an e-signature product set `organization_creation_defaults` on its development instance through the organization settings endpoint. Requiring names at sign-up and disabling account self-deletion were dashboard settings.
- `2026-11-02`, read in Clerk's Backend API spec dated `2026-08-20`: the first three changes follow it.

## A screenshot records intended configuration, not the live value.

- `2026-10-21` to `2026-10-24`, a monitoring product recorded its organization, sign-in and OAuth settings on both instances as read-backs.

## Configure production's own instance at go-live.

- `2026-12-08`, read in Clerk's pricing: multi-factor needed the Pro plan in production, and the protections were free up to 10,000 checks a month, then metered.
- `2026-10-24`, observed: an instance cloned from development dropped the settings only the API sets.

## Record dated read-backs for settings and screenshots only where unreadable.

- `2026-12-12`, observed: `user_settings.attributes.totp` read `null` with the authenticator app on, while `auth_config.second_factors` named it.
- `2026-12-08`, read in Clerk's Backend API spec dated `2026-08-20`: `rules_enabled: false` is shadow mode, which scores sign-ups and never blocks.
- `2026-12-12`, observed: `rules_enabled: true` with no challenge on.
- `2026-10-25`, read for Clerk CLI 4.0.0: `npx clerk config pull --instance <dev|prod>` prints an instance's configuration as JSON.
- `2026-12-12`, observed on Clerk CLI 4.6.0: `clerk security audit` graded most of these settings, its bot-protection row reading only the legacy flag.

## Create the application.

- `2026-08`, observed: in a repository it did not recognise, the dashboard's "Add authentication" prompt scaffolded an app of its own in a subfolder.
