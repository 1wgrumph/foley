### Added (wave-16, draft pull request)

- New `foley draft-pr <runDir>` command (`src/draft-pr.mjs`). It refuses
  with a typed refusal (exit 2) — writing nothing — unless `run.json` is
  valid and `fix.status` is `patch_verified`, and refuses outputs that carry
  a credential shape or a home-directory path. Otherwise it writes
  `upstream/PULL_REQUEST.md` (a `Fix:` title, `Fixes <issue URL>`, Ember's
  patch summary, the changed files, the regression test, the exact checks
  Foley ran including how many earlier patches the retake rejected, and the
  disclosure that it was written by Muse Ember 1.0 through Foley and is not
  reviewed by a person, with a no-fixed-build-control note for open issues)
  and `upstream/changes.patch` (Ember's source change plus the kept test,
  applicable with `git apply` at the run's target revision). The issue title
  comes from the run when it carries one, else locally from the census or
  pair manifest by issue number; no network is used. The replay page shows
  a "Draft pull request" section when the draft exists (escaped text plus a
  `changes.patch` download embedded as a data URL), and nothing otherwise.
