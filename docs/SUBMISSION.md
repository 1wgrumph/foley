# Foley submission

This document holds the submission text, the three-minute demo script, and
the official judging criteria, prizes and event rules mapped to evidence in
this repository. Every figure comes from the [README](../README.md) results,
which name their source files.

The official criteria, prizes and due date below are from the organizer's
page, read on 2026-11-30:
<https://cerebralvalley.ai/e/muse-ember-hackathon/waiver>. The page gives no
weights for the criteria. A submission needs a public GitHub repository, a
3-minute demo video and a prompt/token trace, due 2026-12-02 21:00 ET.

## Submission text

Foley closes the loop on a bug report with a screen recording.
Bug video in; a verified fix out. Muse Ember watches the recording, drives
the app in a browser by screenshot and pointer until Foley's own page check
sees the failure, writes a regression test that fails on the bug commit and
passes on the fix commit, then searches the source and proposes a patch.
Foley keeps the patch only on its own evidence: the kept test passes twice
with it in a sandbox, the nearby target tests still pass, and a retake —
the reporter's steps replayed on a page built from the patched source,
recorded as video — no longer shows the failure. The replay page plays the
reporter's recording beside that retake. The only model is Muse Ember
(`muse-ember-1.0`) through the Meta Model API; Ember proposes at every
stage, and Foley decides every verdict without the model.

On Excalidraw issue 9852 (pressing E mid-line switches to the eraser), Foley
went from the reporter's 23.4 s recording to a verified patch in 241 s for
$0.017368 over 15 Ember calls. Ember's patch returns early from
`actionToggleEraserTool`'s `perform` in `actionCanvas.tsx` while a linear
element is being drawn; the upstream fix changes the same action's `keyTest`
in the same file. Same action, different guard, checked by Foley and not
reviewed by a person. Of 6 unchanged wave-5 runs that made calls, 2 reached
a proof and both ended `patch_verified` with retake `failure_gone`; a 7th
run was refused at the issue's $0.50 case cap before any call. On the
merged code, runs 37 and 38 reached a proof but both patches were rejected
by a retake defect fixed in PR #6; across two revisions, 9852 verified
2 of 5 runs (`49de02d`: 1 of 2, runs 41–42, run 42 verified with retake
`failure_gone`; `e092c4d`: 1 of 3, runs 43–45, run 44 verified). Earlier, on the wave-4
code, 6 of 10 unchanged runs verified a proof. These pair runs use target
notes written by a person, and the issue title itself says the eraser is
reached "via shortcut". The issue body was not sent: Foley sends the
recording and the title, not the body. The function name the body gives
first reaches Ember in a fix call through the model-free locate step, never
in a Watch, reproduction or proof request. Two other real pairs did not
verify. On Excalidraw issue 10855, an open issue with no upstream fix
(holding H flickers the hand tool to the previous tool), Foley verified a
patch on 2026-12-01 after its retake rejected Ember's first attempt, whose
retake still showed the wrong tool (`activeTool.type` observed `diamond`,
expected `hand`); the rejected retake is kept at `fix/rejected/1/`. The
kept test has no fixed-build control, the patch changes behaviour
(pressing H twice no longer returns to the previous tool), and it was
checked by Foley, not reviewed by a person. On a
dated census of 50 Excalidraw bug reports with video, Foley observed the
failure on 5 issues in its first pass and 11 in its rerun, and kept no test
for any of them in either; a rerun on 2026-12-01 of those 11 with the target
profile kept failing tests with no fixed-build control for 2 issues in 10
of 10 runs and verified no patch. Wave 16 added two features. `foley notes`
lets Ember write the target notes itself from the target checkout; on 9852
it reproduced the failure (0 of 3, 2 of 3, 1 of 3, then 3 of 3 across four
prompt versions, the last two with a self-check that runs the notes before
trusting them) but verified no patch in 12 runs, against 2 verified in the last 5 runs with the person-written notes.
`foley draft-pr <runDir>` writes the pull-request draft for a verified run
with no model call; on the verified 10855 run it wrote `PULL_REQUEST.md` and
`changes.patch`, which applies at `eaa7fa3`. Fifteen further open-issue runs
on 2026-12-01/02 kept a failing test once and verified no patch. Total model
spend for the event was $4.302005, under a $9.00 stop enforced in code. The
limit is $10.

