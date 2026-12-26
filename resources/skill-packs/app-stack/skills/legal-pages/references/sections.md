# Common sections for privacy policies and terms

**Start with the company's existing legal pages when it has them.** Rule 3 of the `legal-pages` skill takes precedence. Keep the approved wording that still applies and use this library to fill gaps or draft sections for a new operator.

**Assemble each page from the sections that apply, in the order below.** Use the headings and the text inside the fenced blocks. Adapt the text to the service, repeat rows or reader groups as needed, and delete optional lines, rows and blocks for things the product doesn't have. Check the finished pages against rule 11, including required topics where the answer is that an activity does not happen.

**Fill every placeholder from the inventory or the owner's facts.** Under rule 2, trace data and its uses to the schema, browser storage, calls and settings in the deployment the notice covers. Use the owner's facts from § What the owner does by hand for the legal entity, working contact details, applicable law and courts, and other facts that code cannot establish. Have the owner or counsel confirm legal bases, safeguards and terms. Under rule 4, test the published pages for leftover placeholder delimiters and compare their provider list with the code.

**Have the owner or counsel approve the completed pages before publication.** This library was written for operators established in the EU or UK. Elsewhere, have the owner's counsel adapt it. The library is not legal advice. Approval is owner task 7. These sections were generalised on 2026-12-08 from two live products' pages, a live Q&A product and a remote-control product.

## Privacy policy

### Who is responsible

Use the registered address and add the establishment address if different and applicable. Include the representative or data protection officer line where there is one. Confirm each contact route with the owner.

```markdown
{{operator legal name}} is the controller for the personal data covered by this policy. This means we decide why and how that data is used.

Registered address — {{registered address}}

{{establishment address: from the owner, if different and applicable}}

For questions about your personal data, email us at {{contact email}} or write to us at the address above.

{{privacy representative and officer contacts: from the owner, give the representative's identity and contact details and the data protection officer's contact details where applicable}}
```

### Who this policy covers

Match each group to a way people actually encounter the service. Members who sign up, people a member invites or adds, and visitors to public pages are possible groups. Drop groups the service doesn't have. If the operator handles some data for a business customer acting as controller, make the boundary clear and confirm the wording with counsel.

```markdown
This policy explains what personal data we use, why we use it, how long we keep it and what you can ask us to do with it.

{{reader groups: from sign-up, invitations, public pages and other entry points in the inventory, describe who this policy covers and how each group encounters the service}}

{{scope of controller role: from the inventory and the owner, explain any data handled on a customer's instructions and who answers questions about it}}
```

### What we collect and why

Use one subheading per group, with one row per data category and purpose. Give each purpose its own legal basis. Where that basis is legitimate interest, name the concrete interest pursued and who pursues it. Confirm the basis with the owner or counsel for each row, including any additional condition for special-category data.

Describe processing that happens even if the data is never saved. Separate data on a person's device, data sent or used in transit, data kept by the operator and data a provider keeps. Check the actual settings, request payloads and enabled routes before saying where a distinction applies. Include optional processing, such as analytics, in the group that encounters it.

For data from someone other than the person it concerns, add the source and say if it was publicly accessible. Under GDPR Art. 14, give the person the information within a reasonable time and at most one month after collection, or sooner if first contact or first disclosure comes earlier. Have counsel assess any exception that applies to the actual flow. Someone who only receives an email from the service gets the notice at that first contact. The email links this policy for the operator's own processing. Where the sending customer controls the data, the notice is the customer's to give: the email names the customer and carries the notice or link the customer supplies.

