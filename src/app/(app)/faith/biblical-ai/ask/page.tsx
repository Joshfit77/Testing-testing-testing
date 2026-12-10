import { redirect } from "next/navigation";
import { loadBiblicalAiAccess } from "@/server/biblical-ai-access";

/** The former "Ask" screen: Biblical AI is now one chat at /faith/biblical-ai. Old links keep working. */
export default async function AskRedirect({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Still "not found" while the feature is off (loadBiblicalAiAccess checks the flag).
  await loadBiblicalAiAccess();
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(await searchParams)) {
    if (k === "category") continue;
    if (typeof v === "string") q.set(k, v);
  }
  const s = q.toString();
  redirect(`/faith/biblical-ai${s ? `?${s}` : ""}`);
}
