# Foley architecture

This document describes the modules, the data flow, the files of a run folder,
the trust boundaries and the closed result sets. Each item names the file that
implements it. Paths are relative to the repository root.

## Modules

| File | Role |
| --- | --- |
| `bin/foley.mjs` | Command line: `run`, `backlog`, `eval`, `notes`, `spend`, `baseline`, `draft-pr`, `--version`, `help`. Maps outcomes to exit codes 0 to 3 |
| `src/run.mjs` | Preflight checks, the run lock, the stage journal, the run document, the static replay page and the core-proof record. Shared by `run` and `backlog` |
| `src/ember.mjs` | The only module that opens a network connection. Muse Ember client (`callEmber`, and `callEmberComputer` for the measured computer-use call, which no stage uses), spend governor, ledger and trace. Media bounds come from `fixtures/ember/bounds.json` |
| `src/watch.mjs` | Recording to steps and a failure predicate. Checks the media, samples frames with `ffmpeg` |
| `src/locate.mjs` | Steps to file and line anchors. Builds and runs the `bran-media-evidence` binary and checks each anchor against the pinned revision |
| `foley-crates/bran-media-evidence/` | Rust crate built during the event. Derives search terms from the steps and calls the vendored BRAN library for the scan and graph query |
| `src/repro.mjs` | Observe-act browser loop through Playwright, with the origin lock and the declared action set |
| `src/predicate.mjs` | Checks a typed predicate against the live page: `visible_text`, `element_count`, `console_error`, `canvas_state` |
| `src/prove.mjs` | Regression-test loop. Runs each candidate through `tools/isolate.sh` on the bug build and the fixed build |
| `src/fix.mjs` | Fix and retake. Asks Ember for a source patch after a kept test, checks each edit, runs the kept test and nearby target tests with the patch in the sandbox, builds the patched page and replays the reproducing steps on it with video |
| `src/notes.mjs` | Ember-generated target notes for `foley notes`: bounded grep/read tool loop over the checkout's clean tracked files, notes self-check (one smoke test that follows the notes, run in the proof sandbox, at most three rounds, bounded feedback), `foley.notes/1` validation, and `--notes` file loading |
| `tools/isolate.sh` | Sandbox for model-written tests, patched source and the patched page build (`vite-build`) |
| `src/report.mjs` | Draft issue comment, `comment.md` |
| `src/draft-pr.mjs` | Draft pull request for a verified run (`draft-pr`): `upstream/PULL_REQUEST.md` and `upstream/changes.patch`. No network; refuses unless the run is valid, `fix.status` is `patch_verified` and the core-proof check vouches for its digests and accepted-patch evidence |
| `src/backlog.mjs` | Runs a dated census one issue at a time and resumes after interruption |
| `src/eval.mjs`, `src/score.mjs` | Held-out evaluation and its scores |
| `src/run-schema.mjs` | Schemas for steps and run documents, the spend summary and the core-proof check |
| `src/text-safety.mjs` | One policy for model text: the credential-shape check used at the input and display boundaries, the re-ask builder shared by watch, repro and fix, and the refused-call match shared by prove and the core-proof check |
| `src/target-profile.mjs` | The Excalidraw target profile that census, evaluation and pair runs share: the manifest's app and test notes, the refused state-setting test calls, and the test memory limit. A `--notes` file replaces only the two notes |
| `src/live.mjs` | Read-only loopback server for `foley run --live` |
| `ui/` | Replay page source. `ui/build.mjs` writes `ui/dist/replay.html`; `ui/render.mjs` fills it per run. `ui/census.mjs` renders the census index page |
| `tools/census-page.mjs`, `tools/export-trace.mjs` | Write the census index from a rows file, and the publishable trace of one run from its own call records |
| `tools/check-public.mjs` | Public-boundary check run before every push |
| `vendor/bran/` | BRAN v0.4.0, prior work, unchanged |

## Data flow

