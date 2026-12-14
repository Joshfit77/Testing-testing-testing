import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, deleteTestUser, makeAdmin, stackAvailable, type TestUser } from "./helpers";
import { approve, founderTestState, sql, sqlNoTriggers } from "./founder-ai-test-helpers";

/**
 * The shared clean-up of the founder testing suites (founderTestState) runs against a database other suites may be
 * using at the same moment. It must remove only what its own suite made: an approval another process made meanwhile
 * stays, and is back in force when the suite's own approval had superseded it.
 */
const available = await stackAvailable();

describe.skipIf(!available)("founder testing clean-up: only the suite's own approvals", () => {
  let mine: TestUser;
  let other: TestUser;

  beforeAll(async () => {
    [mine, other] = await Promise.all([createTestUser("fah-mine"), createTestUser("fah-other")]);
    await Promise.all([makeAdmin(mine), makeAdmin(other)]);
  });

  afterAll(async () => {
    // The approval made "by another process" is this file's own: removed here with its audit rows.
    if (other) {
      sqlNoTriggers(
        `delete from public.admin_audit_logs where entity_type = 'founder_ai_test_approval' and actor_id = '${other.id}'::uuid; ` +
          `delete from public.founder_ai_test_approvals where approved_by = '${other.id}'::uuid`,
      );
    }
    await Promise.all([deleteTestUser(mine), deleteTestUser(other)]);
  });

  it("restore leaves another process's approval in place, and back in force", async () => {
    const state = founderTestState();
    // Another process approves while this suite runs; then this suite approves, which supersedes it.
    const theirs = await approve(other.client, 2, 1);
    expect(theirs.error).toBeNull();
    const ours = await approve(mine.client, 3, 1);
    expect(ours.error).toBeNull();
    state.restore([mine.id]);
    const left = sql(`select id, superseded_at is null from public.founder_ai_test_approvals where id in ('${theirs.data as string}'::uuid, '${ours.data as string}'::uuid)`);
    expect(left).toEqual([[theirs.data as string, "t"]]);
  });
});
