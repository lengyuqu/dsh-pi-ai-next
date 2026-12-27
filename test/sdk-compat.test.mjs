// Entirely offline: real PiAiAdapter -> isolated pi-ai 1.12.0 -> loopback HTTP fixtures.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import { PiAiAdapter } from '../lib/index.js';
import { resolveProfiles } from '../src/config.ts';
import { catalogProvider, catalogProviderIds } from '../src/catalog.ts';
import { resolveImageRequestBudget } from '../src/image-policy.ts';
import { getBuiltinModels, builtinProviders } from '@earendil-works/pi-ai/providers/all';

const fixtureModel = 'offline-fixture';
const route = 'offline-gateway';
const user = { role: 'user', content: [{ type: 'text', text: 'Say hello.' }] };
const baseOptions = { provider: route, model: fixtureModel, messages: [user], maxTokens: 128, sessionId: 'offline-session' };

async function endpoint(t, handler) {
  const requests = [];
  const server = createServer(async (req, res) => {
    try {
      let data = '';
      for await (const part of req) data += part;
      const request = { url: req.url, headers: req.headers, body: JSON.parse(data || '{}') };
      requests.push(request);
      await handler(request, res);
    } catch (error) {
      res.destroy(error);
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  });
  return { url: `http://127.0.0.1:${server.address().port}/v1`, requests };
}
function adapter(url, extra = {}) {
  const profiles = resolveProfiles({ [route]: {
    api: 'openai-completions', baseURL: url,
    models: [{ id: fixtureModel, contextWindow: 65536, maxTokens: 4096,
      reasoningEfforts: { off: null, high: 'high' } }],
    compat: { thinkingFormat: 'deepseek' }, ...extra,
  } });
  const records = new Map();
  return new PiAiAdapter({
    profiles: () => profiles,
    resolveApiKey: async () => 'offline-dummy-key',
    auth: {
      credentials: {
        read: async id => records.get(id), list: async () => [],
        modify: async (id, mutate) => { const next = await mutate(records.get(id)); records.set(id, next); return next; },
        delete: async id => { records.delete(id); },
      },
      authContext: { env: async () => undefined, fileExists: async () => false },
    },
  });
}
function chunk(delta = {}, finish_reason = null, usage) {
  return { id: 'fixture-response', object: 'chat.completion.chunk', created: 0, model: fixtureModel,
    choices: [{ index: 0, delta, finish_reason }], ...(usage ? { usage } : {}) };
}
function sse(res, chunks, done = true) {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const item of chunks) res.write(`data: ${JSON.stringify(item)}\n\n`);
  if (done) res.end('data: [DONE]\n\n');
}
async function collect(source) {
  const out = [];
  for await (const item of source) out.push(item);
  return out;
}
function finish(chunks) { return chunks.findLast(item => item.type === 'finish'); }

// Every runtime import actually used by src is a supported public entry point.
test('SDK public imports and chat catalog remain usable', async () => {
  for (const [path, name] of [
    ['anthropic-messages', 'anthropicMessagesApi'], ['google-generative-ai', 'googleGenerativeAIApi'],
    ['openai-completions', 'openAICompletionsApi'], ['openai-responses', 'openAIResponsesApi'],
  ]) {
    const module = await import(`@earendil-works/pi-ai/api/${path}.lazy`);
    assert.equal(typeof module[name], 'function');
    assert.equal(typeof module[name]().streamSimple, 'function');
  }
  const { isContextOverflow } = await import('@earendil-works/pi-ai/utils/overflow');
  assert.equal(typeof isContextOverflow, 'function');
  const providers = builtinProviders();
  assert.ok(providers.some(p => p.id === 'qwen-token-plan-individual-cn'));
  assert.ok(getBuiltinModels('deepseek').length > 0);
});

