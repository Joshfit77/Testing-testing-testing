# Evaluation run requests

Adding a file named `full-<date>.json` or `retest-<date>.json` here, on the `claude/narrow-gate-biblical-ai` branch,
starts the GitHub workflow `.github/workflows/biblical-ai-eval.yml`: the full evaluation (Haiku and Sonnet on every
question, then automated screening) or a 120-question retest. Spending stays within the $10 total recorded in
`../eval-results/spend.json`. Editing this README starts nothing that spends money (no request file is added).
