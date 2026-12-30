import {
  AiConnectionTestResult,
  AiModelsListResult,
  AiProviderConfig,
  AiReasoningEffort,
} from './types';

export function sanitizeErrorSnippet(raw: string, apiKey?: string): string {
  let clean = String(raw || '').replace(/\s+/g, ' ').trim();
  if (apiKey && apiKey.length >= 6) {
    clean = clean.split(apiKey).join('***');
  }
  clean = clean.replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer ***');
  return clean.slice(0, 220);
}

export function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (trimmed.endsWith('/chat/completions')) {
    return trimmed.slice(0, -'/chat/completions'.length);
  }
  return trimmed;
}

export function isLocalEndpoint(baseUrl: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(baseUrl);
}

export function extractJsonObject(rawContent: string): any {
  const withoutThink = rawContent.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenced = withoutThink.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : withoutThink;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('模型未返回有效的 JSON 结构');
  }
  return JSON.parse(candidate.slice(start, end + 1));
}

export function buildThinkingPayload(
  baseUrl: string,
  model: string,
  effort: AiReasoningEffort
): Record<string, any> {
  const urlLower = baseUrl.toLowerCase();
  const modelLower = model.toLowerCase();

  // DeepSeek official OpenAI-compatible endpoint
  if (urlLower.includes('deepseek.com') || modelLower.includes('deepseek')) {
    if (effort === 'none') {
      return {
        thinking: { type: 'disabled' },
      };
    }
    return {
      thinking: { type: 'enabled' },
      reasoning_effort: effort,
    };
  }

  // Alibaba Qwen / DashScope
  if (urlLower.includes('dashscope') || modelLower.includes('qwen')) {
    if (effort === 'none') {
      return { enable_thinking: false };
    }
    return {
      enable_thinking: true,
      reasoning_effort: effort === 'max' ? 'high' : effort,
    };
  }

  // Zhipu GLM
  if (urlLower.includes('bigmodel.cn') || modelLower.includes('glm')) {
    return {
      thinking: { type: effort === 'none' ? 'disabled' : 'enabled' },
    };
  }

  // Generic OpenAI-compatible reasoning parameter
  if (effort === 'none') {
    return { reasoning_effort: 'none' };
  }
  return { reasoning_effort: effort === 'max' ? 'high' : effort };
}

export async function postChatCompletionWithFallback(
  baseUrl: string,
  headers: Record<string, string>,
  baseBody: Record<string, any>,
  extraThinkingBody: Record<string, any>,
  signal: AbortSignal
): Promise<Response> {
  const send = async (bodyObj: Record<string, any>) => {
    const bodyStr = JSON.stringify(bodyObj);
    let res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      signal,
      headers,
      body: bodyStr,
    });
    if (res.status === 404 && !/\/v\d+$/i.test(baseUrl)) {
      res = await fetch(`${baseUrl}/v1/chat/completions`, {
        method: 'POST',
        signal,
        headers,
        body: bodyStr,
      });
    }
    return res;
  };

  const hasExtra = Object.keys(extraThinkingBody).length > 0;
  if (!hasExtra) {
    return send(baseBody);
  }

  const firstRes = await send({ ...baseBody, ...extraThinkingBody });
  // If a third-party OpenAI proxy rejects unknown thinking/reasoning fields with 400/422, cleanly fall back
  if (firstRes.status === 400 || firstRes.status === 422) {
    return send(baseBody);
  }
  return firstRes;
}

export async function listAiModels(config: AiProviderConfig): Promise<AiModelsListResult> {
  const baseUrl = normalizeBaseUrl(config.baseUrl || '');
  const apiKey = (config.apiKey || '').trim();

  if (!baseUrl) return { ok: false, error: '请先填写 API Base URL' };
  if (!apiKey && !isLocalEndpoint(baseUrl)) {
    return { ok: false, error: '请先填写 API Key 再拉取可用模型（仅本地 Ollama 可留空）' };
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const tryFetch = async (url: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      return await fetch(url, { method: 'GET', signal: controller.signal, headers });
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    let res = await tryFetch(`${baseUrl}/models`);
    if (res.status === 404 && !/\/v\d+$/i.test(baseUrl)) {
      res = await tryFetch(`${baseUrl}/v1/models`);
    }
    if (!res.ok) {
      const errText = sanitizeErrorSnippet(await res.text(), apiKey);
      return { ok: false, error: `HTTP ${res.status}: ${errText || res.statusText}` };
    }
    const json = await res.json();
    const list = Array.isArray(json?.data)
      ? json.data
      : Array.isArray(json?.models)
      ? json.models
      : [];
    const models = list
      .map((item: any) => String(item?.id || item?.name || '').trim())
      .filter(Boolean);
    const unique = Array.from(new Set<string>(models));
    if (unique.length === 0) {
      return { ok: false, error: '接口返回成功，但未发现可用模型列表，可手动输入模型名称' };
    }
    return { ok: true, models: unique };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { ok: false, error: '获取模型列表超时（12秒）' };
    }
    return { ok: false, error: err?.message || '获取模型列表失败' };
  }
}

