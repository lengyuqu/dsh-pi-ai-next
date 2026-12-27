var __knownSymbol = (name2, symbol) => (symbol = Symbol[name2]) ? symbol : Symbol.for("Symbol." + name2);
var __typeError = (msg) => {
  throw TypeError(msg);
};
var __using = (stack, value, async) => {
  if (value != null) {
    if (typeof value !== "object" && typeof value !== "function") __typeError("Object expected");
    var dispose, inner;
    if (async) dispose = value[__knownSymbol("asyncDispose")];
    if (dispose === void 0) {
      dispose = value[__knownSymbol("dispose")];
      if (async) inner = dispose;
    }
    if (typeof dispose !== "function") __typeError("Object not disposable");
    if (inner) dispose = function() {
      try {
        inner.call(this);
      } catch (e) {
        return Promise.reject(e);
      }
    };
    stack.push([async, dispose, value]);
  } else if (async) {
    stack.push([async]);
  }
  return value;
};
var __callDispose = (stack, error, hasError) => {
  var E = typeof SuppressedError === "function" ? SuppressedError : function(e, s, m, _) {
    return _ = Error(m), _.name = "SuppressedError", _.error = e, _.suppressed = s, _;
  };
  var fail = (e) => error = hasError ? new E(e, error, "An error was suppressed during disposal") : (hasError = true, e);
  var next = (it) => {
    while (it = stack.pop()) {
      try {
        var result = it[1] && it[1].call(it[2]);
        if (it[0]) return Promise.resolve(result).then(next, (e) => (fail(e), next()));
      } catch (e) {
        fail(e);
      }
    }
    if (hasError) throw error;
  };
  return next();
};

// src/index.ts
import { launchEnvironmentOf as launchEnvironmentOf2 } from "@deepseek-ai/dsh-launch-environment";
import { normalizeApiKey as normalizeApiKey2 } from "@deepseek-ai/dsh-credentials";
import { INVALID_CREDENTIAL_CODE as INVALID_CREDENTIAL_CODE2, LlmError as LlmError8, resolveImageAttachmentAccess } from "@deepseek-ai/dsh-llm";
import { deepEqualJson as deepEqualJson2 } from "@deepseek-ai/dsh-util-values";

// src/adapter.ts
import { estimateTextAndImageContentTokens } from "pi-ai-sdk-next/utils/estimate";
import {
  attributionHeaders,
  contentHasImage as contentHasImage2,
  LlmAdapter,
  LlmError as LlmError5,
  offloadedImageText as offloadedImageText2,
  requestImageHandleText as requestImageHandleText2,
  textOnlyImageText
} from "@deepseek-ai/dsh-llm";
import { brandString as brandString3 } from "@deepseek-ai/dsh-brand";
import { idleWatchdog, timeoutOf } from "@deepseek-ai/dsh-timeout";

// src/context.ts
import { brandString } from "@deepseek-ai/dsh-brand";
import { extractTextContent, requestImageBudgetFailure, uniqueRequestImageRefs } from "@deepseek-ai/dsh-llm/message";
import { contentHasImage, LlmError as LlmError2, offloadedImageText, projectOffloadedImages, requestImageHandleText } from "@deepseek-ai/dsh-llm";

// src/replay.ts
import { LlmError } from "@deepseek-ai/dsh-llm";
function parseArguments(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (_malformedArguments) {
  }
  if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
    return parsed;
  }
  return {};
}
function emptyPiUsage() {
  return {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
  };
}
function toPiReplayState(message, requestedModel = message.model, prefixDigest) {
  const response = {
    kind: "pi-ai",
    version: 2,
    api: message.api,
    provider: message.provider,
    model: requestedModel,
    ...message.responseModel === void 0 ? {} : { responseModel: message.responseModel },
    ...message.responseId === void 0 ? {} : { responseId: message.responseId },
    ...message.providerThinkingLevel === void 0 ? {} : { providerThinkingLevel: message.providerThinkingLevel },
    stopReason: message.stopReason,
    ...prefixDigest === void 0 ? {} : { prefixDigest }
  };
  return {
    response,
    blocks: message.content.map((block) => {
      switch (block.type) {
        case "text":
          return {
            type: "text",
            ...block.textSignature === void 0 ? {} : { textSignature: block.textSignature }
          };
        case "thinking":
          return {
            type: "reasoning",
            ...block.thinkingSignature === void 0 ? {} : { thinkingSignature: block.thinkingSignature },
            ...block.redacted === void 0 ? {} : { redacted: block.redacted }
          };
        case "toolCall":
          return {
            type: "tool-call",
            ...block.thoughtSignature === void 0 ? {} : { thoughtSignature: block.thoughtSignature },
            ...block.namespace === void 0 ? {} : { namespace: block.namespace }
          };
      }
    })
  };
}
function invalidReplay(message) {
  throw new LlmError(`invalid pi-ai replay state: ${message}`, "INVALID_REPLAY_STATE");
}
function readReplayState(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return invalidReplay("expected a replay envelope");
  const envelope = value;
  const rawResponse = envelope["response"];
  if (typeof rawResponse !== "object" || rawResponse === null || Array.isArray(rawResponse)) return invalidReplay("expected a response object");
  const response = rawResponse;
  if (response["kind"] !== "pi-ai") return invalidReplay("unknown state kind");
  if (response["version"] !== 2) return invalidReplay(`unsupported version ${String(response["version"])}`);
  for (const key of ["api", "provider", "model"]) {
    if (typeof response[key] !== "string" || response[key].length === 0) return invalidReplay(`${key} must be a non-empty string`);
  }
  if (!["stop", "length", "toolUse", "error", "aborted"].includes(String(response["stopReason"]))) {
    return invalidReplay("unknown stopReason");
  }
  if (response["responseModel"] !== void 0 && typeof response["responseModel"] !== "string") return invalidReplay("responseModel must be a string");
  if (response["responseId"] !== void 0 && typeof response["responseId"] !== "string") return invalidReplay("responseId must be a string");
  if (response["providerThinkingLevel"] !== void 0 && typeof response["providerThinkingLevel"] !== "string") return invalidReplay("providerThinkingLevel must be a string");
  if (response["prefixDigest"] !== void 0 && typeof response["prefixDigest"] !== "string") return invalidReplay("prefixDigest must be a string");
  const blocks = envelope["blocks"];
  if (!Array.isArray(blocks)) return invalidReplay("blocks must be an array");
  for (const [index, value2] of blocks.entries()) {
    if (typeof value2 !== "object" || value2 === null || Array.isArray(value2)) return invalidReplay(`block ${index} must be an object`);
    const block = value2;
    if (!["text", "reasoning", "tool-call"].includes(String(block["type"]))) return invalidReplay(`block ${index} has an unknown type`);
    for (const signature of ["textSignature", "thinkingSignature", "thoughtSignature", "namespace"]) {
      if (block[signature] !== void 0 && typeof block[signature] !== "string") return invalidReplay(`block ${index} ${signature} must be a string`);
    }
    if (block["redacted"] !== void 0 && typeof block["redacted"] !== "boolean") return invalidReplay(`block ${index} redacted must be boolean`);
  }
  return {
    response,
    blocks
  };
}
function foreignAssistant(message) {
  const source = message.source;
  const content = [];
  for (const block of message.content) {
    switch (block.type) {
      case "text":
        content.push({ type: "text", text: block.text });
        break;
      case "reasoning":
        content.push({ type: "thinking", thinking: block.text });
        break;
      case "tool-call":
        content.push({
          type: "toolCall",
          id: block.id,
          name: block.name,
          arguments: parseArguments(block.arguments)
        });
        break;
      case "image":
        throw new LlmError("pi-ai chat history cannot represent structured assistant image output", "UNSUPPORTED_CONTENT");
      default:
        break;
    }
  }
  return {
    role: "assistant",
    content,
    // Deliberately never equals a catalog API: absent replay state is foreign
    // even if source names the same provider/model as this request.
    api: "dsh-foreign",
    provider: source.provider,
    model: source.model,
    usage: emptyPiUsage(),
    stopReason: content.some((piece) => piece.type === "toolCall") ? "toolUse" : "stop",
    timestamp: 0
  };
}
function replayedAssistant(message, source, rawState, prefixDigests) {
  const state = readReplayState(rawState);
  if (state.response.provider !== source.provider) return invalidReplay("provider does not match assistant source");
  if (state.response.model !== source.model) return invalidReplay("model does not match assistant source");
  if (state.blocks.length !== message.content.length) return invalidReplay("block count does not match assistant content");
  const content = message.content.map((block, index) => {
    const replay = state.blocks[index];
    if (replay === void 0 || replay.type !== block.type) return invalidReplay(`block ${index} does not match assistant content`);
    switch (block.type) {
      case "text":
        return {
          type: "text",
          text: block.text,
          ...replay.type === "text" && replay.textSignature !== void 0 ? { textSignature: replay.textSignature } : {}
        };
      case "reasoning":
        return {
          type: "thinking",
          thinking: block.text,
          ...replay.type === "reasoning" && replay.thinkingSignature !== void 0 ? { thinkingSignature: replay.thinkingSignature } : {},
          ...replay.type === "reasoning" && replay.redacted !== void 0 ? { redacted: replay.redacted } : {}
        };
      case "tool-call":
        return {
          type: "toolCall",
          id: block.id,
          name: block.name,
          arguments: parseArguments(block.arguments),
          ...replay.type === "tool-call" && replay.thoughtSignature !== void 0 ? { thoughtSignature: replay.thoughtSignature } : {},
          ...replay.type === "tool-call" && replay.namespace !== void 0 ? { namespace: replay.namespace } : {}
        };
      /* v8 ignore next -- readReplayState rejects unknown replay tags, so an equal plugin-added Harness tag cannot reach this switch */
      default:
        return invalidReplay(`block ${index} has an unsupported Harness type`);
    }
  });
  const assistant = {
    role: "assistant",
    content,
    api: state.response.api,
    provider: state.response.provider,
    model: state.response.model,
    ...state.response.responseModel === void 0 ? {} : { responseModel: state.response.responseModel },
    ...state.response.responseId === void 0 ? {} : { responseId: state.response.responseId },
    ...state.response.providerThinkingLevel === void 0 ? {} : { providerThinkingLevel: state.response.providerThinkingLevel },
    usage: emptyPiUsage(),
    stopReason: state.response.stopReason,
    timestamp: 0
  };
  if (state.response.prefixDigest !== void 0) prefixDigests?.set(assistant, state.response.prefixDigest);
  return assistant;
}
function toPiAssistant(message, onDegrade, prefixDigests) {
  const source = message.source;
  if (source.replayState === void 0) return foreignAssistant(message);
  try {
    return replayedAssistant(message, source, source.replayState, prefixDigests);
  } catch (error) {
    if (!(error instanceof LlmError) || error.code !== "INVALID_REPLAY_STATE") throw error;
    onDegrade?.(error.message);
    return foreignAssistant(message);
  }
}

// src/context.ts
import { requestImageDimensions } from "@deepseek-ai/dsh-attachment";

// src/config.ts
import z from "@deepseek-ai/schemastery";
import { credentialRef } from "@deepseek-ai/dsh-credentials";
import { MAX_TIMER_DELAY_MS } from "@deepseek-ai/dsh-timeout";
import { resolveRetryPolicy, RetryPolicySchema } from "@deepseek-ai/dsh-llm";
import { deepEqualJson } from "@deepseek-ai/dsh-util-values";

