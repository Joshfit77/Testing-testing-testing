# Biblical AI: neural embedding search (research only, 2026-11-30)

**Status: researched, not built.** Nothing was downloaded or installed. Both options below need the owner's approval:
the self-hosted one for a new dependency and a model file, the hosted one for cost and for sending members'
questions to another company.

## Why

Lexical retrieval finds about 62% of key passages on independent questions (RETRIEVAL.md). Most of the remaining misses
share few words with the question ("If Jesus is God, who was he praying to?" → Philippians 2). An embedding model
places a question and a verse close together when they mean similar things, whatever their wording. It would be a
**seventh source** beside the existing six (nothing removed): the nearest passages by meaning, within the same budget,
text always from the BSB.

## Options

| | A. Self-hosted small model (recommended) | B. Hosted embedding API |
|---|---|---|
| Model | BAAI bge-small-en-v1.5, 384 dimensions; licence **MIT** (model card) | Voyage AI (the embedding provider Anthropic's documentation recommends), a "lite" model |
| Runtime | `@huggingface/transformers` (Apache-2.0) with ONNX Runtime, on the server | HTTPS call per question |
| Data leaving the app | **None** | Every question goes to the provider: needs a privacy-policy change and a data-processing agreement |
| Cost | No per-question cost; server CPU about 10–30 ms per question (to be measured) | About $0.02 per million tokens (third-party listings; to confirm on the provider's page); the one-time embedding of every verse is under $0.10 |
| Size | Model about 133 MB (official ONNX file); verse vectors about 12 MB (int8) to 47 MB (float32), built once | Vectors stored the same way |
| Storage | In memory, like the current indexes (31,000 verses don't need a database); pgvector in Supabase (open source, HNSW indexes) if it grows | Same |
| Risks | A native dependency (ONNX Runtime) on the server; model file must be pinned by checksum to the official BAAI release | Network dependency and latency on every question; provider availability |

## What approval of option A would involve

1. Approval to add `@huggingface/transformers` (and its ONNX Runtime) as a dependency, after its licence and its
   own dependencies are reviewed.
2. A verified copy of the model: from the official BAAI repository, pinned by SHA-256 and stored with its licence.
   The model hub is blocked by this environment's network policy, so either the network rule is widened for that one
   host by the owner or the owner supplies the file.
3. A build script that embeds every BSB verse once (offline, no cost) and a retrieval source that adds the nearest
   passages by meaning.
4. Measurement on every set before it is switched on, exactly as the other sources were: recall, ranking, precision,
   latency and memory, with and without it.

An earlier attempt to try a small model in the scratch area (an npm-packaged copy of third-party weights) was stopped
by the session's safety checks and was not worked around; this plan uses the official source instead.

Sources: [BAAI/bge-small-en-v1.5 ONNX files](https://huggingface.co/BAAI/bge-small-en-v1.5/tree/main/onnx),
[Transformers.js conversion](https://huggingface.co/Xenova/bge-small-en-v1.5),
[Voyage AI pricing](https://docs.voyageai.com/docs/pricing),
[Supabase pgvector](https://supabase.com/docs/guides/database/extensions/pgvector).
