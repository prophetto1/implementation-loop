# Production release plan review gates

Use when a plan promotes a tested change through a packaging pipeline (image or archive), a hosted release workflow, a runtime selector, and production verification. Review the plan against the actual build, archive, activation, smoke and rollback scripts as well as application source.

## Packaging and activation closure

- Name the runtime selector (`env` flag or config value), its default, every place it is set, and who changes it. A plan phrase such as "when the image selects the new renderer" is not a contract: a baked image default can make the new path live while the release workflow cannot set or revert it.
- Distinguish same-image fallback from previous-image rollback. The prior signed image is a rollback target when the deploy workflow only swaps image tags; reverting a flag inside the new image needs a named host/compose configuration change and verification. If the release workflow cannot write that configuration, do not claim same-image fallback.
- Trace the artifact from commit to running container. Inspect the archive/export allowlist and build context (for example a pickup script's explicit path list), dependency-install stage, build stage, runtime copy stage, and runtime working-directory-relative paths. Adding a package directory or build output to a Dockerfile while omitting it from the archive still fails the real release build.
- Verify the new production route from the actual built artifact, not only from the checkout. A test that starts `next start` in a tree containing the new source package can pass while the image lacks that package. Run the release's own candidate/container smoke before activation and require it to fail closed.

## Built client bundles and asset allowlists

- Require the public asset allowlist to be derived from the actual build output or manifest. A simple basename regex (for example only letters/digits/hyphen/dot before one extension) rejects valid Vite hashed chunks whose names contain multiple dots (`floating-ui.utils.dom-*.js`, `index.esm-*.js`, `marked.esm-*.js`), producing 404s after deployment.
- Test every asset class referenced by the login document and every workspace document: entry JS, modulepreload chunks, CSS, fonts, SVG/PNG icons, WASM and lazy/editor chunks. Checking only `src="/.../index-*.js"` lets the smoke pass while the browser fails hydration on a missing chunk.
- State the path and caching contract separately for private documents/APIs (`private, no-store`) and public content-hashed assets (`public, immutable` or equivalent). Verify both header classes explicitly.
- A title injected from route metadata can satisfy an installed smoke check that searches server HTML for page text while proving nothing about client JavaScript. Keep the title compatibility check, but pair it with an authenticated document marker, successful fetch of every referenced asset, and a browser render or hydration probe where practical.

## Hosted CI mutation proof

- Convert a plan's "exercise writes against disposable PostgreSQL" into exact artifacts: workflow file, job, service image/database, loopback guard, fresh-empty precondition, enable variable, migration/bootstrap, seed/cleanup and assertion that rows persisted before teardown. The database service must be attached to the job that actually runs the test, not only a sibling migrations job.
- Verify the workflow sets the test's exact enabling environment variable. A test guarded by `if (process.env.FLAG !== '1') return skip` exits green with the step listed in CI while executing no evidence. Prefer making the workflow fail when the proof is skipped, or assert the expected test count/receipt in a later step.
- Separate three evidence classes in the plan: a real built-handler/browser proof against disposable PostgreSQL, synthetic fixture suites that stub APIs, and read-only production probes. Do not let a clean-source run of synthetic fixtures stand in for real database mutation proof outside the feature the test actually exercises.

## Opt-in API response split

- A request header that changes response shape is a modified API contract. Name the endpoint and verb, header name and value, default compatibility for existing clients, `Vary` behavior, exact visible-only field projection, rejection/fallback for unknown values, and where the shared projection helper lives. Require a test that compares the default full response with the opt-in reduced response and proves private fields cannot cross the boundary.

## Exact-tree custody and moving review targets

- Bind the verdict to immutable Git identities, not to a workspace path or a prose hash: record the reviewed commit, `git rev-parse <commit>^{tree}`, the candidate manifest's `tree` field and manifest SHA-256, and the plan SHA-256. Recheck all of them at the end of the review; an author session can continue editing and regenerate the manifest while you read.
- Verify the candidate manifest against the exact commit, not only against files on disk. Compare `git diff-tree --no-commit-id --name-only -r <commit>` with the manifest's changed-path list in both directions, compare the commit's root tree with the manifest tree, and confirm the base revision matches the plan. A manifest that is internally consistent with a directory but describes a different tree from the named commit is not the reviewed artifact.
- Keep historical tree hashes labelled as historical. When a requested tree hash differs from the current manifest or commit, diff the two trees, inspect the delta, and state which tree each proof log actually covers. Do not transfer a green log from an earlier tree to a later one merely because the delta looks small.
- Compare proof-log timestamps with the final tree's build-script and test changes. A log produced before a build or manifest-generation change cannot certify the final tree; either find fresh evidence bound to the final commit or require the release's checked CI gate to run on that exact commit before signing.
- Treat an in-place archive directory as source plus untracked build output. Ignore generated `node_modules`, `.next`, `dist` and similar directories when checking ownership; verify source identity through the Git tree, manifest and commit diff, and state separately if the snapshot was polluted.
- If HEAD or the remote branch advances or is published during a read-only review, report the actual current commit/tree and the timing of the change. Do not issue a pre-publication approval for a tree that is already live or claim the named stale tree was reviewed when the manifest now points elsewhere.

## Ownership when staging from a shared dirty tree

- A "separate staged index for migration-owned source" needs an exact path and hunk manifest. List the shared index's unrelated staged paths, mixed-status files (`MM`/`MD`), untracked generated directories (`dist`, `node_modules`) and files imported by pages from another lane; excluding a co-lane change while keeping its consumer route changes runtime behavior relative to local proof.
- Check generated/ignored collateral explicitly: `.gitignore` exceptions needed for new source directories, generated route-map/census files that must be regenerated from the clean exported tree, generated `next-env` files, and build/deploy scripts that must be committed with the feature. Stage release files (`Dockerfile`, archive/pickup script, workflow, deployment smoke) or the signed pickup builds the old path.
- Verify route/handler census against the exact staged export, not the shared working tree. A staged unrelated route can leave the CSV with an extra row; a new production route can fail census drift until the CSV is regenerated from the committed source.

## Exact production evidence

- Define the receipt before activation, not after observing output: source commit, GitHub run/attempt, image ID/tag, Next build ID, built asset filename and SHA-256, readiness status and exact revision header, authenticated Vite documents with marker/headers, asset fetches, aliases/404/denial checks where applicable, unchanged API authority checks, and previous image/fallback receipt.
- Check both pre-switch candidate smoke and post-switch public verification. A host rollout that swaps the container after a title/API-only smoke can leave broken client hydration live until a later workflow fails; the candidate smoke must cover the marker and full asset set before switching.
- Review working-tree implementation only as evidence of how vague plan language is being interpreted. Report plan gaps separately from transient WIP defects; do not let concurrent changes or a green subset test erase a contract gap in the plan artifact being reviewed.