```markdown
#### If you sign up or use an account

| Data | Why we use it | Legal basis | Legitimate interest, where applicable |
| --- | --- | --- | --- |
| {{member data: name the fields from sign-up, forms, account records and service calls}} | {{member purpose: explain from the code what these fields let us do and what triggers their use}} | {{member legal basis: use the confirmed basis for this purpose}} | {{member legitimate interest: state the specific interest from the owner's assessment, where applicable}} |

#### If a member invites you or adds your details

| Data | Where it comes from | Why we use it | Legal basis | Legitimate interest, where applicable |
| --- | --- | --- | --- | --- |
| {{indirect data: list the categories received through the invitation, import or other intake path}} | {{indirect source: identify who supplied the data or where it came from and say if it came from a publicly accessible source}} | {{indirect purpose: trace what we do with these details, including any contact we make}} | {{indirect legal basis: use the confirmed basis for this purpose}} | {{indirect legitimate interest: state the specific interest from the owner's assessment, where applicable}} |

#### If you visit a public page

| Data | Why we use it | Legal basis | Legitimate interest, where applicable |
| --- | --- | --- | --- |
| {{visitor data: list the fields and identifiers actually received from public requests and deployed scripts, subject to the choices that enable them}} | {{visitor purpose: explain from the code and settings what the request or script uses the data for}} | {{visitor legal basis: use the confirmed basis for this purpose}} | {{visitor legitimate interest: state the specific interest from the owner's assessment, where applicable}} |

{{processing and storage boundaries: where useful to the reader, describe from the code, logs and provider settings what stays on the device, what is handled in transit, what is kept and by whom, and which actions or settings make that happen}}
```

### Who receives your data

Assemble the processor list from the provider inventory in code and keep the names in the policy itself. Draft each entry from its block in `providers.md`, beside this file, and re-read any fact dated before the product's release. Match each data flow to the verified role of the recipient, since a provider may act on the operator's instructions for one purpose and determine its own purposes for another. Keep processors, independent controllers and services that receive no personal data apart. A processing agreement's sub-processor list holds only the processors that receive the customer's data, which can be fewer than this list. Explain any disclosure to other users or to the public in terms of who can see what.

```markdown
A processor handles personal data on a controller's instructions.

{{named processor list: use the code inventory and any available companion provider blocks, giving each processor's name, role, data it receives and when it receives it}}

{{independent controller recipients: from actual disclosures and confirmed roles, name the recipients that decide how to use the data for their own purposes, what they receive and why, and how to find their privacy information where available}}

{{other recipients: from sharing, publishing and disclosure flows, say which data is visible to other users, business customers, public audiences or authorities and in what circumstances}}
```

### International transfers and safeguards

Check storage and access, including remote access and onward transfers. For UK processing, describe restricted transfers under UK rules as well as any EU GDPR transfers that apply. Check each destination and mechanism with the owner or counsel. If no such transfer takes place, state the verified outcome and remove the table and safeguards line.

```markdown
{{transfer summary: state from confirmed provider regions and access paths whether the personal data in this policy goes outside the European Economic Area (EEA) or, for UK processing, outside the UK}}

| What is transferred and why | Recipient and destination | How the transfer is protected |
| --- | --- | --- |
| {{transferred data and purpose: from the application and provider data flows}} | {{transfer recipient and destination: use the verified recipient, country or international organisation and any relevant remote access}} | {{transfer mechanism: give the applicable adequacy decision or its absence and the actual safeguards or other lawful transfer ground confirmed for this transfer}} |

{{access to safeguards: explain how to obtain a copy of the applicable safeguards or where to find them, using the confirmed source or contact route}}
```

### How long we keep it

Use one row per kind of data. Distinguish account records, content, logs, backups and billing records wherever their rules differ. Give the period and what starts it, or a specific criterion when no fixed period can be given. Confirm any legal retention obligation with the owner or counsel. An expiry field or a planned job cannot support a deletion promise. Apply rule 6 to the actual deletion path and cover provider-held copies where they have a different lifecycle. Where data is held for a business customer, say whose choice ends it: the customer's deletion, or the operator's period.

```markdown
| Kind of data | How long it is kept | What happens afterwards |
| --- | --- | --- |
| {{retention category: identify the record or copy from the inventory}} | {{retention period or criterion: use the actual job, deletion trigger or provider lifecycle, plus the confirmed legal requirement where applicable}} | {{end of retention: say from the code or provider settings what is deleted, anonymised or kept and what exceptions apply}} |

{{account deletion and retained records: give the available steps from the account flow or verified request process, explain what closure removes and identify any records or copies kept afterwards and why}}
```

### Cookies and browser storage

