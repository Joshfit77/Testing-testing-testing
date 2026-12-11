# Backup and restore (E-08a, E-08c)

Written 2026-12-11. Scripts: `scripts/ops/backup-database.sh`, `scripts/ops/copy-photos.sh`,
`scripts/ops/restore-database.sh`, `scripts/ops/restore-rehearsal.sh` (shared helpers in `scripts/ops/backup-lib.sh`).
Static and guard tests: `tests/unit/ops-backup-scripts.test.ts`. This builds on section 4 of
`docs/operations/RELEASE_ROLLBACK_AND_INCIDENTS.md` and alert D5 in `docs/operations/ALERT_RULES.md`.

## 1. Where things stand

| Item | Status |
|---|---|
| Database backup, restore and verify scripts | Written and **rehearsed locally** (section 7). Not yet run against any hosted project |
| Photo copy script | Written and **rehearsed locally** against the local Storage API with synthetic files (section 7) |
| Supabase plan-level backups / point-in-time recovery | **Founder decision.** Check what the plan includes; nothing here assumes a plan or a price |
| RPO / RTO targets, retention, schedule | **Proposals** (sections 3 and 5) for the founder to accept or change |
| Witnessed restore on a hosted project (E-08c) | **Not done.** Checklist in section 8 |

## 2. What has to be protected

| Data | Where | Covered by |
|---|---|---|
| Accounts (`auth.users`), workouts, nutrition, sleep, runs, journals, prayer, entitlements, migration history | Supabase Postgres | Supabase plan backups (primary) and our own `pg_dump` (secondary) |
| Progress photos, Body Scan photos, avatars | Supabase Storage buckets `progress-photos`, `body-scans`, `avatars` (all private) | **Not in any database backup**: the database holds only their names (`storage.objects`). `copy-photos.sh` copies the files |
| Exercise media | Storage bucket `exercise-media` (public, uploaded by admins) | Re-uploadable from the originals; copy with `--bucket exercise-media` if wanted |
| Roles, database-level settings, the pg_cron job | Postgres cluster | **Not in `pg_dump`.** A new Supabase project comes with Supabase's standard roles; check custom settings by hand; the cron job is created by migration 053 (see section 6) |
| Code | GitHub | — |
| Secrets | Vercel, GitHub, Supabase settings | Not backed up here. Keep a private list of which secrets exist (names only) |

Backups hold members' health and faith data. They are as sensitive as the live database.

## 3. Primary mechanism: Supabase's own backups

The provider's backups (daily backups and, where bought, point-in-time recovery) are the first line: they need no
script and the provider restores them. Which of these a project has depends on the
Supabase plan and add-ons. **The founder must check the current plan and its price in the Supabase dashboard
(Database → Backups, and the billing page) before paying members arrive.** This document does not state prices or
retention periods for the provider: none were verified here.

What to confirm in the dashboard, and write down privately:

1. Are daily backups listed for the production project, and how many days back do they go?
2. Is point-in-time recovery enabled? If so, how far back?
3. Can a backup be restored into a **new** project (so the live one is never overwritten)?
4. Storage files are separate: confirm whether the plan's backups include Storage objects. Assume they do not until the
   dashboard or Supabase's documentation says otherwise; `copy-photos.sh` covers them either way.

### Proposed targets (founder decision)

| | Beta / TestFlight (test data only) | Paying members |
|---|---|---|
| Database RPO (data you could lose) | 7 days: weekly own dump, plus a dump before every migration | 24 hours with daily provider backups; minutes if point-in-time recovery is bought |
| Database RTO (time to be back) | 1 working day | 4 hours to a restored, verified copy; same day back in service |
| Photos RPO | Accept the gap (test photos) | 24 hours (daily copy) |
| Photos RTO | — | 1 day |

## 4. Our own backups (secondary, held by you)

Every script reads connection strings and keys from environment variables only, never prints them, and refuses any
address that is not this computer unless **both** `--i-understand-this-is-remote` is passed **and**
`NGF_CONFIRM_REMOTE_HOST` is set to exactly that host (two exact hosts, separated by a space, for a copy between
two hosted projects). Every hosted address is treated as production; only `localhost`, `::1`, the local socket and
IPv4 literals `127.x.y.z` count as this computer (a DNS name that merely starts with `127.` does not). Before running a
PostgreSQL tool the scripts drop every `PG*` variable from your shell (such as `PGHOSTADDR`, `PGSERVICE`,
`PGOPTIONS`) apart from certificate-trust files, so the tool connects exactly where the guards checked. Run them from a private computer, write to a folder outside the repository (the scripts refuse a folder inside it unless git ignores
it), and never upload a backup as a CI artifact (the repository is public). `read -rs` below keeps the connection
string and key out of the screen and the shell history.

