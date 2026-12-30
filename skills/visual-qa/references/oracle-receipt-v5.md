# Oracle receipts v5

Use fresh blind read-only sessions for every shard: Pass A/B, Step 5 pixel/code, image XY/YX. Require disjoint admitted families within each pair, same build, permissions and check basis. Never infer identity from requested aliases or self-report. No overrides.

Verifier: before dispatch use `issueProbes(n)` in `../scripts/harness-v5/lib/validate-v5-probe.mjs`. Send one new random shape/color/placement PNG inline per call; no metadata, paths, answer hints or tools for reading it. Only verifier holds the expected answer (re-render from response; no key on wire). Return `answer` in TL,TR,BL,BR order joined by commas: `red|green|blue`-`circle|square|triangle` or `_` for the empty quadrant. Inspect captures directly.

Verifier-only Q/admission.json: `{schema:"oracle-v5",run,revision,permissions:"read-only",basis_sha256,rubric_sha256,sealed,models_sha256,slots:[{role,shard,input_sha256}],admissions:[{kind:"runtime.admitted",...I}],events_sha256}`. Preseal slots, time and independent runtime catalogue; append actual admissions and final log hash. Roles A,B,pixel,code,XY,YX; shard from 1.

I = call_id,role,shard,run,revision,permissions,basis_sha256,rubric_sha256,party,session,started,family,model,input_sha256.
Require independent custody of pins and native runtime exports; no inferred or reconstructed events. IDs are tokens; family lowercase. Compare equal capture sets per pair; reverse the two images for YX.
Q/events.jsonl raw: `{kind:"runtime.models",origin:"runtime",models:[{model,family}]}` then `{kind:"runtime.executed",...I,ended,elapsed,cost,refusal:false,offload:false,input:{probe,captures},output:{answer,direct_image_inspection:true,report},output_sha256}`. PNGs base64; captures ordered array. Epoch ms, elapsed 1..180000 ms, $0.
Q/receipts.jsonl: I + ended,elapsed,cost,probe_sha256,answer,capture_sha256[],direct_image_inspection,output_sha256,event_sha256.

Rehash SHA-256: raw lines sans EOL, whole log, decoded PNGs, JSON.stringify input/output, sealed expected-v5.json (basis), commercial-rubric-v5.md. `node validate-rehearsal-v5.mjs --run <id>`: refusal, offload, reuse (call/party/session/time/probe), unknown model, wrong answer, missing provenance or any mismatch => INCOMPLETE; receipt approval alone never clears UI.