// src/catalog.ts
import { builtinProviders, getAllBuiltinModels, getBuiltinModels } from "pi-ai-sdk-next/providers/all";
var NO_COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
var MODALITY_GATE = {
  text: true,
  image: true
};
var MODALITIES = Object.keys(MODALITY_GATE);
function declaredInput(configured) {
  return configured === void 0 || configured.length === 0 ? void 0 : [...configured];
}
var THINKING_LEVEL_GATE = {
  off: true,
  minimal: true,
  low: true,
  medium: true,
  high: true,
  xhigh: true,
  max: true
};
var THINKING_LEVELS = Object.keys(THINKING_LEVEL_GATE);
var THINKING_FORMAT_GATE = {
  "openai": true,
  "deepseek": true,
  "openrouter": true,
  "together": true,
  "baseten": true,
  "zai": true,
  "qwen": true,
  "chat-template": true,
  "qwen-chat-template": true,
  "string-thinking": true,
  "ant-ling": true
};
var SUPPORTED_THINKING_FORMATS = Object.keys(THINKING_FORMAT_GATE);
var MAX_TOKENS_FIELD_GATE = {
  max_completion_tokens: true,
  max_tokens: true
};
var MAX_TOKENS_FIELDS = Object.keys(MAX_TOKENS_FIELD_GATE);
var THINKING_TOKEN_BUDGET_FIELD_GATE = {
  thinking_token_budget: true,
  thinking_budget: true,
  thinking_budget_tokens: true
};
var THINKING_TOKEN_BUDGET_FIELDS = Object.keys(THINKING_TOKEN_BUDGET_FIELD_GATE);
var CACHE_CONTROL_FORMAT_GATE = {
  anthropic: true
};
var CACHE_CONTROL_FORMATS = Object.keys(CACHE_CONTROL_FORMAT_GATE);
var PROMPT_CACHE_KEY_MODE_GATE = {
  auto: true,
  enabled: true,
  disabled: true
};
var PROMPT_CACHE_KEY_MODES = Object.keys(PROMPT_CACHE_KEY_MODE_GATE);
var GOOGLE_THINKING_CONFIG_GATE = {
  level: true,
  budget: true
};
var GOOGLE_THINKING_CONFIGS = Object.keys(GOOGLE_THINKING_CONFIG_GATE);
var CHAT_TEMPLATE_VAR_GATE = {
  "thinking.enabled": true,
  "thinking.effort": true,
  "thinking.budget": true
};
var CHAT_TEMPLATE_VARS = Object.keys(CHAT_TEMPLATE_VAR_GATE);
var providerIndex;
function servesChat(provider) {
  const id = provider.id;
  return getBuiltinModels(id).length > 0 || getAllBuiltinModels(id).length === 0;
}
function catalogProviders() {
  providerIndex ??= new Map(builtinProviders().filter(servesChat).map((provider) => [provider.id, provider]));
  return providerIndex;
}
function catalogProvider(provider) {
  return catalogProviders().get(provider);
}
function catalogProviderIds() {
  return [...catalogProviders().keys()];
}
function catalogModels(provider) {
  if (!catalogProviders().has(provider)) return /* @__PURE__ */ new Map();
  const models = getBuiltinModels(provider);
  return new Map(models.map((model) => [model.id, model]));
}
var COMPLETIONS_COMPAT_GATE = {
  supportsStore: "offer",
  supportsDeveloperRole: "offer",
  supportsReasoningEffort: "offer",
  supportsUsageInStreaming: "offer",
  supportsFinishReason: "offer",
  maxTokensField: "offer",
  requiresToolResultName: "offer",
  requiresAssistantAfterToolResult: "offer",
  requiresNonNullAssistantContent: "offer",
  requiresToolsWithToolHistory: "offer",
  requiresThinkingAsText: "offer",
  requiresReasoningContentOnAssistantMessages: "offer",
  thinkingFormat: "offer",
  chatTemplateKwargs: "offer",
  chatTemplateArgs: "offer",
  supportsThinkingTokenBudget: "offer",
  thinkingTokenBudgetField: "offer",
  vllmPriority: "offer",
  supportsStrictMode: "offer",
  cacheControlFormat: "offer",
  promptCacheKeyMode: "offer",
  supportsLongCacheRetention: "offer",
  openRouterRouting: "withhold",
  vercelGatewayRouting: "withhold",
  zaiToolStream: "withhold",
  supportsOpenAIGrammarTools: "withhold",
  sendSessionAffinityHeaders: "withhold",
  supportsMidConvoSystemMessages: "withhold",
  supportsMidConvoToolAdditions: "withhold",
  sessionAffinityFormat: "withhold"
};
var RESPONSES_COMPAT_GATE = {
  supportsDeveloperRole: "offer",
  supportsMaxOutputTokens: "offer",
  supportsStrictMode: "offer",
  promptCacheKeyMode: "offer",
  supportsLongCacheRetention: "offer",
  sessionAffinityFormat: "withhold",
  supportsOpenAIGrammarTools: "withhold",
  supportsAdditionalTools: "withhold",
  supportsToolSearch: "withhold",
  supportsExplicitPromptCacheMode: "withhold",
  supportsMidConvoSystemMessages: "withhold",
  supportsMidConvoEffort: "withhold"
};
var ANTHROPIC_COMPAT_GATE = {
  supportsEagerToolInputStreaming: "offer",
  supportsLongCacheRetention: "offer",
  supportsCacheControlOnTools: "offer",
  supportsTemperature: "offer",
  forceAdaptiveThinking: "offer",
  allowEmptySignature: "offer",
  supportsStrictTools: "offer",
  // This overlay intentionally keeps full-history requests; see resolveModelCompat.
  supportsMessageThreads: "withhold",
  supportsMidConvoSystemMessages: "offer",
  supportsMidConvoToolChanges: "offer",
  sendSessionAffinityHeaders: "withhold",
  sessionAffinityFormat: "withhold",
  supportsMidConvoEffort: "withhold",
  allowedFallbackModels: "withhold"
};
var BEDROCK_COMPAT_GATE = {
  supportsStrictMode: "offer",
  supportsReasoningReplay: "withhold"
};
var MISTRAL_COMPAT_GATE = {
  supportsStrictMode: "offer",
  supportsMidConvoSystemMessages: "withhold"
};
var GOOGLE_COMPAT_GATE = {
  supportsStrictMode: "offer",
  thinkingConfig: "offer",
  requiresToolCallId: "offer"
};
var COMPAT_GATES = {
  "mistral-conversations": MISTRAL_COMPAT_GATE,
  "openai-completions": COMPLETIONS_COMPAT_GATE,
  "openai-responses": RESPONSES_COMPAT_GATE,
  "azure-openai-responses": RESPONSES_COMPAT_GATE,
  "openai-codex-responses": RESPONSES_COMPAT_GATE,
  "anthropic-messages": ANTHROPIC_COMPAT_GATE,
  "bedrock-converse-stream": BEDROCK_COMPAT_GATE,
  "google-generative-ai": GOOGLE_COMPAT_GATE,
  "google-vertex": GOOGLE_COMPAT_GATE
};
function compatGate(api) {
  return COMPAT_GATES[api];
}
function configuredCompatEntries(compat) {
  return Object.entries(compat ?? {}).flatMap(([field, value]) => {
    const empty = typeof value === "object" && value !== null && !Array.isArray(value) && Object.keys(value).length === 0;
    return empty ? [] : [[field, value]];
  });
}
function compatProtocols(field) {
  return Object.entries(COMPAT_GATES).flatMap(([api, gate]) => gate[field] === "offer" ? [api] : []);
}
function offeredCompatFields(api) {
  return Object.entries(compatGate(api) ?? {}).flatMap(([field, disposition]) => disposition === "offer" ? [field] : []);
}
function allOfferedCompatFields() {
  const fields = /* @__PURE__ */ new Set();
  for (const api of Object.keys(COMPAT_GATES)) {
    for (const field of offeredCompatFields(api)) fields.add(field);
  }
  return [...fields];
}
function assertOfferedCompatFields(provider, site, compat) {
  for (const [field, value] of Object.entries(compat ?? {})) {
    if (compatProtocols(field).length === 0) {
      const declared = Object.values(COMPAT_GATES).some((gate) => gate[field] !== void 0);
      if (declared) {
        invalid(provider, `${site} sets compat "${field}", which is not configurable here: pi-ai's installed catalog sets it for the vendors that need it, so name that provider as the route instead`);
      }
      invalid(provider, `${site} sets compat "${field}", which no wire protocol declares; the configurable switches are ${allOfferedCompatFields().join(", ")}`);
    }
    if (value == null) {
      invalid(provider, `${site} sets compat "${field}" with no value; give it one, or remove the key to leave the field to the next layer \u2014 the installed catalog entry, then pi-ai's own detection`);
    }
  }
}
var PiAiCatalogError = class extends Error {
};
function invalid(provider, detail) {
  throw new PiAiCatalogError(`llm-pi-ai: provider "${provider}" ${detail}`);
}
function sharedCatalogApi(defaults) {
  const apis = /* @__PURE__ */ new Set();
  for (const model of defaults.values()) apis.add(model.api);
  return apis.size === 1 ? [...apis][0] : void 0;
}
function resolveModelReasoning(provider, entry, base) {
  const efforts = entry.reasoningEfforts;
  if (efforts === void 0) {
    return { reasoning: base?.reasoning ?? false };
  }
  if (efforts === false) return { reasoning: false };
  if (efforts === null || Object.keys(efforts).length === 0) {
    invalid(provider, `model "${entry.id}" has an empty reasoningEfforts; declare the offered levels, set false for a non-reasoning model, or omit the field to keep the installed catalog's capability`);
  }
  const declared = THINKING_LEVELS.flatMap((level) => {
    const wire = efforts[level];
    return wire === void 0 ? [] : [[level, wire]];
  });
  for (const [level, wire] of declared) {
    if (wire === null) {
      if (level !== "off") {
        invalid(provider, `model "${entry.id}" reasoningEfforts.${level} needs the wire value dispatch should send; only "off" may leave it empty`);
      }
    } else if (wire.length === 0) {
      invalid(provider, `model "${entry.id}" reasoningEfforts.${level} must not be an empty string`);
    }
  }
  if (!declared.some(([level]) => level !== "off")) {
    invalid(provider, `model "${entry.id}" reasoningEfforts offers no level beyond "off"; declare a thinking level, or set reasoningEfforts to false for a non-reasoning model`);
  }
  const map = {};
  for (const level of THINKING_LEVELS) {
    const wire = efforts[level];
    if (wire === void 0) {
      map[level] = null;
    } else if (wire !== null) {
      map[level] = wire;
    }
  }
  return { reasoning: true, thinkingLevelMap: map };
}
function resolveModelCompat(provider, entry, route, base, api) {
  const gate = compatGate(api);
  const configured = {};
  for (const [field, value] of configuredCompatEntries(route)) {
    if (gate?.[field] !== "offer") continue;
    configured[field] = value;
  }
  for (const [field, value] of configuredCompatEntries(entry.compat)) {
    if (gate?.[field] !== "offer") {
      const offered = offeredCompatFields(api);
      invalid(provider, `model "${entry.id}" sets compat "${field}", but its api is "${api}", which does not take it; that switch exists on ${compatProtocols(field).join(", ")}, and "${api}" offers ${offered.length === 0 ? "no configurable compat" : offered.join(", ")}`);
    }
    configured[field] = value;
  }
  if (Object.keys(configured).length === 0 && api !== "anthropic-messages") return {};
  const inherited = base?.api === api ? base.compat : void 0;
  return {
    compat: {
      ...inherited,
      ...configured,
      // pi-ai enables server-side message threads on Anthropic's own endpoint by
      // default, which sends only the messages after the last reply instead of
      // the whole history. DSH's replay contract is full history, so this overlay
      // keeps that and never lets a catalog entry or a profile opt back in.
      ...api === "anthropic-messages" ? { supportsMessageThreads: false } : {}
    }
  };
}
function resolveRouteModels(request, validation = "strict") {
  const { provider } = request;
  const defaults = catalogModels(provider);
  const providerBaseUrl = catalogProvider(provider)?.baseUrl;
  const configured = request.models ?? [];
  const overrides = request.modelOverrides ?? {};
  const modelErrors = /* @__PURE__ */ new Map();
  for (const [id, override] of Object.entries(overrides)) {
    if (id.length === 0) invalid(provider, "has a modelOverrides entry with an empty model id");
    if (defaults.size === 0) {
      invalid(provider, `sets modelOverrides for "${id}", but the installed catalog does not describe this route; a declared route spells every model out in its models list`);
    }
    if (configured.length > 0) {
      invalid(provider, `sets modelOverrides for "${id}" beside a models list; models already replaces the served catalog, so declare the fields on its entries`);
    }
    if (!defaults.has(id)) {
      const message = `modelOverrides names "${id}", which the installed catalog does not describe`;
      if (validation === "strict") invalid(provider, message);
      modelErrors.set(id, `llm-pi-ai: provider "${provider}" ${message}`);
    }
    if ("id" in override) {
      invalid(provider, `modelOverrides entry "${id}" sets "id", which is the dict key`);
    }
  }
  const entries = configured.length > 0 ? configured : [...defaults.values()].map((model) => ({ id: model.id, ...overrides[model.id] }));
  if (entries.length === 0) {
    invalid(provider, "resolves no models; the installed catalog does not describe this route, so its models must be listed in configuration");
  }
  const routeApi = sharedCatalogApi(defaults);
  assertOfferedCompatFields(provider, "route", request.compat);
  const seen = /* @__PURE__ */ new Set();
  const configuredMaxTokens = /* @__PURE__ */ new Map();
  const resolveEntry = (entry) => {
    assertOfferedCompatFields(provider, `model "${entry.id}"`, entry.compat);
    if (entry.id.length === 0) invalid(provider, "has a model with an empty id");
    if (seen.has(entry.id)) invalid(provider, `lists model "${entry.id}" more than once`);
    seen.add(entry.id);
    const base = defaults.get(entry.id);
    const api = request.api ?? base?.api ?? routeApi;
    if (api === void 0) {
      if (defaults.size === 0) {
        invalid(provider, `model "${entry.id}" needs an api; the installed catalog does not describe it, so set the route's api to the wire protocol its endpoint speaks`);
      }
      invalid(provider, `cannot serve model "${entry.id}"; the installed catalog does not list it, and this provider's models use more than one API protocol, so its protocol cannot be inferred; add the model through a custom model API instead`);
    }
    const baseUrl = request.baseURL ?? base?.baseUrl ?? providerBaseUrl;
    if (baseUrl === void 0) {
      invalid(provider, `model "${entry.id}" needs a baseURL; the installed catalog does not describe this route`);
    }
    const contextWindow = entry.contextWindow ?? base?.contextWindow ?? request.defaultContextWindow;
    if (!Number.isInteger(contextWindow) || contextWindow <= 0) {
      invalid(provider, `model "${entry.id}" contextWindow must be a positive integer`);
    }
    const maxTokens = entry.maxTokens ?? base?.maxTokens ?? request.defaultMaxTokens;
    if (!Number.isInteger(maxTokens) || maxTokens <= 0) {
      invalid(provider, `model "${entry.id}" maxTokens must be a positive integer`);
    }
    if (entry.maxTokens !== void 0) configuredMaxTokens.set(entry.id, entry.maxTokens);
    return {
      // The installed entry lays the floor, and the fields below override it.
      // Enumerating instead would silently drop every `Model` field this
      // package does not model — reasoning-level spellings, compatibility
      // quirks, model headers, and whatever a pi-ai upgrade adds next. Spread,
      // never enumerate.
      ...base,
      id: entry.id,
      name: entry.name ?? base?.name ?? entry.id,
      api,
      provider,
      baseUrl,
      input: declaredInput(entry.input) ?? base?.input ?? [...request.defaultInput],
      cost: base?.cost ?? NO_COST,
      contextWindow,
      maxTokens,
      ...resolveModelReasoning(provider, entry, base),
      ...resolveModelCompat(provider, entry, request.compat, base, api)
    };
  };
  const models = [];
  for (const entry of entries) {
    let model;
    try {
      model = resolveEntry(entry);
    } catch (error) {
      if (validation === "strict" || !(error instanceof PiAiCatalogError)) throw error;
      modelErrors.set(entry.id, error.message);
      continue;
    }
    models.push(model);
  }
  const serviceableModels = models.filter((model) => !modelErrors.has(model.id));
  for (const [field] of configuredCompatEntries(request.compat)) {
    const takers = compatProtocols(field);
    if (serviceableModels.some((model) => takers.includes(model.api))) continue;
    invalid(provider, `sets compat "${field}", but no model on the route speaks a protocol that takes it; it exists on ${takers.join(", ")}`);
  }
  return { models: serviceableModels, configuredMaxTokens, modelErrors };
}

// src/provider.ts
import { anthropicMessagesStreams } from "pi-ai-sdk-next/api/anthropic-messages";
import { googleGenerativeAIApi } from "pi-ai-sdk-next/api/google-generative-ai.lazy";
import { openAICompletionsApi } from "pi-ai-sdk-next/api/openai-completions.lazy";
import { openAIResponsesApi } from "pi-ai-sdk-next/api/openai-responses.lazy";

// src/models.ts
import { builtinModels } from "pi-ai-sdk-next/providers/all";
function createModels(options) {
  const models = builtinModels(options);
  models.clearProviders();
  return models;
}
function createProvider(input) {
  return {
    id: input.id,
    name: input.name,
    ...input.baseUrl === void 0 ? {} : { baseUrl: input.baseUrl },
    auth: input.auth,
    getModels: () => input.models,
    stream: (model, context, options) => input.api.stream(model, context, options),
    streamSimple: (model, context, options) => input.api.streamSimple(model, context, options)
  };
}
function getSupportedThinkingLevels(model) {
  if (!model.reasoning) return ["off"];
  return THINKING_LEVELS.filter((level) => {
    const mapped = model.thinkingLevelMap?.[level];
    if (mapped === null) return false;
    if (level === "xhigh" || level === "max") return mapped !== void 0;
    return true;
  });
}
function conversationUpdates(model) {
  const compat = model.compat;
  if (compat === void 0 || !("supportsMidConvoSystemMessages" in compat) || !compat.supportsMidConvoSystemMessages) return {};
  const updates = { systemPromptUpdate: "in-history" };
  if (model.api === "anthropic-messages" && "supportsMidConvoToolChanges" in compat && compat.supportsMidConvoToolChanges) {
    updates.toolUpdate = "in-history";
  } else if (model.api === "openai-completions" && "supportsMidConvoToolAdditions" in compat && compat.supportsMidConvoToolAdditions) {
    updates.toolUpdate = "addition-only";
  } else if ((model.api === "openai-responses" || model.api === "azure-openai-responses" || model.api === "openai-codex-responses") && ("supportsAdditionalTools" in compat && compat.supportsAdditionalTools || "supportsToolSearch" in compat && compat.supportsToolSearch)) {
    updates.toolUpdate = "addition-only";
  }
  return updates;
}

// src/pi-ai-gemini-patch.ts
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
var MARKER = "dsh-pi-ai-next: Gemini OpenAI-compatible";
var INSTALLED = Symbol.for("dsh-pi-ai-next.pi-ai-gemini-patch.installed");
var STREAM_ANCHOR = [
  "                            if (!block.name && name) {",
  "                                block.name = name;",
  "                            }",
  '                            let delta = "";'
].join("\n");
var REPLAY_ANCHOR = [
  "                    return {",
  "                        id: tc.id,",
  '                        type: "function",',
  "                        function: {",
  "                            name: tc.name,",
  "                            arguments: JSON.stringify(tc.arguments),",
  "                        },",
  "                    };"
].join("\n");
function patchGeminiThoughtSignatures(source) {
  if (source.includes(MARKER)) return source;
  const capturesStream = source.includes("toolCall.extra_content?.google?.thought_signature");
  const replaysStream = source.includes("extra_content: { google: { thought_signature");
  if (capturesStream && replaysStream) return source;
  let patched = source;
  if (!capturesStream) {
    if (patched.split(STREAM_ANCHOR).length !== 2) {
      throw new Error("dsh-pi-ai-next: unsupported pi-ai openai-completions stream layout");
    }
    patched = patched.replace(STREAM_ANCHOR, [
      STREAM_ANCHOR,
      "                            // dsh-pi-ai-next: Gemini OpenAI-compatible endpoints require this signature on replay.",
      "                            const geminiThoughtSignature = toolCall.extra_content?.google?.thought_signature;",
      '                            if (typeof geminiThoughtSignature === "string" && geminiThoughtSignature.length > 0) {',
      "                                block.thoughtSignature = geminiThoughtSignature;",
      "                            }"
    ].join("\n"));
  }
  if (!replaysStream) {
    if (patched.split(REPLAY_ANCHOR).length !== 2) {
      throw new Error("dsh-pi-ai-next: unsupported pi-ai openai-completions replay layout");
    }
    patched = patched.replace(REPLAY_ANCHOR, [
      "                    // dsh-pi-ai-next: Gemini OpenAI-compatible endpoints require this signature on replay.",
      "                    const geminiThoughtSignature = tc.thoughtSignature && !decodeLegacyToolCallReasoningDetail(tc.thoughtSignature)",
      "                        ? tc.thoughtSignature",
      "                        : undefined;",
      "                    return {",
      "                        id: tc.id,",
      '                        type: "function",',
      "                        function: {",
      "                            name: tc.name,",
      "                            arguments: JSON.stringify(tc.arguments),",
      "                        },",
      "                        ...(geminiThoughtSignature && { extra_content: { google: { thought_signature: geminiThoughtSignature } } }),",
      "                    };"
    ].join("\n"));
  }
  return patched;
}
function installGeminiThoughtSignaturePatch() {
  const state = globalThis;
  const installed2 = state[INSTALLED] ??= /* @__PURE__ */ new Set();
  const target = import.meta.resolve("pi-ai-sdk-next/api/openai-completions");
  if (installed2.has(target)) return;
  const original = readFileSync(new URL(target), "utf8");
  patchGeminiThoughtSignatures(original);
  installed2.add(target);
  registerHooks({
    load(url, context, nextLoad) {
      if (url !== target) return nextLoad(url, context);
      return {
        format: "module",
        source: patchGeminiThoughtSignatures(readFileSync(new URL(url), "utf8")),
        shortCircuit: true
      };
    }
  });
}

