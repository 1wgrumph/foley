### Added (wave-16, draft pull request)

- New `foley draft-pr <runDir>` command (`src/draft-pr.mjs`). It refuses
  with a typed refusal (exit 2) — writing nothing — unless `run.json` is
  valid, `fix.status` is `patch_verified` and the run's core-proof check
  answers `ok` or `not_verified` (every artifact digest intact with
  accepted-patch evidence, so open issues without a fixed build still
  draft), and refuses outputs that carry a credential shape or a
  home-directory path. Otherwise it writes `upstream/PULL_REQUEST.md` (a
  `Fix:` title, `Fixes <issue URL>`, Ember's patch summary, the changed
  files, the regression test (its final assertion, after the last input;
  with at most three assertions all are listed in order with the last
  marked as the fix, and inline code is plain without inner spaces unless
  the text starts or ends with a backtick), the exact checks Foley ran including how
  many earlier patches the retake rejected, and the disclosure that it was
  written by Muse Ember 1.0 through Foley and is not reviewed by a person,
  with a no-fixed-build-control note for open issues) and
  `upstream/changes.patch` (Ember's source change plus the kept test,
  applicable with `git apply` at the run's target revision). The issue
  title comes from the run when it carries one, else locally from the
  census or pair manifest bound to the run's issue URL; no network is
  used. New run documents keep the starting title (`title` in `run.json`),
  so the draft takes the `Fix:` title from the run. The replay page
  shows a "Draft pull request" section when the draft exists (escaped
  text plus a `changes.patch` download embedded as a data URL), and
  nothing otherwise. "How this was checked" states derive from the
  recorded results: excluded nearby tests are named as excluded, and
  missing bug-build, kept-test or retake evidence is reported as not
  recorded rather than as a pass. Draft output stays inside the run
  folder through a realpath-confined `upstream/` directory and
  exclusively created uniquely named temporary files.
- `foley draft-pr` also renders the draft-enabled replay to
  `replay-draft.html` beside the run's `replay.html`, which is
  core-proof inventory and must not be overwritten: the CLI prints both
  paths, and the orchestrator's demo page is `replay-draft.html`. Tests:
  `TC-DRAFT-4` (changed patch, kept test or fix evidence refuses),
  `TC-DRAFT-5` (symlink confinement), `TC-DRAFT-6` (CLI page beside the
  original), `TC-DRAFT-7` (record-derived claims), `TC-DRAFT-8` (title
  bound to the issue URL), `TC-DRAFT-9` (title kept in the run document),
  `TC-DRAFT-10` (regression paragraph names the final assertion, plain
  inline code).