export async function testAiConnection(config: AiProviderConfig): Promise<AiConnectionTestResult> {
  const baseUrl = normalizeBaseUrl(config.baseUrl || '');
  const apiKey = (config.apiKey || '').trim();
  const model = (config.model || '').trim();

  if (!baseUrl) return { ok: false, error: '请先填写 API Base URL' };
  if (!model) return { ok: false, error: '请先填写模型名称（Model）' };
  if (!apiKey && !isLocalEndpoint(baseUrl)) {
    return { ok: false, error: '请填写 API Key（仅本地 Ollama 可留空）' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const extraThinking = buildThinkingPayload(baseUrl, model, 'none');
    const res = await postChatCompletionWithFallback(
      baseUrl,
      headers,
      {
        model,
        messages: [{ role: 'user', content: 'Reply OK' }],
        max_tokens: 16,
        temperature: 0,
      },
      extraThinking,
      controller.signal
    );

    if (!res.ok) {
      const errText = sanitizeErrorSnippet(await res.text(), apiKey);
      return { ok: false, error: `HTTP ${res.status}: ${errText || res.statusText}` };
    }
    const json = await res.json();
    const returnedModel = typeof json?.model === 'string' ? json.model : model;
    return { ok: true, model: returnedModel };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { ok: false, error: '连接超时（15秒），请检查接口地址或网络状态' };
    }
    return { ok: false, error: err?.message || '连接失败' };
  } finally {
    clearTimeout(timer);
  }
}

export interface JsonCompletionOptions {
  config: AiProviderConfig | undefined;
  systemPrompt: string;
  userPrompt: string;
  effortOverride?: AiReasoningEffort;
  temperature?: number;
  missingConfigHint?: string;
}

export interface JsonCompletionResult {
  ok: boolean;
  parsed?: any;
  model?: string;
  effort?: AiReasoningEffort;
  durationMs?: number;
  error?: string;
}

export async function runJsonChatCompletion(
  options: JsonCompletionOptions
): Promise<JsonCompletionResult> {
  const baseUrl = normalizeBaseUrl(options.config?.baseUrl || '');
  const apiKey = (options.config?.apiKey || '').trim();
  const model = (options.config?.model || '').trim();
  const effort: AiReasoningEffort =
    options.effortOverride || options.config?.reasoningEffort || 'low';

  if (!baseUrl || !model || (!apiKey && !isLocalEndpoint(baseUrl))) {
    return {
      ok: false,
      error:
        options.missingConfigHint ||
        '尚未配置 AI 接口，请前往「系统设置 → 内置 AI 创作与诊断引擎」填写 API Key 或本地 Ollama 地址。',
    };
  }

  const timeoutMs = effort === 'high' || effort === 'max' ? 120000 : 65000;
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const extraThinking = buildThinkingPayload(baseUrl, model, effort);
    const res = await postChatCompletionWithFallback(
      baseUrl,
      headers,
      {
        model,
        messages: [
          { role: 'system', content: options.systemPrompt },
          { role: 'user', content: options.userPrompt },
        ],
        temperature: options.temperature ?? 0.3,
      },
      extraThinking,
      controller.signal
    );

    if (!res.ok) {
      const errText = sanitizeErrorSnippet(await res.text(), apiKey);
      return { ok: false, error: `AI 接口返回 HTTP ${res.status}：${errText || res.statusText}` };
    }

    const json = await res.json();
    const content = json?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      return { ok: false, error: 'AI 接口返回内容为空，请检查模型名称是否正确' };
    }

    const parsed = extractJsonObject(content);
    return {
      ok: true,
      parsed,
      model: typeof json?.model === 'string' ? json.model : model,
      effort,
      durationMs: Date.now() - startedAt,
    };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return {
        ok: false,
        error: `AI 请求超时（${Math.round(timeoutMs / 1000)}秒），建议把思考强度调为「极速」或「轻度」后重试`,
      };
    }
    return { ok: false, error: err?.message || 'AI 请求失败' };
  } finally {
    clearTimeout(timer);
  }
}