// src/provider.ts
installGeminiThoughtSignaturePatch();
var PROTOCOLS = {
  "openai-completions": openAICompletionsApi,
  "openai-responses": openAIResponsesApi,
  // pi-ai 1.10 added `claudeCodeToolNames`, an Anthropic-only option that
  // `streamSimple` does not accept. `anthropicMessagesStreams()` is the only
  // entry point that applies it to every request of a provider, so the table
  // builds the streams through it and leaves the option at pi-ai's default.
  "anthropic-messages": () => anthropicMessagesStreams({}),
  "google-generative-ai": googleGenerativeAIApi
};
function supportedProtocols() {
  return Object.keys(PROTOCOLS);
}
function harnessApiKeyAuth(name2) {
  return {
    name: name2,
    resolve: ({ credential }) => Promise.resolve({
      auth: credential?.key === void 0 ? {} : { apiKey: credential.key },
      source: name2
    })
  };
}
function routeAuth(spec, catalog) {
  if (catalog === void 0) return { apiKey: harnessApiKeyAuth(spec.displayName) };
  if (catalog.auth.apiKey !== void 0 || !spec.namesCredential) return catalog.auth;
  return { ...catalog.auth, apiKey: harnessApiKeyAuth(spec.displayName) };
}
function reuseCatalogProvider(base, spec) {
  const baseUrl = spec.baseURL ?? base.baseUrl;
  return {
    id: spec.provider,
    name: spec.displayName,
    ...baseUrl === void 0 ? {} : { baseUrl },
    auth: routeAuth(spec, base),
    getModels: () => spec.models,
    // Delegated rather than copied: the catalog provider stays the receiver, so
    // an implementation holding state on itself keeps working.
    stream: (model, context, options) => base.stream(model, context, options),
    streamSimple: (model, context, options) => base.streamSimple(model, context, options)
  };
}
function buildProvider(spec) {
  const catalog = catalogProvider(spec.provider);
  if (catalog !== void 0 && spec.api === void 0) return reuseCatalogProvider(catalog, spec);
  const factory = spec.api === void 0 ? void 0 : PROTOCOLS[spec.api];
  if (factory === void 0) {
    throw new PiAiCatalogError(
      `llm-pi-ai: provider "${spec.provider}" names api "${spec.api}", which this build cannot serve; supported protocols are ${supportedProtocols().join(", ")}`
    );
  }
  return createProvider({
    id: spec.provider,
    name: spec.displayName,
    ...spec.baseURL === void 0 ? {} : { baseUrl: spec.baseURL },
    auth: routeAuth(spec, catalog),
    models: spec.models,
    api: factory()
  });
}

// src/config.ts
var DEFAULT_STREAM_IDLE_TIMEOUT_MS = 3e5;
var DEFAULT_MAX_REQUEST_IMAGE_BYTES = 20 * 1024 * 1024;
var DEFAULT_MAX_REQUEST_IMAGES = 50;
var DEFAULT_IMAGE_OFFLOAD_COUNT_QUANTUM = 10;
var DEFAULT_REQUEST_IMAGE_BUDGET_COUNT = 20;
var DEFAULT_REQUEST_IMAGE_PIXEL_BUDGET = 2048 * 2048;
var DEFAULT_REQUEST_IMAGE_MAX_WIDTH = 2e3;
var DEFAULT_REQUEST_IMAGE_MAX_HEIGHT = 2e3;
var DEFAULT_REQUEST_IMAGE_MAX_BYTES = 1024 * 1024;
var DEFAULT_CONTEXT_WINDOW = 1e6;
var DEFAULT_MAX_TOKENS = 128e3;
var DEFAULT_INPUT = ["text"];
var thinkingBudgets = z.object({
  minimal: z.number(),
  low: z.number(),
  medium: z.number(),
  high: z.number()
});
var chatTemplateKwarg = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.const(null),
  z.object({
    $var: z.union(CHAT_TEMPLATE_VARS).required(),
    omitWhenOff: z.boolean()
  })
]);
var compatProfile = z.object({
  supportsStore: z.boolean(),
  supportsDeveloperRole: z.boolean(),
  supportsReasoningEffort: z.boolean(),
  supportsUsageInStreaming: z.boolean(),
  supportsFinishReason: z.boolean(),
  maxTokensField: z.union(MAX_TOKENS_FIELDS),
  requiresToolResultName: z.boolean(),
  requiresAssistantAfterToolResult: z.boolean(),
  requiresNonNullAssistantContent: z.boolean(),
  requiresToolsWithToolHistory: z.boolean(),
  requiresThinkingAsText: z.boolean(),
  requiresReasoningContentOnAssistantMessages: z.boolean(),
  thinkingFormat: z.union(SUPPORTED_THINKING_FORMATS),
  chatTemplateKwargs: z.dict(chatTemplateKwarg),
  chatTemplateArgs: z.dict(chatTemplateKwarg),
  supportsThinkingTokenBudget: z.boolean(),
  thinkingTokenBudgetField: z.union(THINKING_TOKEN_BUDGET_FIELDS),
  vllmPriority: z.number().step(1),
  supportsMaxOutputTokens: z.boolean(),
  supportsStrictMode: z.boolean(),
  thinkingConfig: z.union(GOOGLE_THINKING_CONFIGS),
  requiresToolCallId: z.boolean(),
  cacheControlFormat: z.union(CACHE_CONTROL_FORMATS),
  promptCacheKeyMode: z.union(PROMPT_CACHE_KEY_MODES),
  supportsLongCacheRetention: z.boolean(),
  supportsEagerToolInputStreaming: z.boolean(),
  supportsCacheControlOnTools: z.boolean(),
  supportsTemperature: z.boolean(),
  forceAdaptiveThinking: z.boolean(),
  allowEmptySignature: z.boolean(),
  supportsStrictTools: z.boolean(),
  // Deliberately not configurable: this overlay always sends full history. See resolveModelCompat in catalog.ts.
  supportsMidConvoSystemMessages: z.boolean(),
  supportsMidConvoToolChanges: z.boolean()
});
var reasoningEfforts = z.dict(
  z.union([z.string(), z.const(null)]),
  z.union(THINKING_LEVELS)
);
var modelFields = {
  name: z.string(),
  contextWindow: z.number().step(1).min(1),
  maxTokens: z.number().step(1).min(1),
  // No explicit default, unlike the route's `defaultInput`: schemastery
  // materializes `[]` for an absent array, and resolution reads that as "no
  // answer here" so the catalog entry below still applies.
  input: z.array(z.union(MODALITIES)),
  // The union, not a bare dict: schemastery materializes an absent dict as
  // `{}`, and absent must stay distinguishable — it means "inherit the
  // installed catalog's capability", while `false` disables reasoning.
  reasoningEfforts: z.union([z.const(false), reasoningEfforts]),
  compat: compatProfile
};
var modelProfile = z.object({
  id: z.string().required(),
  ...modelFields
});
var modelOverride = z.object(modelFields);
var profile = z.object({
  apiKeyEnv: z.string().role("credential-ref"),
  displayName: z.string(),
  api: z.union(supportedProtocols()),
  baseURL: z.string(),
  models: z.array(modelProfile),
  modelOverrides: z.dict(modelOverride),
  compat: compatProfile,
  defaultContextWindow: z.number().step(1).min(1).default(DEFAULT_CONTEXT_WINDOW),
  defaultMaxTokens: z.number().step(1).min(1).default(DEFAULT_MAX_TOKENS),
  defaultInput: z.array(z.union(MODALITIES)).default([...DEFAULT_INPUT]),
  headers: z.dict(z.string()),
  reasoning: z.union(THINKING_LEVELS),
  thinkingBudgets,
  cacheRetention: z.union(["none", "short", "long"]),
  transport: z.union(["sse", "websocket", "websocket-cached", "auto"]),
  timeoutMs: z.natural(),
  websocketConnectTimeoutMs: z.natural(),
  streamIdleTimeoutMs: z.number().min(Number.MIN_VALUE).max(MAX_TIMER_DELAY_MS).default(DEFAULT_STREAM_IDLE_TIMEOUT_MS),
  maxRequestImageBytes: z.number().step(1).min(1).default(DEFAULT_MAX_REQUEST_IMAGE_BYTES),
  maxRequestImages: z.number().step(1).min(1).default(DEFAULT_MAX_REQUEST_IMAGES),
  imageOffloadCountQuantum: z.number().step(1).min(1),
  requestImageBudgetCount: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(DEFAULT_REQUEST_IMAGE_BUDGET_COUNT),
  requestImagePixelBudget: z.number().step(1).min(1).default(DEFAULT_REQUEST_IMAGE_PIXEL_BUDGET),
  requestImageMaxDimension: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER),
  requestImageMaxBytes: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER),
  retryPolicy: RetryPolicySchema
});
var Config = z.object({
  providers: z.dict(profile).default({}).volatile()
});
var profileFields = profile.dict;
var ProviderConfig = z.object({
  provider: z.string().required(),
  ...Object.fromEntries(Object.entries(profileFields).map(([field, schema]) => [field, schema.volatile()]))
});
function assertServiceable(config, previous) {
  const changed = Object.fromEntries(Object.entries(config.providers ?? {}).filter(([provider, profile2]) => !deepEqualJson(profile2, previous?.providers?.[provider])));
  resolveProfiles(changed);
}
function rejectRemovedFields(provider, source) {
  const legacy = source;
  if ("provider" in legacy) {
    throw new Error(`llm-pi-ai: provider "${provider}" sets "provider", which moved to the providers dict key`);
  }
  if ("maxRetries" in legacy || "maxRetryDelayMs" in legacy) {
    throw new Error(
      `llm-pi-ai: provider "${provider}" sets maxRetries or maxRetryDelayMs, which were removed; compose agent recovery with dsh-llm-retry`
    );
  }
}
function assertValidHeaders(provider, headers) {
  for (const [name2, value] of Object.entries(headers ?? {})) {
    try {
      new Headers([[name2, value]]);
    } catch {
      throw new Error(
        `llm-pi-ai: provider "${provider}" header "${name2}" is not valid for Fetch; use a valid HTTP field name and a single-line value representable as bytes`
      );
    }
  }
}
function resolveProfiles(providers, validation = "strict") {
  if (Array.isArray(providers)) {
    throw new Error("llm-pi-ai: providers is now a dict keyed by provider route, not an array of profiles");
  }
  const entries = Object.entries(providers ?? {});
  const resolved = /* @__PURE__ */ new Map();
  for (const [provider, source] of entries) {
    rejectRemovedFields(provider, source);
    if ("imageTargetBytes" in source) {
      throw new Error("llm-pi-ai: imageTargetBytes is not configurable; pi uses the effective per-image cap as the target");
    }
    if ("maxImageBytes" in source) {
      throw new Error(`llm-pi-ai: provider "${provider}" must use requestImageMaxBytes to set the per-image cap; maxImageBytes is internal`);
    }
    if (provider.length === 0) throw new Error("llm-pi-ai: provider names must be non-empty");
    if (source.baseURL !== void 0 && source.baseURL.length === 0) {
      throw new Error(`llm-pi-ai: provider "${provider}" has an empty baseURL`);
    }
    if (source.displayName !== void 0 && source.displayName.length === 0) {
      throw new Error(`llm-pi-ai: provider "${provider}" has an empty displayName`);
    }
    assertValidHeaders(provider, source.headers);
    const streamIdleTimeoutMs = source.streamIdleTimeoutMs ?? DEFAULT_STREAM_IDLE_TIMEOUT_MS;
    if (!Number.isFinite(streamIdleTimeoutMs) || streamIdleTimeoutMs <= 0 || streamIdleTimeoutMs > MAX_TIMER_DELAY_MS) {
      throw new Error(
        `llm-pi-ai: provider "${provider}" streamIdleTimeoutMs must be a positive finite number no greater than ${MAX_TIMER_DELAY_MS}`
      );
    }
    const maxRequestImageBytes = source.maxRequestImageBytes ?? DEFAULT_MAX_REQUEST_IMAGE_BYTES;
    if (!Number.isSafeInteger(maxRequestImageBytes) || maxRequestImageBytes <= 0) {
      throw new Error(`llm-pi-ai: provider "${provider}" maxRequestImageBytes must be a positive integer`);
    }
    const requestImageBudgetCount = source.requestImageBudgetCount ?? DEFAULT_REQUEST_IMAGE_BUDGET_COUNT;
    if (!Number.isSafeInteger(requestImageBudgetCount) || requestImageBudgetCount <= 0) {
      throw new Error(`llm-pi-ai: provider "${provider}" requestImageBudgetCount must be a positive safe integer`);
    }
    if (requestImageBudgetCount > Math.floor(maxRequestImageBytes / 4)) {
      throw new Error(`llm-pi-ai: provider "${provider}" maxRequestImageBytes must allow four base64 bytes per requestImageBudgetCount`);
    }
    const maxRequestImages = source.maxRequestImages ?? DEFAULT_MAX_REQUEST_IMAGES;
    if (!Number.isSafeInteger(maxRequestImages) || maxRequestImages <= 0) {
      throw new Error(`llm-pi-ai: provider "${provider}" maxRequestImages must be a positive safe integer`);
    }
    const imageOffloadCountQuantum = source.imageOffloadCountQuantum ?? Math.min(DEFAULT_IMAGE_OFFLOAD_COUNT_QUANTUM, maxRequestImages);
    if (!Number.isSafeInteger(imageOffloadCountQuantum) || imageOffloadCountQuantum <= 0 || imageOffloadCountQuantum > maxRequestImages) {
      throw new Error(`llm-pi-ai: provider "${provider}" imageOffloadCountQuantum must be a positive safe integer no greater than maxRequestImages`);
    }
    const requestImagePixelBudget = source.requestImagePixelBudget ?? DEFAULT_REQUEST_IMAGE_PIXEL_BUDGET;
    if (!Number.isSafeInteger(requestImagePixelBudget) || requestImagePixelBudget <= 0) {
      throw new Error(`llm-pi-ai: provider "${provider}" requestImagePixelBudget must be a positive safe integer`);
    }
    for (const field of ["requestImageMaxDimension", "requestImageMaxBytes"]) {
      const value = source[field];
      if (value !== void 0 && (!Number.isSafeInteger(value) || value <= 0)) {
        throw new Error(`llm-pi-ai: provider "${provider}" ${field} must be a positive safe integer`);
      }
    }
    const defaultInput = [...source.defaultInput ?? DEFAULT_INPUT];
    if (defaultInput.length === 0) {
      throw new Error(`llm-pi-ai: provider "${provider}" defaultInput must name at least one modality`);
    }
    const displayName = source.displayName ?? provider;
    let catalog;
    let piProvider;
    let catalogError;
    try {
      catalog = resolveRouteModels({
        provider,
        ...source.api === void 0 ? {} : { api: source.api },
        ...source.baseURL === void 0 ? {} : { baseURL: source.baseURL },
        ...source.models === void 0 ? {} : { models: source.models },
        ...source.modelOverrides === void 0 ? {} : { modelOverrides: source.modelOverrides },
        ...source.compat === void 0 ? {} : { compat: source.compat },
        defaultInput,
        defaultContextWindow: source.defaultContextWindow ?? DEFAULT_CONTEXT_WINDOW,
        defaultMaxTokens: source.defaultMaxTokens ?? DEFAULT_MAX_TOKENS
      }, validation);
      catalogError = catalog.modelErrors.values().next().value;
      piProvider = buildProvider({
        provider,
        displayName,
        ...source.api === void 0 ? {} : { api: source.api },
        ...source.baseURL === void 0 ? {} : { baseURL: source.baseURL },
        models: catalog.models,
        namesCredential: source.apiKeyEnv !== void 0
      });
    } catch (error) {
      if (validation === "strict" || !(error instanceof PiAiCatalogError)) throw error;
      catalogError ??= error.message;
    }
    const { apiKeyEnv, retryPolicy, models: _models, displayName: _displayName, requestImageMaxBytes, ...rest } = source;
    resolved.set(provider, {
      ...rest,
      ...requestImageMaxBytes === void 0 ? {} : { maxImageBytes: requestImageMaxBytes },
      provider,
      displayName,
      ...apiKeyEnv === void 0 ? {} : { apiKeyEnv: credentialRef(apiKeyEnv) },
      streamIdleTimeoutMs,
      maxRequestImageBytes,
      maxRequestImages,
      imageOffloadCountQuantum,
      requestImagePixelBudget,
      requestImageBudgetCount,
      retryPolicy: resolveRetryPolicy(retryPolicy, `llm-pi-ai: provider "${provider}" retryPolicy`),
      ...rest.headers === void 0 ? {} : { headers: { ...rest.headers } },
      ...rest.thinkingBudgets === void 0 ? {} : { thinkingBudgets: { ...rest.thinkingBudgets } },
      configuredMaxTokens: catalog?.configuredMaxTokens ?? /* @__PURE__ */ new Map(),
      modelErrors: catalog?.modelErrors ?? /* @__PURE__ */ new Map(),
      ...piProvider === void 0 ? {} : { piProvider },
      ...catalogError === void 0 ? {} : { catalogError }
    });
  }
  return resolved;
}

