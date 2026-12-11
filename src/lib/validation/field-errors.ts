import type { z } from "zod";

/**
 * Turn a ZodError into a flat field → message map for forms. Kept in its own module (APP-1) so client code that only
 * needs this (src/lib/action-state.ts) does not pull in every schema in ./schemas and what they import (the program
 * catalog among them). ./schemas re-exports it, so existing imports keep working.
 */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "form";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}
