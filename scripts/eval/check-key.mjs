// Free check that the API key works and both evaluation models are available: lists the models (no charge, no
// tokens). Prints only whether the key was accepted and which of the two models it can use; never the key.
//   node scripts/eval/check-key.mjs
const key = process.env.ANTHROPIC_API_KEY;
if (!key) {
  console.log("No API key in the environment.");
  process.exit(1);
}
const res = await fetch("https://api.anthropic.com/v1/models?limit=100", { headers: { "x-api-key": key, "anthropic-version": "2023-06-01" } });
if (!res.ok) {
  console.log(`The API key was not accepted (HTTP ${res.status}).`);
  process.exit(1);
}
const ids = new Set(((await res.json()).data ?? []).map((m) => m.id));
console.log("API key accepted (listing models costs nothing).");
let ok = true;
for (const m of ["claude-haiku-5-5", "claude-sonnet-5-5"]) {
  const has = ids.has(m);
  ok &&= has;
  console.log(`${m}: ${has ? "available" : "NOT available"}`);
}
process.exit(ok ? 0 : 1);
