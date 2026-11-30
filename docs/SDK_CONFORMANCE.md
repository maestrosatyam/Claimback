# SDK usage (firebase 13.4.0, @firebase/ai 3.1.0)

- Setup: `getAI(app, { backend: new GoogleAIBackend() })` and `getGenerativeModel(ai, { mode, inCloudParams, onDeviceParams })`, with modes taken from the SDK's `InferenceMode` constants. The actual source is read from `result.response.inferenceSource` and compared with the `InferenceSource` constants (`src/ai/engine.ts`). A missing source is recorded as `SDK_LIVE_SOURCE_UNKNOWN` and never assumed.
- The SDK's on-device adapter does not forward a system instruction or a response schema, so the app passes them through Chrome's own options: `onDeviceParams.createOptions.initialPrompts` and `promptOptions.responseConstraint` (a plain JSON Schema).
- On-device model download uses `initializeDeviceModel(callback)` and is started only from a user gesture. `LanguageModel.availability()` is used to display status only; it is not used to decide routing.
- Structured output uses `responseSchema` in the cloud and a response constraint on the device. The app still parses and validates strictly and allows one repair attempt in the same location.
- Not used: audio, PDF, tools, grounding, multi-turn on-device sessions.

## Provenance labels
`SDK_LIVE_SOURCE_UNKNOWN`: the SDK did not report where inference ran. `SDK_CLOUD_LIVE` and `SDK_LOCAL_LIVE`: the SDK reported cloud or on-device inference. `SYNTHETIC_FIXTURE`: a deterministic run on the synthetic corpus, with no model.