```mermaid
flowchart TD
  CLI["bin/foley.mjs run"] --> PRE["src/run.mjs preflight"]
  PRE --> W["src/watch.mjs"]
  W -->|steps.json| L["src/locate.mjs + bran-media-evidence"]
  W -->|steps.json| R["src/repro.mjs + src/predicate.mjs"]
  L -->|anchors.json| P["src/prove.mjs + tools/isolate.sh"]
  R -->|replay.json| P
  P -->|proof.json, regression.test.mjs| FIX["src/fix.mjs + tools/isolate.sh"]
  FIX -->|fix.json, fix/patch.diff, fix/retake/| REP["src/report.mjs"]
  FIX -.callEmber.-> E
  REP --> FIN["src/run.mjs: run.json, replay.html, core-proof.json, completion.json"]
  W -.callEmber.-> E["src/ember.mjs"]
  R -.callEmber.-> E
  P -.callEmber.-> E
  E -->|HTTPS| API["api.meta.ai/v1, muse-ember-1.0"]
  E --> LED["out/ledger.json, out/trace.jsonl"]
```

Text version:

1. `bin/foley.mjs run` calls the preflight in `src/run.mjs`. It checks the
   tools on `PATH`, the built replay page, the pinned target revision, the
   recording and that every path stays inside the working directory. A failed
   check is a refusal with exit code 2 and no model call.
2. The pipeline takes the kernel lock `out/foley-run.lock` and runs the stages
   watch, locate, repro, prove, fix and report through the journal
   `out/runs/<issue>/state.json`. Each stage has at most two attempts. A
   finished stage is never repeated.
3. watch, repro, prove and fix call Muse Ember only through the `callEmber`
   function of `src/ember.mjs`. locate and report make no model call. fix
   runs only after a kept test (`verified` or `red_test`); otherwise its
   status is `not_applicable`. `foley notes` (`src/notes.mjs`) is a standalone
   command with the same path: Ember sees the checkout alone through a bounded
   grep/read loop (at most 20 tool turns, larger bounded excerpts, one re-ask)
   under stage `notes`. The prompt asks for every tool or mode with its
   keyboard keys as defined in source, exact hint text and exact import paths,
   and carries Foley's test-file contract; a reply whose `app_notes` names no
   key binding is re-asked once and then refused. After the notes return, the
   same ledger case asks Ember for one smoke test that follows the notes
   exactly, runs it in the proof sandbox (`tools/isolate.sh` via `src/prove.mjs`)
   on the `--target` checkout, feeds back bounded credential-filtered output
   (the complete diagnostic is filtered for credential shapes before it is
   truncated), and allows Ember to revise the notes and the smoke test; at
   most three self-check rounds under the case budget. `passed` requires
   runner evidence of an executed passing test; `unavailable` covers a
   missing sandbox, sandbox setup or execution failures and legacy notes
   without `self_check`. `foley.notes/1` records `self_check` and the
   passing smoke test; a failed or unavailable self-check is still written.
