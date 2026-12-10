import "server-only";

/** The most rows the database returns for one request (supabase/config.toml max_rows); a larger .limit() is ignored. */
export const MAX_ROWS = 1000;

/**
 * Page through a query until a short page comes back. The query must have a stable order (ending in a unique column),
 * or pages can overlap or skip rows.
 */
export async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += MAX_ROWS) {
    const { data, error } = await page(from, from + MAX_ROWS - 1);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < MAX_ROWS) break;
  }
  return out;
}