BRAN v0.4.0 (MIT OR Apache-2.0) is prior work, imported unchanged at the tag
`baseline-bran-v0.4.0`. Everything after that tag was built during the event.

## Demo script, three minutes

The owner records the screen. Open these before recording:

- `out/demo/9852-fix-retake/replay.html`, the replay page of the wave-5 demo
  run (9852 run 31, 2026-11-30). It embeds the reporter's recording, so it
  stays local and is not committed. Do not use the older demo runs
  (`out/demo/9852-repaired/`, run 24, proof only; `out/demo/9852/`, run 18,
  whose test set state through the test API).
- The 10855 replay page, from the final-code try-4 run on the i7 (2026-12-01),
  whose "The retake rejected this patch" section holds the rejected retake
  kept at `fix/rejected/1/` and whose "Draft pull request" section
  (`replay-draft.html`, written by `foley draft-pr`) holds the draft pull
  request. It stays local and is not committed.
- The census index, `out/backlog/index.html`, written by
  `tools/census-page.mjs`.
- The repository's [README](../README.md) on GitHub.

| Time | What the owner shows | What the owner says |
| --- | --- | --- |
| 0:00 | **Replay page, Retake view: press Play both.** Left, the reporter's bug video; right, Foley's retake on Ember's patched build. Let the 8 s retake play twice; never show its white first frame paused | This is Excalidraw issue 9852. Left: the reporter's bug video. Right: the same steps on a patch Muse Ember wrote. Foley gives Ember the video and the title, not the body. Foley kept it only after proving the bug is gone |
| 0:20 | Replay page, recording panel: play the reporter's recording | Watch reads frames from the recording and returns steps and one failure condition: the active tool should stay `line`, and the recording shows `eraser` |
| 0:40 | Replay page, replay panel: one frame where the page check reads `eraser` (no stepping) | Ember acts on screenshots with key presses and pointer clicks. Foley's page check, not the model, reads `eraser` on the bug build. The same actions must not show it on the fixed build |
| 1:00 | Replay page, test panel: bug FAIL, fixed PASS | Ember wrote this Vitest test through pointer and keyboard input only. It fails on the bug commit with `expected 'eraser' to be 'line'`, and passes on the fix commit. Foley reran it with no model and no key: same result |
| 1:15 | Replay page, Fix section, fix turns | Ember greps and reads the source, then proposes patches. Its first two were refused — one did not build, one was invalid — and the third passed every check. The function name the body gives first reaches Ember in a fix call, through the model-free locate step |
| 1:30 | Replay page, Fix section: Ember's patch beside the upstream fix | Ember's guard returns early while a line is being drawn. Upstream changed the same action's key test instead. Same function, a different guard. Checked by Foley, not reviewed by a person |
| 1:45 | **10855 replay page, "The retake rejected this patch" section: play the reporter's recording beside the rejected retake; on screen the predicate expected `hand`, observed `diamond`** | On an open issue, Ember's first patch passed its own test twice. The retake still showed the wrong tool, so Foley threw it away. The second patch passed the retake too, and Foley kept it |
| 2:00 | 10855 page, "Draft pull request" section (`replay-draft.html`) | Then Foley writes the pull request a maintainer would see: the patch, the test, and exactly what it checked. It is a draft; nothing is posted. |
| 2:10 | Results card (four figures), from the recording guide | The demo run took 15 Ember calls and four minutes, for under two cents. In the last five runs on 9852, two verified a patch. On open issue 10855, Foley verified a patch after its retake rejected the first one. Total spend: $4.30 of the $10 limit. |
| 2:35 | Census index, briefly; then the README on GitHub | Across 50 real reports, the first census observed 5 failures in its first pass and 11 after its rerun. Rerun with the target profile, Foley kept failing tests for two open issues, and on one of them, 10855, it verified a patch. Checked by Foley, not reviewed by a person. The repository is github.com/1wgrumph/foley. `npm run demo:offline` runs the whole loop, fix and retake included, with no key. |

Total shown time is 3:00. The 10 s draft shot comes from trimming the
slower earlier shots (1:00, 1:15, 1:30 and 1:45 each run 15 s); the
results card and the closing shot run 25 s each. These are recorded runs,
not live.

## Criteria to evidence

The organizer's page (read 2026-11-30) names four criteria and gives no
weights; ties break on Technicality.

