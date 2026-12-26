---
name: static-audit
description: "Only when a security, performance or legal audit is asked for, or at a product's first release: check trust boundaries, scaling risks or legal claims against the code."
argument-hint: "security | performance | legal | all | both, then <path or area> | <base>..<head> | changes; the scope defaults to the whole repository"
allowed-tools: Read, Grep, Glob, Task, Bash(git status:*), Write(reports/**)
---

# Static audit

**Open each selected audit's reference before reading the code.** Open `references/security.md` for `security`, `references/performance.md` for `performance` and `references/legal.md` for `legal`.

**Run the requested audits or the set the release requires.** Use `all` for all three and `both` for security and performance, the two the ship check requests. Ask which to run when an ad hoc request gives no type.

**A product's first release runs all three audits on the whole repository.** Later releases propose them and run on request. Apply the `release-gate` skill for timing, scope and records.

**Give the audit type before the optional scope when invoking by name.** Use a path or area, `<base>..<head>` or `changes`. The default is the whole repository. For example, `/ai-shipping:static-audit both changes` audits security and performance on the uncommitted working tree.

Each rule's origin is in `receipts.md` beside this file.

## How you can tell it worked

Each selected audit has its own report for its scope with cited findings and the verification record its procedure calls for.
