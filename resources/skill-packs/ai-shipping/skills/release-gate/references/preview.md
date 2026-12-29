# Early previews, preview links and installed surfaces

## Early owner preview

**Get one yes for the first public address and ongoing test site previews.** Record the agreement. Ask separately before each tunnel. By default a product branch push only saves code. A test site update is a separate development deploy, never a release or a substitute for review.

- **Show working screens as soon as the phase's tests pass.** Also update when the owner asks or you need a check. Never preview a failing version. Check the diff, run the tests and inspect screenshots yourself. Apply the `newcomer-check` skill before showing new or rewritten landing, pricing, onboarding or teaching copy, even with other checks deferred. Fix findings above Low first.
- **Leave the test site unchanged while anyone is testing.** Use the tested commit, development instance, development database and development keys. Apply pending development migrations first, with permission if anyone depends on that database. Hold any change that affects a running test, including migrations and the closing update. Keep working locally meanwhile.
- **Say what changed since their last look and what to try.** Give the link, version and review status. “Build 14 adds reconnect. Open a conversation, go offline and reconnect. Your messages should stay visible. Phase 2 review is still pending.” Include every disclosure from `SKILL.md` § The owner's preview, including missing suites, why and when they return, and unverified or unbuilt work with its stage.
- **Continue the review and next work in parallel.** Use a separate review checkout (apply `independent-review`). Fix owner feedback alongside review findings. The owner decides the product and the reviewer judges correctness. Keep building if the owner has no time. Silence approves nothing. Review each phase separately before close and review again before production, which waits for the owner's go.

## The preview link

**Use localhost for a free local look before hosting.** It can change as the agent works. When the test site lacks the change and a remote look is needed, ask before opening a Cloudflare quick tunnel to `next dev`. Its address is public. Use development only, share the link only with the owner, then stop tunnel and server when done. Apply `environments` § Showing development to the owner.

**Run local previews of finished phases from a worktree at the phase tag.** A build in the same checkout can break the preview. Setup takes one worktree command, `git worktree add <preview-dir> <phase-tag>`, and one dependency install inside it. Use the closing commit if the product skips phase tags. Run the server there on its own port with development configuration and its own `node_modules`.

## Hosted development check

**Run the real journey on the test site before the owner's phone preview.** Use dedicated development accounts and test data. Follow the main journey from its first action to its final result. For a product that handles files, use a fixture at the largest accepted input size and check the resulting file's integrity (for example, from sender upload through phone signing to the downloaded PDF's hash). Measure the key steps on that deploy and compare their times with the stated ceiling. Include the journey, measured times and results with the preview link. Before hosting, follow § The preview link.

## Promotion and installed surfaces

Go-live and broad UI changes require the full exploratory sweep (`checklist.md` § 1).
- **"Ready to test" means installed on every surface the owner holds, with nothing for the owner to do first.** Sites serve the last published build, installed apps or extensions their last installed build, and phones their last pushed bundle. These surfaces can diverge silently, so require your own green tests as above, a committed change, and every owner-used surface rebuilt and reinstalled or pushed. Say which surfaces carry which build and which need a reload or restart. Finish the batch, or hand off what exists with its edges stated. Apply `delegation` for the handoff side of this rule.
