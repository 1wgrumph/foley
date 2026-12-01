### Changed (wave-15, demo script lines)

- Fix two spoken lines in the "Demo script, three minutes" table of
  `docs/SUBMISSION.md`. At 2:20, the spoken text no longer reads commit
  hashes aloud (`49de02d`, `e092c4d`): it now says the demo run took 15
  Ember calls and four minutes for under two cents, that 2 of 5 runs on
  9852 verified a patch in the last five runs, that Foley verified a patch on
  open issue 10855 after its retake rejected the first one, and that total
  spend is $3.58 of the $10 limit; the "What the owner shows" cell becomes
  "Results card (four figures), from the recording guide". At 2:40, the old
  "kept no test in either" no longer reads as contradicting the
  2026-12-01 rerun: across 50 real reports the first census observed 5
  failures in its first pass and 11 after its rerun, the target-profile
  rerun kept failing tests for two open issues, and on 10855 it verified a
  patch. Figures trace to `docs/evidence/census-summary.json`,
  `docs/evidence/census-rerun-2026-12-01.json` and
  `docs/evidence/live-2026-12-01.json`; exact commit hashes stay in the
  README results. Script timings are unchanged.