| Criterion | What the page asks | Evidence |
| --- | --- | --- |
| Technicality | How difficult the project is to recreate, whether it goes beyond the average hackathon project, and how much was built in a short time | Six stages over one governed Ember client: frame-based Watch, a Rust adapter over BRAN for code location, a screenshot-and-pointer browser loop with Foley's own page verdict, fixed-build replay to reject false reproductions, sandboxed test verification on both builds plus a model-free rerun, and a patch stage with bounded grep/read tool turns, edit checks, nearby-test runs and a video retake on a sandboxed Vite build of the patched source. Around that: a reserve-before-send spend ledger under a lock ($9.00 stop), a namespace sandbox for model-written code, a resumable stage journal, core-proof digests, and measured Ember protocol facts (frames against video, reasoning-effort limits, audio, native computer use measured head-to-head). The 2026-12-01 census rerun ([`census-rerun-2026-12-01.json`](evidence/census-rerun-2026-12-01.json)) adds a backlog run of 11 issues with the target profile and repeats on two issues, showing 28 patch rounds of which 4 reached the retake, including 4 patches that passed the kept test and nearby tests but were rejected because the retake still showed the failure. The final-code runs that day ([`live-2026-12-01.json`](evidence/live-2026-12-01.json)) show the same check on an open issue: on 10855 the retake rejected Ember's first patch (expected `hand`, observed `diamond`) and kept the rejected retake at `fix/rejected/1/`, and the next patch passed and was verified. Wave 16 adds the notes self-check (Technicality, Creativity): `foley notes` generations are smoke-tested before any run trusts them, and version 3 on 9852 passed its self-check after 3 rounds — yet verified no patch in 3 runs, for 0 verified with Ember-written notes in 9 runs ([`live-2026-12-02.json`](evidence/live-2026-12-02.json)). After the self-check was made to refuse hedged imports, version 4 failed its self-check, reproduced 9852 in 3 of 3 runs and verified 0: every proof failed on a render helper the notes name and the target lacks, the gap the self-check flagged ([`live-2026-12-02-notes-v4.json`](evidence/live-2026-12-02-notes-v4.json)). See [ARCHITECTURE.md](ARCHITECTURE.md), [SAFETY.md](SAFETY.md), README "Measured Ember facts" |
| Creativity | How creative the project is and whether it is something new | Foley treats the bug reporter's video as the specification and adds the step code agents usually skip: proving the fix by re-shooting the scene. The Retake view plays the reporter's recording beside Foley's replay of the same steps on Ember's patched build, and the patch is kept only when the failure is gone on screen and on the page check. On open issue 10855 the same view answered Ember's first patch by still showing the wrong tool, and Foley kept that rejected retake instead of dropping it. The notes self-check (above, under Technicality) extends the same distrust to Ember-written notes; its limit is plain — version 3 passed on 9852 and still verified no patch, and version 4 failed it, correctly, and also verified none. Ember proposes everything; Foley believes nothing it has not run |
| Demo | Whether the demo is impressive, well engineered and working | The script above, opening on the Retake view and showing Ember's patch beside the upstream fix, from a recorded run whose trace is committed ([`trace/9852/`](../trace/9852/)). `npm run demo:offline` runs the full loop — watch, reproduce, prove, fix, retake — from a fresh clone with no key and no network, including one rejected patch before the verified one |
| Potential | Whether the project points toward new uses of Muse Ember's coding, tool-calling and agentic capabilities | One model does four different agentic jobs in one pipeline: perception over sampled frames, tool-calling against a live browser (screenshots in, typed pointer and keyboard actions out), test authoring inside the target's own runner, and source repair through grep/read/patch turns with rejections fed back. Each job is bounded by a deterministic check, which is the shape that lets the same pattern run unattended over a backlog: the census already runs it over 50 real reports for cents each, the 2026-12-01 rerun kept failing tests with no fixed-build control for 2 issues in 10 of 10 runs while verifying no patch, with the retake rejecting 4 otherwise passing patches, and the final-code runs that day verified a patch on open issue 10855 after a retake rejection — the backlog pattern holds at cents per issue, but open-issue proofs stay without a fixed-build control. Wave 16 adds the draft pull request (Potential, Scale the Real World): `foley draft-pr <runDir>` writes the maintainer-facing draft for a verified run with no model call, and on 10855 it wrote `PULL_REQUEST.md` and `changes.patch` ([`evidence/10855-draft/`](evidence/10855-draft/PULL_REQUEST.md)); its limit is that it drafts only — nothing is posted, and the draft is not reviewed by a person. Fifteen further open-issue runs on 2026-12-01/02 kept a failing test once and verified no patch ([`live-2026-12-02.json`](evidence/live-2026-12-02.json)) |

