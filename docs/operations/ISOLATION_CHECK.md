# Two-account isolation check (E-03c)

`scripts/ops/isolation-check.ts` signs in as two ordinary test members through the public API and checks that
member B, and a signed-out visitor, cannot read or change member A's rows in any member-owned table
(`USER_TABLES`, the same list the data export and account deletion use), or list or download A's private files.

It uses only the public anon key and the two members' passwords, so it runs against staging from any computer.
A service-role key is refused.

## Run it

1. Create two **test** accounts on the target (never real members). Sign in as A in the app and use every area you
   want covered: a workout, a run, a meal, water, a journal entry, a prayer, a progress photo, a goal.
2. Run:

   ```sh
   ISO_SUPABASE_URL=https://<project>.supabase.co ISO_ANON_KEY=<anon key> \
   ISO_A_EMAIL=… ISO_A_PASSWORD=… ISO_B_EMAIL=… ISO_B_PASSWORD=… \
   npm run -s ops:isolation -- --json=isolation.json
   ```

   Add `--include-delete` to also try deleting A's rows as B. If isolation were broken, that would really delete A's
   test rows, so it is off by default.
3. Read the result:
   - `LEAK` lines: B or a visitor saw or changed A's data. Exit code 1. Stop and fix before launch.
   - "Proven": A has data in that table and nothing leaked.
   - "Not proven": A has no data there, so the check shows nothing. Use that area as A and run again.

## What it changes

- Reads.
- An update that sets A's owner column to the value it already has. This changes nothing even if the rules were
  broken.
- With `--include-delete` only, a delete aimed at A's rows.

It never inserts, and it never prints emails, ids or tokens.

## Not covered (see the integration tests)

`tests/integration/cross-user-isolation.test.ts` runs locally with the service role and also covers:

- inserting rows that claim to be A's;
- attaching child rows to A's parents;
- admin visibility;
- security-definer functions.

A penetration test on staging covers these on the real deployment.

## Verified here

On the local stack (2026-12-11):

- **Clean run:** 0 leaks, exit 0.
- **Planted fault:** a temporary `for select to authenticated using (true)` policy on `faith_journal_entries` was
  reported as `LEAK … member B reads A's rows`, with exit 1. The policy was then removed.
- **Not yet run against staging:** no staging project exists yet.
