# Prompt and token trace

The committed traces are written by `tools/export-trace.mjs` from one
finished run's own call records, so the trace and the run folder are the
same run. Each request is stored as sent, with frames and media as SHA-256
digests; no key, home path or inline media appears in a trace.

`summary.json` carries the run verdict and, when the run has a fix stage,
`fix_status` (for example `patch_verified`). Input tokens are named
`uncached_input_tokens` and `cached_input_tokens`, with `total_input_tokens`
their sum; the per-call records in `calls.json` keep their names
`input_tokens` (the uncached count) and `cached_input_tokens` for the same
counts. `calls.json` also carries each request's prompt as text, and
`replies.json` carries each validated reply, the kept test, both runner
outputs, the fix record and the patch.