**Database.** Use the direct connection string (port 5432), not the transaction pooler:

```
read -rs SOURCE_DATABASE_URL && export SOURCE_DATABASE_URL   # paste the direct connection string; nothing is shown
export NGF_CONFIRM_REMOTE_HOST=<the host part of that string>
export NGF_BACKUP_AGE_RECIPIENT=<your age public key, age1...>     # optional but recommended
bash scripts/ops/backup-database.sh --out-dir ~/ngf-backups --i-understand-this-is-remote
```

It writes `ngf-backup-<UTC time>/` with `database.dump` (or `database.dump.age` / `.gpg`), `SHA256SUMS`,
`backup-info.txt` (source host, versions, latest migration, sizes, timings: no secrets) and `row-counts.txt` (the
exact row count of every table, taken in the **same snapshot** as the dump, so a restore can be compared exactly even
while members keep writing). Roles are not included (`pg_dump` never includes them).

Encryption: with `NGF_BACKUP_AGE_RECIPIENT` (an age public key) or `NGF_BACKUP_GPG_RECIPIENT` (a gpg key in your
keyring), the dump is encrypted as it is written; no unencrypted copy touches the disk. Keep the private key offline
and in two places; without it the backup cannot be read. Encryption is optional so a first backup is never blocked.

If the installed `pg_dump` is older than the server, set `NGF_PG_CLIENT_IMAGE` to a trusted container image with the
matching client (locally: the Supabase database image). The connection still travels only in environment variables.

Extra `pg_dump` options can follow `--`, but only from a short allow-list (`--exclude-schema=`, `--schema=`,
`--exclude-table=`, `--exclude-table-data=`, `--table=`, `--compress=0-9` and a few `--no-...` options; `--help` lists
them). Connection and output options (`-h`, `-d`, `-p`, `-U`, `-f`, a connection string) are refused before anything
runs, because the guards only ever check the URL in the environment.

**Photos.**

```
export SUPABASE_URL=https://<project>.supabase.co
read -rs SUPABASE_SERVICE_ROLE_KEY && export SUPABASE_SERVICE_ROLE_KEY   # paste the service role key
export NGF_CONFIRM_REMOTE_HOST=<project>.supabase.co
bash scripts/ops/copy-photos.sh --out-dir ~/ngf-photo-copies --i-understand-this-is-remote
```

It lists every object in `progress-photos`, `body-scans` and `avatars` through the Storage API, downloads each,
checks its size against the listing, and writes `<bucket>/<path>` plus `photo-manifest.tsv` (bucket, path, size,
sha256), `copy-info.txt` and `SHA256SUMS`. With `NGF_BACKUP_AGE_RECIPIENT` set, each file is stored encrypted
(`<path>.age`); the manifest keeps the original size and sha256. `--to-buckets` with `DEST_SUPABASE_URL` /
`DEST_SUPABASE_SERVICE_ROLE_KEY` copies into private buckets of the same names in another project instead (add
`--dest-bucket-suffix SUFFIX` for differently named buckets). When the destination is the same server as the source
(compared by lower-cased host and port, with `localhost` and `127.0.0.1` counted as one), every destination bucket
must be a new name: one that is a source bucket or one of the app's buckets is refused. A destination bucket that
already holds objects is refused unless `--overwrite` is given, and without it no object is ever replaced
(`x-upsert: false`); for a repeated copy into the same project, use a new suffix per run (for example the date) or
`--overwrite`. After copying it lists the destination and compares every size with the manifest. The key is sent in a header
file only you can read, never on a command line. Nothing in the source buckets is changed or deleted. Each run is a full copy (fine at launch
volumes; an incremental mode can come later if copies become slow).

**Restore.**

```
read -rs TARGET_DATABASE_URL && export TARGET_DATABASE_URL   # a NEW, EMPTY database
bash scripts/ops/restore-database.sh --backup-dir ~/ngf-backups/ngf-backup-<time>
```

