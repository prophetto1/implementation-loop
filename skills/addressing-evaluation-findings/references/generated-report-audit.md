# Auditing a generated report page against its data

Use when the owner hands you a generated HTML/CSV/JSON report (inventory, audit, census,
benchmark) and asks whether it is accurate or whether its recommendation can be followed.

## Procedure

1. **Locate the artifact and its embedded data.** Generated report pages live under
   `<content root>/reports/<category>/<YYYY-MM-DD>-<slug>.html` and are served from the same
   site path. Pull out `<script type="application/json"
   id="...">` payloads (the full row table and the sample excerpts) with regex + `json.loads`;
   verify against those, not the visible prose. Record the report's stated check time — it is a
   snapshot.
2. **Recompute every headline number from the live source root.** Walk with Python
   `pathlib` (`p.relative_to(root).as_posix()` avoids heredoc backslash escaping), count files by
   suffix, sum sizes, apply the report's own date/label logic, and compare row count, group
   splits, MB sums, percentages and repeats. Re-implement the report's stated method on a few
   cases (for example repeated-line percentage with its minimum line length and once-per-file
   rule) instead of trusting its table.
3. **Diff the embedded path list against disk now.** List indexed paths missing on disk and disk
   files missing from the index; separate snapshot deletions (often generated test artifacts
   cleaned up by another session) from scan exclusions. Re-diff if the cleanup is active.
4. **Test exclusions explicitly.** Enumerate every skipped directory and count eligible files
   inside it. A stated rationale such as "images: no markdown" can be false; if so, the excluded
   documents are also missing from downstream exports and memory feeds. Report totals with and
   without the excluded trees.
5. **Verify samples and quotes.** For every sample line `[n, text]`, compare to source line `n`
   after stripping Markdown formatting (`**`, backticks) and allowing only an explicit trailing
   `…` cut; confirm claimed line numbers and counts (dated entries, occurrences in source). Check
   every quote and line number in comparison tables. A stale or wrong line is a finding.
6. **Check duplicate handling.** When the index keeps one representative per content hash,
   inspect groups where a history/preimage copy is listed and the live path is absent; the
   search page is not a complete file locator. Note the representative path in the accuracy
   caveats.
7. **Exercise the page.** Open the served URL in the browser; check the default filter count,
   the all-count, named filter buttons, sample navigation, search hits and console errors. Check
   the page's metadata in the consumer's manifest/items files rather than judging markup: a
   memory feed matches `<meta>` tags with a regex before stripping comments, so read
   `.memory-feed/manifest.json` (`ingest` flag) and check `items.jsonl` for absence instead of
   assuming an HTML comment disables the metadata.
8. **Trace the recommendation's dependencies.** "Use the maintained list / current status" may
   point outside the scanned root: grep active README/WORK-QUEUES/pointer files for the named
   target, confirm it exists and is current, and check provenance files it cites. Inspect the
   memory export manifest (`status`, `tier`) to see whether old copies are indexed alongside
   current ones (exact-duplicate skip only removes byte-identical files, not near-duplicates),
   and whether retrieval ranks current over history. Note privacy-sensitive source material
   already exported and the storage cost of keeping everything.
9. **Report.** Separate what verified (with recomputed numbers), what is wrong or excluded, and
   whether the recommendation is lossless with conditions. List the pointers that must move
   before an old root is retired, and use one ACTION NEEDED line for the owner decision.

## Pitfalls

- **The root is live.** A time-stamped report drifts during verification; re-diff before quoting
  current counts, and catch per-file `OSError` (`WinError 3`) when files vanish mid-walk.
- **Do not recursive-grep a Library root.** Tens of thousands of files stall content greps; use
  metadata walks and targeted reads.
- **`report:ingest off` must be proved in the feed.** The feed's regex reads meta tags even when
  they sit inside an HTML comment; check the generated manifest and items, not the markup.
- **Dedupe representatives may be historical paths.** One-row-per-content indexes can list a
  history/preimage copy and omit the live file; flag the limitation for "find any filename"
  claims.
- **"Keep all originals" is lossless in storage, not an operating policy.** Storage is cheap
  (hundreds of MB of text, a few GB whole root), but stale copies stay searchable unless a
  canonical pointer or retrieval rule makes current beat history.
- **Current-state pointers can live in the old Library.** Active Library root and live root
  ledgers (`ONGOING-ISSUES.md`, `COMPLETED-AND-SUPERSEDED.md`, `REVIEW-PROOF.md`) can differ;
  verify each pointer before declaring the recommendation followable.