// src/context.ts
function textBlocks(content) {
  return content.filter((block) => block.type === "text" && block.text.length > 0);
}
function systemText(content) {
  return extractTextContent(content, { separator: "\n\n", trim: true });
}
function toolResultOf(message, toolNames, content) {
  return {
    role: "toolResult",
    toolCallId: message.toolCallId,
    toolName: toolNames.get(message.toolCallId) ?? "unknown",
    content: content.length > 0 ? content : [{ type: "text", text: "(no output)" }],
    isError: message.isError ?? false,
    timestamp: 0
  };
}
function assertSupportedHistory(messages) {
  for (const message of messages) {
    if (message.role !== "developer" && message.content.some((block) => block.type === "tool-addition" || block.type === "tool-removal")) {
      throw new LlmError2("Tool-change blocks require developer role", "UNSUPPORTED_CONTENT");
    }
    if (message.role !== "user" && message.role !== "tool" && contentHasImage(message.content)) {
      throw new LlmError2(
        `pi-ai cannot represent an image in an in-history ${message.role} message`,
        "UNSUPPORTED_CONTENT"
      );
    }
    if (message.role === "system" && message.content.some((block) => block.type !== "text")) {
      throw new LlmError2("pi-ai cannot represent non-text system messages", "UNSUPPORTED_CONTENT");
    }
  }
}
function userContent(blocks, requestImages, resolveImageAccess) {
  const content = [];
  for (const block of blocks) {
    switch (block.type) {
      case "text":
        if (block.text.length > 0) content.push({ type: "text", text: block.text });
        break;
      case "image": {
        const version = requestImages.get(block.attachment.attachmentId);
        content.push({
          type: "text",
          text: requestImageHandleText(block.attachment, version, resolveImageAccess(block.attachment))
        });
        content.push({
          type: "image",
          data: Buffer.from(version.data).toString("base64"),
          mimeType: version.mediaType
        });
        break;
      }
      default:
        break;
    }
  }
  return content;
}
function piTool(tool) {
  return { name: tool.name, description: tool.description, parameters: tool.parameters };
}
function toolsOf(options) {
  return options.tools?.filter((tool) => !tool.deferLoading).map(piTool);
}
function splitSystemPrompt(options) {
  const text = [options.system];
  let end = 0;
  for (const message of options.messages) {
    if (message.role !== "system") break;
    text.push(systemText(message.content));
    end++;
  }
  const systemPrompt = text.filter(Boolean).join("\n\n");
  return { systemPrompt: systemPrompt || void 0, messages: options.messages.slice(end) };
}
function piContext(systemPrompt, options, messages) {
  const tools = toolsOf(options);
  return {
    ...systemPrompt !== void 0 ? { systemPrompt } : {},
    messages,
    ...tools !== void 0 && tools.length > 0 ? { tools } : {}
  };
}
function appendDeveloper(message, options, messages) {
  const content = systemText(message.content);
  const toolsAdded = [];
  const toolsRemoved = [];
  for (const block of message.content) {
    switch (block.type) {
      case "text":
        break;
      case "tool-addition": {
        const tool = options.tools?.find((tool2) => tool2.name === block.toolName);
        if (tool === void 0) throw new LlmError2(`pi-ai tool update references undeclared tool "${block.toolName}"`, "INVALID_REQUEST");
        toolsAdded.push(piTool(tool));
        break;
      }
      case "tool-removal":
        toolsRemoved.push({ name: block.toolName });
        break;
      default:
        throw new LlmError2(`pi-ai cannot represent developer content ${block.type}`, "UNSUPPORTED_CONTENT");
    }
  }
  if (content.length === 0 && toolsAdded.length === 0 && toolsRemoved.length === 0) return;
  messages.push({
    role: "system",
    content,
    timestamp: 0,
    ...toolsAdded.length === 0 ? {} : { toolsAdded },
    ...toolsRemoved.length === 0 ? {} : { toolsRemoved }
  });
}
function appendAssistant(message, messages, toolNames, onReplayDegrade, prefixDigests) {
  const assistant = toPiAssistant(message, onReplayDegrade, prefixDigests);
  for (const block of assistant.content) {
    if (block.type === "toolCall") toolNames.set(brandString(block.id), block.name);
  }
  messages.push(assistant);
}
function appendSharedHistory(message, options, messages, toolNames, supportsMidConvoSystemMessages, onReplayDegrade, prefixDigests) {
  if (message.role === "developer") {
    appendDeveloper(message, options, messages);
    return true;
  }
  if (message.role === "system") {
    const content = systemText(message.content);
    if (content.length > 0) {
      if (supportsMidConvoSystemMessages) {
        messages.push({ role: "system", content, timestamp: 0 });
      } else {
        const reminder = content.replaceAll("</system-reminder>", "<\\/system-reminder>");
        messages.push({ role: "user", content: `<system-reminder>
${reminder}
</system-reminder>`, timestamp: 0 });
      }
    }
    return true;
  }
  if (message.role === "assistant") {
    appendAssistant(message, messages, toolNames, onReplayDegrade, prefixDigests);
    return true;
  }
  return false;
}
function textOnlyContext(options, supportsMidConvoSystemMessages, onReplayDegrade, prefixDigests) {
  assertSupportedHistory(options.messages);
  const split = splitSystemPrompt(options);
  const toolNames = /* @__PURE__ */ new Map();
  const messages = [];
  for (const message of split.messages) {
    if (contentHasImage(message.content)) {
      throw new LlmError2("pi-ai image conversion requires the durable attachment service", "UNSUPPORTED_CONTENT");
    }
    if (appendSharedHistory(message, options, messages, toolNames, supportsMidConvoSystemMessages, onReplayDegrade, prefixDigests)) continue;
    if (message.role === "tool") {
      messages.push(toolResultOf(message, toolNames, textBlocks(message.content)));
      continue;
    }
    messages.push({ role: "user", content: textBlocks(message.content), timestamp: 0 });
  }
  return piContext(split.systemPrompt, options, messages);
}
function requestImageTarget(ref, budget) {
  return {
    ...requestImageDimensions(ref.width, ref.height, budget.maxPixels, budget.maxWidth, budget.maxHeight),
    maxImageBytes: budget.maxImageBytes,
    imageTargetBytes: budget.maxImageBytes
  };
}
function toPiContext(options, images, onReplayDegrade, supportsMidConvoSystemMessages = false, prefixDigests) {
  return images === void 0 ? textOnlyContext(options, supportsMidConvoSystemMessages, onReplayDegrade, prefixDigests) : toPiContextWithImages(options, images, supportsMidConvoSystemMessages, onReplayDegrade, prefixDigests);
}
async function toPiContextWithImages(options, images, supportsMidConvoSystemMessages, onReplayDegrade, prefixDigests) {
  const { attachments, resolveImageAccess, maxRequestImageBytes, maxRequestImages, imageOffloadCountQuantum } = images;
  const requestImagePolicy = images.requestImagePolicy ?? {
    maxPixels: DEFAULT_REQUEST_IMAGE_PIXEL_BUDGET,
    maxWidth: DEFAULT_REQUEST_IMAGE_MAX_WIDTH,
    maxHeight: DEFAULT_REQUEST_IMAGE_MAX_HEIGHT,
    maxImageBytes: DEFAULT_REQUEST_IMAGE_MAX_BYTES
  };
  assertSupportedHistory(options.messages);
  const split = splitSystemPrompt(options);
  const refs = uniqueRequestImageRefs(split.messages);
  const requestImages = new Map(await Promise.all(refs.map(async (ref) => {
    const version = await attachments.readImageRequest(ref, requestImageTarget(ref, requestImagePolicy), options.signal);
    return [ref.attachmentId, version];
  })));
  const failure = requestImageBudgetFailure(split.messages, requestImages, {
    representation: "base64",
    ...maxRequestImageBytes === void 0 ? {} : { maxBytes: maxRequestImageBytes },
    ...maxRequestImages === void 0 ? {} : { maxImages: maxRequestImages },
    ...imageOffloadCountQuantum === void 0 ? {} : { countQuantum: imageOffloadCountQuantum }
  }, "pi-ai request images exceed the route image budget");
  if (failure !== void 0) throw LlmError2.fromFailure(failure);
  const exactMessages = projectOffloadedImages(
    split.messages,
    (ref) => offloadedImageText(ref, resolveImageAccess(ref))
  );
  const toolNames = /* @__PURE__ */ new Map();
  const messages = [];
  for (const message of exactMessages) {
    if (appendSharedHistory(message, options, messages, toolNames, supportsMidConvoSystemMessages, onReplayDegrade, prefixDigests)) continue;
    if (message.role === "tool") {
      messages.push(toolResultOf(message, toolNames, userContent(message.content, requestImages, resolveImageAccess)));
      continue;
    }
    const content = userContent(message.content, requestImages, resolveImageAccess);
    messages.push({ role: "user", content, timestamp: 0 });
  }
  return piContext(split.systemPrompt, options, messages);
}

// src/image-policy.ts
import { LlmError as LlmError3 } from "@deepseek-ai/dsh-llm";
function resolveImageRequestBudget(model, profile2) {
  const resize = model.inputLimits?.images?.resize;
  const catalogBytes = resize?.maxBytes === void 0 ? void 0 : Math.floor(resize.maxBytes / 4) * 3;
  const allocatedBytes = Math.floor(profile2.maxRequestImageBytes / profile2.requestImageBudgetCount / 4) * 3;
  const maxImageBytes = Math.min(allocatedBytes, profile2.maxImageBytes ?? catalogBytes ?? DEFAULT_REQUEST_IMAGE_MAX_BYTES);
  if (maxImageBytes < 1) {
    throw new LlmError3("pi-ai image byte budget cannot encode a nonempty base64 image; increase the image byte limits.", "INVALID_CONFIG");
  }
  return {
    maxPixels: profile2.requestImagePixelBudget,
    maxImageBytes,
    maxWidth: profile2.requestImageMaxDimension ?? resize?.maxWidth ?? DEFAULT_REQUEST_IMAGE_MAX_WIDTH,
    maxHeight: profile2.requestImageMaxDimension ?? resize?.maxHeight ?? DEFAULT_REQUEST_IMAGE_MAX_HEIGHT
  };
}

// src/stream.ts
import { brandString as brandString2 } from "@deepseek-ai/dsh-brand";
import { CONTEXT_WINDOW_EXCEEDED_CODE, EMPTY_RESPONSE_CODE, isContextWindowExceededError, isQuotaExceededError, LlmError as LlmError4, QUOTA_EXCEEDED_CODE } from "@deepseek-ai/dsh-llm";
import { isContextOverflow } from "pi-ai-sdk-next/utils/overflow";
function mapUsage(usage) {
  return {
    inputTokens: usage.input,
    outputTokens: usage.output,
    totalTokens: usage.totalTokens,
    ...usage.cacheRead > 0 ? { cacheReadTokens: usage.cacheRead } : {},
    ...usage.cacheWrite > 0 ? { cacheWriteTokens: usage.cacheWrite } : {}
  };
}
var LEADING_HTTP_STATUS = /^[45]\d\d\b/;
function transportCode(message) {
  if (/\btime(?:d)?\s*out\b|timeout/i.test(message)) return "TIMEOUT";
  if (/stream ended (?:before|without)\b/i.test(message)) return "TRANSPORT";
  if (/\b(?:network|connection|socket|fetch)\b|\bECONN[A-Z]+\b/i.test(message) || /\b(?:other side closed|HTTP2 request did not get a response|WebSocket closed unexpectedly)\b/i.test(message) || /\bterminated\b|premature close/i.test(message)) {
    return "TRANSPORT";
  }
  return void 0;
}
function classifyPiAiError(message, status, rawStopReason) {
  const statusSource = status === void 0 ? LEADING_HTTP_STATUS.exec(message)?.[0] ?? message : String(status);
  if (/\b(?:401|403)\b/.test(statusSource)) return "AUTH";
  if (isQuotaExceededError(message)) return QUOTA_EXCEEDED_CODE;
  if (/\b429\b/.test(statusSource) || /rate.?limit/i.test(message)) return "RATE_LIMIT";
  if (/\b413\b/.test(statusSource) || /failed to buffer the request body:\s*length limit exceeded|payload too large|request body too large/i.test(message)) return "INVALID_REQUEST";
  if (/\b400\b/.test(statusSource) || /invalid.?request/i.test(message)) return "INVALID_REQUEST";
  if (/\b5\d\d\b/.test(statusSource)) return "SERVER";
  if (status === void 0 && /upstream.?sse.?stream.?failed/i.test(message)) return "TRANSPORT";
  if (status === void 0 && rawStopReason === "MALFORMED_RESPONSE") return "SERVER";
  if (status === void 0 && /returned an empty response/i.test(message)) return EMPTY_RESPONSE_CODE;
  if (status === void 0 && /^Throttling error:/i.test(message)) return "RATE_LIMIT";
  if (status === void 0 && /schema_enforcement_failed/i.test(message)) return "SERVER";
  return transportCode(message) ?? "PI_AI_ERROR";
}
function failedResponse(message, response) {
  if (response === void 0 || !(response.status >= 400)) return void 0;
  if (transportCode(message) !== void 0 && !new RegExp(`\\b${String(response.status)}\\b`).test(message)) return void 0;
  return response;
}
function retryAfterMs(headers) {
  const milliseconds = Number.parseFloat(headers["retry-after-ms"] ?? "");
  if (Number.isFinite(milliseconds)) return milliseconds > 0 ? milliseconds : void 0;
  const retryAfter = headers["retry-after"];
  if (retryAfter === void 0) return void 0;
  const seconds = Number.parseFloat(retryAfter);
  const delay = Number.isNaN(seconds) ? Date.parse(retryAfter) - Date.now() : seconds * 1e3;
  return Number.isFinite(delay) && delay > 0 ? delay : void 0;
}
function responseFacts(message, response) {
  if (response === void 0) return {};
  const failed = failedResponse(message, response);
  if (failed === void 0 && response.status >= 400) return {};
  const headers = Object.fromEntries(Object.entries(response.headers).map(([name2, value]) => [name2.toLowerCase(), value]));
  const requestId = headers["request-id"] ?? headers["x-request-id"] ?? headers["x-amzn-requestid"];
  const delay = failed === void 0 ? void 0 : retryAfterMs(headers);
  return {
    ...failed === void 0 ? {} : { status: failed.status },
    ...delay === void 0 ? {} : { providerRetryAfterMs: delay },
    ...requestId === void 0 || requestId.length === 0 ? {} : { requestId: brandString2(requestId) }
  };
}
function mapStopReason(message, contextWindow, response) {
  const piAiOverflow = isContextOverflow(message, contextWindow);
  const harnessOverflow = message.stopReason === "error" && message.errorMessage !== void 0 && isContextWindowExceededError(message.errorMessage);
  if (piAiOverflow || harnessOverflow) {
    return {
      kind: "error",
      failure: {
        message: message.errorMessage ?? `pi-ai detected context overflow for model "${message.model}"`,
        code: CONTEXT_WINDOW_EXCEEDED_CODE,
        ...message.errorMessage === void 0 ? {} : responseFacts(message.errorMessage, response)
      }
    };
  }
  switch (message.stopReason) {
    case "stop":
      if (message.content.length === 0) {
        return {
          kind: "error",
          failure: {
            message: `model "${message.model}" returned a completed response with no content`,
            code: EMPTY_RESPONSE_CODE
          }
        };
      }
      return { kind: "stop" };
    case "length":
      return { kind: "max-tokens" };
    case "toolUse":
      return { kind: "tool-calls" };
    case "pending":
      return {
        kind: "error",
        failure: { message: `pi-ai stream for model "${message.model}" ended pending`, code: "PI_AI_ERROR" }
      };
    case "deferred":
      return {
        kind: "error",
        failure: { message: `pi-ai deferred response for model "${message.model}" is not supported`, code: "PI_AI_ERROR" }
      };
    case "aborted":
      return {
        kind: "aborted",
        failure: { message: message.errorMessage ?? "pi-ai stream aborted", code: "ABORTED" }
      };
    case "error": {
      const text = message.errorMessage ?? "pi-ai stream error";
      return {
        kind: "error",
        failure: {
          message: text,
          code: classifyPiAiError(text, failedResponse(text, response)?.status, message.rawStopReason),
          ...responseFacts(text, response)
        }
      };
    }
  }
}
async function* toStreamChunks(events, contextWindow, callerSignal, requestedModel, prefixDigest, lastResponse) {
  const toolIds = /* @__PURE__ */ new Map();
  let argumentsError;
  for await (const event of events) {
    switch (event.type) {
      case "start":
        break;
      case "text_start":
        yield { type: "block-start", index: event.contentIndex, blockType: "text" };
        break;
      case "text_delta":
        yield { type: "text-delta", index: event.contentIndex, text: event.delta };
        break;
      case "text_end":
        yield { type: "block-end", index: event.contentIndex, block: { type: "text", text: event.content } };
        break;
      case "thinking_start":
        yield { type: "block-start", index: event.contentIndex, blockType: "reasoning" };
        break;
      case "thinking_delta":
        yield { type: "reasoning-delta", index: event.contentIndex, text: event.delta };
        break;
      case "thinking_end":
        yield { type: "block-end", index: event.contentIndex, block: { type: "reasoning", text: event.content } };
        break;
      case "toolcall_start": {
        const partial = event.partial.content[event.contentIndex];
        const id = partial?.type === "toolCall" ? partial.id : "";
        const name2 = partial?.type === "toolCall" ? partial.name : "";
        toolIds.set(event.contentIndex, { id, name: name2 });
        yield { type: "block-start", index: event.contentIndex, blockType: "tool-call" };
        break;
      }
      case "toolcall_delta": {
        const known = toolIds.get(event.contentIndex);
        yield {
          type: "tool-call-delta",
          index: event.contentIndex,
          id: brandString2(known?.id ?? ""),
          ...known?.name !== void 0 && known.name.length > 0 ? { name: known.name } : {},
          argumentsDelta: event.delta
        };
        break;
      }
      case "toolcall_end":
        if (event.toolCall.argumentsError !== void 0) {
          argumentsError ??= `Tool call "${event.toolCall.name}": ${event.toolCall.argumentsError}`;
          break;
        }
        yield {
          type: "block-end",
          index: event.contentIndex,
          block: {
            type: "tool-call",
            id: brandString2(event.toolCall.id),
            name: event.toolCall.name,
            // pi-ai hands back the PARSED arguments; the harness vocabulary
            // keeps the raw string.
            arguments: JSON.stringify(event.toolCall.arguments)
          }
        };
        break;
      case "done":
        yield { type: "usage", usage: mapUsage(event.message.usage) };
        if (argumentsError !== void 0 && event.message.stopReason !== "length") {
          throw new LlmError4(argumentsError, "INVALID_TOOL_ARGUMENTS");
        }
        yield {
          type: "finish",
          reason: mapStopReason(event.message, contextWindow),
          replayState: toPiReplayState(event.message, requestedModel, prefixDigest)
        };
        return;
      case "error":
        yield { type: "usage", usage: mapUsage(event.error.usage) };
        yield {
          type: "finish",
          reason: mapStopReason(
            callerSignal?.aborted ? { ...event.error, stopReason: "aborted" } : event.error,
            contextWindow,
            lastResponse?.()
          )
        };
        return;
    }
  }
  throw new LlmError4("pi-ai event stream ended without done/error", "STREAM_CLOSED");
}

