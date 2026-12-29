# Prose vs. code — where a rule actually belongs

**The test, before encoding any rule:** does compliance depend on an agent holding this sentence in working memory at the decisive moment? If yes, prose will lose — it is competing with everything else the agent has read — and the rule belongs in a **code path**: a required argument, a script, a validation, a check that runs.

## Corollary — writing it down feels like fixing it

The reflex is invisible from the inside because the artifact it produces looks exactly like diligence. Dated, well argued, filed in the right place, and inert.

For example, to commit a telemetry file, give the logging script a `--commit` flag. A reminder in each scheduled job's prompt can be missed.

## So

- **Prefer the code path.** When you catch yourself writing a rule to prevent a recurrence, ask what would make the recurrence *impossible* instead.
- **A confirmed code bug is fixed in code**, never answered with a convention for working around it. If a notification script silently discards arguments in non-interactive containers, a convention to pipe the message through stdin still leaves failure alerts at risk.
- **When prose is genuinely the only option** — taste, judgement, voice — keep it short, route to it rather than restating it, and expect it to need reinforcement.
- **A rule a test or a script can hold gets one**, and the instruction file says what the test asserts, so a reader knows the rule is held and where.

## What a code path looks like in an app repository

Examples from SaaS repositories built with coding agents, each a rule that used to be (or would have been) a sentence:

- **A configuration rule held at build time.** Every environment variable has a line in a schema that fails when it is missing, and the schema runs from the framework's config at build and dev start — not only at boot — because a public variable is inlined into the client bundle when the build runs, and a boot check comes after the leak. It checks each key's shape where the vendor gives one. For example, catch an identity provider's secret key in the publishable variable in `.env`.
- **A source guard.** A unit test refuses any currency literal under the source tree, so no price is ever copied into code; another refuses per-page share-card keys, so a page cannot silently discard its preview image; another refuses colour literals in the component kit's stylesheet.
- **A test that pins documentation to code.** A legal page is checked by a test that fails when the code reaches a provider the privacy policy does not name; an MCP server's tools are checked by a test that every argument has a description and every tool an output schema.
- **A wrapper that refuses.** A review wrapper refuses a range with no commits and a clean tree, and fails loudly when a round comes back too short to have run, instead of trusting the agent to notice a suspiciously short "all clear". An operator script refuses every option its command does not read, with a list per command, and never echoes the value it refused. Ignoring `--dry-run` can trigger a real deploy. Echoing `--name=value` can print a pasted connection string's password. A shared list can admit another project's ref even when the command deploys this checkout's environment.
- **A required argument.** A shipping script that will not record a release without the fields the analysis needs, instead of a rule asking agents to fill them in.
- **A validator for the instructions themselves.** A check that every doc is reachable from the entry file (`scripts/check_reachable.py` in this skill), and, for a collection of skills, one that checks frontmatter and refuses private names leaking into published text.

When the entry file states such a rule, it says what holds it: "the env schema runs at build; a test refuses currency literals". The sentence then documents a guarantee instead of asking for one.
