# Biblical AI: neural embedding search (benchmarked, not adopted, 2026-11-30)

**Decision: not retained.** With the passage planner it changes key-passage recall by at most 0.3 points, below any
meaningful threshold, and it would add a 300 MB native dependency, a 133 MB model and 48 MB of vectors to the server.
No embedding code remains in the app. This follows the owner's condition: "only retain embedding search if it
demonstrates meaningful improvements without unacceptable costs, latency or security risks".

## What was verified before it was tried (owner's conditions)

| Condition | Finding |
|---|---|
| Licence | BAAI/bge-small-en-v1.5: MIT (model card metadata and README). `@huggingface/transformers` 4.3.2: Apache-2.0. `onnxruntime-node` 1.30.0: MIT |
| Official source | Hugging Face repository `BAAI/bge-small-en-v1.5`, pinned to revision `5c38ec7c405ec4b44b94cc5a9bb96e735b38267a` |
| Model integrity | `onnx/model.onnx` (133,093,490 bytes) matched the repository's published SHA-256 `828e1496d7fabb79cfa4dcd84fa38625c0d3d21da474a00f08db0f559940cf35` |
| Network | The model hub was blocked by the environment's network policy. Not worked around: the owner approved adding the exact hosts (`huggingface.co` and its file hosts, including `us.aws.cdn.hf.co`) through the environment's approval prompt |
| Dependency security | `transformers` 4.3.2 was published 2026-10-27 (more than two weeks old); `onnxruntime-node` is published by Microsoft maintainers; installed with install scripts disabled in a separate scratch folder (never in the app); `npm audit`: 0 vulnerabilities. One dependency pins a development build of `onnxruntime-web` |
| Server compatibility | **A concern**: `onnxruntime-node` unpacks to 288–301 MB (binaries for every platform), more than a typical 250 MB serverless function; it would need the other platforms' binaries excluded from the build, or a separate service |

## Benchmark (no model cost; the model ran locally)

Every BSB verse was embedded once (31,086 verses, 309 s on 4 CPUs, 48 MB of vectors). A question takes about 35 ms
(median; 90th percentile about 50 ms) to embed and compare with every verse.

| | Set F (300, new independent, development for this work) | Development (352) | Independent (390) | Blind E (160) |
|---|---|---|---|---|
| Embedding search alone, 60 nearest verses | 24.3% | 33.3% | | |
| Current retrieval, no planner | 42.4% | 61.5% | | |
| + embedding passages (best variant) | 43.3% | 61.8% | | |
| + embedding blended into full-text ranking | 43.1% | 62.1% | | |
| **Planner-enabled retrieval** | (suggestions not bought for F) | **85.9%** | **86.5%** | **84.2%** |
| Planner + embedding (best variant) | | 86.2% | 86.7% | 84.2% |

Ranking (MRR) and precision@5 were unchanged within 0.01. A small general-purpose model finds verses whose wording
and topic resemble the question; it doesn't know which passages a teacher would open, which is what the planner adds.

## If it were reconsidered

A larger or Bible-specific model might do better, but the planner already reaches 84–87% at $0.000124 a question. After
the decision the network hosts added for the download were removed from the environment (owner-approved), and the
scratch copies (model, vectors, runtime: about 1.3 GB, never in the repository) were deleted.