test('google-interactions stays catalog-only, and this build refuses it as an override', () => {
  // pi-ai 1.9 added a google-interactions wire protocol and a google-ai-ultra
  // catalog key. That key has no builtinProviders() entry because pi-ai expects
  // each application to register its own Google OAuth client, so this overlay
  // only records its endpoint for a hand-declared route; the route still needs
  // an explicit api and models, and an override naming the new protocol is
  // refused because this configuration shape cannot express that client.
  assert.equal(catalogProvider('google-ai-ultra'), undefined);
  assert.equal(catalogProviderIds().includes('google-ai-ultra'), false);
  assert.throws(() => resolveProfiles({ 'google-ai-ultra': {} }), /resolves no models/);
  const declared = resolveProfiles({ 'google-ai-ultra': {
    api: 'google-generative-ai', baseURL: 'https://generativelanguage.googleapis.com/v1beta',
    models: [{ id: 'gemini-3-pro' }],
  } }).get('google-ai-ultra');
  assert.equal(declared.piProvider.getModels()[0].baseUrl,
    'https://generativelanguage.googleapis.com/v1beta');
  assert.throws(() => resolveProfiles({ [route]: {
    api: 'google-interactions', baseURL: 'https://example.invalid/v1', models: [{ id: fixtureModel }],
  } }), /cannot serve/);
});

test('SDK keeps signature-only reasoning_details deltas in replay state', async t => {
  // OpenRouter streams a reasoning entry's text first and its signature later.
  // pi-ai 1.7 dropped the signature-only delta; 1.9 parses it as text: '' and
  // merges it into the entry. Losing it silently breaks signed thinking replay.
  const ep = await endpoint(t, (_req, res) => sse(res, [
    chunk({ role: 'assistant', reasoning_details: [{ type: 'reasoning.text', index: 0, text: 'Step one. ' }] }),
    chunk({ reasoning_details: [{ type: 'reasoning.text', index: 0, text: 'Step two.' }] }),
    chunk({ reasoning_details: [{ type: 'reasoning.text', index: 0, signature: 'sig-only-delta' }] }),
    chunk({ content: 'Hello.' }),
    chunk({}, 'stop', { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 }),
  ]));
  const chunks = await collect(adapter(ep.url).stream({ ...baseOptions, reasoningEffort: 'high' }));
  assert.equal(finish(chunks).reason.kind, 'stop');
  assert.equal(chunks.filter(x => x.type === 'text-delta').map(x => x.text).join(''), 'Hello.');
  const [signature] = finish(chunks).replayState.blocks.map(block => block.thinkingSignature).filter(Boolean);
  const details = JSON.parse(signature);
  assert.equal(details.length, 1, 'deltas for one index must merge into one entry');
  assert.equal(details[0].text, 'Step one. Step two.');
  assert.equal(details[0].signature, 'sig-only-delta');
});

test('DSH 0.4 Google thinking and tool-call-id compat fields materialize', () => {
  // 0.4 exposes these two fields on Google protocol routes and models. They
  // must reach the pi-ai Model instead of being filtered out by the compat gate.
  const profile = resolveProfiles({ [route]: {
    api: 'google-generative-ai', baseURL: 'https://example.invalid/v1beta',
    models: [{ id: 'gemini-helium', compat: { thinkingConfig: 'level', requiresToolCallId: true } }],
    compat: { supportsStrictMode: true },
  } }).get(route);
  const model = profile.piProvider.getModels()[0];
  assert.equal(model.compat.thinkingConfig, 'level');
  assert.equal(model.compat.requiresToolCallId, true);
  assert.equal(model.compat.supportsStrictMode, true);
});

test('request image limits default to 2000px and honor catalog and profile values', () => {
  const profile = { requestImagePixelBudget: 1000, maxImageBytes: 1200,
    maxRequestImageBytes: 4000, requestImageBudgetCount: 1 };
  assert.deepEqual(resolveImageRequestBudget({}, profile),
    { maxPixels: 1000, maxImageBytes: 1200, maxWidth: 2000, maxHeight: 2000 });
  assert.deepEqual(resolveImageRequestBudget(
    { inputLimits: { images: { resize: { maxWidth: 800, maxHeight: 600 } } } }, profile),
    { maxPixels: 1000, maxImageBytes: 1200, maxWidth: 800, maxHeight: 600 });
  assert.deepEqual(resolveImageRequestBudget(
    { inputLimits: { images: { resize: { maxWidth: 800, maxHeight: 600 } } } },
    { ...profile, requestImageMaxDimension: 512 }),
    { maxPixels: 1000, maxImageBytes: 1200, maxWidth: 512, maxHeight: 512 });
});