Before writing anything it checks the checksums, refuses the database the backup came from (same host, port and name;
`localhost` and `127.0.0.1` count as the same; or the same cluster identifier and name; or `SOURCE_DATABASE_URL`),
refuses a target where any table outside the system catalogs holds a row, in any schema (only the migration
bookkeeping tables of Supabase's own services, which a new project fills by itself, are not counted), refuses a target
with a table the connecting role cannot read (it might hold data), unless `--force-empty-check` is given, and refuses
a hosted target without the flag and confirmation. Extra `pg_restore` options after `--` come from an allow-list of
`--no-...` options and `--verbose` only; `-d`, `-h`, `-p`, `-U`, `--clean`, `--create`, `--if-exists` and `-f` are
refused before anything runs, so nothing can point `pg_restore` at a database the checks never saw. Then it
runs `pg_restore` in **one transaction that stops at the first error** (all or nothing), runs
`scripts/verify-database.sql` against the target, and compares the row count of every table with `row-counts.txt`.
Any failed check or differing count ends with a non-zero exit. `VERIFY_DATABASE_URL` can name the same database as
the everyday role (on Supabase: `postgres`) when the restore needs a more privileged one (section 6).

## 5. Schedule and retention (proposals)

| What | When | Keep |
|---|---|---|
| Provider backups | Daily, automatic (if the plan has them) | Whatever the plan gives; note it privately |
| `backup-database.sh` | Before every migration on a hosted project (as `RELEASE_ROLLBACK_AND_INCIDENTS.md` already asks); weekly otherwise | 4 weekly + 6 monthly, encrypted, on two separate private disks or accounts |
| `copy-photos.sh` | Weekly in beta; daily once members store real photos | 7 daily + 4 weekly |
| `restore-rehearsal.sh` (local) | After any change to the scripts or a large migration | Nothing kept (it cleans up) |
| Witnessed restore on a throwaway project (E-08c) | Before paying members, then every 6 months | The written record |

Retention and deletion: when a member deletes their account, the app removes their rows and photos, but copies remain
in backups until those backups expire. How long that may be, and what the privacy policy must say about it, is a
**question for counsel**; the retention numbers above are engineering proposals only.

## 6. What the local rehearsal found

- **Client version.** The installed `pg_dump` here is 16 and the local server is 17; `pg_dump` refuses a newer server.
  The scripts check this and explain; the rehearsal uses the local database image's own client tools.
- **Roles on Supabase.** In an earlier probe, restoring the full dump as the `postgres` role (not a superuser on
  Supabase) gave 140 errors such as `must be able to SET ROLE "supabase_auth_admin"` and `permission denied to change
  default privileges`. As the local superuser the same dump restored with **no errors** once the `cron` schema was
  left out (next point). A hosted project does not give you a superuser, so restoring a whole-database dump into a new
  hosted project is **not expected to work as is**: there the provider's own restore is the route, and our dump is for
  copying back specific rows from a separate restored copy (for example a local one, which is what was rehearsed
  here). The witnessed restore (section 8) must settle the hosted route.
- **pg_cron.** The `cron` schema can only live in the server's main database, so the rehearsal leaves out the schema
  and the `pg_cron` extension (`--skip-schema cron --skip-extension pg_cron`; 19 of 2,601 archive entries in the latest run, including
  the 2 cron tables with 8 rows). `verify-database.sql` reports that as its one warning. In a new hosted project, the
  `faith-journeys-settle` job must exist after restore (migration 053 creates it).
- **Database-level settings** (`alter database ... set ...`) and roles are not in `pg_dump`.
- **Who runs the checks matters.** `verify-database.sql` compares constraint definitions as text, which depends on the
  connecting role's `search_path`: run as the local superuser it reported 4 false failures (`REFERENCES users(id)`
  printed without its schema). Run as `postgres` (via `VERIFY_DATABASE_URL`) every check passed.

## 7. Local rehearsal, not production: recorded output

Run on 2026-12-11 at 18:42 UTC with `bash scripts/ops/restore-rehearsal.sh --keep-files`, after the fixes from the
independent review (section 10), against the local Supabase stack (127.0.0.1:54322 and :54321) holding **local test
data only** (accounts made by the automated tests). Nothing hosted was touched. The rehearsal database was created,
checked and dropped. The main local database's tables were only read, apart from the photo step's two temporary
buckets, which were created and removed again.

The block below is `rehearsal-report.txt` from that run, **pasted verbatim** (long lines are not wrapped; lines 4 and 7
and the `objects=` line end in a space in the original).

