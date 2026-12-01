### Changed (wave-13, evidence and wording)

- Add `docs/evidence/live-2026-12-01.json`, copied unchanged from the stored
  run folders on the i7: 9852 runs 43 to 45 on `main` `e092c4d` (run 44
  verified a patch, retake `failure_gone`) and census tries 1 to 4 for 10855
  and 9049 on the PR #12 head `3fc514d` (try 4 verified a patch on open issue
  10855 after the retake rejected its first attempt, kept at
  `fix/rejected/1/`). Append runs 43 to 45 to `docs/evidence/9852-repeats.txt`
  in its existing format. Refresh `docs/evidence/spend-summary.json` to the
  ledger total 3,575,639 µUSD and add the final-code row ($0.141355) to the
  README spend table, which now adds up to that total. Note in
  `docs/evidence/README.md` that the `batch1[].cost_micro_usd` values in
  `census-rerun-2026-12-01.json` are cumulative per-issue case costs taken
  from the backlog state, so they add to more than the rerun's spend.
- Lead the README results with the two verified issues: 9852 (a known pair
  with a fixed-build control) and 10855 (an open issue: a patch Foley
  verified after its retake rejected Ember's first attempt), each with its
  limits, and add the short subsection on the 2026-12-01 final-code runs.
  Correct the stale final-code claims: across two revisions, 9852
  verified 2 of 5 runs (`49de02d`: 1 of 2, runs 41 to 42; `e092c4d`: 1 of 3,
  runs 43 to 45).
  Correct the Technicality claim to 28 patch rounds of which 4 reached the
  retake, state the census counts as 5 in the first pass and 11 in the
  rerun, and say that Foley gives Ember the video and the title, not the
  body. Rebuild the demo script around the two retake decisions (the 10855
  “The retake rejected this patch” shot and a four-figure results card) at
  about 2:55.
- In `tools/export-trace.mjs`, write the summary input counts as
  `uncached_input_tokens`, `cached_input_tokens` and `total_input_tokens`,
  and add `fix_status` from `run.fix.status` when the run has a fix stage;
  the per-call records in `calls.json` keep their names. Edit
  `trace/9852/summary.json` to exactly what the changed tool would write
  (49,808 / 45,076 / 94,884, `fix_status` `patch_verified`) and document
  the naming in `trace/README.md`.