test('catalog and custom Anthropic models keep full-history requests', () => {
  const catalog = resolveProfiles({ anthropic: {} }).get('anthropic').piProvider.getModels();
  assert.ok(catalog.length > 0);
  assert.ok(catalog.every(m => m.compat.supportsMessageThreads === false));
  const custom = resolveProfiles({ [route]: {
    api: 'anthropic-messages', baseURL: 'https://api.anthropic.com', models: [{ id: fixtureModel }],
  } }).get(route).piProvider.getModels();
  assert.equal(custom[0].compat.supportsMessageThreads, false);
  assert.throws(() => resolveProfiles({ [route]: {
    api: 'anthropic-messages', baseURL: 'https://api.anthropic.com', models: [{ id: fixtureModel }],
    compat: { supportsMessageThreads: true },
  } }), /not configurable/);
});

test('adapter streams reasoning/text, exact usage, replay, and request options', async t => {
  const ep = await endpoint(t, (_req, res) => sse(res, [
    chunk({ role: 'assistant', reasoning_content: 'Think ' }),
    chunk({ reasoning_content: 'first.' }), chunk({ content: 'Hello ' }), chunk({ content: '世界' }),
    chunk({}, 'stop', { prompt_tokens: 20, completion_tokens: 7, total_tokens: 27,
      prompt_tokens_details: { cached_tokens: 4 } }),
  ]));
  const a = adapter(ep.url);
  const prepared = await a.prepareCall(route, fixtureModel);
  assert.equal(prepared.model.context.contextWindow, 65536);
  const chunks = await collect(prepared.stream({ ...baseOptions, reasoningEffort: 'high' }));
  assert.equal(chunks.filter(x => x.type === 'text-delta').map(x => x.text).join(''), 'Hello 世界');
  assert.equal(chunks.filter(x => x.type === 'reasoning-delta').map(x => x.text).join(''), 'Think first.');
  assert.deepEqual(chunks.find(x => x.type === 'usage').usage,
    { inputTokens: 16, outputTokens: 7, totalTokens: 27, cacheReadTokens: 4 });
  assert.equal(finish(chunks).reason.kind, 'stop');
  assert.equal(finish(chunks).replayState.response.kind, 'pi-ai');
  assert.equal(finish(chunks).replayState.response.version, 2);
  assert.equal(ep.requests.length, 1);
  assert.equal(ep.requests[0].body.max_completion_tokens, 128);
  assert.equal(ep.requests[0].body.thinking.type, 'enabled');
  assert.match(ep.requests[0].headers.authorization, /^Bearer offline-dummy-key$/);
});

function toolChunks(argumentsText, terminal = 'tool_calls') {
  return [chunk({ role: 'assistant', tool_calls: [{ index: 0, id: 'call_fixture', type: 'function',
    function: { name: 'lookup', arguments: argumentsText.slice(0, 8) } }] }),
    chunk({ tool_calls: [{ index: 0, function: { arguments: argumentsText.slice(8) } }] }),
    chunk({}, terminal, { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 })];
}
const tools = [{ name: 'lookup', description: 'Fixture tool', parameters: {
  type: 'object', properties: { query: { type: 'string' } }, required: ['query'],
} }];

