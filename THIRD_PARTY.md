# Third-party material

- **Dependencies** are listed in `package.json` and `package-lock.json` with their own licences. Runtime: `firebase` (Firebase JS SDK, Apache-2.0), `react` and `react-dom` (MIT). Development: `vite`, `vitest`, `typescript`, `jsdom`, `fake-indexeddb`, `ajv`, `axe-core` and type packages.
- **Airport data** (`src/data/airports.json`): derived from OurAirports (public domain).
- **Consumer-rights rules** in `src/claims/` are our own paraphrases of the official pages listed in `docs/SOURCES.md`. The official bodies do not endorse this project.
- **Names used for interoperability:** Firebase AI Logic, Gemini and Chrome (the platforms the app targets), and "OpenAI-compatible" (the HTTP interface spoken by Ollama, LM Studio and similar servers, used by the optional own-model setting in `src/ai/byo.ts`).
- **Test images** in `tests/fixtures/` are synthetic screenshots created for testing.
