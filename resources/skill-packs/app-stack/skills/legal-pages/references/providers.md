# Provider blocks for the privacy policy

**A provider's block is a dated reading, re-read before it ships.** Vendors change their agreements, regions and cookies without notice. Every fact below was read on the provider's own pages, or on the Data Privacy Framework (DPF) list, on 2026-12-08. Re-read each fact the policy relies on when it is older than the product's release, and correct the block here when a provider has changed.

**Include a block only for a provider the code reaches** (rule 2), and fill its placeholders from the product's own setup: the region chosen, the plan, the settings and what the code sends. A fact a provider's pages did not state says "not stated". Don't fill it from memory; read it from the product itself (its cookie jar, its dashboard) or ask the provider.

## How the blocks are used

- **The facts** feed `sections.md`: the processor list, transfers, retention and cookies, and the owner's checks in owner task 3.
- **The policy entry** is a draft line for "Who receives your data". Name the company, its country, its role and what it receives.
- **Transfers.** A US recipient certified under the DPF is covered by the Commission's adequacy decision for it (Implementing Decision (EU) 2023/1795), and the UK Extension covers UK transfers. A recipient that isn't certified relies on the EU standard contractual clauses (SCCs, Implementing Decision (EU) 2021/914) in its agreement. Name, for each transfer, the mechanism the provider's binding terms use for it, EU and UK separately, since some agreements differ for the UK (§ Netlify). Check the choice with counsel. The entries below name the DPF where the provider is certified, so adjust them where the terms say otherwise.
- **An agreement that needs a signature is in effect only once it binds** (owner task 3): PostHog's once the owner signs it, Railway's once Railway executes the form the owner submitted. Until then, the policy doesn't claim one, and data the product processes for a business customer doesn't reach that provider (GDPR Art. 28(4)).
- **An outside service that receives no personal data needs no processor entry**: an uptime monitor probing public endpoints, or a timestamp authority receiving only hashes it can't link to a person. Keep it in the provider list rule 4's test reads, marked with the reason, and describe it where the policy explains the feature. A status page that collects subscribers' email addresses does need one.

## Clerk: sign-in and accounts

- **Role:** processor.
- **Agreement:** the DPA is incorporated into the terms the account accepted; nothing to sign.
- **Transfers:** Clerk, Inc. is DPF-certified (EU-US, UK Extension, Swiss). Its DPA also incorporates the 2021/914 SCCs.
- **Where:** the United States, with no region to choose ("Regional data residency: Not offered").
- **Subprocessors:** listed on its trust centre.
- **Retention:** on termination, data is returned on request, otherwise deleted within 90 days. No period is stated for a live account; the product's own deletion of a user (rule 6) is what the policy can promise.
- **Sign-up protection:** a suspicious sign-up gets a Cloudflare Turnstile check in the browser, and Device Intelligence runs background checks there. Clerk doesn't state the signals either collects.
- **Cookies:** Clerk says they are required, cannot be turned off, and use `SameSite=Lax`.

| Name | Where | Purpose | Lifetime |
| --- | --- | --- | --- |
| `__session` | the product's domain | carries the short-lived session token | 60 seconds, refreshed about every 50 seconds while a page is open |
| `__client_uat` | the product's domain | records when the session last changed, to check it is still valid | not stated |
| `__client` | Clerk's sign-in host on the product's domain (`clerk.`), production only | the long-lived sign-in token (`HttpOnly`) | "browser dependent", per Clerk |
| `__clerk_handshake` | the product's domain | passes a session between hosts during a redirect | not persistent |
| `_cfuvid` | Clerk's sign-in host, set by Cloudflare | rate limiting | not stated |

A signed-out visit to a public page observed on `2026-10-22` (`clerk-production`) ended with `__client_uat`, and the same name with a suffix, on the product's host, plus `__cf_bm` and `_cfuvid` on Clerk's sign-in host. `__clerk_db_jwt` is set by development instances only and belongs in no production policy. Read the product's own cookie jar for each lifetime marked "not stated". Clerk's components also write `localStorage`, which an e-signature product's browser test found on `2026-12-08`: `__clerk_environment`, `__clerk_protect_pid` and `__clerk_protect_st:*`, with purposes Clerk doesn't state; the `protect` keys come with its sign-up protection. Read the product's own storage the same way (rule 2).

