// Free check that the API key works and both evaluation models are available: lists the models (no charge, no
// tokens). Prints only whether the key looks right, whether it was accepted and which of the models it can use.
// Never prints the key or any part of it, even in an error (a malformed value would otherwise appear in Node's
// "invalid header value" message). Further model ids may be named (the Phase 5 judge model, for instance):
//   node scripts/eval/check-key.mjs [model ...]
const key = process.env.ANTHROPIC_API_KEY ?? "";
if (!key) {
  console.log("No API key in the environment.");
  process.exit(1);
}
if (!/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key)) {
  const lines = key.split(/\r?\n/).filter((l) => l.trim()).length;
  console.log(`The saved secret is not a single Anthropic API key (it has ${lines} non-empty line${lines === 1 ? "" : "s"}; a key is one line starting with "sk-ant-", with no spaces). Replace the secret with only the key.`);
  process.exit(1);
}
let res;
try {
  res = await fetch(`${(process.env.ANTHROPIC_BASE_URL ?? "https://api.anthropic.com").replace(/\/$/, "")}/v1/models?limit=100`, { headers: { "x-api-key": key, "anthropic-version": "2023-06-01" } });
} catch (err) {
  console.log(`Couldn't reach the API (${err instanceof Error ? err.name : "error"}).`);
  process.exit(1);
}
if (!res.ok) {
  console.log(`The API key was not accepted (HTTP ${res.status}).`);
  process.exit(1);
}
const ids = new Set(((await res.json()).data ?? []).map((m) => m.id));
console.log("API key accepted (listing models costs nothing).");
let ok = true;
for (const m of [...new Set(["claude-haiku-5-5", "claude-sonnet-5-5", ...process.argv.slice(2).filter((a) => /^claude-[a-z0-9-]+$/.test(a))])]) {
  const has = ids.has(m);
  ok &&= has;
  console.log(`${m}: ${has ? "available" : "NOT available"}`);
}
process.exit(ok ? 0 : 1);