Use the browser checks in rule 2 to build the table. Include browser storage and tags that require consent even where no cookie is set. Check the routes, signed-in states and choices that trigger writes or requests. Follow the skill's consent and cookie disclosure rules and verify both refusal and withdrawal before describing them.

```markdown
{{browser storage summary: describe the kinds of storage used and where they apply, from the browser inventory and deployed settings, or state the verified absence of storage}}

| Name | Set by | Purpose | Lifetime |
| --- | --- | --- | --- |
| {{storage name: use the observed cookie name or storage key and identify the storage type}} | {{storage setter: identify the operator or third party that writes it}} | {{storage purpose: describe what it does, when it is set and whether it is essential or consent-based, as verified}} | {{storage lifetime: give the observed expiry, renewal or removal behaviour from configuration and browser checks}} |

{{browser choices: from the actual controls, explain how to refuse or withdraw consent and what happens if a needed item is blocked or cleared}}

{{analytics without browser storage: if used, describe from the deployed script and settings what is sent, when and under what choice, including the limits of any masking or identifier settings}}
```

### Security

Use safeguards the product can stand behind. Keep explanations readable and state the boundaries where a safeguard protects only certain copies, connections or parts of the service.

```markdown
{{security measures and limits: describe the relevant protections from code and deployed settings, such as who can access records and where encryption applies, including any material limits readers should know about}}
```

### Your rights

For UK processing, include the operator's own complaint route: a controller must make complaints easy to submit and acknowledge each within 30 days (Data Protection Act 2018, s. 164A, in force since 19 June 2026, read 2026-12-08). The route to the supervisory authority stays open alongside it.

```markdown
You have the following rights under data protection law. Some depend on why and how we use your data.

- Access. Ask whether we use personal data about you, what we use it for and for a copy of it.
- Rectification. Ask us to correct inaccurate personal data or complete information that is incomplete.
- Erasure. Ask us to delete your personal data where the right applies. The law may allow or require some records to be kept, for example to meet a legal obligation or defend a legal claim.
- Restriction. Ask us to limit how we use your personal data in certain circumstances, for example while its accuracy is checked.
- Objection. Object to use based on legitimate interests or a public task on grounds relating to your situation. You can object to direct marketing at any time, including profiling related to that marketing.
- Portability. Ask for the personal data you gave us in a structured, commonly used and machine-readable format when we use it by automated means on the basis of consent or a contract. You can ask us to send it directly to another organisation where technically possible.
- Withdrawal of consent. Where we rely on consent, you can withdraw it at any time. Withdrawal leaves the lawfulness of use before withdrawal unchanged.

To exercise a right or withdraw consent, write to {{contact email}} and tell us what you want to do. We may ask for information reasonably needed to verify your identity. {{rights request instructions: give any verified self-service route and the minimum details needed to locate records, including any practical limits for records with no account identifier}}

{{processor-held data: where we hold data for a business customer, "If we hold your data for an organisation that uses our service, ask that organisation first. We will pass your request on and help it respond."}}

We respond without undue delay, normally within one month under the applicable law. Where the law allows more time because of the complexity or number of requests, we will tell you within that first month, explain why and take up to two further months. Requests are generally free of charge.

{{complaints to us: where applicable, use the owner's complaints process to explain how to submit a data protection complaint and when we acknowledge it}}

You can complain to {{supervisory authority}}. You may also have the right to complain to the authority where you usually live, where you work or where the alleged infringement took place. {{supervisory authority complaint route: use the official complaint instructions confirmed by the owner}}
```

### Whether you must give us data

Distinguish information the law requires, data required by or to enter a contract, and optional data. Use the actual validation and service behaviour to explain the consequence for each required item.

```markdown
| Information | When it is required | What happens if you do not give it to us |
| --- | --- | --- |
| {{required data: identify the field or group of fields from the form or intake flow}} | {{requirement and reason: use the owner-confirmed legal or contractual requirement, or say it is needed to enter a contract or is optional}} | {{consequence of withholding: say from the actual flow what you can still do and what you cannot do without it}} |
```

### Automated decisions

Check whether any decision is made solely by automated processing, including profiling, and has a legal or similarly significant effect. Trace where a person can meaningfully change the outcome. Have counsel confirm which rules apply in the markets served. Use the first line if no such decisions occur. If they do, replace that line with the second paragraph.

