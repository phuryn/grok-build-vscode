# Early previews, preview links and installed surfaces

## Early owner preview

**Share an early look through a tunnel or a push that does not deploy.** Offer it when the phase's screens run and its tests pass, or when the owner asks, and open the tunnel, make the push or share the link only once the owner says yes. Say which phase review has not run and disclose incomplete tests as in `SKILL.md` § The owner's preview. Deploying pushes follow the review rules in `SKILL.md` § Deploying pushes and production promotions.

## The preview link

When the deployed development URL does not contain the change, or before deployment, use a Cloudflare quick tunnel to `next dev`. Its address is public: use development only, share the link only with the owner, then stop tunnel and server when done. Apply `environments`, `references/environments-and-branches.md § Showing development to the owner`.

**Run local previews of finished phases from a worktree at the phase tag.** Setup takes one worktree command, `git worktree add <preview-dir> <phase-tag>`, and one dependency install inside it. Use the closing commit if the product skips phase tags. Run the server there on its own port with development configuration and its own `node_modules`. (`2026-12-03`, an e-signature product's preview server stopped or broke with each build in the builder's checkout. The preview stayed up from a separate checkout at the phase tag.)

## Hosted development check

**Run the real journey on hosted development before the owner's phone preview.** Use dedicated development accounts and test data. Follow the main journey from its first action to its final result. For a product that handles files, use a fixture at the largest accepted input size and check the resulting file's integrity. Measure the key steps on that deploy and compare their times with the stated ceiling. Include the journey, measured times and results with the preview link. Use the tunnel guidance above for a preview before hosting.

(`2026-12-03`, a hosted development check on an e-signature product used a 17.9 MB PDF. It went from sender upload to phone signing and verified the downloaded PDF's hash.)

## Promotion and installed surfaces

Go-live and broad UI changes require the full exploratory sweep (`checklist.md` § 1).
- **"Ready to test" means installed on every surface the owner holds, with nothing for the owner to do first.** Sites serve the latest push, installed apps or extensions their last installed build, and phones their last pushed bundle. These surfaces can diverge silently, so require your own green tests as above, a committed change, and every owner-used surface rebuilt and reinstalled or pushed. Say which surfaces carry which build and which need a reload or restart. Finish the batch, or hand off what exists with its edges stated. Apply `delegation` for the handoff side of this rule.
