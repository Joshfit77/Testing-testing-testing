import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

/**
 * The backup, photo copy and restore scripts (E-08a) hold members' health and faith data in their hands, so their
 * safety rules are checked here without any database: strict bash mode, no command tracing, no connection string or
 * key in any argument or log line, a production guard that needs BOTH the flag and the exact host in an environment
 * variable, a restore that refuses the source and refuses a database with data, and a rehearsal that only ever drops
 * its own database. The guards are also run for real, with stand-in client tools that record any call: a refused run
 * must stop before any tool is reached. docs/operations/BACKUP_AND_RESTORE.md records the real local rehearsal.
 */
const DIR = join(process.cwd(), "scripts/ops");
const SCRIPTS = ["backup-database.sh", "restore-database.sh", "copy-photos.sh", "restore-rehearsal.sh"];
const LIB = "backup-lib.sh";
const read = (name: string) => readFileSync(join(DIR, name), "utf8");
/** Lines that are code, not comments. */
const code = (name: string) =>
  read(name)
    .split("\n")
    .map((line, i) => ({ line, n: i + 1 }))
    .filter(({ line }) => line.trim() !== "" && !line.trim().startsWith("#"));

const SECRET_VARS = /\$\{?(PGPASSWORD|[A-Z_]*PASSWORD|SUPABASE_SERVICE_ROLE_KEY|DEST_SUPABASE_SERVICE_ROLE_KEY|key)\b/;
const URL_VARS = /\$\{?(SOURCE_DATABASE_URL|TARGET_DATABASE_URL|VERIFY_DATABASE_URL|REH_[A-Z]+_URL)\b/;

describe("backup and restore scripts: static checks", () => {
  it.each([...SCRIPTS, LIB])("%s parses with bash -n", (name) => {
    const r = spawnSync("bash", ["-n", join(DIR, name)], { encoding: "utf8" });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
  });

  it.each(SCRIPTS)("%s runs in strict mode, turns tracing off and loads the shared guards", (name) => {
    const text = read(name);
    expect(text.startsWith("#!/usr/bin/env bash\n")).toBe(true);
    expect(text).toMatch(/^set -euo pipefail$/m);
    expect(text).toMatch(/^set \+x$/m);
    expect(text).toMatch(/backup-lib\.sh"$/m);
    expect(text).not.toMatch(/^\s*set -[a-z]*x/m);
    expect(text).not.toMatch(/bash -x/);
  });

  it("the shared helpers turn tracing off, take URLs from the environment and guard remote hosts", () => {
    const text = read(LIB);
    expect(text).toMatch(/^set \+x$/m);
    // The URL is read by node from the environment (process.env[...]), not passed as an argument.
    expect(text).toContain("process.env[process.env.NGF_URL_VAR]");
    // Both the flag and the exact host are needed.
    expect(text).toContain('case " ${NGF_CONFIRM_REMOTE_HOST:-} " in *" $host "*) confirmed=1 ;; esac');
    expect(text).toContain('if [ "$flag" != 1 ] || [ "$confirmed" != 1 ]; then');
    // Only loopback counts as local: localhost, ::1, the socket, and IPv4 literals 127.x.y.z (no DNS names).
    expect(text).toMatch(/localhost \| ::1 \| ''\) return 0/);
    expect(text).toContain("^127\\.[0-9]{1,3}\\.[0-9]{1,3}\\.[0-9]{1,3}$");
    expect(text).not.toMatch(/127\.\*/);
    // libpq variables that could redirect a tool are dropped before it runs.
    expect(text).toMatch(/PG\*\) unset "\$v"/);
    // Container tools get the password through -e PGPASSWORD (no value on the command line).
    expect(text).toMatch(/-e PGPASSWORD -e PGDATABASE/);
    expect(text).not.toMatch(/-e PGPASSWORD=/);
  });

  it.each([...SCRIPTS, LIB])("%s never prints a password, key or connection string", (name) => {
    for (const { line, n } of code(name)) {
      if (!/\b(echo|printf|ngf_log|ngf_die|say|pass|fail)\b/.test(line)) continue;
      // "${NAME:-}" only tests whether a variable is set; it prints nothing.
      const printed = line.replace(/\$\{[A-Z_]+:-\}/g, "");
      if (SECRET_VARS.test(printed)) {
        // The only place a key is written is a request-header file that only this user can read.
        expect(line, `${name}:${n}`).toMatch(/> "\$work\/(src|dst|st)\.h"$/);
      }
      expect(URL_VARS.test(printed), `${name}:${n} prints a connection string`).toBe(false);
    }
  });

  it.each([...SCRIPTS, LIB])("%s never puts a connection string or key on a command line", (name) => {
    for (const { line, n } of code(name)) {
      // Expanding a URL variable is allowed only as an environment assignment for a child (NAME="$VAR"), to build
      // another such variable, or as "NAME=$VAR" handed to the rehearsal's expect_refusal, which exports it in a
      // subshell (a shell function's arguments never reach a process's argument list).
      if (URL_VARS.test(line)) {
        const stripped = line
          .replace(/\b[A-Z_]+="\$\{?[A-Z_]+(%\/\*)?\}?(\/\$rdb)?"/g, "")
          .replace(/"[A-Z_]+_DATABASE_URL=\$REH_[A-Z]+_URL"/g, "")
          .replace(/\$\{[A-Z_]+:-\}/g, "")
          .replace(/^\s*export [A-Z_]+=.*$/, "");
        expect(URL_VARS.test(stripped), `${name}:${n}: ${line.trim()}`).toBe(false);
      }
      // Keys only ever travel in a header file (-H @file), never as -H "apikey: ..." or -H "Authorization: ...".
      expect(line, `${name}:${n}`).not.toMatch(/-H\s+["']?(apikey|Authorization)/i);
      expect(line, `${name}:${n}`).not.toMatch(/--password|PGPASSWORD=\$/);
    }
  });

  it.each(["backup-database.sh", "restore-database.sh", "copy-photos.sh"])("%s has the production guard", (name) => {
    const text = read(name);
    expect(text).toContain("--i-understand-this-is-remote) remote_ok=1");
    expect(text).toMatch(/ngf_remote_guard "[a-z ]+" "\$[A-Za-z_]+" "\$remote_ok"/);
  });

  it("restore refuses the source, refuses a database with data, and is all-or-nothing", () => {
    const text = read("restore-database.sh");
    expect(text).toContain("is the database this backup came from");
    expect(text).toContain("the target is the same database as SOURCE_DATABASE_URL");
    expect(text).toContain("same cluster identifier and database name");
    expect(text).toContain("--force-empty-check) force_empty=1");
    expect(text).toContain("already holds data in $nonempty table(s)");
    expect(text).toContain("this role cannot read, so it cannot be shown to be empty");
    // Every schema counts (not only public), and an unreadable table is reported rather than skipped.
    expect(text).not.toMatch(/n\.nspname = 'public' or/);
    expect(text).not.toMatch(/where c\.relkind in \('r', 'p'\) and has_table_privilege/);
    expect(text).toContain("--exit-on-error --single-transaction");
    expect(text).toContain("sha256sum --quiet -c SHA256SUMS");
    expect(text).toContain('"$repo/scripts/verify-database.sql"');
    // The safety checks come before pg_restore runs.
    const restoreAt = text.indexOf("pg_restore --no-password");
    for (const guard of ["ngf_check_extra pg_restore", "ngf_remote_guard", "is the database this backup came from", "already holds data in"]) {
      expect(text.indexOf(guard)).toBeGreaterThan(0);
      expect(text.indexOf(guard)).toBeLessThan(restoreAt);
    }
  });

  it("the rehearsal is local only and drops nothing but its own database", () => {
    const text = read("restore-rehearsal.sh");
    expect(text).toContain('ngf_is_loopback "$SRC_HOST" || ngf_die');
    expect(text).toContain('ngf_is_loopback "$ADM_HOST" || ngf_die');
    expect(text).toContain('rdb="ngf_restore_rehearsal_$stamp"');
    expect(text).toMatch(/\[\[ "\$rdb" =~ \^ngf_restore_rehearsal_/);
    // The name carries random digits, and created_db (which makes the exit trap drop the database) is set only after
    // CREATE DATABASE succeeded: inside timed(), on the left of ||, set -e is off, so each step must return itself.
    expect(text).toContain("od -An -N3 -tx1 /dev/urandom");
    const create = text.slice(text.indexOf("do_create() {"), text.indexOf("timed \"2. create"));
    expect(create).toMatch(/create database[^\n]*\|\| return 1\n\s*created_db=1/);
    expect(text).toMatch(/do_drop\(\) \{[^\n]*\|\| return 1; created_db=0; \}/);
    expect(text).toMatch(/do_backup\(\) \{[^\n]*\|\| return 1; \}/);
    const drops = text.match(/drop database[^\n]*/gi) ?? [];
    expect(drops.length).toBeGreaterThan(0);
    for (const d of drops) expect(d).toContain('\\"$rdb\\"');
    // It never confirms a remote host: the one use of the flag is the refusal check (4d).
    expect(text).not.toMatch(/NGF_CONFIRM_REMOTE_HOST=/);
    expect(text.match(/--i-understand-this-is-remote/g)?.length).toBe(1);
    expect(text).not.toMatch(/\btruncate\b|drop table|drop schema/i);
  });

  it("backups never go into the repository unless git ignores the folder", () => {
    expect(read(LIB)).toContain("git -C \"$top\" check-ignore -q");
    for (const name of ["backup-database.sh", "copy-photos.sh"]) expect(read(name)).toContain('ngf_refuse_inside_repo "$out_root"');
  });
});

describe("backup and restore scripts: guards run for real (stand-in tools, no database)", () => {
  const root = mkdtempSync(join(tmpdir(), "ngf-ops-test-"));
  const bin = join(root, "bin");
  const calls = join(root, "calls.log");
  mkdirSync(bin);
  const envLog = join(root, "env.log");
  // Stand-ins for every client tool: they record the call (and the libpq variables they were given) and fail, so a
  // guard that lets a run through is visible. With STANDIN_DB=1, psql and pg_dump --version answer the few questions
  // restore-database.sh asks before restoring (server version, cluster id, the emptiness check), so the run can reach
  // the emptiness check; pg_restore never answers.
  const recordEnv = `printf '%s PGHOSTADDR=%s PGSERVICE=%s PGSERVICEFILE=%s PGOPTIONS=%s PGSYSCONFDIR=%s PGHOST=%s\\n' "$(basename "$0")" "\${PGHOSTADDR-unset}" "\${PGSERVICE-unset}" "\${PGSERVICEFILE-unset}" "\${PGOPTIONS-unset}" "\${PGSYSCONFDIR-unset}" "\${PGHOST-unset}" >> "${envLog}"`;
  for (const tool of ["pg_dump", "pg_restore", "psql", "docker", "curl"]) {
    writeFileSync(join(bin, tool), `#!/usr/bin/env bash\necho "${tool}" >> "${calls}"\n${recordEnv}\nexit 97\n`);
    chmodSync(join(bin, tool), 0o755);
  }
  writeFileSync(
    join(bin, "psql"),
    `#!/usr/bin/env bash
echo psql >> "${calls}"
${recordEnv}
[ -n "\${STANDIN_DB:-}" ] || exit 97
sql=
while [ "$#" -gt 0 ]; do [ "$1" = -c ] && sql=$2; shift; done
case "$sql" in
  *server_version_num*) echo 170000 ;;
  *system_identifier*) echo 2 ;;
  *"as readable"*) printf '%s\\n' "$STANDIN_EMPTINESS" ;;
  *) exit 97 ;;
esac
`,
  );
  writeFileSync(
    join(bin, "pg_dump"),
    `#!/usr/bin/env bash
echo pg_dump >> "${calls}"
${recordEnv}
if [ -n "\${STANDIN_DB:-}" ] && [ "$1" = --version ]; then echo "pg_dump (PostgreSQL) 17.0"; exit 0; fi
exit 97
`,
  );
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const PASSWORD = "not-a-real-password-4821";
  const KEY = "not-a-real-service-key-7313";

  function run(script: string, args: string[], env: Record<string, string>) {
    rmSync(calls, { force: true });
    rmSync(envLog, { force: true });
    const r = spawnSync("bash", [join(DIR, script), ...args], {
      encoding: "utf8",
      env: { PATH: `${bin}:${process.env.PATH}`, HOME: root, NODE_ENV: "test", ...env },
    });
    const tools = existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n") : [];
    const envs = existsSync(envLog) ? readFileSync(envLog, "utf8").trim().split("\n") : [];
    return { status: r.status, out: `${r.stdout}${r.stderr}`, tools, envs };
  }

  const out = join(root, "out");
  const hosted = `postgresql://postgres:${PASSWORD}@db.placeholder-project.supabase.co:5432/postgres`;

  it("backup of a hosted database is refused without the flag, and no tool is reached", () => {
    const r = run("backup-database.sh", ["--out-dir", out], { SOURCE_DATABASE_URL: hosted });
    expect(r.status).not.toBe(0);
    expect(r.out).toContain("is a hosted Supabase project (treated as production)");
    expect(r.tools).toEqual([]);
    expect(r.out).not.toContain(PASSWORD);
  });

  it("the flag alone is not enough; a wrong confirmation host is not enough", () => {
    for (const confirm of [undefined, "db.other-project.supabase.co"]) {
      const r = run("backup-database.sh", ["--out-dir", out, "--i-understand-this-is-remote"], {
        SOURCE_DATABASE_URL: hosted,
        ...(confirm ? { NGF_CONFIRM_REMOTE_HOST: confirm } : {}),
      });
      expect(r.status).not.toBe(0);
      expect(r.out).toContain("NGF_CONFIRM_REMOTE_HOST");
      expect(r.tools).toEqual([]);
      expect(r.out).not.toContain(PASSWORD);
    }
  });

  it("flag plus the exact host gets past the guard (and only then reaches a client tool)", () => {
    const r = run("backup-database.sh", ["--out-dir", out, "--i-understand-this-is-remote"], {
      SOURCE_DATABASE_URL: hosted,
      NGF_CONFIRM_REMOTE_HOST: "db.placeholder-project.supabase.co",
    });
    expect(r.status).not.toBe(0); // the stand-in psql fails
    expect(r.out).toContain("confirmed by flag and NGF_CONFIRM_REMOTE_HOST");
    expect(r.tools[0]).toBe("psql");
    expect(r.out).not.toContain(PASSWORD);
  });

  it("a connection string given as an argument is rejected", () => {
    const r = run("backup-database.sh", [hosted], { SOURCE_DATABASE_URL: hosted });
    expect(r.status).not.toBe(0);
    expect(r.out).toContain("never on the command line");
    expect(r.tools).toEqual([]);
  });

  /** A minimal backup folder whose recorded source is the local database. */
  function fakeBackup(): string {
    const dir = mkdtempSync(join(root, "backup-"));
    writeFileSync(join(dir, "database.dump"), "not a real dump");
    writeFileSync(join(dir, "row-counts.txt"), "public.profiles|1\n");
    writeFileSync(
      join(dir, "backup-info.txt"),
      "format=ngf-backup-1\nsource_label=127.0.0.1:54322/postgres\nsource_host=127.0.0.1\nsource_port=54322\nsource_dbname=postgres\nsource_system_identifier=1\nartifact=database.dump\nencryption=none\nplaintext_sha256=x\n",
    );
    const sums = spawnSync("sha256sum", ["database.dump", "backup-info.txt", "row-counts.txt"], { cwd: dir, encoding: "utf8" });
    writeFileSync(join(dir, "SHA256SUMS"), sums.stdout);
    return dir;
  }

  it("restore into the database the backup came from is refused before any tool runs (localhost spelling too)", () => {
    const dir = fakeBackup();
    for (const target of [`postgresql://postgres:${PASSWORD}@127.0.0.1:54322/postgres`, `postgresql://postgres:${PASSWORD}@localhost:54322/postgres`]) {
      const r = run("restore-database.sh", ["--backup-dir", dir], { TARGET_DATABASE_URL: target });
      expect(r.status).not.toBe(0);
      expect(r.out).toContain("is the database this backup came from");
      expect(r.tools).toEqual([]);
      expect(r.out).not.toContain(PASSWORD);
    }
  });

  it("restore into a hosted database is refused without flag and confirmation", () => {
    const r = run("restore-database.sh", ["--backup-dir", fakeBackup(), "--force-empty-check"], { TARGET_DATABASE_URL: hosted });
    expect(r.status).not.toBe(0);
    expect(r.out).toContain("restore target (db.placeholder-project.supabase.co)");
    expect(r.tools).toEqual([]);
  });

  it("a changed backup is refused", () => {
    const dir = fakeBackup();
    writeFileSync(join(dir, "row-counts.txt"), "public.profiles|2\n");
    const r = run("restore-database.sh", ["--backup-dir", dir], { TARGET_DATABASE_URL: `postgresql://postgres:${PASSWORD}@127.0.0.1:54322/other` });
    expect(r.status).not.toBe(0);
    expect(r.out).toContain("checksums do not match");
    expect(r.tools).toEqual([]);
  });

  it("copying photos from a hosted project is refused without flag and confirmation, and the key is never printed", () => {
    const r = run("copy-photos.sh", ["--out-dir", out], { SUPABASE_URL: "https://placeholder-project.supabase.co", SUPABASE_SERVICE_ROLE_KEY: KEY });
    expect(r.status).not.toBe(0);
    expect(r.out).toContain("source storage (placeholder-project.supabase.co)");
    expect(r.tools).toEqual([]);
    expect(r.out).not.toContain(KEY);
  });

  it("a confirmation host must match exactly (no partial match)", () => {
    for (const confirm of ["placeholder-project.supabase.co", "db.placeholder-project.supabase.co.evil", "*.supabase.co"]) {
      const r = run("backup-database.sh", ["--out-dir", out, "--i-understand-this-is-remote"], { SOURCE_DATABASE_URL: hosted, NGF_CONFIRM_REMOTE_HOST: confirm });
      expect(r.status).not.toBe(0);
      expect(r.out).toContain("refusing");
      expect(r.tools).toEqual([]);
    }
  });

  it("copying photos into the source project without a bucket suffix is refused", () => {
    const local = "http://127.0.0.1:54321";
    const r = run("copy-photos.sh", ["--out-dir", out, "--to-buckets"], {
      SUPABASE_URL: local,
      SUPABASE_SERVICE_ROLE_KEY: KEY,
      DEST_SUPABASE_URL: local,
      DEST_SUPABASE_SERVICE_ROLE_KEY: KEY,
    });
    expect(r.status).not.toBe(0);
    expect(r.out).toContain("would write over the photos");
    expect(r.tools).toEqual([]);
    expect(r.out).not.toContain(KEY);
  });

  it("the rehearsal refuses a source that is not this computer, with no override", () => {
    const r = run("restore-rehearsal.sh", [], {
      NGF_REHEARSAL_SOURCE_URL: hosted,
      NGF_CONFIRM_REMOTE_HOST: "db.placeholder-project.supabase.co",
    });
    expect(r.status).not.toBe(0);
    expect(r.out).toContain("only runs against this computer");
    expect(r.tools).toEqual([]);
    expect(r.out).not.toContain(PASSWORD);
  });
  const local = (db: string) => `postgresql://postgres:${PASSWORD}@127.0.0.1:54322/${db}`;

  it.each([
    ["-d", "postgres"],
    ["--dbname=postgres"],
    ["-h", "127.0.0.9"],
    ["--host=db.placeholder-project.supabase.co"],
    ["-p", "5433"],
    ["-U", "supabase_admin"],
    ["--clean", "--if-exists"],
    ["--create"],
    ["-f", "/tmp/x.sql"],
    [`postgresql://postgres:${PASSWORD}@db.placeholder-project.supabase.co:5432/postgres`],
  ])("restore refuses the pass-through argument %s before any tool runs", (...extra) => {
    const r = run("restore-database.sh", ["--backup-dir", fakeBackup(), "--", ...extra], { TARGET_DATABASE_URL: local("restore_scratch") });
    expect(r.status).not.toBe(0);
    expect(r.out).toContain("only a short list of options may be passed through");
    expect(r.tools).toEqual([]);
    expect(r.out).not.toContain(PASSWORD);
  });

  it.each([["-h", "db.placeholder-project.supabase.co"], ["-d", "postgres"], ["--port=5433"], ["-U", "x"], ["--file=/tmp/x"], ["--format=plain"], ["--exclude-schema=a;b"]])(
    "backup refuses the pass-through argument %s before any tool runs",
    (...extra) => {
      const r = run("backup-database.sh", ["--out-dir", out, "--", ...extra], { SOURCE_DATABASE_URL: local("postgres") });
      expect(r.status).not.toBe(0);
      expect(r.out).toContain("only a short list of options may be passed through");
      expect(r.tools).toEqual([]);
    },
  );

  it("allowed pass-through options get past the check (and only then reach a client tool)", () => {
    const b = run("backup-database.sh", ["--out-dir", out, "--", "--exclude-schema=cron", "--no-comments", "--compress=6"], { SOURCE_DATABASE_URL: local("postgres") });
    expect(b.out).not.toContain("only a short list of options");
    expect(b.tools[0]).toBe("psql");
    const r = run("restore-database.sh", ["--backup-dir", fakeBackup(), "--", "--no-owner", "--no-privileges"], { TARGET_DATABASE_URL: local("restore_scratch") });
    expect(r.out).not.toContain("only a short list of options");
    expect(r.tools[0]).toBe("psql");
  });

  it("libpq variables that could redirect a tool (PGHOSTADDR, PGSERVICE, ...) never reach it", () => {
    const r = run("backup-database.sh", ["--out-dir", out], {
      SOURCE_DATABASE_URL: local("postgres"),
      PGHOSTADDR: "192.0.2.1",
      PGSERVICE: "svc",
      PGSERVICEFILE: join(root, "pg_service.conf"),
      PGOPTIONS: "-c search_path=elsewhere",
      PGSYSCONFDIR: root,
      PGHOST: "192.0.2.2",
    });
    expect(r.status).not.toBe(0); // the stand-in psql fails
    expect(r.tools[0]).toBe("psql");
    expect(r.envs[0]).toBe("psql PGHOSTADDR=unset PGSERVICE=unset PGSERVICEFILE=unset PGOPTIONS=unset PGSYSCONFDIR=unset PGHOST=127.0.0.1");
  });

  it("only real loopback addresses count as this computer (a DNS name starting with 127. does not)", () => {
    const check = (host: string) =>
      spawnSync("bash", ["-c", `. "${join(DIR, LIB)}"; ngf_is_loopback "$1"`, "x", host], { encoding: "utf8" }).status;
    for (const host of ["127.0.0.1", "127.1.2.3", "localhost", "::1", ""]) expect(check(host), host).toBe(0);
    for (const host of ["127.db.prod-project.example.com", "127.0.0.1.example.com", "127.0.0", "localhost.example.com", "db.placeholder-project.supabase.co"])
      expect(check(host), host).toBe(1);
    const r = run("restore-database.sh", ["--backup-dir", fakeBackup()], {
      TARGET_DATABASE_URL: `postgresql://postgres:${PASSWORD}@127.db.prod-project.example.com:5432/postgres`,
    });
    expect(r.status).not.toBe(0);
    expect(r.out).toContain("restore target (127.db.prod-project.example.com) is a hosted database or service");
    expect(r.tools).toEqual([]);
  });

  it.each([
    ["two spellings of the local server", "http://localhost:54321", "http://127.0.0.1:54321/", []],
    ["the same hosted project in another letter case", "https://Placeholder-Project.supabase.co", "https://placeholder-project.supabase.co/", ["--i-understand-this-is-remote"]],
    ["a suffix that lands on another source bucket", "http://127.0.0.1:54321", "http://127.0.0.1:54321", ["--bucket", "avatars", "--bucket", "avatars-copy", "--dest-bucket-suffix", "-copy"]],
    ["a suffix that lands on an app photo bucket", "http://127.0.0.1:54321", "http://127.0.0.1:54321", ["--bucket", "body", "--dest-bucket-suffix", "-scans"]],
  ])("copying photos onto the source server's own buckets is refused: %s", (_label, src, dest, args) => {
    const r = run("copy-photos.sh", ["--out-dir", out, "--to-buckets", ...args], {
      SUPABASE_URL: src,
      SUPABASE_SERVICE_ROLE_KEY: KEY,
      DEST_SUPABASE_URL: dest,
      DEST_SUPABASE_SERVICE_ROLE_KEY: KEY,
      NGF_CONFIRM_REMOTE_HOST: "placeholder-project.supabase.co",
    });
    expect(r.status).not.toBe(0);
    expect(r.out).toContain("would write over the photos");
    expect(r.tools).toEqual([]);
    expect(r.out).not.toContain(KEY);
  });

  it("copy-photos never overwrites by default and refuses --overwrite outside bucket mode", () => {
    const text = read("copy-photos.sh");
    expect(text).toContain('-H "x-upsert: $([ "$overwrite" = 1 ] && echo true || echo false)"');
    expect(text).not.toContain("x-upsert: true'");
    expect(text).toContain("already holds objects. Choose a new --dest-bucket-suffix, or pass --overwrite");
    const r = run("copy-photos.sh", ["--out-dir", out, "--overwrite"], { SUPABASE_URL: "http://127.0.0.1:54321", SUPABASE_SERVICE_ROLE_KEY: KEY });
    expect(r.status).not.toBe(0);
    expect(r.out).toContain("--overwrite only applies with --to-buckets");
    expect(r.tools).toEqual([]);
  });

  it.each([
    ["data outside the public schema", "1|0|app_private.notes", "already holds data in 1 table(s): app_private.notes"],
    ["a table the role cannot read", "0|2|vault.secrets, x.y", "has 2 table(s) this role cannot read, so it cannot be shown to be empty: vault.secrets, x.y"],
  ])("restore refuses a target with %s, and pg_restore is never reached", (_label, emptiness, message) => {
    const r = run("restore-database.sh", ["--backup-dir", fakeBackup()], {
      TARGET_DATABASE_URL: local("restore_scratch"),
      STANDIN_DB: "1",
      STANDIN_EMPTINESS: emptiness,
    });
    expect(r.status).not.toBe(0);
    expect(r.out).toContain(message);
    expect(r.tools).not.toContain("pg_restore");
  });

  it("an empty target passes the emptiness check; --force-empty-check lets a non-empty one through with a warning", () => {
    const empty = run("restore-database.sh", ["--backup-dir", fakeBackup()], { TARGET_DATABASE_URL: local("restore_scratch"), STANDIN_DB: "1", STANDIN_EMPTINESS: "0|0|" });
    expect(empty.out).toContain("target holds no data (0 non-empty tables, 0 unreadable)");
    // The fake dump's recorded checksum does not match, so the run stops there, still before pg_restore.
    expect(empty.out).toContain("does not match the checksum recorded at backup time");
    expect(empty.tools).not.toContain("pg_restore");
    const forced = run("restore-database.sh", ["--backup-dir", fakeBackup(), "--force-empty-check"], {
      TARGET_DATABASE_URL: local("restore_scratch"),
      STANDIN_DB: "1",
      STANDIN_EMPTINESS: "3|1|public.profiles",
    });
    expect(forced.out).toContain("WARNING: the target already holds data in 3 table(s)");
    expect(forced.tools).not.toContain("pg_restore");
  });
});