// src/prefix-binding.ts
import { createHash } from "node:crypto";
var PREFIX_BOUND_API = "anthropic-messages";
var DIGEST_SEED = "dsh-llm-pi-ai/prefix-binding/v2";
function chain(previous, value) {
  return createHash("sha256").update(previous).update("\0").update(JSON.stringify(value)).digest("hex");
}
function openToolRoundAssistant(messages) {
  let results = 0;
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message.role === "assistant") return results > 0 ? index : -1;
    if (message.role !== "toolResult") return -1;
    results++;
  }
  return -1;
}
function signed(block) {
  return block.type === "thinking" && (block.redacted === true || (block.thinkingSignature ?? "").length > 0);
}
function withoutSignedThinking(message) {
  return { ...message, content: message.content.filter((block) => !signed(block)) };
}
function bindThinkingToPrefix(context, api, prefixDigests, manualThinking, onOmitted) {
  if (api !== PREFIX_BOUND_API) return { context };
  const kept = manualThinking ? openToolRoundAssistant(context.messages) : -1;
  let digest = chain(DIGEST_SEED, { systemPrompt: context.systemPrompt ?? null, tools: context.tools ?? null });
  let messages;
  let omitted = 0;
  for (const [index, original] of context.messages.entries()) {
    let message = original;
    if (message.role === "assistant" && message.api === PREFIX_BOUND_API && index !== kept && prefixDigests.get(message) !== digest && message.content.some(signed)) {
      message = withoutSignedThinking(message);
      messages ??= context.messages.slice();
      messages[index] = message;
      omitted++;
    }
    digest = chain(digest, message);
  }
  if (messages === void 0) return { context, digest };
  onOmitted(omitted);
  return { context: { ...context, messages }, digest };
}

// src/adapter.ts
var ANTHROPIC_TOOL_UPDATE_PLACEHOLDER = {
  name: "DeferredToolPlaceholder",
  description: "Reserved placeholder that keeps deferred tool loading active; never call this tool.",
  parameters: { type: "object", properties: {} }
};
function profileOptions(profile2, reasoning, apiKey) {
  const enabledReasoning = reasoning === "off" ? void 0 : reasoning;
  return {
    ...apiKey === void 0 ? {} : { apiKey },
    ...enabledReasoning === void 0 ? {} : { reasoning: enabledReasoning },
    ...profile2.thinkingBudgets === void 0 ? {} : { thinkingBudgets: profile2.thinkingBudgets },
    ...profile2.cacheRetention === void 0 ? {} : { cacheRetention: profile2.cacheRetention },
    ...profile2.transport === void 0 ? {} : { transport: profile2.transport },
    ...profile2.timeoutMs === void 0 ? {} : { timeoutMs: profile2.timeoutMs },
    ...profile2.websocketConnectTimeoutMs === void 0 ? {} : { websocketConnectTimeoutMs: profile2.websocketConnectTimeoutMs },
    // The agent recovery layer owns visible attempts; one adapter call is one SDK attempt.
    maxRetries: 0
  };
}
function describableReasoningLevel(model, effort) {
  return getSupportedThinkingLevels(model).some((level) => level === effort) ? effort : void 0;
}
function impliedReasoningLevel(model) {
  return getSupportedThinkingLevels(model).find((level) => level === "off");
}
function resolveReasoningLevel(model, effort) {
  if (effort === void 0) return void 0;
  const supported = getSupportedThinkingLevels(model);
  if (supported.some((level) => level === effort)) return effort;
  throw new LlmError5(
    `pi-ai provider "${model.provider}" model "${model.id}" does not support reasoning effort "${effort}"`,
    "UNSUPPORTED_REASONING_EFFORT"
  );
}
function reasoningInfo(model, defaultLevel) {
  if (!model.reasoning) return {};
  const levels = getSupportedThinkingLevels(model);
  return {
    reasoning: {
      efforts: levels.map((level) => ({
        id: brandString3(level),
        name: `${level.charAt(0).toUpperCase()}${level.slice(1)}`
      })),
      ...defaultLevel === void 0 ? {} : { defaultEffort: brandString3(defaultLevel) }
    }
  };
}
function requestHeaderDiagnostic(error) {
  if (error instanceof TypeError) {
    return "TypeError during header preparation; check the contributing plugin's header names, values, and configuration";
  }
  return error instanceof Error ? error.message : "the contributing plugin threw a non-Error value; throw an Error with a safe diagnostic";
}
function requestHeaders(configured, options, baseURL, prepare) {
  try {
    const initial = new Headers();
    for (const [name2, value] of Object.entries(configured ?? {})) initial.set(name2, value);
    const request = Object.freeze({
      provider: options.provider,
      model: options.model,
      baseURL,
      ...options.sessionId === void 0 ? {} : { sessionId: options.sessionId },
      ...options.purpose === void 0 ? {} : { purpose: options.purpose }
    });
    const headers = prepare === void 0 ? initial : prepare(request, initial);
    for (const [name2, value] of Object.entries(attributionHeaders())) headers.set(name2, value);
    return Object.fromEntries(headers);
  } catch (error) {
    throw new LlmError5(
      `pi-ai request header preparation failed for provider "${options.provider}": ${requestHeaderDiagnostic(error)}`,
      "REQUEST_HEADERS",
      { cause: error }
    );
  }
}
var PiAiAdapter = class extends LlmAdapter {
  constructor(config) {
    super();
    this.config = config;
  }
  snapshot;
  imageRequestPricing(provider, model) {
    const snapshot = this.current();
    const selected2 = snapshot.models.getModel(provider, model);
    if (selected2 === void 0) return void 0;
    if (!selected2.input.includes("image")) {
      return { priceImages: (images) => images.map(({ attachment }) => ({ visualTokens: 0, text: textOnlyImageText(attachment) })) };
    }
    const budget = resolveImageRequestBudget(selected2, this.profileOf(snapshot, provider));
    const visualTokens = estimateTextAndImageContentTokens([{ type: "image", mimeType: "image/png", data: "" }]);
    return {
      priceImages: (images) => {
        const attachments = this.config.resolveAttachments?.();
        return images.map(({ attachment, offloaded }) => {
          const access2 = attachments === void 0 ? void 0 : this.config.resolveImageAccess?.(attachments, attachment);
          if (offloaded) return { visualTokens: 0, text: offloadedImageText2(attachment, access2) };
          const target = requestImageTarget(attachment, budget);
          return { visualTokens, text: requestImageHandleText2(attachment, target, access2) };
        });
      }
    };
  }
  imageRequestTarget(provider, model, image) {
    const snapshot = this.current();
    const selected2 = this.modelOf(snapshot, provider, model);
    const profile2 = this.profileOf(snapshot, provider);
    return requestImageTarget(image, resolveImageRequestBudget(selected2, profile2));
  }
  /**
   * The snapshot for the current profiles. Resolution memoizes its result, so
   * an unchanged configuration is recognized by identity; a changed one gets a
   * brand-new collection, leaving any snapshot an operation already captured
   * untouched for as long as that operation holds it.
   */
  current() {
    const profiles = this.config.profiles();
    if (this.snapshot?.profiles === profiles) return this.snapshot;
    const models = createModels(this.config.auth);
    for (const profile2 of profiles.values()) {
      if (profile2.piProvider !== void 0) models.setProvider(profile2.piProvider);
    }
    this.snapshot = { profiles, models };
    return this.snapshot;
  }
  /** The profile for one route within one snapshot, or the not-owned failure. */
  profileOf(snapshot, provider) {
    const profile2 = snapshot.profiles.get(provider);
    if (profile2 === void 0) {
      throw new LlmError5(`pi-ai adapter does not own provider "${provider}"`, "NO_ADAPTER");
    }
    return profile2;
  }
  /** The configured descriptor for one exact route/model pair within one snapshot. */
  modelOf(snapshot, provider, model) {
    const profile2 = this.profileOf(snapshot, provider);
    const failure = profile2.modelErrors.get(model) ?? (profile2.piProvider === void 0 ? profile2.catalogError : void 0);
    if (failure !== void 0) throw new LlmError5(failure, "INVALID_CONFIG");
    const resolved = snapshot.models.getModel(provider, model);
    if (resolved === void 0) {
      throw new LlmError5(`pi-ai provider "${provider}" has no configured model "${model}"`, "UNKNOWN_MODEL");
    }
    return resolved;
  }
  providerInfo(provider) {
    return { id: provider, name: this.current().profiles.get(provider)?.displayName ?? provider };
  }
  providerRetryPolicy(provider) {
    return this.current().profiles.get(provider)?.retryPolicy;
  }
  listModels(provider) {
    return Promise.resolve().then(async () => {
      const snapshot = this.current();
      const profile2 = this.profileOf(snapshot, provider);
      try {
        await this.config.resolveApiKey(provider, profile2);
      } catch (error) {
        if (error instanceof LlmError5 && error.code === "MISSING_CREDENTIAL") return [];
        throw error;
      }
      return snapshot.models.getModels(provider).map((model) => ({
        provider,
        id: model.id,
        name: model.name,
        inputModalities: [...model.input]
      }));
    });
  }
  resolveModel(provider, model, _signal) {
    return Promise.resolve().then(() => {
      const snapshot = this.current();
      return this.modelInfo(snapshot, provider, model);
    });
  }
  modelInfo(snapshot, provider, model) {
    const profile2 = this.profileOf(snapshot, provider);
    const resolvedModel = this.modelOf(snapshot, provider, model);
    const defaultLevel = profile2.reasoning === void 0 ? impliedReasoningLevel(resolvedModel) : describableReasoningLevel(resolvedModel, profile2.reasoning);
    const configuredMaxTokens = profile2.configuredMaxTokens.get(model);
    return {
      provider,
      id: model,
      name: resolvedModel.name,
      inputModalities: [...resolvedModel.input],
      context: { contextWindow: resolvedModel.contextWindow },
      ...configuredMaxTokens === void 0 ? {} : { defaultMaxTokens: configuredMaxTokens },
      ...reasoningInfo(resolvedModel, defaultLevel),
      ...conversationUpdates(resolvedModel)
    };
  }
  prepareCall(provider, model, _signal) {
    const snapshot = this.current();
    return Promise.resolve({
      model: this.modelInfo(snapshot, provider, model),
      stream: (options) => this.streamWithSnapshot(options, snapshot)
    });
  }
  stream(options) {
    return this.streamWithSnapshot(options, this.current());
  }
  async *streamWithSnapshot(options, snapshot) {
    var _stack = [];
    try {
      if (options.stop !== void 0) {
        throw new LlmError5("llm-pi-ai does not support GenerateOptions.stop", "UNSUPPORTED_OPTION");
      }
      const profile2 = this.profileOf(snapshot, options.provider);
      const model = this.modelOf(snapshot, options.provider, options.model);
      const updates = conversationUpdates(model);
      const tools = options.tools ?? [];
      const needsPlaceholder = model.api === "anthropic-messages" && updates.toolUpdate === "in-history" && tools.every((tool) => tool.deferLoading === true) && options.messages.some((message) => message.role === "developer" && message.content.some((block) => block.type === "tool-addition" || block.type === "tool-removal"));
      const request = needsPlaceholder ? { ...options, tools: [ANTHROPIC_TOOL_UPDATE_PLACEHOLDER, ...tools] } : options;
      const reasoning = resolveReasoningLevel(
        model,
        options.reasoningEffort ?? profile2.reasoning
      );
      const apiKey = await this.config.resolveApiKey(options.provider, profile2);
      const consumer = new AbortController();
      const upstream = options.signal === void 0 ? consumer.signal : AbortSignal.any([options.signal, consumer.signal]);
      const streamIdleTimeoutMs = profile2.streamIdleTimeoutMs;
      const watchdog = __using(_stack, idleWatchdog(upstream, streamIdleTimeoutMs, "LLM_STREAM_IDLE_TIMEOUT"));
      try {
        const containsImage = options.messages.some((message) => contentHasImage2(message.content));
        if (containsImage && !model.input.includes("image")) {
          throw new LlmError5(`pi-ai model "${model.id}" does not support image input`, "UNSUPPORTED_CONTENT");
        }
        const attachments = containsImage ? this.config.resolveAttachments?.() : void 0;
        if (containsImage && attachments === void 0) {
          throw new LlmError5("pi-ai image input requires the durable attachment service", "UNSUPPORTED_CONTENT");
        }
        const onReplayDegrade = (reason) => {
          this.config.onReplayDegrade?.({ provider: options.provider, model: options.model, reason });
        };
        const prefixDigests = /* @__PURE__ */ new Map();
        const converted = attachments === void 0 ? toPiContext(request, void 0, onReplayDegrade, updates.systemPromptUpdate === "in-history", prefixDigests) : await toPiContext({ ...request, signal: watchdog.signal }, {
          attachments,
          resolveImageAccess: (ref) => this.config.resolveImageAccess?.(attachments, ref),
          maxRequestImageBytes: profile2.maxRequestImageBytes,
          maxRequestImages: profile2.maxRequestImages,
          imageOffloadCountQuantum: profile2.imageOffloadCountQuantum,
          requestImagePolicy: resolveImageRequestBudget(model, profile2)
        }, onReplayDegrade, updates.systemPromptUpdate === "in-history", prefixDigests);
        const manualThinking = model.reasoning && reasoning !== void 0 && reasoning !== "off" && model.compat?.forceAdaptiveThinking !== true;
        const { context, digest } = bindThinkingToPrefix(converted, model.api, prefixDigests, manualThinking, (count) => {
          this.config.onThinkingOmitted?.({ provider: options.provider, model: options.model, count });
        });
        let lastResponse;
        const events = snapshot.models.streamSimple(model, context, {
          ...profileOptions(profile2, reasoning, apiKey),
          onResponse: (response) => {
            lastResponse = response;
          },
          ...options.temperature === void 0 ? {} : { temperature: options.temperature },
          ...options.maxTokens === void 0 ? {} : { maxTokens: options.maxTokens },
          ...options.sessionId === void 0 ? {} : { sessionId: String(options.sessionId) },
          signal: watchdog.signal,
          headers: requestHeaders(profile2.headers, options, model.baseUrl, this.config.prepareHeaders)
        });
        const chunks = toStreamChunks(events, model.contextWindow, options.signal, model.id, digest, () => lastResponse);
        const iterator = chunks[Symbol.asyncIterator]();
        let exhausted = false;
        try {
          while (true) {
            const result = await watchdog.next(iterator);
            if (result.done) {
              exhausted = true;
              return;
            }
            yield result.value;
          }
        } finally {
          if (!exhausted) {
            consumer.abort("pi-ai stream consumer stopped");
            void iterator.return(void 0).catch(() => {
            });
          }
        }
      } catch (error) {
        if (timeoutOf(watchdog.signal, "LLM_STREAM_IDLE_TIMEOUT") !== void 0) {
          throw new LlmError5(`pi-ai stream idle timeout after ${streamIdleTimeoutMs}ms`, "TIMEOUT", { cause: error });
        }
        if (options.signal?.aborted) {
          throw new LlmError5("pi-ai request aborted by caller", "ABORTED", { cause: error });
        }
        throw error;
      } finally {
        consumer.abort("pi-ai stream consumer stopped");
      }
    } catch (_) {
      var _error = _, _hasError = true;
    } finally {
      __callDispose(_stack, _error, _hasError);
    }
  }
};

