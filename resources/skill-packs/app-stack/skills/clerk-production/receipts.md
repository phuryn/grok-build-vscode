# clerk-production: receipts

Each heading is a rule from `SKILL.md` or a reference, with the case that taught it.

## Where Clerk's defaults or quickstarts contradict this skill, this skill wins.

- `Undated`: They were learned on Next.js (App Router, Next 16, where middleware is `proxy.ts`) + Clerk Core 3 (`@clerk/nextjs` v7) + Supabase + Netlify, building several products with coding agents. Among them were a live Q&A product with organizations, a moderator role and paid plans, and a monitoring product with paid plans and API tokens, named here only by kind.

## Authorization lives with the data, not in a path list.

- `2026-08-27`, building the first slice with sign-in and data.

## Never attach a feature to a Clerk permission.

- `2026-09-03`, building plans for a live Q&A product.
- `2026-09-03`, building plans for a live Q&A product. A lapsed subscription would have removed `question:moderate` from every moderator, leaving every question in a live room `pending` for ever.

## Clerk's wording is not part of your contract.

- `2026-09-20`, a vendor rewording broke six specs at once.
- `2026-09-20`, *Manage organization* became *Manage* and six authenticated specs timed out at once.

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

## The reset is not yet proven in this shape.

- `2026-10-11`, a product on this stack proved individual `globalSetup` once. Nothing its suite asserted depended on rows an earlier run left, so the reset was not proven.

## Wait for `prepare_first_factor` before filling the code, never for the input to appear.

- `2026-08-31`, verification outran code preparation.

## After every navigation, wait for Clerk to load before the first click

- `2026-10-24`, a monitoring product: a click 0.8 s after `goto` failed two runs of three under a parallel review's load.

## A sign-in token gets a capture crawl into a development test account.

- `2026-11-04`, observed on an evals product: this signed-in capture path enabled the first version of the newcomer check across every route and dialog.

## A vendor's element keys, state classes and painted surfaces are measured from the rendered DOM

- `2026-09-17`, guessed Clerk locators, colour readings and a disappearing active pill each invented a different defect.

## An identity provider can put a screen in front of yours.

- `2026-08-31`, the authenticated journey stalled behind the task.

## Rule out Test mode first when `e2e:auth` goes red at sign-in while the public suite stays green.

- `2026-09-03`, running the app after a key rotation.

## Run the CSP browser smoke against the production build when adding Clerk.

- `2026-12-03`, an e-signature product: static shell scripts had no nonce, so Clerk never loaded. Only the production-build browser check caught it.

## Prove the headers on raw responses

- `2026-09-15`, a production-readiness review found no CSP or `X-Frame-Options` header on a live Q&A product's production.

## The nonce policy comes from Clerk's middleware, never from a hand-written one.

- `Undated`: A later product on the same stack deferred its CSP, believing Clerk's scripts needed a nonce-aware policy someone would have to write. The middleware *is* that policy.

## The secret key fits in the publishable variable, and nothing in Clerk or Next refuses it.

- `2026-10-10`, a product's `.env` held the secret in both variables; caught before anything was built with it.

## Google's brand verification of that client, which reviews the home page and the privacy policy.

- `2026-12-08`, an e-signature product's placeholder home page and short policy were rejected: "behind a login page", no purpose explained, a name unlike the consent screen's, too little privacy content.

## Once a production branch exists, the product branch never builds with production's values.

- `2026-10-23`, a monitoring product used a separate test site on Netlify.

## Rule it in whenever an authenticated action appears to have done nothing.

- `2026-09-17`, one gate run. One authenticated mutation `POST` came back `200` with `x-clerk-auth-status: signed-out` and `x-clerk-auth-reason: dev-browser-missing`, three seconds after sign-in. It carried `__clerk_db_jwt` and `__session` cookies byte-identical to the requests Clerk accepted 200 ms before and 140 ms after it. The same test passed in the runs before and after it.

## Rule the harness out first:

- `2026-11-07`, a live Q&A product: its backlog recorded such refusals in three of six gates, mechanism unknown, while its harness waited only for the URL.

## Opening the menu renders a second copy of every button: open it first and scope the lookup to visible elements.

- `2026-09-20`, a live Q&A product, two gate runs: The section buttons stay in the DOM, hidden behind a menu button (`cl-navbarMobileMenuButton`); a lookup by name resolves and then waits for visibility until the timeout. Opening the menu renders a second copy of every button: open it first and scope the lookup to visible elements. The Clerk version was not recorded.