```
LOCAL REHEARSAL, NOT PRODUCTION. 2026-12-11T18:42:32Z
source 127.0.0.1:54322/postgres; rehearsal database 127.0.0.1:54322/ngf_restore_rehearsal_20261211_184232_4540f8; client tools: supabase/postgres:17.11.0.004
TIME  1. backup (pg_dump custom format + snapshot row counts): 2263 ms
      latest_migration=20261211000114 (103 applied) artifact=database.dump artifact_bytes=2758872 encryption=none toc_entries=2601 tables_counted=175 rows_counted=30248 
TIME  2. create ngf_restore_rehearsal_20261211_184232_4540f8: 396 ms
TIME  3. restore (pg_restore, one transaction) + verify-database.sql + row counts: 2914 ms
PASS  restore completed: restore_target=127.0.0.1:54322/ngf_restore_rehearsal_20261211_184232_4540f8 verify=PASS: 225 checks ok, 1 check(s) NOT verified (see the WARNING notes above; -v strict=1 fails them). row_counts=173 tables match (30232 rows); 0 differ; 0 missing; 2 left out duration_ms=2839 
        verify: base (001-105) | 16 | ok
        verify: 106 | 39 | ok
        verify: 107 | 21 | ok
        verify: 108 | 14 | ok
        verify: 109 | 8 | ok
        verify: 110 | 14 | ok
        verify: 111 | 2 | ok
        verify: 112 | 72 | ok
        verify: 113 | 2 | ok
        verify: 114 | 35 | ok
        verify: pg_cron | 1 | NOT VERIFIED (1)
        verify: member AI | 2 | ok
        verify: pg_cron | WARNING | cron_job faith-journeys-settle [*/15 * * * * && select public.faith_journeys_settle_due() && public.faith_journeys_settle_due(timestamp with time zone) && 45 minutes] | pg_cron is not installed in this database: job NOT verified (it does not run here)
        verify: member AI | info | other AI switches | ai_coach (master) true; meal_photo false; live AI testers with access: 0; emergency stop not set (off); declared incident none
        verify: PASS: 225 checks ok, 1 check(s) NOT verified (see the WARNING notes above; -v strict=1 fails them). Read only: nothing was changed.
      restoring 2582 of 2601 archive entries (left out: schemas [cron] extensions [pg_cron])
      row counts: 173 tables match (30232 rows); 0 differ; 0 missing; 2 left out
PASS  4a. restore into the source database is refused
PASS  4b. restore into a database that already holds data is refused
PASS  4c. a hosted (production-looking) target is refused without the flag and confirmation
PASS  4d. the flag alone is not enough
PASS  4e. a changed backup is refused (checksums)
PASS  4f. the source database's migration history is unchanged (103)

      table                                    backup   restored
      auth.users                                    96         96 same
      public.profiles                               96         96 same
      public.workout_sessions                       12         12 same
      public.workout_sets                           20         20 same
      public.meals                                  11         11 same
      public.meal_items                             18         18 same
      public.weight_entries                         96         96 same
      public.faith_journal_entries                   3          3 same
      public.user_entitlements                      96         96 same
      public.progress_photos                         0          0 same
      public.body_scans                              0          0 same
      storage.buckets                                4          4 same
      storage.objects                                0          0 same
      supabase_migrations.schema_migrations        103        103 same

TIME  6. drop ngf_restore_rehearsal_20261211_184232_4540f8: 286 ms
PASS  6. rehearsal database dropped
      uploaded 5 synthetic files (random bytes, labelled synthetic) to the temporary private bucket ngf-rehearsal-20261211-184232-4540f8
PASS  7a. folder copy: manifest path, size and sha256 match all 5 originals
PASS  7b. every copied file's sha256 matches the manifest
      objects=5 bytes=300085 duration_ms=309  (real photo buckets: progress-photos: 0 objects, 0 bytes;body-scans: 0 objects, 0 bytes;avatars: 0 objects, 0 bytes;)
PASS  7c. bucket-to-bucket copy into ngf-rehearsal-20261211-184232-4540f8-copy: destination listing matches the manifest
PASS  7d. temporary buckets removed
TIME  7. photos (upload synthetic, copy to folder, copy to bucket, clean up): 1280 ms
TIME  total: 12567 ms
RESULT: PASS (local rehearsal, not production)
```