## Prize fit

- **Best Frontier Build ($2,500)** — "the most impressive, technically
  ambitious or unexpected project built with Muse Ember". Foley is the
  ambitious entry: a closed loop from a stranger's bug video to a verified
  source patch and a re-shot proof video, with the model acting in a
  browser, writing tests and calling grep/read tools. The model writes
  the patched app; Foley's page check, sandboxed tests and retake decide
  whether it is kept. The retake — the reporter's video answered by
  Foley's own recording of the same steps on the patched build — is the
  unexpected part.
- **Scale the Real World ($2,500)** — "solving a real, messy problem at a
  scale, speed, or unit cost that only works because of Ember". The messy
  problem is real: maintainers receive bug reports as bare screen
  recordings and must re-create the failure by hand before any fix can
  start. Foley does that re-creation unattended for $0.017368 and 241 s on
  the demo issue, and ran a dated census of 50 real reports, observing 5
  failures in its first pass and 11 in its rerun, within a total event
  spend of $4.302005 — unit costs that only
  work at Ember's prices ($0.10/$0.50 per million tokens) with prompt
  caching. Honestly bounded: one application so far (Excalidraw), notes
  written by a person for every verified result (Ember-written notes
  verified no patch in 12 runs on 2026-12-01/02), the first census kept no
  test and the 2026-12-01
  rerun kept failing tests with no fixed-build control for 2 issues in 10
  of 10 runs while verifying no patch, and the final-code runs that day
  verified a patch on open issue 10855 after the retake rejected its first
  attempt, with no fixed-build control and a behaviour change a maintainer
  might not accept, and patches checked by Foley rather
  than reviewed by a person. The draft pull request
  ([`evidence/10855-draft/`](evidence/10855-draft/PULL_REQUEST.md)) is a
  draft only — nothing is posted. The README states every limit.

## Event rules to evidence

| Rule | How the repository meets it |
| --- | --- |
| The product's AI uses only `muse-ember-1.0` through the Meta Model API | `src/ember.mjs` holds the only network call; host and model are constants, and another model is refused before any connection (test `TC-R03-1` in `test/ember/`). `tools/check-public.mjs` lists the network hosts named in runtime source and fails on any other model provider |
| Total model spend at most $10 | $4.302005 in total ([`evidence/spend-summary.json`](evidence/spend-summary.json), from `node bin/foley.mjs spend`). `src/ember.mjs` stops at $9.00 and reserves each request's priced upper bound before it is sent. Issue 9852's seventh wave-5 run shows the governor working: refused at the issue's $0.50 case cap before any call |
| Only event work is demonstrated; prior work is identified | `vendor/bran/` is BRAN v0.4.0, unchanged at tag `baseline-bran-v0.4.0`; `git diff --exit-code baseline-bran-v0.4.0 -- vendor/bran` prints nothing. README "Prior work and event work" and [NOTICE](../NOTICE) |
| The repository is public | `node tools/check-public.mjs --tree .` and `gitleaks detect --no-banner --redact` pass before each push. Reporters' recordings are referenced by URL and SHA-256 only and are never committed |
| Prompt and token trace | [`trace/9852/`](../trace/9852/): `summary.json` (15 calls, 94,884 input tokens: 49,808 `uncached_input_tokens` and 45,076 `cached_input_tokens`, 24,400 output tokens, $0.017368, verdict `proof_verified`, `fix_status` `patch_verified`), `calls.json` (each request as sent, with its prompt as text and images as SHA-256 digests; the per-call records keep the name `input_tokens` for the uncached count, see [`trace/README.md`](../trace/README.md)) and `replies.json` (each validated reply, the kept test, both runner outputs, the fix record and the patch). It records 9852 run 31, labelled `9852-fix-retake`, which is the demo run, and is written by `tools/export-trace.mjs` from that run's own call records. `tools/check-public.mjs` fails on a home path, a key shape or inline media in it. The `out/prompts/` folder itself is never committed |
| Setup steps | README "Reproduce", run from a fresh clone (`logs/S7-RETURN.md`) |