## Branch on the server instead:

- `2026-09-03`, building organizations and plans.

## Make every link across the boundary, in either direction, a full navigation or a new tab.

- `2026-09-25`, a live Q&A product took about 238 KB of script off its audience pages this way. The broken links were found by the independent review round, not by a failing test.
- `2026-12-08`, the same product: a review round found a new footer's link entering the surface client-side from a page with Clerk, as the landing's demo button had done for months.

## Wrap the dialog's contents in `<UNSAFE_PortalProvider getContainer={() => dialogRef.current}>` so they portal into it, and let the dialog scroll an inner box so a menu wider than it is not clipped.

- `2026-10-24`, a monitoring product's owner on a phone: the switcher in the mobile drawer never appeared.

## Pass the kit's text colour as `colorBorder`, never an edge or hairline token.

- `2026-11-21`, three live products had passed their kit's edge or hairline token. On their production sign-in pages the social buttons and the email field measured 1.02 to 1.11:1 against the card, and on one the field showed no box at all.

## Style both elements: an override for `socialButtonsBlockButton` alone leaves the icon buttons with Clerk's faint ring.

- `2026-11-30`, a remote-control product's overrides styled only the block buttons. When its owner enabled a third provider, the icon buttons kept only Clerk's faint ring; the fix gave them the same outlined edge, measured at 3.67:1 in both themes.

## A subscription read carries only a plan's visible features

- `2026-10-23`, a monitoring product's test-card drill. With the gated features hidden from the pricing table, `getOrganizationBillingSubscription` showed a paid workspace none of them, so every API-token call read as Free while the browser showed the paid plan.

## They work only on the domains the instance is configured for

- `2026-10-24`, a monitoring product's cutover to production keys.

## Keep them DNS-only, and give the external monitor a check on the sign-in host as well as `/health`.

- `2026-10-23`, a live Q&A product's production outage: its Clerk records stopped resolving behind pages that all answered 200.

## Apply these OAuth settings only for a member-authenticated MCP server.

- `2026-10-06`, a live Q&A product's MCP OAuth stage, development and production. Every setting failed silently, or would have, the first time.

## Create no OAuth application by hand.

- `2026-10-27`, after ChatGPT signed in by CIMD, the Backend API's `GET /v1/oauth_applications` listed none; the dashboard was not checked.

## Enable JWT access tokens and include the audience.

- `Undated`: One product mounts its MCP server at `/mcp`.

## An instance cloned from development does not carry these settings.

- `2026-10-24`, a production instance made from development's settings had DCR, CIMD and `aud_claim_enabled` off and no default scopes.

## Discovery's `claims_supported` is not the shape of the JWT Clerk emits.

- `Undated`: A real grant carried `client_id` and `scope`, which the list omits.

## The second role is usually the default Member role renamed, key and all.

- `Undated`: A live Q&A product's Member role became `org:moderator`.

## Clerk's own billing operations check a system permission, *Manage billing* (`org:sys_billing:manage`),

- `2026-10-23`, a monitoring product's checkout stage: its own checkout controls rendered only for its billing permission, while Clerk's table and modal enforced theirs.

## Organization management is Clerk's own modal

- `2026-09-20`, a live Q&A product retired its own invitation form once Clerk's role picker offered its custom role.

## Match a custom page's layout to the modal's built-in pages.

- `2026-11-18`, a live Q&A product reported using two kit primitives, one for the page and one for each section. In that example, the 17 px title at weight 700 with 24 px line height aligned with the close button. Hairlines divided sections, with 13 px labels at weight 500 in a 176 px column. The section stacked at 992 px and navigation collapsed at 768 px.

## A dialog of yours inside Clerk's modal shares its keyboard.

- `2026-09-20`, a live Q&A product: one Escape on a dialog holding an API token shown once, inside Clerk's organization modal, closed Clerk's modal and destroyed the secret.

## Only when the product bills, and then through Clerk Billing alone.

- `2026-09-03`, a live Q&A product proved the recipe on organization plans, with its pricing page reworked `2026-09-18`.
- `2026-10-23`, a monitoring product proved it on organization plans, kept its plans in a file and ran a test-card drill.

## With Clerk Billing, plans and features live in a file the Clerk CLI applies, and a test reads each instance back against it.

- `2026-10-23`, a monitoring product applied its billing file to development through the Clerk CLI.

## Gated features

- `Undated`: A live Q&A product used `rooms_10` and `participants_1000` for up to ten open rooms and up to a thousand participants per room.