test('adapter preserves streamed tool id/name, final arguments, and tool finish', async t => {
  const ep = await endpoint(t, (_req, res) => sse(res, toolChunks('{"query":"hello"}')));
  const chunks = await collect(adapter(ep.url).stream({ ...baseOptions, tools }));
  const block = chunks.find(x => x.type === 'block-end' && x.block.type === 'tool-call').block;
  assert.equal(block.id, 'call_fixture');
  assert.equal(block.name, 'lookup');
  assert.deepEqual(JSON.parse(block.arguments), { query: 'hello' });
  assert.equal(chunks.filter(x => x.type === 'tool-call-delta').map(x => x.argumentsDelta).join(''), '{"query":"hello"}');
  assert.equal(finish(chunks).reason.kind, 'tool-calls');
  assert.equal(ep.requests[0].body.tools[0].function.name, 'lookup');
});

test('Gemini tool-call thought signatures survive streaming and are replayed', async t => {
  // DSH 0.4 patches its built-in pi-ai for this; the overlay carries the same
  // fix onto the isolated alias. Without it Gemini rejects the next step.
  const ep = await endpoint(t, (req, res) => {
    if (ep.requests.length === 1) {
      sse(res, [
        chunk({ role: 'assistant', tool_calls: [{ index: 0, id: 'call_gemini', type: 'function',
          function: { name: 'lookup', arguments: '{"query":' },
          extra_content: { google: { thought_signature: 'gemini-tool-signature' } } }] }),
        chunk({ tool_calls: [{ index: 0, function: { arguments: '"hello"}' } }] }),
        chunk({}, 'tool_calls', { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }),
      ]);
      return;
    }
    assert.equal(req.body.messages.find(message => message.role === 'assistant')
      .tool_calls[0].extra_content?.google?.thought_signature, 'gemini-tool-signature');
    sse(res, [chunk({ content: 'Done.' }), chunk({}, 'stop')]);
  });
  const a = adapter(ep.url);
  const first = await collect(a.stream({ ...baseOptions, tools }));
  const finished = finish(first);
  assert.equal(finished.reason.kind, 'tool-calls');
  assert.equal(finished.replayState.blocks.find(block => block.type === 'tool-call').thoughtSignature,
    'gemini-tool-signature');
  const assistant = { role: 'assistant',
    content: first.filter(item => item.type === 'block-end').map(item => item.block),
    source: { provider: route, model: fixtureModel, replayState: finished.replayState } };
  const second = await collect(a.stream({ ...baseOptions, tools,
    messages: [user, assistant, { role: 'tool', toolCallId: 'call_gemini',
      content: [{ type: 'text', text: 'result' }] }] }));
  assert.equal(finish(second).reason.kind, 'stop');
  assert.equal(ep.requests.length, 2);
});

test('malformed completed tool arguments fail, but length-limited tool output preserves max-tokens', async t => {
  // 0.2.3-alpha.2 split invalid completed tool arguments out of MALFORMED_RESPONSE,
  // so the default retry policy now retries them.
  await t.test('malformed arguments', async t => {
    const ep = await endpoint(t, (_req, res) => sse(res, toolChunks('{"query":', 'tool_calls')));
    await assert.rejects(collect(adapter(ep.url).stream({ ...baseOptions, tools })), { code: 'INVALID_TOOL_ARGUMENTS' });
  });
  await t.test('length-limited output', async t => {
    const ep = await endpoint(t, (_req, res) => sse(res, toolChunks('{"query":', 'length')));
    const chunks = await collect(adapter(ep.url).stream({ ...baseOptions, tools }));
    assert.equal(finish(chunks).reason.kind, 'max-tokens');
  });
});

test('HTTP failures retain classification and maxRetries=0 gives one wire attempt', async t => {
  for (const [status, code, message] of [
    [401, 'AUTH', 'invalid key'], [429, 'RATE_LIMIT', 'rate limit'],
    [400, 'INVALID_REQUEST', 'invalid request'], [500, 'SERVER', 'server failed'],
    [400, 'CONTEXT_WINDOW_EXCEEDED', 'maximum context length exceeded'],
  ]) {
    await t.test(`${status} -> ${code}`, async t => {
      const ep = await endpoint(t, (_req, res) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message, type: 'fixture_error' } }));
      });
      const chunks = await collect(adapter(ep.url).stream(baseOptions));
      assert.equal(finish(chunks).reason.failure.code, code);
      assert.equal(ep.requests.length, 1);
    });
  }
});