4. After report, `src/run.mjs` writes the final run document, the static
   replay page, the artifact trace and the core-proof record. It writes
   `completion.json` last, and only after `checkCoreProof` passes. A run
   records its notes provenance (`manifest` or `ember` with file hash, model,
   the notes' own `target_revision` and `self_check`) in `run.json`; `--notes FILE`
   replaces the manifest's `app_notes` and `test_notes` for that run and
   refuses before any model call when the file is missing, oversized, not
   `foley.notes/1`, or malformed; a file whose self-check did not pass is
   still used but the CLI warns. `foley notes` refuses a dirty checkout,
   since the recorded revision must name the inspected committed source.

## The run folder

A run writes to `out/runs/<issue>/`. `out/` is ignored by Git. The offline
demo writes the same files to `out/demo-offline/out/runs/1/`.

| File | Written by | Holds |
| --- | --- | --- |
| `recording.mp4` (or `.mov`, `.webm`) | `src/run.mjs` | Copy of the input recording |
| `watch.trace.jsonl` | `src/watch.mjs` | Media path used (`frames` or `video`) |
| `steps.json` | `src/watch.mjs` | `foley.steps/1`: ordered steps and the predicate |
| `anchors.json` | `src/locate.mjs` | `foley.anchors/1`: ranked file and line anchors, or a miss |
| `replay.json` | `src/repro.mjs`, `src/run.mjs` | Attempts, executed, blocked and dropped actions, predicate result. Each `observe` frame lists the call records of its model turn. Status `reproduced`, `not_reproduced`, or for a pair run `fixed_build_conflict` when the fixed build shows the same failure |
| `screenshots/` | `src/repro.mjs` | Browser frames |
| `proof.json` | `src/prove.mjs` | Test rounds, bug and fixed build results, rerun without the model, and the input rule an accepted test passed (`input_rule.refused_calls`) |
| `regression.test.mjs` | `src/prove.mjs` | The accepted test, or the kept red test when there is no fixed build |
| `regression.red.txt` | `src/prove.mjs` | Failing output of a kept red test (verdict `failing_test_no_control`) |
| `fix.json` | `src/fix.mjs` | `foley.fix/1`: each fix-stage turn (grep, read, patch or reminder) with its checks, and for a kept patch its edits, file digests, code anchors and retake. Budget: at most 8 grep/read turns, at most 2 reminder turns after the tool budget (kind `reminder`, rule `tools_used`), at most 3 patch rounds (worst case 13 model turns) |
| `fix/patch.diff` | `src/fix.mjs` | Ember's accepted patch as a unified diff |
| `fix/upstream.diff` | `src/fix.mjs` | With a fixed build: the fixed build's change to the same files (for a pair, the upstream fix commit) |
| `fix/retake/` | `src/fix.mjs`, `src/repro.mjs` | The retake on the patched page: `replay.json`, `screenshots/` and `retake.webm` |
| `fix/rejected/<n>/` | `src/fix.mjs`, `src/repro.mjs` | Rejected retakes that ran and rejected the patch (`shows_failure`, `inconclusive`) on the patched page, one folder per patch round: `replay.json`, `screenshots/` and `retake.webm` |
| `fixed-check/` | `src/run.mjs` | Pair runs only: the reproducing actions replayed on the fixed build, with no model call |
| `comment.md` | `src/report.mjs` | Draft comment: steps, anchors, test, patch, verdict, cost |
| `upstream/PULL_REQUEST.md` | `src/draft-pr.mjs` via `foley draft-pr` | Ready-to-post PR draft: `Fix:` title, `Fixes` issue URL, change summary, changed files, regression test, the checks Foley ran, the retake rejection count, disclosure, and the no-fixed-build-control note for open issues |
| `upstream/changes.patch` | `src/draft-pr.mjs` via `foley draft-pr` | One `git apply` diff at the run's target revision: Ember's source change plus the kept test file |
| `run.json` | `src/run.mjs` | `foley.run/1`: the whole run, including each of its own model calls with stage, round, tokens and cost, and its notes provenance (`manifest` or `ember` with file hash, model and the notes' own `target_revision`). `cost_micro_usd` is this run's cost; `case_cost_micro_usd` is what the issue's case has spent over every run, which is what the case budget limits |
| `replay.html` | `src/run.mjs`, `ui/render.mjs` | Self-contained replay page |
| `replay-draft.html` | `ui/render.mjs` via `foley draft-pr` | The same page re-rendered with the draft section included. Core-proof inventory, so it is written beside `replay.html` and never over it |
| `artifact-trace.jsonl` | `src/run.mjs` | SHA-256 of each artifact |
| `core-proof.json` | `src/run.mjs` | `foley.core-proof/1`: stage results, rerun result, artifact digests |
| `completion.json` | `src/run.mjs` | Written last; marks the run complete |
| `state.json` | `src/run.mjs` | Stage journal used for resume |
| `census.json` | `src/backlog.mjs` | Backlog runs only: `{issue, status}` for each candidate |

Shared files under `out/`:

| File | Written by | Holds |
| --- | --- | --- |
| `ledger.json` | `src/ember.mjs` | Cap, baseline, settled spend and open reservations, in integer micro-dollars |
| `trace.jsonl` | `src/ember.mjs` | One event per baseline, request, refusal and recovery |
| `prompts/` | `src/ember.mjs` | Each request as sent, by digest, with media replaced by digests. The folder is never committed; `tools/export-trace.mjs` copies one run's requests into `trace/<issue>/` |
| `stage-spend.jsonl` | `src/run.mjs` | Call ID to stage |
| `spend-summary.json` | `src/run-schema.mjs` via `foley spend` | Baseline, settled, booked, total and spend per stage |
| `backlog-report.json` | `src/backlog.mjs` | One row per census issue |
| `eval-report.json` | `src/eval.mjs` | Held-out scores. Cost per attempt uses each issue's latest run; `case_cost_micro_usd` is reported beside it. Top-1 and top-5 are `null` when no entry has a file label |
| `backlog/index.html` | `tools/census-page.mjs`, `ui/census.mjs` | The census index page, written from a rows file |

## Trust boundaries

Recordings, model output and model-written test code are untrusted.

| Boundary | Rule | File |
| --- | --- | --- |
| API key | Read from `MODEL_API_KEY` by `src/ember.mjs` only. Not logged, traced or passed to a child process | `src/ember.mjs`, `src/locate.mjs` (`childEnv`) |
| Network | Only `src/ember.mjs` opens a connection, to one fixed host and model. Test mode accepts only literal loopback addresses | `src/ember.mjs` |
| Recording | Type, size, duration and content checked before any copy or request | `src/watch.mjs`, `src/run.mjs` |
| Model reply | Must be a JSON object that passes its schema. A whole repro turn is checked before any action runs. No string with a credential shape or home path is kept, shown or sent back, and a re-ask names the broken rule without quoting the rejected value | `src/run-schema.mjs`, `src/repro.mjs`, `src/watch.mjs`, `src/fix.mjs`, `src/notes.mjs`, `src/text-safety.mjs` |
| Browser | One exact local origin; other origins, file URLs and downloads blocked and recorded | `src/repro.mjs` |
| Model-written test | Runs only in the sandbox, with no network and an empty environment. A test that uses a state-setting call the target's configuration refuses is not run | `tools/isolate.sh`, `src/prove.mjs` |
| Model-written patch | Edits name tracked source files inside the target and are applied only in the sandbox overlay; the target checkout is never written. The patched page build runs in the sandbox, and the retake runs the patched code only in Chromium under the origin lock | `src/fix.mjs`, `tools/isolate.sh`, `src/repro.mjs` |
| Command-line paths | Must stay inside the working directory | `src/run.mjs` (`insideCwd`) |
| Replay page | Reads only its run folder. Run data is rendered as text. The live server is loopback and read-only | `ui/render.mjs`, `src/live.mjs` |
| Publication | No keys, home paths, `out/` files (which include `out/prompts/`), inline media in a JSON trace, or media without provenance | `tools/check-public.mjs` |
| Upstream | No code path writes to GitHub; `draft-pr` writes local files only, refusing outputs with a credential shape or a home-directory path | `src/report.mjs`, `src/draft-pr.mjs` |

## Closed result sets

Every outcome is one value from a fixed list. Stages switch on these values,
and an unknown value is refused.

| Set | Values | File |
| --- | --- | --- |
| Muse Ember call result | `ok`, `budget_refused`, `ledger_unreadable`, `api_error`, `rate_limited`, `timeout`, `malformed_output`, `refused_input` | `src/ember.mjs` |
| Issue status | `no_usable_media`, `unsupported_device`, `excluded_sensitive_or_security`, `eligible_not_attempted`, `attempted_miss`, `failure_observed`, `failing_test_no_control`, `proof_verified` | `src/backlog.mjs`, `src/run-schema.mjs` |
| Fix status | `patch_verified`, `patch_rejected` (reason `test_still_fails`, `timeout`, `nearby_tests_failed`, `retake_shows_failure`, `retake_inconclusive`, `page_build_failed`, `invalid_patch`, `malformed_output` or a model call result), `refused_isolation`, `not_applicable` | `src/fix.mjs`, `src/run-schema.mjs` |
| Retake status | `failure_gone`, `shows_failure`, `inconclusive`, `page_build_failed`, `unavailable` | `src/fix.mjs`, `src/run-schema.mjs` |
| Reproduction status | `reproduced`, `not_reproduced`, `fixed_build_conflict` (pair runs; not a reproduction, so the issue is an `attempted_miss`) | `src/repro.mjs`, `src/run.mjs` |
| Predicate kind | `visible_text`, `element_count`, `console_error`, `canvas_state` | `src/predicate.mjs` |
| Run state | `empty`, `running`, `error`, `disconnected`, `finished` | `src/run-schema.mjs` |
| Browser action | `click`, `double_click`, `drag`, `move`, `scroll`, `type`, `key_press`, `wait`, `screenshot`; pointer actions `pointer_click`, `pointer_double_click`, `pointer_move`, `pointer_drag` (viewport x, y; drag also to_x, to_y) | `src/repro.mjs`, `src/run-schema.mjs` |
| Notes source | `manifest`, `ember` (with `file_sha256` and `model`) | `src/run-schema.mjs` |
| Exit code | 0 success or verified proof, 1 no verified proof or backlog interrupted, 2 refused before any model call, 3 error | `bin/foley.mjs` |