## Read it back.

- `2026-10-24`, a monitoring product went live with production's slugs never read back, because its only read-back test refused a production key.

## A caller with no session that the app server handles

- `2026-10-06`, a live Q&A product's API tokens.

## take each kept item's slugs from the plan list, matched by plan id, never from the item's own `plan.features`.

- `2026-10-23`, a monitoring product's test-card drill: Billing showed the paid plan while a monitor created through the workspace's API token got Free's interval. Then a cancel: Clerk marked the *item* canceled, left the subscription `active`, and the dashboard showed an end date a year out, so a rule that kept only active items would have ended the paid year that day.

## A landing page may print its own plan cards

- `2026-10-24`, a monitoring product's owner: Clerk's signed-out cards hid most features behind *See all features* and carried no button.

## Only some of its features: a hidden $0 plan.

- `2026-12-25`, a live Q&A product, on development. The hidden plan appeared in the Backend API's plan list with `publicly_visible` false and not in the Frontend API's. The transition from the Free price worked with no payment method and was active at once. The next session token carried the plan's slug and its features. *Cancel* and a paid checkout were not tried.

## The instance against the file, as an integration test

- `2026-10-24`, a gate went red while the file held a label the instance did not have yet.

## An absence is assertable only once the surface is proved present

- `2026-09-18`, a false report of signed-out pricing buttons survived in the visual suite after the gate's copy was fixed.

## The plan's tab must match the workspace model.

- `2026-09-03`, building plans.

## Until the product can delete a workspace, turn off Clerk's own deletion paths

- `2026-10-21` and `2026-10-24`, a monitoring product, development then production.

## The nonce comes from the request headers:

- `2026-10-31`, an evals product: this line did not say where the nonce came from, and finding it took reading Clerk's source.

## The public header's member links are plain `<a href>`s.

- `2026-12-13`, a live Q&A product sent a signed-in visitor's logo to their rooms and redirected `/`, and its owner could not reach the landing page at all.

## The server and a small client component choose them by the same cookie test.

- `2026-12-14`, a product's static pages on a throttled phone, Fast 3G and 4x CPU: the label changed 5 to 60 ms before first contentful paint on three pages, at two latencies, since the stylesheet blocks rendering anyway. Not tested with the stylesheet cached and the script not.

## Read the cookie with `useSyncExternalStore`

- `2026-10-31`, an evals product: Next 16’s default lint failed `useEffect` plus `setState` (`react-hooks/set-state-in-effect`).
- `2026-11-07`, a live Q&A product, medians of 20 on a local production build, Next 16 with a Clerk development instance: the cookie was readable at 43 ms, before first paint at 124 ms; Clerk's client had a user at 621 ms. Waiting for Clerk client state swaps the header about half a second after the page appears; production network and instance were not measured. That measured when the cookie was readable, not when the label changed.
- `2026-12-14`, the same product on a throttled mobile profile, 4x CPU and 150 ms round trips: with `false` as the server snapshot, a signed-in visitor saw Sign in for a median 1.76 s after first paint, 5 loads each on `/` and `/pricing`, because a client component acts only after hydration. With the server reading the cookie, Sign in showed in 0 of 20 loads, and time to first byte was unchanged, 13.4 against 13.5 ms.

## Do not promise a signed-out speed gain:

- `2026-11-07`, a live Q&A product: two local production builds of one commit, Next 16 with a Clerk development instance, medians of 20. Signed-out TTFB was 262 versus 257 ms, no measurable gain; signed in, `/` answered in 22 ms versus 283 ms for the old redirect plus the member home's TTFB — not a measure of the session read alone. Production network and instance were not measured.

## The front door reads no session.

- `2026-10-21`: the pattern was first proven on a different stack, a Node relay serving static HTML, so the pattern carries and the mechanics above are this stack's. Until `2026-10-17` that product's `/` kept its hero hidden until Clerk had loaded. After the split, its `/` loads no Clerk, a header script labels one member-home button from `__client_uat`, and browser tests assert that the landing renders with Clerk's cookies set and no auth request, and that a signed-in user can return to `/`.
- `2026-10-22`: the first product on this stack to build it, a monitoring product, pinned it with the source guard in `references/sessions-and-front-door.md` and a public browser test that a signed-out visit to the member home lands on sign-in with the way back kept. The cookie-label unit, the JavaScript-off landing and the two signed-in assertions were still unwritten there; they are the halves to add first. Two earlier products on this stack had read the session on `/` before it painted.