An earlier run with `--with-age` (dump and photo copies encrypted with a throwaway age key made for that run), made in
the first round before the review fixes and not repeated since, was recorded as passing: only `database.dump.age` was
stored, the restore decrypted it and matched the recorded checksum, the verify checks and the table comparison
passed, and the encrypted photo copies decrypted to the original sha256 values. Its report file was not kept.

What the timings mean: a 2.8 MB dump of a small test database. They say nothing about production sizes; the
witnessed restore must time the real thing.

What this does **not** prove: a restore into a hosted project, the provider's own restore, real member volumes, or a
photo copy from a hosted project. The local photo buckets were empty, so the photo path was proven with 5 synthetic
files in a temporary bucket.

## 8. Witnessed restore (E-08c): checklist

Do this once before paying members, with a second person watching, and write down the answers. Use a **throwaway
project**; never the live one.

1. [ ] Date, who ran it, who watched.
2. [ ] Provider side: in the dashboard, note the latest available backup time (and point-in-time window, if any).
3. [ ] Take an own backup of production: `backup-database.sh` (encrypted), and `copy-photos.sh`. Note both durations
       and the `rows_counted` / `objects` totals.
4. [ ] Create a new, empty throwaway Supabase project. Restore into it by the provider's route (dashboard restore to
       a new project, if the plan offers it) **or** by the documented CLI route; record which, and every error.
5. [ ] Run `scripts/verify-database.sql` against the throwaway project as `postgres`: every line ok.
6. [ ] Compare row counts with the backup's `row-counts.txt` (`restore-database.sh` does this; or run the count query
       from `backup-lib.sh` by hand). Record any difference and its cause.
7. [ ] Confirm the `faith-journeys-settle` pg_cron job exists and is active in the throwaway project.
8. [ ] Copy the photos into the throwaway project's buckets: `copy-photos.sh --to-buckets` with the throwaway project
       as `DEST_SUPABASE_URL` and both exact hosts in `NGF_CONFIRM_REMOTE_HOST`, separated by a space. Check counts
       and sizes against the manifest.
9. [ ] Point a local copy of the site at the throwaway project; sign in as a staff test account that exists in
       production (never a member's account); open a workout, a journal entry and a progress photo.
10. [ ] Record: time from "start" to "verified" (this is the measured RTO), data age at restore (measured RPO).
11. [ ] Delete the throwaway project and the local copies of the backup used for the test (or move them into the
        normal retention set).
12. [ ] File the record privately; update the targets in section 3 if the measured times differ.

## 9. Running the rehearsal yourself

```
npx supabase start          # the local stack
bash scripts/ops/restore-rehearsal.sh               # add --with-age to rehearse encryption, --keep-files to inspect
npx vitest run --project unit tests/unit/ops-backup-scripts.test.ts
```

The rehearsal only accepts local addresses (there is no override), creates and drops only a database named
`ngf_restore_rehearsal_<time>_<6 random hex digits>` (if that name already exists it stops and drops nothing), and
removes its temporary buckets and files unless `--keep-files` is given.

## 10. Independent review fixes (2026-12-11)

An independent review of the first version found these problems; each is fixed and has a unit test in
`tests/unit/ops-backup-scripts.test.ts`.

| Finding | Fix |
|---|---|
| Options after `--` went straight to `pg_restore` / `pg_dump`, so `-d`, `-h`, `--clean` could aim them past the guards | Allow-list of harmless options; everything else refused before any tool runs |
| `PGHOSTADDR`, `PGSERVICE`, `PGSERVICEFILE` and similar variables from the caller's shell could redirect a tool | Every `PG*` variable except certificate-trust files is dropped before a tool runs |
| `127.*` accepted DNS names such as `127.db.example.com` as this computer | Only IPv4 literals `127.x.y.z`, `localhost`, `::1` and the local socket |
| The photo copy compared source and destination URLs as raw strings and uploaded with `x-upsert: true` | Host and port compared after normalising; source and app bucket names refused on the same server; non-empty destination refused without `--overwrite`; no replacing by default |
| A failed `CREATE DATABASE` in the rehearsal still marked the database as its own, so the exit trap could drop another run's database | Each step returns at its first failure; the name has a random part and is checked before creating |
| The "target holds data" check looked only at `public` and three tables, and skipped unreadable tables | Every non-system schema counts; unreadable tables are refused |
| Section 7 called an abridged, re-wrapped output "recorded output" | Replaced by the verbatim report of a new run |
