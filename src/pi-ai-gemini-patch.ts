/**
 * Carry DSH's Gemini tool-call thought-signature patch onto the isolated SDK.
 *
 * DSH 0.4.0-rc.1 ships pi-ai 1.11.0 with a package patch that reads
 * `tool_calls[].extra_content.google.thought_signature` from an OpenAI-compatible
 * stream and sends it back on the next turn. The isolated npm alias does not
 * inherit that patch, so this module installs a narrow ESM load hook for the
 * alias's `openai-completions.js` before the lazy API loads it.
 *
 * The pinned SDK version is guarded by scripts/build.mjs and covered by the
 * offline stream/replay test. If a future SDK ships the same behavior, the
 * source check below leaves it untouched.
 *
 * @module dsh-pi-ai-next/pi-ai-gemini-patch
 */
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'

/** Marker used to keep the transformation idempotent. */
const MARKER = 'dsh-pi-ai-next: Gemini OpenAI-compatible'
/** Module-scope handle shared by the adapter and provider-row bundles. */
const INSTALLED = Symbol.for('dsh-pi-ai-next.pi-ai-gemini-patch.installed')

/** The unique stream-side block that receives `extra_content` deltas. */
const STREAM_ANCHOR = [
  '                            if (!block.name && name) {',
  '                                block.name = name;',
  '                            }',
  '                            let delta = "";',
].join('\n')

/** The unique replay-side function-tool serialization in `convertMessages`. */
const REPLAY_ANCHOR = [
  '                    return {',
  '                        id: tc.id,',
  '                        type: "function",',
  '                        function: {',
  '                            name: tc.name,',
  '                            arguments: JSON.stringify(tc.arguments),',
  '                        },',
  '                    };',
].join('\n')

/**
 * Apply DSH's Gemini thought-signature patch to one openai-completions source.
 * @param source - the pinned pi-ai module source.
 * @returns the patched source, or the original when the fix is already present.
 */
export function patchGeminiThoughtSignatures(source: string): string {
  if (source.includes(MARKER)) return source
  const capturesStream = source.includes('toolCall.extra_content?.google?.thought_signature')
  const replaysStream = source.includes('extra_content: { google: { thought_signature')
  if (capturesStream && replaysStream) return source

  let patched = source
  if (!capturesStream) {
    if (patched.split(STREAM_ANCHOR).length !== 2) {
      throw new Error('dsh-pi-ai-next: unsupported pi-ai openai-completions stream layout')
    }
    patched = patched.replace(STREAM_ANCHOR, [
      STREAM_ANCHOR,
      '                            // dsh-pi-ai-next: Gemini OpenAI-compatible endpoints require this signature on replay.',
      '                            const geminiThoughtSignature = toolCall.extra_content?.google?.thought_signature;',
      '                            if (typeof geminiThoughtSignature === "string" && geminiThoughtSignature.length > 0) {',
      '                                block.thoughtSignature = geminiThoughtSignature;',
      '                            }',
    ].join('\n'))
  }
  if (!replaysStream) {
    if (patched.split(REPLAY_ANCHOR).length !== 2) {
      throw new Error('dsh-pi-ai-next: unsupported pi-ai openai-completions replay layout')
    }
    patched = patched.replace(REPLAY_ANCHOR, [
      '                    // dsh-pi-ai-next: Gemini OpenAI-compatible endpoints require this signature on replay.',
      '                    const geminiThoughtSignature = tc.thoughtSignature && !decodeLegacyToolCallReasoningDetail(tc.thoughtSignature)',
      '                        ? tc.thoughtSignature',
      '                        : undefined;',
      '                    return {',
      '                        id: tc.id,',
      '                        type: "function",',
      '                        function: {',
      '                            name: tc.name,',
      '                            arguments: JSON.stringify(tc.arguments),',
      '                        },',
      '                        ...(geminiThoughtSignature && { extra_content: { google: { thought_signature: geminiThoughtSignature } } }),',
      '                    };',
    ].join('\n'))
  }
  return patched
}

/**
 * Register the load hook for the isolated SDK's OpenAI-completions implementation.
 * Idempotent across the adapter and provider-row bundles sharing this process.
 */
export function installGeminiThoughtSignaturePatch(): void {
  const state = globalThis as typeof globalThis & { [INSTALLED]?: Set<string> }
  const installed = state[INSTALLED] ??= new Set<string>()
  const target = import.meta.resolve('pi-ai-sdk-next/api/openai-completions')
  if (installed.has(target)) return
  const original = readFileSync(new URL(target), 'utf8')
  // Fail before installing if the pinned SDK layout is not the one this patch knows.
  patchGeminiThoughtSignatures(original)
  installed.add(target)
  registerHooks({
    load(url, context, nextLoad) {
      if (url !== target) return nextLoad(url, context)
      return {
        format: 'module',
        source: patchGeminiThoughtSignatures(readFileSync(new URL(url), 'utf8')),
        shortCircuit: true,
      }
    },
  })
}