// src/config-editor-compat.ts
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Context } from "@deepseek-ai/cordis";
import { parseEntryYaml } from "@deepseek-ai/cordis-plugin-include";
import { composeEntries, loadProfileDirectory, readProfilePatches, reconcileProfilePatches } from "@deepseek-ai/dsh-app-boot";
import { withFileLock, writeFileAtomic } from "@deepseek-ai/dsh-atomic-write";
import { isMap, isSeq, parseDocument, Scalar, visit } from "yaml";
var FIBER_ACTIVE = 2;
var SLOT = "llm-pi-ai";
var BASE = "@deepseek-ai/dsh-llm-pi-ai";
var NEXT = "dsh-pi-ai-next";
var installed = /* @__PURE__ */ new WeakSet();
function isTarget(entry) {
  return entry.options.id === SLOT && entry.options.name === NEXT;
}
function selected(rows) {
  const matches = [];
  const walk = (list, nested) => {
    for (const row of list) {
      if (row.id === SLOT) matches.push({ row, nested });
      if (row.group && Array.isArray(row.config)) walk(row.config, true);
    }
  };
  walk(rows, false);
  if (matches.length !== 2 || matches.some((match) => match.nested) || matches[0].row.name !== BASE || matches[1].row.name !== NEXT || matches.some((match) => match.row.group)) {
    throw new Error("dsh-pi-ai-next configuration bridge requires exactly the built-in and replacement top-level llm-pi-ai entries");
  }
  return matches[1].row;
}
function selectedConfig(patches) {
  return structuredClone(selected(composeEntries([patches])).config ?? {});
}
function inheritedConfig(loaded) {
  const patches = loaded.patches.map((patch) => {
    if (patch.id !== SLOT || patch.insert !== void 0) return patch;
    const rest = { ...patch };
    Reflect.deleteProperty(rest, "config");
    return rest;
  });
  return selectedConfig([...loaded.layers.flatMap((layer) => layer.patches), ...patches]);
}
function assertProfileSelectors(patches) {
  for (const patch of patches) {
    if (patch.id !== SLOT || patch.insert !== void 0 || !Object.hasOwn(patch, "config")) continue;
    if (patch.name !== void 0 && patch.name !== NEXT) {
      throw new Error("llm-pi-ai profile configuration has an implementation-specific name selector; review it before saving with dsh-pi-ai-next");
    }
  }
}
function installConfigEditorBridge(editor, context) {
  if (installed.has(editor)) throw new Error("dsh-pi-ai-next configuration bridge is already installed");
  const ctx = context ?? editor.ownerContext;
  if (ctx === void 0) throw new Error("dsh-pi-ai-next configuration bridge requires a profile context");
  let disposed = false;
  const originalEdit = editor.edit;
  const originalConfiguration = editor.configuration;
  const editDescriptor = Object.getOwnPropertyDescriptor(editor, "edit");
  const configurationDescriptor = Object.getOwnPropertyDescriptor(editor, "configuration");
  if (editDescriptor?.configurable === false || configurationDescriptor?.configurable === false) {
    throw new Error("dsh-pi-ai-next cannot wrap this ConfigEditor instance safely");
  }
  const configuration = function() {
    const values = Reflect.apply(originalConfiguration, editor, []);
    if (disposed || !values.some(({ entry }) => isTarget(entry))) return values;
    const profile2 = ctx.profileContext;
    const loaded = loadProfileDirectory("dsh", profile2.dir, profile2.installAnchor);
    const inherited = inheritedConfig(loaded);
    const override = structuredClone(loaded.patches.findLast(
      (row) => row.id === SLOT && row.config !== void 0
    )?.config ?? {});
    return values.map((row) => isTarget(row.entry) ? { ...row, inherited, override } : row);
  };
  const edit = async function(entry, change) {
    if (disposed || !isTarget(entry)) return Reflect.apply(originalEdit, editor, [entry, change]);
    const run = async () => {
      const profile2 = ctx.profileContext;
      const path = editor.documentPath;
      await withFileLock(join(profile2.dir, "package.json"), async () => {
        if (!editor.entries().includes(entry) || entry.fiber === void 0) throw new Error("Configuration entry is no longer available");
        const beforePatches = readProfilePatches("dsh", profile2);
        selectedConfig(beforePatches);
        await reconcileProfilePatches(ctx[Context.root], beforePatches, "dsh");
        if (!editor.entries().includes(entry) || !isTarget(entry)) throw new Error("Configuration entry changed during reload");
        const loaded = loadProfileDirectory("dsh", profile2.dir, profile2.installAnchor);
        assertProfileSelectors(loaded.patches);
        const current = structuredClone(entry.options.config ?? {});
        const inherited = inheritedConfig(loaded);
        const next = change(current, inherited);
        const fiber = entry.fiber;
        if (fiber === void 0 || fiber.state !== FIBER_ACTIVE) throw new Error("Configuration plugin is no longer active");
        fiber.resolveConfig(next);
        let before;
        try {
          before = await readFile(path, "utf8");
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
          before = "[]\n";
        }
        const document = parseDocument(before, {
          customTags: [{ tag: "tag:yaml.org,2002:js", resolve: (value) => value }]
        });
        if (document.errors[0] !== void 0) throw document.errors[0];
        if (!isSeq(document.contents)) throw new Error("Profile patch must be a YAML sequence");
        document.contents.flow = false;
        const index = document.contents.items.findLastIndex((item, index2) => isMap(item) && document.getIn([index2, "id"]) === SLOT && !item.has("insert") && (!item.has("name") || document.getIn([index2, "name"]) === NEXT));
        if (isDeepStrictEqual(next, inherited)) {
          for (let index2 = document.contents.items.length - 1; index2 >= 0; index2--) {
            const row = document.contents.items[index2];
            if (!isMap(row) || document.getIn([index2, "id"]) !== SLOT || row.has("insert")) continue;
            row.delete("config");
            if (row.items.length === Number(row.has("id")) + Number(row.has("name"))) document.delete(index2);
          }
        } else if (index < 0) {
          document.add(document.createNode({ id: SLOT, config: next }));
        } else {
          const row = document.contents.items[index];
          if (isMap(row) && row.has("name")) {
            const configOnly = row.items.length === Number(row.has("id")) + Number(row.has("name")) + Number(row.has("config"));
            if (configOnly) {
              row.delete("name");
              document.setIn([index, "config"], document.createNode(next));
            } else {
              row.delete("config");
              document.add(document.createNode({ id: SLOT, config: next }));
            }
          } else document.setIn([index, "config"], document.createNode(next));
        }
        visit(document, { Map(_key, node) {
          if (node.items.length !== 1 || typeof node.get("__jsExpr") !== "string") return;
          const expression = new Scalar(node.get("__jsExpr"));
          expression.tag = "tag:yaml.org,2002:js";
          return expression;
        } });
        const latest = loadProfileDirectory("dsh", profile2.dir, profile2.installAnchor);
        const patches = readProfilePatches("dsh", profile2, {
          ...latest,
          // 0.3.0 removed `entryListSchema`; `parseEntryYaml` is its public replacement and
          // also reports positions, so a malformed write still fails before touching disk.
          patches: parseEntryYaml(String(document))
        });
        if (!isDeepStrictEqual(selectedConfig(patches), next)) {
          throw new Error(`Configuration for "${SLOT}" is overridden by a home patch or command-line overlay`);
        }
        await writeFileAtomic(path, String(document), { mode: 384 });
        try {
          await reconcileProfilePatches(ctx[Context.root], patches, "dsh", [SLOT]);
        } catch (error) {
          await writeFileAtomic(path, before, { mode: 384 });
          await reconcileProfilePatches(ctx[Context.root], beforePatches, "dsh");
          throw error;
        }
      });
    };
    const hmr = ctx.get("hmr");
    await (hmr === void 0 ? run() : hmr.runExclusive(run));
  };
  const restore = (name2, descriptor) => {
    if (descriptor === void 0) Reflect.deleteProperty(editor, name2);
    else Object.defineProperty(editor, name2, descriptor);
  };
  Object.defineProperty(editor, "edit", { value: edit, configurable: true, writable: true });
  try {
    Object.defineProperty(editor, "configuration", { value: configuration, configurable: true, writable: true });
  } catch (error) {
    restore("edit", editDescriptor);
    throw error;
  }
  installed.add(editor);
  return () => {
    if (disposed) return;
    disposed = true;
    if (Object.getOwnPropertyDescriptor(editor, "edit")?.value === edit) restore("edit", editDescriptor);
    if (Object.getOwnPropertyDescriptor(editor, "configuration")?.value === configuration) restore("configuration", configurationDescriptor);
    installed.delete(editor);
  };
}
function installConfigEditorCompat(ctx) {
  ctx.effect(() => installConfigEditorBridge(ctx.configEditor, ctx));
}