```markdown
{{no significant solely automated decisions: if confirmed from the inventory and decision paths, say we make no solely automated decisions about you that have legal or similarly significant effects}}

{{significant solely automated decisions: explain the decision, data used, meaningful information about how it is reached, its significance and likely consequences, the applicable legal basis and safeguards, and how to request human review, give your view or challenge it}}
```

### Children

Match the actual audience and age rules to the terms. If children may use the service or have their details supplied by someone else, explain how this works. Confirm relevant age thresholds and any parental authorisation with counsel.

```markdown
{{children and the service: use the owner's eligibility rules and verified flows to say whether and how children can use the service, how their data is handled, and whether and how parental authorisation is obtained where required}}

If you have questions about a child's personal data or believe it was supplied without permission where permission was required, please contact us at {{contact email}}.
```

### Changes to this policy

```markdown
We may update this policy. The last-updated date shows when the text last changed. {{privacy change notices: say from the verified notice process how and when affected people will hear about material changes, including notice before data is used for a new purpose}}

Last updated {{privacy last-updated date: use the date of the approved policy revision}}
```

## Terms of service

### Who you are contracting with

Use the owner's verified company and VAT details where applicable. Add the establishment address in Contact where needed. Define the service by what is available to the customer.

```markdown
These terms are an agreement between you and {{operator legal name}} ("we", "us"), registered at {{registered address}}. They cover your use of {{service name and description: use the owner's public name and a short description of what the service does today}} (the "service").

Company number — {{company number}}

VAT number — {{VAT number with country prefix}}
```

### Accounts and who may use the service

```markdown
{{account and eligibility rules: match the actual sign-up and guest flows, identify who needs an account, give the owner's approved age and permission requirements, and say when users are asked to accept these terms}}

If you create an account, give accurate account details and keep them up to date. Keep your sign-in details secure. Tell us promptly if you think someone else is using your account without permission.

If you accept these terms for an organisation, you must have authority to do so. {{organisation account responsibilities: where applicable, describe who controls membership and access and who is responsible for use under the organisation's account, based on the implemented roles}}
```

### Acceptable use

```markdown
Use the service lawfully and only where you have permission to act. The following uses are prohibited.

- Use the service to harass, threaten or defame anyone, or to send unlawful material.
- Share content you have no right to share or use another person's personal data unlawfully.
- Access another person's account, data or resources without permission, or evade a suspension or an applicable usage limit.
- Disrupt the service, overload it or interfere with anyone else's use.
- Resell the service or present it as your own without our permission.

{{sender duties: where members send invitations, documents or messages to other people, that they have the authority and a lawful reason to contact them, and that the details they give are accurate}}

{{additional use limits: add only restrictions the owner applies to capabilities the service actually offers}}
```

### Your content

Use this block if users can supply content. Match any permission to the specific operations the service needs, including the audiences who can see the content and any processing described in the privacy policy.

```markdown
You keep the rights you have in content you submit. You must have the rights and permissions needed to submit it and to grant us the permission below.

You give us non-exclusive permission to use your content only as needed to provide the service. {{content licence scope: specify the operations, audience, necessary service providers and duration from actual content flows and owner-approved terms}}

{{content visibility: explain who can see, share or receive content under the actual publishing and access controls so you know what may become public}}
```

### Personal data

Point to the privacy policy. Where business customers use the service for other people's data, the processing agreement becomes part of the terms here, so it binds the customer when they accept them.

```markdown
Our privacy policy explains how we handle personal data. {{processing agreement: where business customers use the service for other people's data, "Where you use the service to handle other people's personal data, our data processing agreement forms part of these terms, and you are responsible for having a lawful basis for that data.", with the agreement's address}}
```

### Plans and payment

Include the first line for a free service or a free plan, even with no checkout, and the rest if the service takes payment. Reconcile it with the plans customers can buy, checkout, billing settings and the cancellation flow. Ask counsel to confirm consumer disclosures, withdrawal and refund terms for the markets served.

