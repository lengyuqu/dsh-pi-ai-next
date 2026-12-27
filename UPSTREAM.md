# Upstream provenance

This project is a derivative of **DeepSeek Harness**'s built-in
`@deepseek-ai/dsh-llm-pi-ai` adapter, **0.4.0-rc.1**.

- Project: https://github.com/deepseek-ai/deepseek-harness
- Package source directory: `packages/llm/llm-pi-ai`
- Snapshot source: the `src/` directory and package manifest distributed inside
  the desktop application package for that version (extracted from the installed
  0.4.0-rc.1 Windows package for this refresh). No credentials or profile files
  were part of the adapter snapshot.
- The installed package declares the MIT license. The upstream repository LICENSE
  was also checked and states `Copyright (c) 2026 DeepSeek` under MIT.
- An exact upstream Git commit was not included with this extracted package;
  this repository does not assert that the snapshot matches a particular Git tag.
  `upstream/SHA256SUMS` records the extracted files instead.
- `upstream/src/` and `upstream/package.json` are preserved unchanged. Compare
  them to `src/` to inspect the overlay's source changes. Tests, build tooling,
  SDK aliasing, packaging, and the bundle declaration are maintained separately.

The SDK itself is not copied into this repository. It is consumed as
`pi-ai-sdk-next`, an npm alias for `@earendil-works/pi-ai@1.12.0`, from
https://github.com/earendil-works/pi under its own MIT license.

DSH 0.4.0-rc.1 ships its built-in `@earendil-works/pi-ai@1.11.0` with a package
patch for Gemini tool-call thought signatures in OpenAI-compatible streams.
That patch is part of DSH's distribution, not of `upstream/src/`, and an npm
alias does not inherit it. `src/pi-ai-gemini-patch.ts` carries the same two
behaviour changes onto the isolated SDK through a narrow module load hook; the
host installation itself is never modified. See `CHANGELOG.md` and
`VALIDATION.md`.

`provider-data.generated.ts` records endpoint and auth metadata from the
installed SDK's `providers/all` export. Upstream generates it with
`scripts/gen-provider-data.ts`, which the published package does not ship, so
this repository reviews the upstream-generated table by hand on each SDK
upgrade. The `google-ai-ultra` key is recorded without a `builtinProviders()`
entry because pi-ai expects each application to register its own Google OAuth
client. The table from the 0.4.0-rc.1 snapshot is unchanged for 1.12.0: the
provider set and endpoints are the same, and the offline catalog tests verify
the exported routes against the aliased SDK.

This is not an official DeepSeek or pi-ai release. See LICENSE and
THIRD_PARTY_NOTICES.md for redistribution notices.
