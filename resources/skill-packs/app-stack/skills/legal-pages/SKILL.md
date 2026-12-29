---
name: legal-pages
description: "Privacy policy, terms, a cookie banner, consent at sign-up, a public front door: legal pages drafted from what the code does, held to it by a test, with the owner's facts and sign-off."
---

# Legal pages: drafted from the code, held to it

**Draft legal pages from what the code collects, stores and sends.** A confident guess can promise a deletion the code does not perform. Build the pages alongside the product, with a test that fails when they diverge. The owner supplies facts only they have and approves the text. This method keeps legal text true; it is not legal advice. The owner, or their counsel, decides what the pages say.

## When it applies

- **Write the pages before the first stranger is asked for anything.** During the build, this includes a sign-up, an email address or a payment. The pages land with the public front door, and until then only the owner has the test site's address (for a SaaS, stage 8 of `app-lifecycle`). Before that, a placeholder behind each legal link says the text comes before launch and holds no sentence of policy, so it promises nothing the code must match.
- **Change the page in the change that alters what it describes.** This includes providers, analytics tags, cookies, retention jobs and model providers reading what people type. The page changes in the same change, never before it and never after.
- **Check pages against code at go-live and as intent at review.** Apply `release-gate` for the go-live check and `intended-vs-implemented` to read them as documented intent at review. Neither is where they are written.

## What binds

1. **Every sentence matches what the code does today.** Each claim traces to a table, a cookie, a script or a provider call, and nothing describes a tag, a job or a feature still to come. The policy names an analytics tool only in the change that adds its tag.
2. **Draft what the pages say about processing from an inventory of the code, never from a template.** List what is collected and from whom, where it is stored and for how long, and every provider it reaches, from:
   - the environment schema's providers and the server's outbound calls;
   - the Content-Security-Policy's origins, which name every third party a browser page may reach;
   - the tables that hold personal data, and what each column is for;
   - what a visit stores in the browser: a browser test reads the cookie jar, `localStorage`, `sessionStorage` and IndexedDB after every public page;
   - the scheduled jobs that delete or expire data;
   - what people type to an embedded agent, which reaches the model provider under its own retention terms.
3. **When another product by the same company already has legal pages, start from them.** Keep the company's boilerplate (controller, rights, supervisory authority, governing law, accounts, acceptable use, payment, liability) and rewrite everything about processing from this product's inventory. Without them, start from `references/sections.md`, the sections such pages share with every fact left as a placeholder, and `references/providers.md`, a dated block for each common provider.
4. **A unit test pins the pages to the code.** The policy's list of providers lives in code beside the pages, and the test fails when the code reaches a provider the list does not name, when an area the pages call unbuilt ships, or when a page still holds a `{{` placeholder.
5. **Sell only what runs.** Use the one launch list for the plan table, terms, policy and footer. Mark unbuilt capabilities *Coming soon*, test both flag states, and keep production billing off while any sold capability is unbuilt. Apply `release-gate` § The paid-launch check for the list and test.
6. **No page promises a deletion no job performs.** A retention period on the page needs the job that enforces it, idempotent and with no public endpoint; until it exists, the gap is logged in the backlog and the page promises nothing.
7. **Use only essential cookies unless the visitor accepts the others.** Read § Consent and cookie disclosure before adding a non-essential cookie or a tag that requires consent.
8. **Require express consent to the terms and policy at sign-up.** A new account accepts the terms and the policy before it exists, through the identity provider's own setting where it has one (on Clerk, *Require express consent to legal documents*, switched on by the owner; `clerk-production`). Each page carries its last-updated date.
9. **Publish a contact address only once the mailbox exists.** An address that bounces is worse than none. Where established in the EU or UK, the operator must provide an email address allowing rapid contact. The e-Commerce rules require it (Directive 2000/31/EC, Art. 5(1)(c); UK SI 2002/2013, reg. 6(1)(c)). Where selling to EU consumers, provide the geographical establishment address, a telephone number and email address before the consumer is bound. This applies wherever the operator is established (2011/83/EU, Art. 6(1)(c), amended by 2019/2161, also covering services paid for with personal data). Then the mailbox exists, and the number answers, before the front door is shared with anyone; elsewhere, ask counsel before showing the postal address alone (`environments`, optional feature switches).
10. **The pages are public and read no session.** Their text is the same for everyone, signed in or not, and every page links to them in its footer, the sign-up included. A paid plan that removes the product's branding takes off its promotion, never these links. Where each page carries its own copy of the footer, a test holds every copy to one canonical footer, and each legal link in it opens its page from every page (`ui-design`, `references/method.md`). Inside another vendor's client, where a link may open nothing, they are reached as that file's Vendor surfaces says: the vendor's open-link call, or the address to copy.
11. **Each page carries the content its kind requires, not only true sentences.** Rule 4's test proves accuracy, not coverage. Before the owner reads the text, check each page against its list:
   - **Privacy** (GDPR Art. 13, and Art. 14, with the categories of data and their source, for people whose data a member supplies): the controller, its representative and data protection officer where it has them, and how to reach each; each purpose with its legal basis, and the interest where that is legitimate interest; the recipients, processors named in the policy itself; transfers outside the EEA, the adequacy decision or the safeguards each relies on, and how to get a copy of the safeguards; retention by kind of data; the rights, withdrawing consent and complaining to the supervisory authority; whether any data is required, and what follows without it; automated decisions; children; and how changes are announced. Where it covers several kinds of people (members, people they invite, visitors), organise it by who is reading.
   - **Terms:** acceptable use, what the service does not promise, suspension and termination, liability, governing law, and changes.
   - **A processing agreement the product offers its customers:** every clause GDPR Art. 28(3) lists.

   Where the owner's other products have fuller pages, this one matches their depth (rule 3); `references/sections.md` has a section for each item.

