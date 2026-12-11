# Disk space for local and agent runs

On 11 December 2026 a development session ran out of disk during a full build and browser-test run. Command output
written while the disk was full was lost, and a run's own records were cut short. Source files were not damaged, and
git reported no corruption afterwards. The lost work had to be found and redone. These safeguards stop that happening
again.

## What uses the space

Approximate sizes from that session:

| Item | Approximate size | Safe to delete? |
|---|---|---|
| `.next/` (production build and its cache) | 1 to 2 GB | Yes. Rebuilt by `npm run build`. |
| `test-results/`, `playwright-report/` (screenshots, reports) | 100 MB to over 1 GB after many runs | Yes, once a run's failures have been read |
| npm cache (`~/.npm/_cacache`) | several hundred MB | Yes. Run `npm cache clean --force`. |
| `node_modules/` | about 1.5 GB | Only if you will run `npm ci` again |
| Local Supabase (Docker volumes) | varies | No, unless you mean to rebuild the local database |

## Safeguards in the repository

- `scripts/e2e-mocked.sh` refuses to start when less than 500 MB is free. Set `E2E_MIN_FREE_MB` to change the limit,
  or set it to `0` to turn the check off. `tests/unit/e2e-disk-guard.test.ts` checks this.
- The CI browser job runs on GitHub's hosted runners, which start empty for every run. It uploads its HTML report only
  when the run fails, and keeps it for 14 days.

## Practice for long sessions (people and agents)

1. Check free space before a build or a browser run with `df -Pm .`. A build needs about 1.5 GB free, and a full
   browser run about 600 MB.
2. Only one build at a time. Parallel agents must not each build: one build, then the browser runs use it.
3. Delete `test-results/` and `playwright-report/` once their results have been recorded.
4. Keep important results in more than one place. For example, write an agent's result to a file as well as returning
   it, so that one lost record does not lose the result.
5. If the disk fills, stop, free space with the deletions in the table above, then check the work. Run `git fsck`,
   and look for files that are empty or end part-way through. Only then continue.