test('truncated stream and empty completion are not accepted as success', async t => {
  await t.test('truncation', async t => {
    const ep = await endpoint(t, (_req, res) => sse(res, [chunk({ content: 'partial' })]));
    const chunks = await collect(adapter(ep.url).stream(baseOptions));
    assert.equal(finish(chunks).reason.failure.code, 'TRANSPORT');
  });
  await t.test('empty', async t => {
    const ep = await endpoint(t, (_req, res) => sse(res, [chunk({}, 'stop')]));
    const chunks = await collect(adapter(ep.url).stream(baseOptions));
    assert.equal(finish(chunks).reason.failure.code, 'EMPTY_RESPONSE');
  });
});

test('caller abort stops an active SDK stream', async t => {
  const ep = await endpoint(t, (_req, res) => sse(res, [chunk({ content: 'started' })], false));
  const controller = new AbortController();
  let aborted = false;
  try {
    for await (const item of adapter(ep.url).stream({ ...baseOptions, signal: controller.signal })) {
      if (item.type === 'text-delta') controller.abort('fixture cancellation');
      if (item.type === 'finish') aborted = item.reason.kind === 'aborted';
    }
  } catch (error) {
    assert.equal(error.code, 'ABORTED');
    aborted = true;
  }
  assert.ok(aborted);
  assert.equal(ep.requests.length, 1);
});

test('Anthropic signed thinking replay retains signatures and never sends threads', async t => {
  const ep = await endpoint(t, (_req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const event of [
      { type: 'message_start', message: { id: 'msg_fixture', type: 'message', role: 'assistant',
        model: fixtureModel, content: [], stop_reason: null, stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 0, cache_read_input_tokens: 3, cache_creation_input_tokens: 2 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Private thought' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'fixture-signed-thinking' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Hello' } },
      { type: 'content_block_stop', index: 1 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 6 } },
      { type: 'message_stop' },
    ]) res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    res.end();
  });
  const a = adapter(ep.url, { api: 'anthropic-messages', cacheRetention: 'short', compat: {} });
  const first = await collect(a.stream({ ...baseOptions, reasoningEffort: 'high' }));
  assert.equal(finish(first).reason.kind, 'stop');
  assert.equal(finish(first).replayState.blocks[0].thinkingSignature, 'fixture-signed-thinking');
  assert.deepEqual(first.find(x => x.type === 'usage').usage,
    { inputTokens: 10, outputTokens: 6, totalTokens: 21, cacheReadTokens: 3, cacheWriteTokens: 2 });
  const assistant = { role: 'assistant', content: first.filter(x => x.type === 'block-end').map(x => x.block),
    source: { provider: route, model: fixtureModel, replayState: finish(first).replayState } };
  const second = await collect(a.stream({ ...baseOptions, reasoningEffort: 'high',
    messages: [user, assistant, { role: 'user', content: [{ type: 'text', text: 'Continue.' }] }] }));
  assert.equal(finish(second).reason.kind, 'stop');
  assert.equal(ep.requests.length, 2);
  for (const req of ep.requests) {
    assert.equal(req.body.thread, undefined);
    assert.doesNotMatch(req.headers['anthropic-beta'] ?? '', /message-threads/);
  }
  assert.equal(ep.requests[1].body.messages.length, 3);
  assert.equal(ep.requests[1].body.messages[1].content.find(b => b.type === 'thinking').signature, 'fixture-signed-thinking');
});

test('idle watchdog terminates an unterminated SDK response', async t => {
  const ep = await endpoint(t, (_req, res) => sse(res, [chunk({ content: 'started' })], false));
  await assert.rejects(collect(adapter(ep.url, { streamIdleTimeoutMs: 50 }).stream(baseOptions)), { code: 'TIMEOUT' });
  assert.equal(ep.requests.length, 1);
});