```markdown
{{free use and limits: if the service is free or has a free plan, its usage limits and how we tell you before they change}}

{{plans and charges: use the live plans and checkout to describe prices or where they are shown, currency, taxes, billing intervals, included features and usage limits}}

{{renewal and changes: use the actual billing configuration and approved notice process to explain trial conversion or renewal where applicable, when charges are taken, and how we give notice of a change to the price or plan}}

{{cancellation and refunds: give the actual cancellation steps and cutoff, when access and charges end, and the owner-approved refund or withdrawal process}}

{{receipts and invoices: from the billing flow, explain how you get an invoice or receipt and ask for a correction where available}}

Your statutory consumer rights, including any right to withdraw or get a refund, apply alongside these terms.
```

### Availability and warranties

```markdown
We aim to keep the service available. Maintenance or faults can interrupt it. Unless we have agreed a service level with you, we do not promise uninterrupted or error-free access.

Subject to the guarantees and remedies that apply by law and any commitments we expressly agree with you, the service is provided "as is" and "as available". Your statutory rights as a consumer continue to apply.
```

### Suspension and termination

```markdown
You may stop using the service at any time. {{ending your account: describe the actual closure route and what happens to any paid plan, using the cancellation terms above where applicable}}

We may suspend all or part of your access, or end it, for a serious breach of these terms, to prevent harm or where the law requires it. {{notice and review of suspension: from the actual enforcement process and approved terms, state when we explain the decision, offer a chance to fix the breach or take immediate action, and how you can request review where available}}

{{effects of closure: describe when access ends, any opportunity to retrieve content, and point to the privacy policy for how personal data is handled after closure}}
```

### Liability

Have the owner or counsel set any exclusions and cap for the markets and customers served. Use the optional paragraph for limits only where approved. Preserve the consumer and non-excludable liability wording throughout, including in the availability section.

```markdown
{{agreed liability limits: insert counsel-approved exclusions and any cap, specifying the claims covered, amount and period and who the limits apply to, subject to the exceptions below}}

We remain liable for death or personal injury caused by our negligence, fraud or fraudulent misrepresentation, intentional harm, and any other liability that cannot lawfully be limited or excluded.

If you are a consumer, you keep the rights and remedies the law gives you, including for services or digital content that do not meet the legal standards that apply. Any exclusion or limit in these terms applies only to the extent the law permits.
```

### Governing law and courts

Use the law and courts the owner confirms. Have counsel check any choice of exclusive venue and the consumer wording for the markets served.

```markdown
These terms are governed by {{governing law}}. Disputes may be brought in {{courts}}, subject to any court rights you have under applicable law.

If you are a consumer, you keep the benefit of the mandatory protections that would apply in the absence of this choice of law. You may also bring proceedings in the courts where you live where applicable law gives you that right.
```

### Changes to these terms

```markdown
We may update these terms for legal reasons or to reflect changes to the service, subject to applicable law. The last-updated date shows when the text last changed.

{{terms change notice and effect: state the approved notice channel and timing for material changes, when changes take effect, and any rights to object, reject or cancel, including how we obtain agreement where needed}}

Last updated {{terms last-updated date: use the date of the approved terms revision}}
```

### Contact

Use a working mailbox and include the establishment address and a working telephone number where required by rule 9. Use the same legal details as in the contracting party section.

```markdown
Questions about these terms? Email {{contact email}} or write to {{operator legal name}}, {{registered address}}.

{{additional contact details: from the owner, give the establishment address if different and required, and the working telephone number if required}}

{{abuse reports: where the service sends to or shows content to people who aren't members, how anyone can report abuse, from the report route the product runs}}
```

## Processing agreement

### Where to start with a DPA

A product offering business customers a data processing agreement can start from the European Commission's standard contractual clauses between controllers and processors. They are set out in Implementing Decision (EU) 2021/915 under GDPR Art. 28(7) and cover Art. 28(3), including how the customer authorises sub-processors, hears of changes in advance and can object. See [the decision on EUR-Lex](https://eur-lex.europa.eu/eli/dec_impl/2021/915/oj) (read 2026-12-08). Have counsel confirm which terms apply to the relationship and assess any international transfer safeguards separately.