```markdown
- **Clerk, Inc.**, United States: sign-in and account management. It receives {{Clerk data: from the inventory, such as email address, name, sign-in method, IP address and browser details; with its sign-up challenge or Device Intelligence on, "and device and browser signals it uses to stop automated sign-ups"}}. Clerk is certified under the EU-US Data Privacy Framework, and our agreement with it includes the EU standard contractual clauses.
```

Sources, read 2026-12-08: [DPA](https://clerk.com/legal/dpa), [DPF notice](https://clerk.com/legal/dpf), [DPF entry](https://www.dataprivacyframework.gov/participant/2718), [security](https://clerk.com/security.md), [subprocessors](https://trust.clerk.com/), [how Clerk works](https://clerk.com/docs/guides/how-clerk-works/overview.md), [cookies](https://clerk.com/docs/guides/how-clerk-works/cookies), [terminology](https://clerk.com/docs/guides/development/sdk-development/terminology).

### Google sign-in, through Clerk

- **Role:** Google is its own controller of the Google account. The product receives, at the person's request, what the scopes allow.
- **What the default scopes return:** a unique, never-reused account id (`sub`), always. The email address and whether Google verified it, with `email`. The name and profile picture with `profile`, "never guaranteed to be present", and possibly the given and family names and locale. A Google Workspace domain (`hd`) for accounts in one.
- **Scopes:** Google pre-fills the scopes Sign-In needs among the non-sensitive ones, and an app using only those gets the simpler brand verification. Clerk's page doesn't say which scopes it requests: read them from the consent screen of the product's own Google client.
- **Google's review of the policy:** the policy says how the app accesses, uses, stores and shares Google user data (`clerk-production`, the production instance).
- **Transfers:** Google LLC is DPF-certified.

```markdown
- **Signing in with Google.** If you choose to, Google shares with us {{Google data: from the scopes on the consent screen, such as your Google account id, email address, whether Google verified it, your name and profile picture}}. {{Google use and sharing: from the code, how the app uses, stores and shares this data, as Google's review requires; for sign-in only, "We use it to create your account and sign you in, and call no other Google service." Add each other use, such as showing your name and picture to other members of a shared workspace, and, only where true, that it is never used for advertising, sold or used to train AI models}} {{Google retention: the account's deletion path (rule 6)}}. Google's own use of your account is covered by Google's privacy policy.
```

Sources, read 2026-12-08: [OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect), [scopes](https://developers.google.com/identity/protocols/oauth2/scopes), [brand verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification), [Sign in with Google best practices](https://developers.google.com/identity/siwg/best-practices), [verification help](https://support.google.com/cloud/answer/13463073), [Clerk's Google connection](https://clerk.com/docs/guides/configure/auth-strategies/social-connections/google).

## Supabase: the database

- **Role:** processor.
- **Agreement:** the DPA forms part of the terms the account accepted. Accepting them "shall have the same effect as signing the SCCs" (§ 12.2); nothing to sign.
- **Transfers:** Supabase isn't on the DPF list. Its DPA incorporates the 2021/914 SCCs, with UK and Swiss addenda.
- **Where:** the project's region, chosen at creation. The database and its backups stay there (§ 6.1). EU regions: Ireland (`eu-west-1`), Paris (`eu-west-3`), Frankfurt (`eu-central-1`) and Stockholm (`eu-north-1`). London and Zurich are offered and are outside the EU. Supabase's residency FAQ lists what it processes outside the project's region: account and billing data, support, telemetry and logs, and CDN caching.
- **Subprocessors:** a PDF linked from its subprocessor page.
- **Retention:** deleted within 30 days of a project's or account's deletion. System logs are kept up to 365 days (§ 11.2). Database backups are kept for the backup window of the project's plan and settings, not inferred from the backups listed so far (`supabase-production`), and for Storage they hold only the objects' metadata, not the files (read `2026-12-04`).
- **Cookies:** none. On this stack no browser talks to the database (`supabase-production`).

```markdown
- **Supabase, Inc.**, United States: hosts our database in {{Supabase region: the project's region, from its dashboard}}. It stores {{database data: the tables and columns that hold personal data, from the inventory}}{{Supabase Storage: if the product keeps files there, the kinds it keeps, from the upload flows, the files the app generates, the buckets and their retention}}. Our agreement with it includes the EU standard contractual clauses.
```

Sources, read 2026-12-08: [DPA](https://supabase.com/legal/dpa), [residency and transfers FAQ](https://supabase.com/legal/privacy-resources/data-residency-and-transfers-faq), [regions](https://supabase.com/docs/guides/platform/regions), [subprocessors](https://supabase.com/legal/customer-resources/subprocessor-list).

## Railway: the app host

- **Role:** processor.
- **Agreement: only once signed.** The customer submits the DocuSign form named in § 14, and the DPA binds once Railway executes it (owner task 3).
- **Transfers:** Railway Corporation is DPF-certified (EU-US, UK Extension, Swiss). Its DPA also incorporates the 2021/914 SCCs.
- **Where:** the region chosen for each service: EU West (Amsterdam), US West, US East or Singapore. The DPA names the United States as the primary place of processing (§ 9.1). A Railway employee said on its forum on 2026-11-13 that every log (runtime, build, deploy and HTTP) is stored in US West, whatever the region. That reply is not a legal page.
- **Subprocessors:** its trust centre shows logos without locations. The DPA's Exhibit C also names Google Cloud.
- **Retention:** no period stated. On termination, the customer chooses return or deletion (§ 12), and data is purged or anonymised when the account is deleted.
- **Cookies:** none on the product's site.

```markdown
- **Railway Corporation**, United States: runs our application in {{Railway region: from each service's settings}}. It processes {{Railway data: what passes through the app server and its logs, from the inventory}}. Railway's logs are kept in the United States. Railway is certified under the EU-US Data Privacy Framework{{Railway agreement: only once the owner has signed it and Railway has executed it, ", and our signed agreement with it includes the EU standard contractual clauses"}}.
```

Sources, read 2026-12-08: [DPA](https://railway.com/legal/dpa), [DPF entry](https://www.dataprivacyframework.gov/participant/2913), [regions](https://docs.railway.com/deployments/regions), [subprocessors](https://trust.railway.com/item/subprocessors), [forum reply on logs](https://station.railway.com/questions/processing-and-remote-access-countries-f-dc86f4ec).

## Netlify: the app host

- **Role:** processor.
- **Agreement:** the DPA (last updated 2026-12-04) forms part of the self-serve and enterprise agreements; nothing to sign.
- **Transfers:** Netlify, Inc is DPF-certified (EU-US, UK Extension, Swiss). Its DPA relies on the DPF for EU and Swiss transfers, with the 2021/914 SCCs as fallback, and on the UK's IDTA for UK transfers.
- **Where:** processing may happen outside the EEA. Functions run in Ohio by default. Frankfurt, Ireland and London can be chosen on Pro and Enterprise plans, and Paris and Milan through support. The docs don't say whether that region also covers the CDN, edge functions, blob storage or logs.
- **Subprocessors:** in its trust centre, mostly in the United States.
- **Retention:** deleted within 90 days of termination. CDN logs are kept 30 days online and up to 13 months archived. Platform logs are kept 90 days online and a year offline, and security logs 365 days online and up to 6 years archived.
- **Cookies:** none by default. Split testing sets `nf_ab`, and new projects can't add split testing since 2026-08-26.

```markdown
- **Netlify, Inc.**, United States: hosts our site and runs our application, with server functions in {{Netlify functions region: from the site's settings}}. It processes {{Netlify data: what passes through the site and its logs, from the inventory}}. Netlify is certified under the EU-US Data Privacy Framework{{Netlify UK: where a transfer is subject to UK GDPR, "; for transfers under UK data protection law, our agreement with it uses the UK's International Data Transfer Agreement"}}.
```

Sources, read 2026-12-08: [DPA](https://www.netlify.com/pdf/netlify-dpa.pdf), [DPF entry](https://www.dataprivacyframework.gov/participant/6208), [functions region](https://docs.netlify.com/build/functions/configuration/), [trust centre](https://www.netlify.com/trust-center/), [split testing](https://docs.netlify.com/manage/monitoring/split-testing/).

## Postmark: transactional email

- **Role:** processor. The contracting party is AC PM LLC, part of ActiveCampaign.
- **Agreement:** the DPA takes effect with the terms the account accepted; nothing to sign. Accounts opened on or after 2024-12-10 have one dated 2025-11-17, and older accounts one dated 2022-05-03.
- **Transfers:** ActiveCampaign, LLC is DPF-certified (EU-US, UK Extension, Swiss), with AC PM LLC covered. The DPA also incorporates the 2021/914 SCCs.
- **Where:** the United States: a data centre outside Chicago, and AWS. No EU servers are offered or planned.
- **Subprocessors:** listed on its EU privacy page.
- **Retention:** message content, events and metadata are kept 45 days by default, or 7 to 365 days with the retention add-on on some paid plans. Aggregate statistics, hard bounces and spam complaints are kept indefinitely: a bounced address stays on file. The older DPA says data is deleted within 30 days of termination.
- **Cookies:** none on the product's site.

```markdown
- **AC PM LLC (Postmark)**, United States: sends our account and service email. It receives {{email data: from the templates and the send calls, the recipient's address, each message's content, any attachments and reply-to address}}, and keeps messages for {{Postmark retention: the account's setting, 45 days by default}}. It keeps a record of addresses that bounced or reported a message as spam. Postmark's parent company is certified under the EU-US Data Privacy Framework.
```

Sources, read 2026-12-08: [DPA](https://postmarkapp.com/dpa), [DPF entry](https://www.dataprivacyframework.gov/participant/4495), [EU privacy and subprocessors](https://postmarkapp.com/eu-privacy), [retention add-on](https://postmarkapp.com/support/article/how-does-the-retention-add-on-work).

## Cloudflare: DNS, proxy and bot protection

- **Role:** processor.
- **Agreement:** the DPA (v6.4, effective 2026-04-03) forms part of the self-serve agreement; nothing to sign.
- **Transfers:** Cloudflare, Inc. is DPF-certified (EU-US, UK Extension, Swiss). Its DPA also incorporates the 2021/914 SCCs.
- **Where:** its global network. Choosing regions needs the Data Localization Suite, an Enterprise add-on. Without it, data from cookies is processed in a US data centre.
- **Subprocessors:** listed on its GDPR page.
- **Retention:** no period stated. Data is kept until the agreement ends or it is no longer needed, then deleted or returned.
- **Cookies:** set on the product's own domain only when that domain is proxied through Cloudflare and the feature is on. Cloudflare calls them strictly necessary.

| Name | Feature | Purpose | Lifetime |
| --- | --- | --- | --- |
| `__cf_bm` | Bot Fight Mode, Bot Management | bot score; encrypted, not linked to the site's user ids | 30 minutes of inactivity |
| `cf_clearance` | challenges | proves a challenge was passed | not stated |
| `_cfuvid` | rate limiting that tells apart users behind one IP | rate limiting | not stated |

Cloudflare's cookie page lists the rest (load balancing, waiting rooms, Always Online). A proxied Clerk sign-in host carries Cloudflare's cookies even when the product's own domain doesn't (§ Clerk).

```markdown
- **Cloudflare, Inc.**, United States: runs our domain's DNS{{Cloudflare proxy: if traffic is proxied, or reaches the app through a Cloudflare Tunnel, "and passes our traffic through its network, protecting it from abuse"}}. It processes {{Cloudflare data: IP addresses and request details, from the proxied hosts}}. Cloudflare is certified under the EU-US Data Privacy Framework.
```

Sources, read 2026-12-08: [DPA](https://www.cloudflare.com/cloudflare-customer-dpa/), [DPF entry](https://www.dataprivacyframework.gov/participant/5666), [Data Localization Suite](https://developers.cloudflare.com/data-localization/), [subprocessors](https://www.cloudflare.com/gdpr/subprocessors/), [cookies](https://developers.cloudflare.com/fundamentals/reference/policies-compliances/cloudflare-cookies/).

## Stripe, through Clerk Billing: payments

- **Role:** processor for payments, and **its own controller** for fraud prevention, anti-money-laundering and identity checks, and product development. Clerk Billing uses the product's own linked Stripe account; Clerk is not the merchant of record.
- **Agreement:** the DPA (last updated 2026-09-28) is incorporated by reference into the Stripe Services Agreement; nothing to sign.
- **Transfers:** Stripe, LLC is DPF-certified (EU-US, UK Extension, Swiss). The SCCs apply through a separate Data Transfers Addendum.
- **Where:** transfers go to Stripe, LLC in the United States, and onward globally. No EU option is stated.
- **Subprocessors:** its service-providers page.
- **Retention:** fraud signals are kept as long as they are useful for fraud prevention and security. No period is stated.
- **Cookies:** Stripe.js uses essential cookies only. Stripe lists `__stripe_mid` (one year) and `__stripe_sid` (30 minutes) under Stripe's own checkout domain. Whether Clerk's checkout puts them on the product's domain is not stated: read the cookie jar after a test checkout. Advanced fraud signals can be turned off (`advancedFraudSignals: false`).

```markdown
- **Stripe, LLC**, United States: processes payments for our paid plans. It receives {{Stripe data: billing name, email, card details entered on its form and billing address, from the checkout}}. {{card handling: if card details go only to Stripe's own form, "We never see your full card number."}} Stripe also uses this data as its own controller to prevent fraud and meet its legal obligations; see Stripe's privacy policy. Stripe is certified under the EU-US Data Privacy Framework.
```

Sources, read 2026-12-08: [DPA](https://stripe.com/legal/dpa), [DPF entry](https://www.dataprivacyframework.gov/participant/10014), [service providers](https://stripe.com/legal/service-providers), [Stripe.js cookies](https://docs.stripe.com/js/appendix/cookies), [cookie settings](https://stripe.com/cookie-settings), [fraud signals](https://docs.stripe.com/disputes/prevention/advanced-fraud-detection), [Clerk Billing](https://clerk.com/docs/guides/billing/overview).

## Microsoft Clarity: behaviour analytics

- **Role: its own controller.** Microsoft says Clarity "operates as a data controller". So there is no processing agreement, and the policy names Microsoft as a recipient acting as a controller (owner task 3). EU customers contract with Microsoft Ireland Operations Limited.
- **Transfers:** Microsoft Corporation is DPF-certified. Microsoft Ireland has SCCs with Microsoft Corporation.
- **Where:** Microsoft Azure. No region is stated.
- **Subprocessors:** not stated, which fits its controller role.
- **Retention:** recordings are kept 30 days, labelled or favourited ones 9 months, and heatmaps and click data 9 months. A random sample of recordings is kept up to 9 months.
- **Cookies:** none with the project's cookies switched off, the setup `product-analytics` requires. Clarity then sets nothing until it receives a consent signal, and each page view becomes a separate session. With cookies on, it sets the following, which Microsoft calls non-essential, so they need consent (§ Consent and cookie disclosure). It states no lifetimes: read them from the browser test.

| Name | Set on | Purpose |
| --- | --- | --- |
| `_clck` | the product's domain | user id and preferences |
| `_clsk` | the product's domain | joins page views into one recording |
| `CLID`, `MUID`, `ANONCHK`, `MR`, `SM` | Microsoft's domains | Microsoft lists advertising, site analytics and other operational purposes |

```markdown
- **{{Clarity entity: Microsoft Ireland Operations Limited for an EU account; for a UK or other account, the entity Clarity's terms name}} (Microsoft Clarity)**, acting as its own controller: records how visitors use {{Clarity pages: the tagged pages}}: clicks, scrolling and page addresses, without cookies {{Clarity consent: "unless you accept analytics cookies", if a banner offers them}}. Microsoft keeps recordings for 30 days, and some for up to 9 months. See Microsoft's privacy statement.
```

Sources, read 2026-12-08: [FAQ](https://learn.microsoft.com/en-us/clarity/faq), [DPF entry](https://www.dataprivacyframework.gov/participant/6474), [cookies](https://learn.microsoft.com/en-us/clarity/setup-and-installation/clarity-cookies), [consent mode](https://learn.microsoft.com/en-us/clarity/setup-and-installation/consent-mode), [data retention](https://learn.microsoft.com/en-us/clarity/setup-and-installation/data-retention), [sample disclosure](https://learn.microsoft.com/en-us/clarity/setup-and-installation/privacy-disclosure).

## PostHog: product analytics

- **Role:** processor.
- **Agreement: only once signed.** The page on its site is a rendering, "not binding on its own". The binding DPA is generated in the PostHog app and signed through PandaDoc, on any plan (owner task 3).
- **Transfers:** PostHog Inc is DPF-certified (EU-US, UK Extension, Swiss). Its DPA also incorporates the 2021/914 SCCs, Module 2.
- **Where:** the data centre chosen at sign-up: US Cloud, or EU Cloud in Frankfurt. The DPA says processing also happens in the United States and elsewhere.
- **Subprocessors:** its subprocessor page. The AI ones apply only with AI features on.
- **Retention:** events are kept a year on the free plan. Paid plans opened since 2026-11-05 default to 2 years, and older paid plans keep 7. Recordings are kept 30 days on the free plan and 90 days pay-as-you-go, longer on higher packages.
- **Cookies and storage:** none with `cookieless_mode: 'always'` and *Enable cookieless tracking* on in the project, the setup `product-analytics` requires. By default, PostHog stores the visitor's id and session id in `localStorage` and in the cookie `ph_<project token>_posthog`, kept 365 days across subdomains, which needs consent.

```markdown
- **PostHog Inc.**, {{PostHog region: "EU Cloud, Frankfurt" or "US Cloud", from the project}}: counts how visitors move through {{PostHog pages: the tagged pages}}. It receives {{PostHog data: the events the code sends and the page addresses}}. {{PostHog storage: with the cookieless setup `product-analytics` requires, "It stores nothing on your device and counts visitors with a hash it computes on its own servers"; otherwise what the deployed settings store for each consent choice, as the browser test observed it, and the consent that gates it}} PostHog is certified under the EU-US Data Privacy Framework.
```

Sources, read 2026-12-08: [DPA](https://posthog.com/dpa), [terms](https://posthog.com/terms), [DPF entry](https://www.dataprivacyframework.gov/participant/2915), [GDPR](https://posthog.com/docs/privacy/gdpr-compliance), [subprocessors](https://posthog.com/subprocessors), [persistence](https://posthog.com/docs/libraries/js/persistence), [data collection](https://posthog.com/docs/privacy/data-collection), [event retention](https://posthog.com/blog/events-data-retention-update), [recording retention](https://posthog.com/docs/session-replay/recording-retention).

## Anthropic: embedded agents

- **Role:** processor for what the product sends to the API: what people type to an embedded agent, and the data the agent reads (rule 2).
- **Agreement:** the DPA (effective 2025-02-24) is incorporated into the Commercial Terms; nothing to sign.
- **Transfers:** Anthropic isn't on the DPF list. Its DPA incorporates the 2021/914 SCCs, with UK and Swiss addenda.
- **Where:** no EU option. Inference runs anywhere by default, or in the United States when set (`inference_geo: "us"`), and data at rest is stored in the United States.
- **Subprocessors:** its trust centre.
- **Retention:** two of Anthropic's pages differed on 2026-12-08. The API docs say prompts and outputs aren't kept by default, except on its covered models, which keep them 30 days. The privacy centre says they are deleted within 30 days. Both say content flagged for a usage-policy review is kept up to 2 years. The privacy centre adds safety classification scores, kept up to 7 years. Batches are kept 29 days, and files uploaded through the Files API until deleted. For messages alone, the policy can promise 30 days at most, plus the flagged-content exception.
- **Cookies:** none on the product's site.

```markdown
- **Anthropic, PBC**, United States: provides the AI model behind {{agent feature: the feature's name}}. It receives {{Anthropic data: from the payloads of each API the product calls, such as what you type to the agent, the data its tools read, and any files uploaded}}. {{Anthropic retention: from the APIs the product uses. For messages alone, "Anthropic deletes it within 30 days, except content flagged for a usage-policy review, which it keeps up to 2 years". Uploaded files, batches and managed sessions add their own periods and the product's deletion of them (`embedded-agents`)}}. Our agreement with it includes the EU standard contractual clauses.
```

Sources, read 2026-12-08: [DPA](https://www.anthropic.com/legal/data-processing-addendum), [data residency](https://platform.claude.com/docs/en/manage-claude/data-residency), [API retention](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention), [privacy centre retention](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data), [subprocessors](https://trust.anthropic.com/subprocessors).

## Not established on 2026-12-08

Read these from the product itself, or ask the provider, before the policy states them:

- the lifetimes of Clerk's `__client_uat`, Cloudflare's `cf_clearance` and `_cfuvid`, and every Clarity cookie;
- whether Clerk Billing's checkout sets Stripe's cookies on the product's domain;
- whether Netlify's functions region also covers its CDN, edge functions, blob storage and logs;
- a Railway legal page on where logs are kept (only a forum reply says so);
- the SCC modules in Stripe's Data Transfers Addendum;
- the full text of Clarity's terms, which load only in a browser.
