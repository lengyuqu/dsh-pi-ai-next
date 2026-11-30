# Changelog

## 0.1.3 — 2026-12-01

- Fix false home/command-line overlay errors when saving `llm-pi-ai` settings.
- Match Loader last-sibling selection in a scoped ConfigEditor instance bridge; preserve file locks, HMR serialization, validation, conflict detection and rollback.
- Write id-only configuration overrides so changes survive disabling this bundle.
- Restore original instance methods on disposal; leave unrelated settings untouched and reject unexpected duplicate-id layouts.
- Add 11 configuration-save regression checks (31 total offline tests).

## 0.1.2 — 2026-12-01

First public release.

- Publish source under MIT with preserved DeepSeek attribution and snapshot hashes.
- Add public installation, rollback and development instructions.
- Add public-index privacy checks and build/SDK-gate CI.
- Retain the tested 0.1.1 runtime behavior; no host profile or credentials are included.

## 0.1.1 — local validation

- Adapt DSH 0.2.2-rc.5's built-in adapter to pi-ai SDK 1.7.0.
- Isolate the SDK behind an npm alias.
- Fill new compat drift gates and update Qwen catalog metadata.
- Disable Anthropic server-side message threads to preserve full-history replay.
- Test Host entry selection, rollback and streaming behavior with 20 offline checks.
