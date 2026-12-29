# mcp-server: receipts

Each rule heading quotes `SKILL.md` or a reference, with the case that taught it.

## Build the remote MCP server and prove it before listing it.

- `Undated`: The lessons come from products built on the same stack (Next.js + Supabase + Clerk + Netlify): a live Q&A product with an authenticated server, a stdio package and an anonymous ChatGPT plugin, and a monitoring product that decided against any unauthenticated surface. They appear here only as examples.

## Authenticate every call, including `initialize`, by default.

- `Undated`: A monitoring product declined it: "we do not do MCP without authentication".

## Descriptions, titles and the server's instructions are product copy, and each sentence is a claim.

- `Undated`: One server's first independent round over rewritten descriptions found eight sentences the code did not keep, and they took five rounds to come back clean.

## Every argument has a description and every tool an `outputSchema`, and a test holds both against the real handlers.

- `2026-10`, a server without them scored 0 on both.
- `2026-10`, observed: Smithery scored each out of 10.

## Every tool carries a `title` and the hints a directory requires.

- `Undated`: OpenAI's listing check flagged a tool that closed something while declaring itself not destructive.
- `2026-10`, observed: Claude's directory flagged tools lacking a title and `readOnlyHint` or `destructiveHint`.
- `2026-10-26`, read in OpenAI's guidelines: an action stays destructive even when another tool can undo it.

## `tools/list` has a size budget.

- `Undated`: Per-field output descriptions once took one server from 12 KB to 49 KB.

## Update every published package and listing after promoting a tool-surface change.

- `Undated`: Output schemas added to one hosted server never reached its package, which then offered a different surface from the one directories scored.

# ChatGPT plugin receipts

## Verify the plugin against directory requirements before its first submission.

- `Undated`: Two products' submissions: a live Q&A product that submitted a plugin with no sign-in (rejected once, then resubmitted), and a monitoring product preparing one behind OAuth. They appear here only as examples.

- `Undated`: A mismatch with the legal pages was a rejection reason.

## Authentication is declared in `mcp.json`, per server, before the first upload.

- `2026-10`, an anonymous server whose first package declared nothing was taken for OAuth, signed in, and only a new plugin undid it.

## Every request's `params` may carry `_meta`, and the server accepts it.

- `2026-10-27`, twelve keys on one OAuth connector's call.

- `Undated`: A parser that refuses unknown keys there would refuse every one of those calls; one product's did, found in its code before any ChatGPT call.

## The privacy policy names every field a reply returns.

- `2026-10`, a policy that summarized was a rejection reason.

## Try a corrected ZIP first after a package rejection.

- `2026-10-19`, OpenAI support called a rejected plugin that could not be updated a known issue, with a new plugin as the fallback.

## A listed server creates a missing workspace on the first authorized call.

- `2026-12-13`, an e-signature product listed in Claude's directory: a review round of its connect guide, not a user, found that such a sign-up got a Clerk organization, no workspace and a `403` on its first call.
