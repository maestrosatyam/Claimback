# Claimback

Claimback helps people find out what they may be owed after a delayed flight or train, lost luggage, a late or faulty order, a cancelled holiday, a subscription charge or a card/UPI problem. Paste an email or receipt (or add a screenshot) and Claimback shows the likely amount, the deadline, the evidence to gather and a ready-to-send letter. Every reason links to an official source. It covers the EU, the UK, the US and India, including a consumer-commission complaint outline for India.

Live app: https://psychic-coral-460107-d9.web.app (no account, no keys). Estimates only, not legal advice.

![Result screen](docs/img/result.png)

## How it works

1. **Read.** The document is parsed on the device with pattern matching. An AI reading step is optional.
2. **Confirm.** Missing facts are asked one question at a time. Company, reference number and item are picked up from the text. Name and contact are remembered on the device (optional).
3. **Calculate.** Rules in `src/claims/` compute amounts and deadlines from the confirmed facts. The model never decides law, amounts or dates.
4. **Write.** A letter is drafted from templates. An optional rewrite must keep every number, date, placeholder and legal term, otherwise it is discarded.

## Hybrid inference with Firebase AI Logic

| Step | Inference mode | What can leave the device |
| --- | --- | --- |
| Read a document on the device | `ONLY_ON_DEVICE` (`src/ai/local.ts`) | nothing |
| The device cannot read it: the user reviews masked text (or a redacted image) and approves the exact payload | `PREFER_ON_DEVICE` with cloud fallback (`src/ai/approved.ts`, `src/core/dispatch.ts`) | only the approved copy, once |
| Optional rewrite of the letter | `ONLY_IN_CLOUD` | only the template text the user approved |

- Every cloud-capable call goes through one gate: the payload digest is recomputed, a one-use grant that expires after five minutes is claimed atomically, and only then is the request sent.
- The requested mode and the source reported by the SDK (`inferenceSource`) are recorded separately and shown on the result. A request for on-device inference that was answered from the cloud is discarded.
- Firebase App Check (reCAPTCHA Enterprise) protects the deployed Firebase AI Logic API. The cloud model is `gemini-3.5-flash-lite`.
- A status sign in the top bar shows whether on-device AI is on; when it is off, a guided panel explains how to enable it in Chrome.
- Optional "bring your own model" setting (`src/ai/byo.ts`): the user can point the app at their own Gemini key or an OpenAI-compatible endpoint, for example Ollama or LM Studio. It uses the same approval step but does not go through Firebase AI Logic. Build with `VITE_ENABLE_BYO=false` to remove it.

Details: [docs/THREAT_AND_DATA_MODEL.md](docs/THREAT_AND_DATA_MODEL.md), [docs/SDK_CONFORMANCE.md](docs/SDK_CONFORMANCE.md).

## Evaluation

On 77 synthetic documents (336 labelled fields), extraction with Firebase AI Logic cloud inference plus our validator found 89.7% of the fields present at 99.3% precision with no invented values; the pattern-matching baseline found 69.6% at 95.3%. These are single runs on author-written documents, not real-world accuracy. Method, tables and failures: [evaluation/REPORT.md](evaluation/REPORT.md).

## Develop

```bash
npm ci --engine-strict=false   # firebase 13 declares node >= 24.12; tests and build also run on node 22
cp .env.example .env           # public Firebase web config and reCAPTCHA Enterprise site key
npm test
npm run build
npm run dev
```

- Pages: `/` the app, `/probe.html` a device check (synthetic input), `/eval.html` the evaluation runner (synthetic corpus).
- Deploy to Firebase Hosting: `TOKEN=$(gcloud auth print-access-token) node ops/deploy_hosting.mjs PROJECT SITE`, then `node ops/verify_deploy.mjs URL`.
- `.github/workflows/ci.yml` runs type-checking, tests and the build.

## Repository layout

- `src/core/` consent grants, the dispatch gate, input checks, saved claims.
- `src/ai/` Firebase AI Logic integration, prompts, on-device and approved paths, optional own-model path.
- `src/claims/` rules, detection, extraction, letter templates, sources.
- `src/ui/` the interface.
- `tests/` unit and integration tests; `evaluation/` synthetic corpus, results and report; `docs/` design notes and sources.

## Limits

Estimates from published rules, not legal advice; rules change. On-device reading needs desktop Chrome on supported hardware. The evaluation is synthetic and small. English only. We make no claim about money recovered.

## Licence

Code: Apache-2.0 (see `LICENSE`). Evaluation data and documents in `evaluation/`: Apache-2.0 (synthetic, fictional companies). Third-party material and licences: see `THIRD_PARTY.md`.
