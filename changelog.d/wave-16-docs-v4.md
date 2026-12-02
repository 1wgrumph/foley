# Wave 16 docs: notes version 4 and the true spend output

- Records Ember notes version 4 (`main` `0f6d45f`) and its three 9852 runs:
  self-check failed after 3 rounds, 3 of 3 reproduced, 0 verified
  (`docs/evidence/live-2026-12-02-notes-v4.json`).
- Total live spend is $4.302005; the README spend table has a row for this
  work.
- Replaces the `foley spend` output in the README and
  `docs/evidence/spend-summary.json` with the ledger's actual output. The
  previous wave-16 text showed per-stage values that the command never
  printed and explained the resulting gap incorrectly; the real output
  differs from its total only by the known 14,298 µUSD.
