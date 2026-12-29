# Sessions, the sign-in surface, and the front door

## Contents

- Sessions
- The sign-in surface and redirects
- The front door and the member home

## Sessions

- **Verify, never decode.** A Clerk session is verified server-side on every request, never decoded and trusted. That rules out reading a JWT's payload in the browser, and reading claims off a cookie by hand.
- **One seam.** Every server path that needs the caller goes through one session module (call it `SessionVerifier`). It is the only place `auth()` is called for identity and entitlements.
  - Tests substitute a mock verifier when `CLERK_SECRET_KEY` is absent, so the unit and integration suites need no Clerk key.
  - Keyless mode (Clerk running without keys) is for development only.
- **The seam returns what the three authorization functions need**: the user id, and the active organization id with its role in the organization shape. It also returns the entitlements: the `has` from `auth()`, called as `has({ feature })`, passed to the plan module's mapping. Signed out is the free tier (`organizations-and-billing.md § Billing`).
- **The individual shape's seam** requires `auth()` and `currentUser()` to name the same user. It reads an email only when it is the verified primary one, and creates the workspace row on first sight through an idempotent database function (`saas-authorization`).
- **Store Clerk ids only.** Read names and emails from Clerk at render time; never copy a profile into your database. Only the `workspaces` table holds a Clerk org or user id, and, where the product records authorship, one member table beside it holds the provider's user id too (`saas-authorization`).
- **Authorization lives with the data, not in a path list.**
  - Clerk v7 deprecates `createRouteMatcher`.
  - `proxy.ts` (Next 16's name for middleware) runs a bare `clerkMiddleware` that attaches the session and writes the CSP. It protects nothing by path.
  - Every protected page and every action checks for itself through the seam and the three functions. The check is in the page, never only in a layout.
- **Branch on the server.** Use `auth()` (or the product's `currentCaller()`) and a redirect, on a member route. Core 3 deleted `<SignedIn>` and `<SignedOut>` (`gotchas.md`), and the decision belongs where the data is anyway.

## The sign-in surface and redirects

- **Clerk's own components are the sign-in surface**, never rebuilt: `<SignIn />`, `<SignUp />`, `<UserButton />`. As the shape uses them, so are `<OrganizationSwitcher />`, `<PricingTable />` and Clerk's organization modal.
  - They are dressed through `appearance.variables`, referencing the design kit's tokens. `colorBorder` takes the kit's text colour, because Clerk fades it itself (`gotchas.md`).
  - The authenticated browser suite signs in through `<SignIn />` itself, so that it notices when the component stops working (`authenticated-mile.md`).
- **Sign-in lands on the member home, never on `/`.**
  - `signInFallbackRedirectUrl` and `signUpFallbackRedirectUrl` name the member home (`/dashboard` unless the product names another route).
  - `afterSignOutUrl` is `/`.
  - The member home sends a signed-out visitor to `/sign-in?redirect_url=<itself>`.
- **Set `NEXT_PUBLIC_CLERK_SIGN_IN_URL`,** or redirect to `/sign-in?redirect_url=…` yourself. The server's sign-in redirect does not read the provider's `signInUrl` (`gotchas.md`).
- **The root layout's `<ClerkProvider>` takes the request's `nonce`, never `dynamic`.** `dynamic` would read the session into every page it wraps (`gotchas.md`). **The nonce comes from the request headers:** Clerk's middleware sets its policy on the request too (`csp-and-variables.md § The CSP header`), so the root layout reads `content-security-policy` with `headers()` and passes the `'nonce-…'` value from its `script-src` directive, or from `default-src` when there is no `script-src`. Clerk's own `dynamic` path reads the same header, after an `x-nonce` one (`@clerk/nextjs` 7.9.23, `DynamicClerkScripts` and its `utils`, read `2026-11-02`).
- **When the member home moves off `/`, move every redirect with it**: the two fallback URLs, every `redirect_url`, links and emails (`gotchas.md`).

## The front door and the member home

**The rule.** `/` and every public page (legal, pricing, anything a stranger may open) render the same for everyone, apart from the theme and the member link below, and read no session:

- nothing under them calls `auth()`, `currentUser()`, the session seam or `<Show>`;
- the root `<ClerkProvider>` takes the `nonce` but never `dynamic`;
- a signed-in visitor on `/` stays there, never redirected away.

**The member home is its own route** (`/dashboard` unless the product names another).

- It calls the session seam itself; the check is in the page, never only in a layout.
- It sends a signed-out visitor to `/sign-in?redirect_url=<itself>`.
- It is where sign-in and sign-up land.
- In the individual shape, the workspace row is created on the first visit there, never on `/`.

**Use the App Router shape below for pages that share the app layout.** Apply `product-analytics` § What binds for a standalone static landing document; it follows the same session and redirect boundary.

- **One root layout**, holding `<html>`, the theme cookie and the provider. Several root layouts would reload the page between them.
- **`app/(public)/layout.tsx`** holds the public header and footer and reads no session; its only read is the member-link cookie below.
- **`app/(app)/layout.tsx`** holds `<UserButton />`, plus `<OrganizationSwitcher />` in the organization shape, and a logo that links to the member home. Every page under it checks for itself.
- **The public header's member links are plain `<a href>`s.** Signed out it shows Sign in and the call to action; signed in, one link to the member home replaces both. The logo links to `/` either way, so a member can still reach the landing page. A default `<Link>` prefetches a dynamic route down to its nearest `loading.js`, which would run member code on every landing view, and a full page load out of the landing page is what its analytics tag needs (`product-analytics`).
- **The server and a small client component choose them by the same cookie test.**
  - A `__client_uat` or `__client_uat_<suffix>` cookie that is neither empty nor `0` reads as signed in.
  - The public layout reads the cookie from the request with `cookies()` and renders the matching links, so the first HTML is right and works without JavaScript. A static or CDN-cached page renders the signed-out pair instead. A static HTML page without React swaps the pair for the member link with a small parser-blocking script placed right after them, which usually runs before first paint because the stylesheet blocks rendering (measured `2026-12-14`; untested with the stylesheet cached and the script not).
  - The choice is a guess used for nothing else. A stale cookie says "signed in", and the member home sends the visitor to sign-in at no cost.
  - **Read the cookie with `useSyncExternalStore`**: a `subscribe` that does nothing, the cookie test as the client snapshot, and the server's answer, passed in as a prop, as the server snapshot (`false` on a static page), so hydration starts from the label the HTML shows. A client component acts only after hydration: with `false` as the server snapshot a signed-in visitor saw Sign in for a median 1.76 s after first paint (measured `2026-12-14`, throttled mobile, 4x CPU, 150 ms round trips); with the server reading the cookie, never. Waiting for Clerk client state is slow too: it was ready about half a second after first paint on a local build (measured `2026-11-07`, a separate run that did not time the swap). Not `useEffect` plus `setState`, which Next 16's default lint fails (`react-hooks/set-state-in-effect`; observed `2026-10-31`).

**The App Router landing renders per request.** The nonce CSP and the theme cookie require per-request rendering for every page in that layout. Check every HTML route under the nonce policy in the production build (`csp-and-variables.md § The CSP header`).

- What the rule removes is session-dependent page work: Backend API calls and workspace writes a session seam in the root layout can put before the first byte. **Do not promise a signed-out speed gain:** `auth()` without a session cookie was local. Signed-out time to first byte was 262 ms against 257 ms (measured `2026-11-07`: two local production builds, Next 16, a Clerk development instance, medians of 20); the production network and instance were not measured.
- One wait remains outside the page. Clerk's middleware still runs on `/` to write the CSP, and a browser whose session token has expired gets a token refresh or a handshake redirect before any page renders (`gotchas.md`).

**Rejected:**

- **Redirecting signed-in visitors from `/`.**
  - In `proxy.ts` it is the path list § Sessions forbids.
  - On the page, it is the session read this rule removes.
  - On the client, the landing shows and then jumps.
- **A "Sign in" link beside a "Dashboard" link.** Two hrefs make a wrong guess cost something.

**The tests that pin it:** Add the cookie-label unit, the JavaScript-off landing and the two signed-in assertions first where missing.

- A source guard: nothing under `src/app/(public)/`, `src/app/layout.tsx` or any component the landing composes imports `@clerk/nextjs/server` or the session seam, calls `auth()` or `currentUser()`, or renders `<Show>`, and the root provider has no `dynamic`. When analytics is opted into the shared App Router, apply `product-analytics` § What binds for the additional source guard, regardless of where the component mounts or whether its project id is set.
- A unit test of the cookie parser: plain and suffixed names, `0`, empty, absent.
- In the public browser suite, `/` renders the landing with and without Clerk's cookies, and with JavaScript off, with no redirect. For example, a standalone static landing that loads no Clerk can assert no auth request with Clerk's cookies set. The header shows Sign in and the call to action without the cookie, and one link to the member home with it, in the first HTML as well unless the page is static or CDN-cached.
- In the authenticated suite (`authenticated-mile.md`):
  - signing in lands on the member home directly;
  - a signed-in visit to `/` stays on `/`;
  - a signed-out request to the member home lands on `/sign-in` with a `redirect_url`.

**Reason:** a stranger's first paint must not wait on Clerk or the database to decide what to show, when what it shows is the same for everyone. And a member gets one address that is theirs.

**Reopen:** never for the session read. A static or CDN-cached `/` reopens the nonce CSP, the server-read theme and the server-read member link. Taking `/` out of the middleware reopens "the nonce policy comes from Clerk's middleware" (`csp-and-variables.md § The CSP header`). Say which, in the product's declared shape.