// src/auth.ts
import { homedir } from "node:os";
import { access } from "node:fs/promises";
import { resolve as resolvePath } from "node:path";
import {
  credentialKey,
  credentialKeyId,
  credentialKeyScope,
  credentialRef as credentialRef2,
  isCredentialKeySegment,
  isCredentialRefName
} from "@deepseek-ai/dsh-credentials";
import { launchEnvironmentOf } from "@deepseek-ai/dsh-launch-environment";
import { LlmError as LlmError6 } from "@deepseek-ai/dsh-llm";
var RECORD_SCOPE = "llm-pi-ai";
function recordKeyFor(providerId) {
  return credentialKey(RECORD_SCOPE, providerId);
}
function jsonImage(value) {
  if (Array.isArray(value)) return value.map((entry) => entry === void 0 ? null : jsonImage(entry));
  if (typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype) {
    const image = {};
    for (const [key, member] of Object.entries(value)) {
      if (member !== void 0) image[key] = jsonImage(member);
    }
    return image;
  }
  return value;
}
function toPiCredential(record) {
  if (record === void 0) return void 0;
  if (record.kind === "api-key") {
    return {
      type: "api_key",
      ...record.key === void 0 ? {} : { key: record.key },
      ...record.env === void 0 ? {} : { env: { ...record.env } }
    };
  }
  return record.payload;
}
function toRecord(credential) {
  if (credential.type === "api_key") {
    return {
      kind: "api-key",
      ...credential.key === void 0 ? {} : { key: credential.key },
      ...credential.env === void 0 ? {} : { env: { ...credential.env } }
    };
  }
  return { kind: "grant", payload: jsonImage(credential) };
}
function writableStore(ctx) {
  const credentials = ctx.get("credentials");
  if (credentials === void 0) {
    throw new LlmError6(
      "llm-pi-ai: this composition mounts no credentials service, so there is nowhere to store the credential a sign-in produces; mount one (dsh-credentials-local) to sign in",
      "NO_CREDENTIAL_STORE"
    );
  }
  return credentials;
}
function credentialStoreFrom(ctx) {
  return {
    async read(providerId) {
      const credentials = ctx.get("credentials");
      if (credentials === void 0) return void 0;
      if (!isCredentialKeySegment(providerId)) return void 0;
      return toPiCredential(await credentials.readRecord(recordKeyFor(providerId)));
    },
    async list() {
      const stored = await ctx.get("credentials")?.listRecords() ?? [];
      const mine = [];
      for (const entry of stored) {
        if (credentialKeyScope(entry.key) !== RECORD_SCOPE) continue;
        mine.push({
          providerId: credentialKeyId(entry.key),
          type: entry.kind === "api-key" ? "api_key" : "oauth"
        });
      }
      return mine;
    },
    async modify(providerId, mutate) {
      if (!isCredentialKeySegment(providerId)) {
        throw new LlmError6(
          `llm-pi-ai: provider id "${providerId}" cannot address a stored credential record (a record id is a lowercase hyphenated identifier); authenticate this route through apiKeyEnv instead of a stored credential`,
          "UNSTORABLE_PROVIDER_ID"
        );
      }
      const stored = await writableStore(ctx).modifyRecord(recordKeyFor(providerId), async (current) => {
        const next = await mutate(toPiCredential(current));
        return next === void 0 ? void 0 : toRecord(next);
      });
      return toPiCredential(stored);
    },
    // `async` so a missing service reaches the caller as a rejection: pi-ai's
    // store contract is promise-returning, and a synchronous throw would
    // escape the `ModelsError` wrapper every other storage failure gets.
    async delete(providerId) {
      if (!isCredentialKeySegment(providerId)) return;
      await writableStore(ctx).deleteRecord(recordKeyFor(providerId));
    }
  };
}
function authContextFrom(ctx) {
  return {
    async env(name2) {
      if (isCredentialRefName(name2)) {
        const credentials = ctx.get("credentials");
        const hit = await credentials?.resolve(credentialRef2(name2));
        if (hit !== void 0) return hit.value;
      }
      return launchEnvironmentOf(ctx).get(name2)?.value;
    },
    async fileExists(path) {
      const expanded = path.startsWith("~/") || path === "~" ? resolvePath(homedir(), path.slice(1).replace(/^\//, "")) : path;
      try {
        await access(expanded);
        return true;
      } catch {
        return false;
      }
    }
  };
}

// src/discovery.ts
import { normalizeApiKey } from "@deepseek-ai/dsh-credentials";
import { INVALID_CREDENTIAL_CODE, LlmError as LlmError7 } from "@deepseek-ai/dsh-llm";
import { attributionHeaders as attributionHeaders2 } from "@deepseek-ai/dsh-llm";
var LISTABLE_PROTOCOLS = /* @__PURE__ */ new Set([
  "anthropic-messages",
  "google-generative-ai",
  "openai-completions",
  "openai-responses"
]);
var ANTHROPIC_VERSION = "2023-06-01";
var ANTHROPIC_MODEL_LIMIT = 1e3;
var GEMINI_MODEL_LIMIT = 1e3;
var MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
function capacity(...candidates) {
  for (const candidate of candidates) {
    if (typeof candidate === "number" && Number.isInteger(candidate) && candidate > 0) return candidate;
  }
  return void 0;
}
function label(...candidates) {
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.length > 0) return candidate;
  }
  return void 0;
}
function listingUrl(baseURL, api) {
  const base = baseURL.replace(/\/+$/, "");
  if (api === "google-generative-ai") return `${base}/models?pageSize=${String(GEMINI_MODEL_LIMIT)}`;
  if (api !== "anthropic-messages") return `${base}/models`;
  const root = base.endsWith("/v1") ? base.slice(0, -3) : base;
  return `${root}/v1/models?limit=${String(ANTHROPIC_MODEL_LIMIT)}`;
}
async function readBounded(response, url) {
  const oversized = () => new LlmError7(`${url} answered with more than ${MAX_RESPONSE_BYTES} bytes`, "DISCOVERY_FAILED");
  const declared = Number(response.headers.get("content-length") ?? Number.NaN);
  if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) {
    await response.body?.cancel();
    throw oversized();
  }
  if (response.body === null) return "";
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (; ; ) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) throw oversized();
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {
    });
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(body);
}
function readListing(body) {
  const listing = body;
  const data = listing?.data;
  let listed;
  if (Array.isArray(data)) {
    const rows = data;
    listed = rows.map((raw) => ({ raw }));
  } else {
    const models2 = listing?.models;
    if (models2 === null || typeof models2 !== "object" || Array.isArray(models2)) {
      throw new LlmError7(
        `the endpoint's model listing has neither a "data" array nor a "models" object; enter this provider's models by hand`,
        "DISCOVERY_FAILED"
      );
    }
    listed = Object.entries(models2).filter(([, raw]) => raw !== null && typeof raw === "object" && !Array.isArray(raw)).map(([key, raw]) => ({ key, raw }));
  }
  const models = [];
  for (const { key, raw } of listed) {
    const entry = raw;
    const id = label(key, entry?.id);
    if (id === void 0) continue;
    const name2 = label(entry?.name, entry?.display_name, entry?.displayName) ?? id;
    const contextWindow = capacity(
      entry?.contextWindow,
      entry?.context_window,
      entry?.context_length,
      entry?.max_input_tokens,
      entry?.limit?.context
    );
    const maxTokens = capacity(
      entry?.maxOutputTokens,
      entry?.max_output_tokens,
      entry?.maxTokens,
      entry?.max_tokens,
      entry?.limit?.output,
      entry?.top_provider?.max_completion_tokens
    );
    models.push({
      id,
      name: name2,
      ...contextWindow === void 0 ? {} : { contextWindow },
      ...maxTokens === void 0 ? {} : { maxTokens }
    });
  }
  return models;
}
function readGeminiListing(body) {
  const listed = body?.models;
  if (!Array.isArray(listed)) {
    throw new LlmError7(
      `the endpoint's model listing has no "models" array; enter this provider's models by hand`,
      "DISCOVERY_FAILED"
    );
  }
  const models = [];
  for (const raw of listed) {
    const entry = raw;
    const methods = entry?.supportedGenerationMethods;
    if (Array.isArray(methods) && !methods.includes("generateContent")) continue;
    const id = label(entry?.name)?.replace(/^models\//, "");
    if (id === void 0 || id.length === 0) continue;
    const contextWindow = capacity(entry?.inputTokenLimit);
    const maxTokens = capacity(entry?.outputTokenLimit);
    models.push({
      id,
      name: label(entry?.displayName) ?? id,
      ...contextWindow === void 0 ? {} : { contextWindow },
      ...maxTokens === void 0 ? {} : { maxTokens }
    });
  }
  return models;
}
function usableProbeKey(raw) {
  const checked = normalizeApiKey(raw);
  if (checked.ok) return checked.value;
  throw new LlmError7(
    checked.reason === "empty" ? "this provider's API key is blank; enter it on the Models page, or clear it to probe unauthenticated" : "this provider's API key contains characters no HTTP header can carry; paste the raw key only",
    INVALID_CREDENTIAL_CODE
  );
}
async function discoverModels(request, storedProfile) {
  if (request.provider !== void 0) {
    const installed2 = catalogModels(request.provider);
    if (installed2.size > 0) {
      return [...installed2.values()].map((model) => ({
        id: model.id,
        name: model.name,
        contextWindow: model.contextWindow,
        maxTokens: model.maxTokens,
        inputModalities: [...model.input]
      }));
    }
  }
  if (request.baseURL === void 0 || request.baseURL.length === 0) {
    throw new LlmError7(
      `pi-ai ships no catalog for provider "${request.provider ?? ""}", so its models can only come from its endpoint; set a baseURL, or enter this provider's models by hand`,
      "DISCOVERY_FAILED"
    );
  }
  const api = request.api ?? "openai-completions";
  if (!LISTABLE_PROTOCOLS.has(api)) {
    throw new LlmError7(
      `pi-ai protocol "${api}" has no model listing this build can read; enter this provider's models by hand`,
      "DISCOVERY_UNSUPPORTED"
    );
  }
  const url = listingUrl(request.baseURL, api);
  const stored = storedProfile?.();
  const supplied = request.apiKey ?? await stored?.resolveApiKey();
  const apiKey = supplied === void 0 ? void 0 : usableProbeKey(supplied);
  let response;
  try {
    const headers = new Headers(stored?.headers === void 0 ? void 0 : Object.entries(stored.headers));
    headers.set("accept", "application/json");
    if (api === "anthropic-messages") {
      headers.set("anthropic-version", ANTHROPIC_VERSION);
      if (apiKey !== void 0) headers.set("x-api-key", apiKey);
    } else if (api === "google-generative-ai") {
      if (apiKey !== void 0) headers.set("x-goog-api-key", apiKey);
    } else if (apiKey !== void 0) {
      headers.set("authorization", `Bearer ${apiKey}`);
    }
    for (const [name2, value] of Object.entries(attributionHeaders2())) headers.set(name2, value);
    response = await fetch(url, {
      method: "GET",
      headers,
      ...request.signal === void 0 ? {} : { signal: request.signal }
    });
  } catch (error) {
    if (request.signal?.aborted) {
      throw new LlmError7("model discovery aborted by caller", "ABORTED", { cause: error });
    }
    throw new LlmError7(`could not reach ${url}`, "DISCOVERY_FAILED", { cause: error });
  }
  if (!response.ok) {
    throw new LlmError7(
      `${url} answered ${response.status}${response.status === 401 || response.status === 403 ? "; check the API key" : ""}`,
      "DISCOVERY_FAILED"
    );
  }
  let text;
  try {
    text = await readBounded(response, url);
  } catch (error) {
    if (request.signal?.aborted) {
      throw new LlmError7("model discovery aborted by caller", "ABORTED", { cause: error });
    }
    throw error;
  }
  let body;
  try {
    body = JSON.parse(text);
  } catch (error) {
    throw new LlmError7(`${url} did not answer with JSON`, "DISCOVERY_FAILED", { cause: error });
  }
  return api === "google-generative-ai" ? readGeminiListing(body) : readListing(body);
}

// src/login.ts
import { isCredentialKeySegment as isCredentialKeySegment2 } from "@deepseek-ai/dsh-credentials";
var UNSERVED_OAUTH = /* @__PURE__ */ new Set(["openai"]);
function loginMethods(provider) {
  const methods = [];
  const oauth = provider === void 0 || UNSERVED_OAUTH.has(provider.id) ? void 0 : provider.auth.oauth;
  if (oauth !== void 0) methods.push({ id: "oauth", label: oauth.loginLabel ?? oauth.name });
  const apiKey = provider?.auth.apiKey;
  if (apiKey?.login !== void 0) methods.push({ id: "api-key", label: apiKey.name });
  return methods;
}
function relay(event, session) {
  switch (event.type) {
    case "info": {
      const link = event.links?.[0];
      session.notify({ message: event.message, ...link === void 0 ? {} : { url: link.url } });
      return;
    }
    case "auth_url":
      session.notify({
        message: event.instructions ?? "Open this page to continue signing in.",
        url: event.url
      });
      return;
    case "device_code":
      session.notify({
        message: "Enter this code on the verification page to finish signing in.",
        url: event.verificationUri,
        code: event.userCode
      });
      return;
    case "progress":
      session.notify({ message: event.message });
      return;
    default:
      session.notify({ message: "Signing in\u2026" });
  }
}
function restate(prompt) {
  const signal = prompt.signal === void 0 ? {} : { signal: prompt.signal };
  switch (prompt.type) {
    case "select":
      return { ...signal, kind: "select", message: prompt.message, options: prompt.options };
    case "secret":
      return {
        ...signal,
        kind: "secret",
        message: prompt.message,
        ...prompt.placeholder === void 0 ? {} : { placeholder: prompt.placeholder }
      };
    default:
      return {
        ...signal,
        kind: "text",
        message: prompt.message,
        ...prompt.placeholder === void 0 ? {} : { placeholder: prompt.placeholder }
      };
  }
}
function registerPiAiFlows(ctx, auth) {
  for (const providerId of catalogProviderIds()) {
    const provider = catalogProvider(providerId);
    const [first, ...rest] = loginMethods(provider);
    if (provider === void 0 || first === void 0) continue;
    if (!isCredentialKeySegment2(providerId)) {
      ctx.logger.warn(
        'llm-pi-ai: catalog provider "%s" cannot address a credential record; its sign-in is not offered',
        providerId
      );
      continue;
    }
    ctx.authorization.registerFlow({
      key: recordKeyFor(providerId),
      label: provider.name,
      methods: [first, ...rest],
      async run(session) {
        const models = createModels(auth);
        models.setProvider(provider);
        const type = session.method === "oauth" ? "oauth" : "api_key";
        await models.login(providerId, type, {
          signal: session.signal,
          notify: (event) => {
            relay(event, session);
          },
          prompt: (prompt) => session.prompt(restate(prompt))
        });
      }
    });
  }
}

// src/provider-data.generated.ts
var PROVIDER_DATA = {
  "amazon-bedrock": { env: ["AWS_BEARER_TOKEN_BEDROCK", "AWS_PROFILE", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_CONTAINER_CREDENTIALS_RELATIVE_URI", "AWS_CONTAINER_CREDENTIALS_FULL_URI", "AWS_WEB_IDENTITY_TOKEN_FILE"], baseURLEnv: ["AWS_REGION", "AWS_DEFAULT_REGION"] },
  "ant-ling": { env: ["ANT_LING_API_KEY"], defaultBaseURL: "https://api.ant-ling.com/v1" },
  "anthropic": { env: ["ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_FEDERATION_RULE_ID", "ANTHROPIC_ORGANIZATION_ID", "ANTHROPIC_IDENTITY_TOKEN_FILE", "ANTHROPIC_SERVICE_ACCOUNT_ID", "ANTHROPIC_WORKSPACE_ID"], defaultBaseURL: "https://api.anthropic.com" },
  "azure": { env: ["AZURE_OPENAI_API_KEY"], baseURLEnv: ["AZURE_OPENAI_BASE_URL", "AZURE_OPENAI_RESOURCE_NAME"] },
  "baseten": { env: ["BASETEN_API_KEY"], defaultBaseURL: "https://inference.baseten.co/v1" },
  "cerebras": { env: ["CEREBRAS_API_KEY"], defaultBaseURL: "https://api.cerebras.ai/v1" },
  "cloudflare-ai-gateway": { env: ["CLOUDFLARE_API_KEY", "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_GATEWAY_ID"], baseURLEnv: ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_GATEWAY_ID"] },
  "cloudflare-workers-ai": { env: ["CLOUDFLARE_API_KEY", "CLOUDFLARE_ACCOUNT_ID"], baseURLEnv: ["CLOUDFLARE_ACCOUNT_ID"] },
  "deepseek": { env: ["DEEPSEEK_API_KEY"], defaultBaseURL: "https://api.deepseek.com" },
  "fireworks": { env: ["FIREWORKS_API_KEY"], defaultBaseURL: "https://api.fireworks.ai/inference" },
  "github-copilot": { env: ["COPILOT_GITHUB_TOKEN"], defaultBaseURL: "https://api.individual.githubcopilot.com" },
  "google": { env: ["GEMINI_API_KEY"], defaultBaseURL: "https://generativelanguage.googleapis.com/v1beta" },
  "google-vertex": { env: ["GOOGLE_CLOUD_API_KEY", "GOOGLE_APPLICATION_CREDENTIALS", "GOOGLE_CLOUD_PROJECT", "GCLOUD_PROJECT", "GOOGLE_CLOUD_LOCATION"], baseURLEnv: ["GOOGLE_CLOUD_PROJECT", "GCLOUD_PROJECT", "GOOGLE_CLOUD_LOCATION"] },
  "groq": { env: ["GROQ_API_KEY"], defaultBaseURL: "https://api.groq.com/openai/v1" },
  "huggingface": { env: ["HF_TOKEN"], defaultBaseURL: "https://router.huggingface.co/v1" },
  "kimi-coding": { env: ["KIMI_API_KEY"], defaultBaseURL: "https://api.kimi.com/coding/v1" },
  "meta": { env: ["META_API_KEY"], defaultBaseURL: "https://api.meta.ai/v1" },
  "minimax": { env: ["MINIMAX_API_KEY"], defaultBaseURL: "https://api.minimax.io/anthropic" },
  "minimax-cn": { env: ["MINIMAX_CN_API_KEY"], defaultBaseURL: "https://api.minimaxi.com/anthropic" },
  "mistral": { env: ["MISTRAL_API_KEY"], defaultBaseURL: "https://api.mistral.ai" },
  "moonshotai": { env: ["MOONSHOT_API_KEY"], defaultBaseURL: "https://api.moonshot.ai/v1" },
  "moonshotai-cn": { env: ["MOONSHOT_API_KEY"], defaultBaseURL: "https://api.moonshot.cn/v1" },
  "nvidia": { env: ["NVIDIA_API_KEY"], defaultBaseURL: "https://integrate.api.nvidia.com/v1" },
  "openai": { env: ["OPENAI_API_KEY"], defaultBaseURL: "https://api.openai.com/v1" },
  "openai-codex": { env: [], defaultBaseURL: "https://chatgpt.com/backend-api" },
  "opencode": { env: ["OPENCODE_API_KEY"] },
  "opencode-go": { env: ["OPENCODE_API_KEY"] },
  "openrouter": { env: ["OPENROUTER_API_KEY"], defaultBaseURL: "https://openrouter.ai/api/v1" },
  "qwen-token-plan": { env: ["QWEN_TOKEN_PLAN_TEAM_API_KEY", "QWEN_TOKEN_PLAN_API_KEY"], defaultBaseURL: "https://token-plan.maas.qwencloudapi.com/compatible-mode/v1" },
  "qwen-token-plan-cn": { env: ["QWEN_TOKEN_PLAN_TEAM_CN_API_KEY", "QWEN_TOKEN_PLAN_CN_API_KEY"], defaultBaseURL: "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1" },
  "qwen-token-plan-individual": { env: ["QWEN_TOKEN_PLAN_INDIVIDUAL_API_KEY", "QWEN_TOKEN_PLAN_API_KEY"], defaultBaseURL: "https://token-plan.maas.qwencloudapi.com/compatible-mode/v1" },
  "qwen-token-plan-individual-cn": { env: ["QWEN_TOKEN_PLAN_INDIVIDUAL_CN_API_KEY", "QWEN_TOKEN_PLAN_CN_API_KEY"], defaultBaseURL: "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1" },
  "radius": { env: ["RADIUS_API_KEY"], defaultBaseURL: "https://radius.pi.dev/v1" },
  "together": { env: ["TOGETHER_API_KEY"], defaultBaseURL: "https://api.together.ai/v1" },
  "typesafe": { env: ["TYPESAFE_API_KEY"] },
  "vercel-ai-gateway": { env: ["AI_GATEWAY_API_KEY"], defaultBaseURL: "https://ai-gateway.vercel.sh" },
  "xai": { env: ["XAI_API_KEY"], defaultBaseURL: "https://api.x.ai/v1" },
  "xiaomi": { env: ["XIAOMI_API_KEY"], defaultBaseURL: "https://api.xiaomimimo.com/v1" },
  "xiaomi-token-plan-ams": { env: ["XIAOMI_TOKEN_PLAN_AMS_API_KEY"], defaultBaseURL: "https://token-plan-ams.xiaomimimo.com/v1" },
  "xiaomi-token-plan-cn": { env: ["XIAOMI_TOKEN_PLAN_CN_API_KEY"], defaultBaseURL: "https://token-plan-cn.xiaomimimo.com/v1" },
  "xiaomi-token-plan-sgp": { env: ["XIAOMI_TOKEN_PLAN_SGP_API_KEY"], defaultBaseURL: "https://token-plan-sgp.xiaomimimo.com/v1" },
  "zai": { env: ["ZAI_API_KEY"], defaultBaseURL: "https://api.z.ai/api/coding/paas/v4" },
  "zai-coding-cn": { env: ["ZAI_CODING_CN_API_KEY"], defaultBaseURL: "https://open.bigmodel.cn/api/coding/paas/v4" },
  "google-ai-ultra": { env: [], defaultBaseURL: "https://generativelanguage.googleapis.com/v1beta" }
};

// src/provider-data.ts
function providerDefaultsOf(provider) {
  const data = PROVIDER_DATA[provider.id];
  if (data === void 0) return provider.baseUrl && !provider.baseUrl.includes("{") ? { defaultBaseURL: provider.baseUrl } : {};
  const { env, ...endpoint } = data;
  return { ...endpoint, nativeAuth: { env, oauth: provider.auth.oauth !== void 0 } };
}

// src/registry.ts
import { Service } from "@deepseek-ai/cordis";
function position(caller) {
  const path = [];
  for (let entry = caller.fiber.entry; entry !== void 0; entry = entry.parent.ctx.fiber.entry) {
    const { id } = entry.options;
    path.unshift(entry.parent.data.findIndex((options) => options.id === id));
  }
  return path;
}
function comparePositions(left, right) {
  for (let index = 0; index < left.length && index < right.length; index++) {
    if (left[index] !== right[index]) return left[index] - right[index];
  }
  return left.length - right.length;
}
function sameRoutes(left, right) {
  const others = [...right];
  return left.size === right.size && [...left].every(([provider, route], index) => others[index]?.[0] === provider && others[index][1] === route);
}
function routesInEffect(own, rows) {
  const profiles = /* @__PURE__ */ new Map();
  const ids = /* @__PURE__ */ new Map();
  const lay = (provider, profile2, row) => {
    profiles.set(provider, profile2);
    if (row === void 0) ids.delete(provider);
    else ids.set(provider, row);
  };
  for (const [provider, route] of rows.before) lay(provider, route.profile, route.row);
  for (const [provider, profile2] of own) lay(provider, profile2, void 0);
  for (const [provider, route] of rows.after) lay(provider, route.profile, route.row);
  return { profiles, rows: ids };
}
function resolve(provider, profile2) {
  return resolveProfiles({ [provider]: structuredClone(profile2) }, "deferred").get(provider);
}
var PiAiProviderRegistry = class extends Service {
  /**
   * @param owner - the adapter plugin's context, which owns the service.
   * @param publish - applies the routes of the rows in effect to the adapter's routes and directory; called
   * only when they changed. A throw rejects the change that produced them and must leave the previously
   * published routes applied.
   */
  constructor(owner, publish) {
    super(owner, "piAiProviders");
    this.owner = owner;
    this.publish = publish;
    owner.on("app-boot/config-reload", () => {
      try {
        this.commit();
      } catch (error) {
        owner.logger.error("llm-pi-ai: the provider rows in effect after a configuration reload could not be applied");
        owner.logger.error(error);
      }
    });
  }
  registrations = /* @__PURE__ */ new Set();
  sequence = 0;
  published = { before: /* @__PURE__ */ new Map(), after: /* @__PURE__ */ new Map() };
  register(provider, profile2) {
    const caller = this.ctx;
    const row = caller.fiber.entry?.options.id;
    const routeOf = (next) => ({ profile: resolve(provider, next), ...row === void 0 ? {} : { row } });
    let registration;
    const dispose = caller.effect(function* () {
      const added = { provider, route: routeOf(profile2), caller, sequence: this.sequence++ };
      this.registrations.add(added);
      try {
        this.commit();
      } catch (error) {
        this.registrations.delete(added);
        throw error;
      }
      registration = added;
      yield () => {
        registration = void 0;
        this.registrations.delete(added);
        if (this.owner.fiber.state === 2) this.commit();
      };
    }.bind(this), "piAiProviders.register()");
    const handle = (() => void dispose());
    handle.replace = (next) => {
      if (registration === void 0) throw new Error("llm-pi-ai: a withdrawn provider registration cannot replace its profile");
      const current = registration;
      const previous = current.route;
      current.route = routeOf(next);
      try {
        this.commit();
      } catch (error) {
        current.route = previous;
        throw error;
      }
    };
    return handle;
  }
  /**
   * Publish the routes of the rows in effect when a change to the registrations, or to the places of their rows,
   * changed them; the caller undoes a registration change whose publication throws.
   */
  commit() {
    const owner = position(this.owner);
    const ordered = [...this.registrations].map((registration) => ({ registration, position: position(registration.caller) })).sort((left, right) => comparePositions(left.position, right.position) || left.registration.sequence - right.registration.sequence);
    const before = /* @__PURE__ */ new Map();
    const after = /* @__PURE__ */ new Map();
    for (const { registration, position: place } of ordered) {
      const side = comparePositions(place, owner) < 0 ? before : after;
      side.delete(registration.provider);
      side.set(registration.provider, registration.route);
    }
    if (sameRoutes(before, this.published.before) && sameRoutes(after, this.published.after)) return;
    const previous = this.published;
    this.published = { before, after };
    try {
      this.publish(this.published);
    } catch (error) {
      this.published = previous;
      throw error;
    }
  }
};

// src/update-tool.ts
import { defineTool } from "@deepseek-ai/dsh-tools";

// src/update-check.ts
var RELEASE_REPOSITORY = "lengyuqu/dsh-pi-ai-next";
var LATEST_RELEASE_URL = `https://api.github.com/repos/${RELEASE_REPOSITORY}/releases/latest`;
var MAX_RESPONSE_BYTES2 = 256 * 1024;
var REQUEST_TIMEOUT_MS = 1e4;
function parseReleaseVersion(value) {
  if (typeof value !== "string") return void 0;
  const match = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(value);
  if (match === null) return void 0;
  return {
    core: [BigInt(match[1]), BigInt(match[2]), BigInt(match[3])],
    prerelease: match[4] === void 0 ? [] : match[4].split(".")
  };
}
function compareVersions(left, right) {
  for (let index = 0; index < 3; index++) {
    const difference = left.core[index] - right.core[index];
    if (difference !== 0n) return difference > 0n ? 1 : -1;
  }
  if (left.prerelease.length === 0 && right.prerelease.length === 0) return 0;
  if (left.prerelease.length === 0) return 1;
  if (right.prerelease.length === 0) return -1;
  const shared = Math.min(left.prerelease.length, right.prerelease.length);
  for (let index = 0; index < shared; index++) {
    const a = left.prerelease[index];
    const b = right.prerelease[index];
    if (a === b) continue;
    const aNumeric = /^\d+$/.test(a);
    const bNumeric = /^\d+$/.test(b);
    if (aNumeric && bNumeric) return BigInt(a) > BigInt(b) ? 1 : -1;
    if (aNumeric) return -1;
    if (bNumeric) return 1;
    return a > b ? 1 : -1;
  }
  if (left.prerelease.length === right.prerelease.length) return 0;
  return left.prerelease.length > right.prerelease.length ? 1 : -1;
}
async function fetchLatestRelease(fetchImpl = fetch) {
  const response = await fetchImpl(LATEST_RELEASE_URL, {
    redirect: "error",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: {
      accept: "application/vnd.github+json",
      "user-agent": `dsh-pi-ai-next-update-check`
    }
  });
  if (response.status === 404) {
    await response.body?.cancel();
    return void 0;
  }
  if (!response.ok || response.body === null) {
    await response.body?.cancel();
    throw new Error(`release lookup failed: HTTP ${response.status}`);
  }
  const text = await readBounded2(response);
  const body = JSON.parse(text);
  if (typeof body !== "object" || body === null) throw new Error("release lookup returned no release object");
  const tag = body.tag_name;
  const url = body.html_url;
  if (typeof tag !== "string" || typeof url !== "string") throw new Error("release lookup returned an unusable release");
  const parsed = parseReleaseVersion(tag);
  if (parsed === void 0) throw new Error(`release tag "${tag}" is not a version`);
  const publishedAt = body.published_at;
  return {
    version: tag.replace(/^v/, ""),
    url,
    ...typeof publishedAt === "string" ? { publishedAt } : {}
  };
}
async function readBounded2(response) {
  const declared = response.headers.get("content-length");
  if (declared !== null && Number(declared) > MAX_RESPONSE_BYTES2) {
    await response.body?.cancel();
    throw new Error("release lookup returned an oversized body");
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.byteLength;
    if (length > MAX_RESPONSE_BYTES2) throw new Error("release lookup returned an oversized body");
    chunks.push(chunk);
  }
  const joined = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8").decode(joined);
}
async function checkForUpdate(current, fetchImpl = fetch) {
  let release;
  try {
    release = await fetchLatestRelease(fetchImpl);
  } catch (error) {
    return { current, updateAvailable: false, error: error instanceof Error ? error.message : String(error) };
  }
  if (release === void 0) return { current, updateAvailable: false };
  const currentVersion = parseReleaseVersion(current);
  const latestVersion = parseReleaseVersion(release.version);
  if (currentVersion === void 0 || latestVersion === void 0) {
    return { current, latest: release.version, updateAvailable: false, releaseUrl: release.url };
  }
  return {
    current,
    latest: release.version,
    updateAvailable: compareVersions(latestVersion, currentVersion) > 0,
    releaseUrl: release.url
  };
}

// src/update-tool.ts
var TOOLS_SERVICE = "tools";
var BUNDLE_VERSION = "0.5.0";
var UPDATE_TOOL_NAME = "pi_ai_next_update_check";
function formatUpdateReport(result) {
  if (result.error !== void 0) {
    return `Could not check for updates: ${result.error}. The installed bundle is ${result.current}; compare it with https://github.com/${RELEASE_REPOSITORY}/releases manually.`;
  }
  if (result.latest === void 0) {
    return `No release is published for ${RELEASE_REPOSITORY} yet. The installed bundle is ${result.current}.`;
  }
  if (!result.updateAvailable) {
    return `The installed bundle ${result.current} is the newest release (${result.latest}).`;
  }
  return `Update available: ${result.current} -> ${result.latest}. Release notes: ${result.releaseUrl ?? `https://github.com/${RELEASE_REPOSITORY}/releases`}. Upgrading installs a new bundle and needs a DSH restart; use the Open Plugin Market or reinstall from that release's pinned commit.`;
}
function registerUpdateTool(ctx, currentVersion) {
  ctx.inject([TOOLS_SERVICE], (scope) => {
    scope.effect(() => scope.tools.register(defineTool({
      name: UPDATE_TOOL_NAME,
      description: `Check whether a newer release of the dsh-pi-ai-next bundle is published, and report how to upgrade. Read-only: it never downloads or installs anything. Use it when the user asks about updates, or when a model or provider feature seems to be missing because the bundle is behind.`,
      parameters: {},
      output: {
        schema: {
          type: "object",
          additionalProperties: false,
          properties: {
            current: { type: "string", required: true, description: "Version this bundle runs." },
            latest: { type: "string", description: "Newest published version, when the lookup succeeded." },
            updateAvailable: { type: "boolean", required: true, description: "Whether a newer release exists." },
            releaseUrl: { type: "string", description: "Release page of the newer version." },
            error: { type: "string", description: "Why no version could be reported." },
            report: { type: "string", required: true, description: "The result as one sentence for the user." }
          }
        },
        render: (_args, value) => [{ type: "text", text: value.report }]
      },
      async execute() {
        const result = await checkForUpdate(currentVersion);
        return { ...result, report: formatUpdateReport(result) };
      }
    })), "dsh-pi-ai-next: update check tool");
  });
}

// src/index.ts
var name = "llm-pi-ai";
var inject = ["llm"];
var NS = "llm-pi-ai";
function registrationFacts(profiles) {
  return [...profiles.entries()].map(([provider, profile2]) => ({
    provider,
    displayName: profile2.displayName,
    retryPolicy: profile2.retryPolicy
  })).sort((left, right) => left.provider.localeCompare(right.provider));
}
function directoryEntries(profiles, rows, settingsNs) {
  const entries = /* @__PURE__ */ new Map();
  const declare = (provider, displayName, error) => {
    const installed2 = catalogProvider(provider);
    const row = rows.get(provider);
    entries.set(provider, {
      provider,
      displayName,
      ...row === void 0 ? { settingsNs, settingsPath: ["providers", provider] } : { settingsNs: row, settingsPath: [] },
      // Membership of the installed catalog, not of the settings document:
      // narrowing a shipped provider's models stores a profile too, and that
      // route is still one pi-ai knows.
      declared: installed2 === void 0,
      ...installed2 === void 0 ? {} : providerDefaultsOf(installed2),
      ...error === void 0 ? {} : { error }
    });
  };
  for (const provider of catalogProviderIds()) declare(provider, provider);
  for (const [provider, profile2] of profiles) declare(provider, profile2.displayName, profile2.catalogError);
  return [...entries.values()];
}
function apply(ctx, config) {
  ctx.inject(["configEditor"], (child) => {
    installConfigEditorCompat(child);
  });
  ctx.inject(["settings"], (child) => {
    child.effect(() => child.settings.configure({ auto: false }, ctx.fiber));
  });
  const settingsNs = ctx.fiber.entry?.options.id ?? NS;
  let lastRaw;
  let memoized;
  const own = () => {
    const raw = config.providers.get();
    if (raw === lastRaw && memoized !== void 0) return memoized;
    const next = resolveProfiles(structuredClone(raw), "deferred");
    lastRaw = raw;
    memoized = next;
    return next;
  };
  own();
  let rows = { before: /* @__PURE__ */ new Map(), after: /* @__PURE__ */ new Map() };
  let laid;
  const routes = () => {
    const dict = own();
    if (laid?.own !== dict || laid.rows !== rows) laid = { own: dict, rows, routes: routesInEffect(dict, rows) };
    return laid.routes;
  };
  const profiles = () => routes().profiles;
  ctx.on("internal/config", (fiber, next) => {
    const raw = next();
    if (fiber !== ctx.fiber) return raw;
    const candidate = Config(raw);
    assertServiceable(
      { providers: structuredClone(candidate.providers.get()) },
      { providers: structuredClone(config.providers.get()) }
    );
    return raw;
  });
  registerUpdateTool(ctx, BUNDLE_VERSION);
  const resolveApiKey = async (provider, profile2) => {
    const ref = profile2.apiKeyEnv;
    if (ref === void 0) return void 0;
    const credentials = ctx.get("credentials");
    const hit = credentials !== void 0 ? (await credentials.resolve(ref))?.value : launchEnvironmentOf2(ctx).get(ref)?.value;
    if (hit !== void 0 && hit.length > 0) {
      const checked = normalizeApiKey2(hit);
      if (checked.ok) return checked.value;
      const defect = {
        empty: `is blank; set ${ref} to the raw key (the web Models page writes it) or export it in the launching environment`,
        illegalCharacters: `contains characters no HTTP header can carry; set ${ref} to the raw key alone (the web Models page writes it)`
      };
      throw new LlmError8(`llm-pi-ai: the API key resolved from ${ref} ${defect[checked.reason]}`, INVALID_CREDENTIAL_CODE2);
    }
    throw new LlmError8(
      `llm-pi-ai: no credential for provider route "${provider}"; its profile resolves ${ref}, which is not set \u2014 store ${ref} through the credentials service (the web Models page writes it) or export it, and remove apiKeyEnv only if this provider should authenticate from pi-ai's own environment discovery`,
      "MISSING_CREDENTIAL"
    );
  };
  const auth = { credentials: credentialStoreFrom(ctx), authContext: authContextFrom(ctx) };
  const adapter = new PiAiAdapter({
    profiles,
    resolveApiKey,
    auth,
    prepareHeaders: (request, headers) => ctx.waterfall("llm-pi-ai/request-headers", request, headers, () => headers),
    resolveAttachments: () => ctx.get("attachments"),
    resolveImageAccess: (attachments, ref) => resolveImageAttachmentAccess(
      attachments,
      (hostPath) => ctx.get("fs")?.processPathFromHostPath(hostPath),
      ref
    ),
    onReplayDegrade: ({ provider, model, reason }) => {
      ctx.logger.warn(
        `llm-pi-ai: unusable replay state on assistant history for route "${provider}/${model}"; sending that message as provider-neutral content (${reason})`
      );
    },
    onThinkingOmitted: ({ provider, model, count }) => {
      ctx.logger.debug(`llm-pi-ai: omitted stale thinking from ${count} assistant message(s) for route "${provider}/${model}"`);
    }
  });
  ctx.inject(["authorization"], (authorized) => {
    registerPiAiFlows(authorized, auth);
  });
  let directory;
  let directoryFacts;
  const ensureDirectory = () => {
    const entries = directoryEntries(profiles(), routes().rows, settingsNs);
    if (deepEqualJson2(entries, directoryFacts)) return;
    if (directory === void 0) {
      directory = ctx.llm.registerConfigurableProviders(entries);
    } else {
      directory.replace(entries);
    }
    directoryFacts = entries;
  };
  ensureDirectory();
  const storedDiscoveryProfile = (provider) => {
    if (provider === void 0) return void 0;
    const profile2 = profiles().get(provider);
    if (profile2 === void 0) return void 0;
    return {
      headers: profile2.headers,
      resolveApiKey: () => resolveApiKey(provider, profile2)
    };
  };
  ctx.llm.registerModelDiscovery(settingsNs, (request, signal) => discoverModels(
    { ...request, ...signal === void 0 ? {} : { signal } },
    () => storedDiscoveryProfile(request.provider)
  ));
  let registration;
  let registeredFacts;
  const ensureRegistrationFacts = () => {
    const facts = registrationFacts(profiles());
    if (deepEqualJson2(facts, registeredFacts)) return;
    const routes2 = [...profiles().keys()];
    if (registration === void 0) {
      if (routes2.length === 0) {
        registeredFacts = facts;
        return;
      }
      registration = ctx.llm.registerAdapter(routes2, adapter);
    } else {
      registration.replace(routes2);
    }
    registeredFacts = facts;
  };
  ensureRegistrationFacts();
  ctx.on("loader/volatile-update", () => {
    try {
      ensureRegistrationFacts();
      ensureDirectory();
    } catch (error) {
      ctx.logger.error("llm-pi-ai: configuration conflicts with an existing provider route");
      ctx.logger.error(error);
    }
  });
  new PiAiProviderRegistry(ctx, (next) => {
    const previous = rows;
    rows = next;
    try {
      ensureRegistrationFacts();
      ensureDirectory();
    } catch (error) {
      rows = previous;
      ensureRegistrationFacts();
      ensureDirectory();
      throw error;
    }
  });
}
export {
  BUNDLE_VERSION,
  Config,
  PiAiAdapter,
  RELEASE_REPOSITORY,
  UPDATE_TOOL_NAME,
  apply,
  checkForUpdate,
  compareVersions,
  formatUpdateReport,
  inject,
  name,
  parseReleaseVersion,
  registerUpdateTool,
  supportedProtocols
};
//# sourceMappingURL=adapter.js.map
