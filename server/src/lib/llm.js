// =============================================================================
// LLM 调用（OpenAI 兼容 /chat/completions）
// 配置来自运行时设置（生效率：设置面板保存即生效，无需重启）
// 安全：API Key 只存在服务端、只放进请求头；日志与错误信息里绝不出现 Key / Authorization
// =============================================================================

import { getSettings } from './settings.js'

// 未配置时的统一中文提示（路由层原样返回给前端展示）
const NOT_CONFIGURED_MESSAGE = 'LLM 未配置：请在 设置 → AI 自动打标签 中填写 API 地址、模型和 API Key'

// 从运行时设置读 LLM 三项配置（apiKey 只允许在服务端内部使用，禁止下发/打印）
export function getLlmConfig() {
  const settings = getSettings()
  return {
    baseUrl: settings.llmBaseUrl || '',
    model: settings.llmModel || '',
    apiKey: settings.llmApiKey || '',
  }
}

// 三项齐备才算已配置：缺任意一项都直接给出可读提示，而不是发一个注定失败的请求
export function isLlmConfigured(cfg = getLlmConfig()) {
  return Boolean(cfg.baseUrl && cfg.model && cfg.apiKey)
}

// 模块内专用：兼容 baseUrl 带/不带末尾斜杠，统一拼成 {baseUrl}/chat/completions
function chatCompletionsUrl(baseUrl) {
  return baseUrl.replace(/\/+$/, '') + '/chat/completions'
}

// 模块内专用：把上游 error 文案里的 Key 抹掉，防止服务端把 Key 回显进错误信息
function redactApiKey(text, apiKey) {
  const value = String(text)
  return apiKey ? value.split(apiKey).join('***') : value
}

// POST /chat/completions；返回 { content, usage? }（usage 映射为前端用的驼峰字段）
// timeoutMs 与外部 signal 任一触发都会 abort 上游 fetch（客户端断开时由路由传入 signal）
export async function chatCompletion({
  messages,
  temperature = 0.2,
  maxTokens = 2000,
  timeoutMs = 60000,
  signal,
} = {}) {
  const cfg = getLlmConfig()
  if (!isLlmConfigured(cfg)) throw new Error(NOT_CONFIGURED_MESSAGE)

  // AbortSignal.any：超时与「客户端断开」两个取消信号取并集
  const abortSignal = AbortSignal.any([
    AbortSignal.timeout(timeoutMs),
    ...(signal ? [signal] : []),
  ])

  let response
  try {
    response = await fetch(chatCompletionsUrl(cfg.baseUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        messages,
        temperature,
        max_tokens: maxTokens,
      }),
      signal: abortSignal,
    })
  } catch (err) {
    // 不把底层错误对象直接透出：网络层错误信息可能带请求细节；统一改成可读中文
    if (abortSignal.aborted) throw new Error(`LLM 请求超时（${Math.round(timeoutMs / 1000)} 秒）或已取消`)
    throw new Error(`LLM 请求失败：${err.message}`)
  }

  if (!response.ok) {
    // 尽量带出上游 error.message（截断 200 字）方便用户排查（如 Key 无效、模型不存在）
    let detail = ''
    try {
      const body = await response.json()
      const error = body?.error
      detail = typeof error === 'string' ? error : error?.message || body?.message || ''
    } catch {
      // 非 JSON 响应体：只能报状态码
    }
    detail = redactApiKey(String(detail).trim(), cfg.apiKey).slice(0, 200)
    throw new Error(`LLM 请求失败（HTTP ${response.status}）${detail ? `：${detail}` : ''}`)
  }

  let body
  try {
    body = await response.json()
  } catch {
    throw new Error('LLM 响应格式异常：返回内容不是 JSON')
  }

  const content = body?.choices?.[0]?.message?.content
  if (typeof content !== 'string' || content.trim() === '') {
    throw new Error('LLM 响应格式异常：缺少 choices[0].message.content')
  }

  const usage = body.usage
    ? {
      promptTokens: Number(body.usage.prompt_tokens) || 0,
      completionTokens: Number(body.usage.completion_tokens) || 0,
    }
    : undefined

  return { content, usage }
}

// 连通性测试：发一条极短消息，返回实际使用的模型名与耗时（毫秒）
export async function testLlmConnection() {
  const cfg = getLlmConfig()
  if (!isLlmConfigured(cfg)) throw new Error(NOT_CONFIGURED_MESSAGE)

  const startedAt = Date.now()
  await chatCompletion({
    messages: [{ role: 'user', content: '只回复 OK' }],
    temperature: 0,
    maxTokens: 16,
    timeoutMs: 20000,
  })
  return { model: cfg.model, latencyMs: Date.now() - startedAt }
}