## Consent and cookie disclosure

**Get consent before loading a tag that requires it.** Sign-in, theme and security cookies serve essential functions. Analytics, advertising and most chat widgets can add non-essential cookies. Show a consent banner for any non-essential cookie or other tag requiring consent. Load the tag and other non-essential resources only after acceptance. Make refusal as easy as acceptance and let visitors change their choice later from the footer.

**Disclose each cookie in the change that adds it.** Name who sets it, its purpose and its lifetime in the policy. Prove that nothing covered by consent loads before acceptance. Analytics runs without cookies by default. The owner decides with counsel whether a cookieless tag still requires a banner where the product is offered. Apply `product-analytics` for vendor settings and browser proof.

## What the owner does by hand

**Ask the owner for each fact and approval by name.** The agent drafts, inventories, writes the test and wires the links. These remain the owner's:

1. **Ask for the controller's full legal identity and addresses.** Get the legal entity's full name, its registered address and the address it operates from where that differs, and, where one exists, its company number. For a company registered for VAT, get its VAT number with the country prefix (checkable in VIES in the EU). Where the operator is established in the EU or UK, the e-Commerce rules require this identity easily, directly and permanently accessible, as on the legal pages or a notice every footer links to (Directive 2000/31/EC, Art. 5(1); UK SI 2002/2013, reg. 6(1)).
2. **Ask for a working email and any required telephone number.** Get an email address that receives mail, required in most cases, and a telephone number where the product sells to consumers in the EU, or is offered to them for personal data used beyond running it (rule 9).
3. **Confirm each provider's account, storage region and processing agreement.** For each provider the inventory found, confirm the account it runs under, the region its data is stored in, and whether its data processing agreement is in effect. Clerk's, Supabase's, Postmark's and Cloudflare's self-serve one take effect with the terms the account accepted; Railway's takes effect only once Railway executes [its DocuSign form](https://powerforms.docusign.net/0c38a448-eda3-4139-99d6-f9c0eef94154?env=na4&acct=c0c04fce-9579-4f79-b028-7a946a40077d&accountId=c0c04fce-9579-4f79-b028-7a946a40077d) (§ 14 of [its DPA](https://railway.com/legal/dpa)) after the owner signs it. Read any other provider's the same way. Signing is the owner's decision: recommend it before the provider processes personal data, and if the owner declines, record that, because that processing then has no agreement under GDPR Article 28. Data the product processes for a business customer reaches a provider that processes it on the product's behalf only once that provider's agreement binds (Art. 28(4)). A provider that acts as its own controller, as Microsoft says Clarity does, has no such agreement: the policy names it as a recipient acting as a controller, and counsel decides how the product's own role is described (`product-analytics`).
4. **Ask where the product is offered and which law governs.** Ask for the supervisory authority too.
5. **Ask how long each kind of data is kept.** The agent then builds the job the period needs (rule 6).
6. **Have the owner enable consent in the identity provider's dashboard.** Use its consent setting (rule 8).
7. **Have the owner read and approve the full text.** No URL a stranger is given serves the text before that approval.

Each rule's origin, the case that taught it, is in `receipts.md` beside this file; read it when a rule's edge is unclear.

## How you can tell it worked

The test fails for an unnamed provider; each page holds its kind's required content (rule 11); every public-page visit leaves only essential cookies and no stored browser id. Phone sign-up requires accepting the terms and policy first, and the owner approved the text with their own facts.

Related skills:

- `product-analytics` (cookieless analytics, and what changes when a cookie comes in)
- `app-lifecycle` (where the front door sits on the path)
- `release-gate` (the go-live check that the pages match the code)
- `intended-vs-implemented` (the pages read as documented intent at a review)
- `environments` (what is held about people, data that expires)
- `clerk-production` (the consent setting, the CSP)
- `ui-design` (what a screen may claim).
