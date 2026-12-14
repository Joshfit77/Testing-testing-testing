export const OWNER_FACTS: Record<string, { label: string; email: boolean }>;
export function publishedUrl(value: string | undefined): { set: boolean; url: string | null };
export function checkLegalFinal(opts?: { root?: string; env?: Record<string, string | undefined> }): string[];
