// =============================================================================
// LLM 自动打标签：构造 prompt → 调 chatCompletion → 健壮解析模型输出
// 设计要点：模型只看得到路径和文件名，所以 prompt 必须明确「从目录名/文件名推断内容」；
// 模型输出不可信（可能带 Markdown 围栏、解释文字、漏文件、改写成候选外的标签），
// 解析层必须把结果对齐回输入顺序，前端才能按 path 稳定合并建议。
// =============================================================================

import normalizePath from 'normalize-path'
import { chatCompletion } from './llm.js'

// prompt 里反复出现的规则集中在这里，改文案不用翻两处
const OUTPUT_FORMAT_EXAMPLE = '{"results":[{"path":"<与输入完全一致的 path>","tags":["标签"],"reason":"不超过20字的中文理由"}]}'

// 构造发给 LLM 的 messages（中文 prompt）：
// - 系统消息放「稳定规则」，用户消息放「本次候选标签 + 文件清单」
// - 候选标签给 JSON 是为了让模型原样引用，减少改名/大小写漂移
// - allowNewTags 只影响「能否用候选外标签」这一条规则与用户消息里的标记
// - targetType 只影响称呼（视频 / 图片文件夹），video 文案与引入该参数前逐字符一致
export function buildAutoTagMessages({ files, candidateTags = [], allowNewTags = false, targetType = 'video' }) {
  const isImage = targetType === 'image'
  // 规则里的单位称呼：视频沿用原来的「文件」，图片文件夹用「图片文件夹」
  const unit = isImage ? '图片文件夹' : '文件'

  const newTagRule = allowNewTags
    ? `优先使用候选标签；本次允许新增候选之外的标签，确有需要时每个${unit}最多新增 3 个、每个不超过 20 个字。`
    : '只能使用候选标签中已有的标签，禁止使用候选标签以外的任何标签。'

  const intro = isImage
    ? '你是一个本地图片库的自动打标签助手。你只能看到每个图片文件夹的路径（path，包含所在目录）和目录名（name），请据此推断文件夹内图片的内容并挑选标签。'
    : '你是一个本地视频库的自动打标签助手。你只能看到每个视频的路径（path，包含所在目录）和文件名（name），请据此推断视频内容并挑选标签。'

  const noiseRule = isImage
    ? '忽略目录名里的推广噪声，例如「电报搜@xxx」「电报群@xxx」「#stripchat」「@bot」这类 @/# 片段、纯编号、网址、无意义的字母数字串。这些内容既不能当作标签，也不要影响对图片文件夹内容的判断。'
    : '忽略文件名里的推广噪声，例如「电报搜@xxx」「电报群@xxx」「#stripchat」「@bot」这类 @/# 片段、纯编号、网址、无意义的字母数字串。这些内容既不能当作标签，也不要影响对视频内容的判断。'

  const systemPrompt = `${intro}

规则：
1. 每个${unit}最多挑选 3 个最贴切的标签；没有把握就返回空数组 []，不要为了凑数硬打标签。
2. ${newTagRule}
3. ${noiseRule}
4. 输出的 JSON 必须覆盖输入中的每一个 path，且 path 必须与输入完全一致（逐字符相同，包括斜杠方向）。
5. reason 用不超过 20 个字的中文说明选择理由。
6. 只输出严格 JSON：不要输出解释文字，不要用 Markdown 代码块包裹，不要输出 JSON 之外的任何内容。

输出格式：
${OUTPUT_FORMAT_EXAMPLE}`

  const fileEntries = files.map(f => ({ path: f.path, name: f.name }))
  const userPrompt = `请为下面 ${fileEntries.length} 个${unit}打标签。

候选标签（JSON 数组）：
${JSON.stringify(candidateTags)}

是否允许新增候选之外的标签：${allowNewTags ? '是' : '否'}

${isImage ? '图片文件夹列表' : '文件列表'}（JSON 数组，按顺序处理，输出必须覆盖每个 path）：
${JSON.stringify(fileEntries)}

请严格按系统消息要求只输出 JSON。`

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ]
}

// 解析模型返回的文本：去围栏/脏文本 → JSON.parse → 对齐输入 files。
// 返回与输入等长、顺序一致的 results；模型漏掉的补 { path, tags: [], reason: '' }。
// usage 留空（真实用量来自 chatCompletion 响应，由 suggestTagsForFiles 合并）。
export function parseAutoTagResponse(content, files, candidateTags = [], allowNewTags = false) {
  let text = String(content ?? '').trim()

  // 1) 优先取 Markdown 代码块里的内容（模型常把 JSON 包在 ```json ... ``` 中）
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenced) text = fenced[1].trim()

  // 2) 直接 parse；失败则截取首个 {/[ 到最后一个 }/] 再试（兼容「前/后带解释文字」的脏输出）
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    const starts = [text.indexOf('{'), text.indexOf('[')].filter(i => i >= 0)
    const ends = [text.lastIndexOf('}'), text.lastIndexOf(']')].filter(i => i >= 0)
    const start = starts.length ? Math.min(...starts) : -1
    const end = ends.length ? Math.max(...ends) : -1
    if (start < 0 || end <= start) throw new Error('LLM 返回内容无法解析为 JSON')
    try {
      parsed = JSON.parse(text.slice(start, end + 1))
    } catch {
      throw new Error('LLM 返回内容无法解析为 JSON')
    }
  }

  // 3) 兼容 { results: [...] } 与裸数组两种形状
  const items = Array.isArray(parsed) ? parsed : parsed?.results
  if (!Array.isArray(items)) throw new Error('LLM 返回内容格式异常：缺少 results 数组')

  // 4) 响应项建索引：精确 path → 归一化斜杠后的 path → basename（仅双方都唯一时使用）
  const byExactPath = new Map()
  const byNormalizedPath = new Map()
  const byBasename = new Map() // basename → item；出现多个同名项时置 null 表示歧义
  for (const item of items) {
    if (!item || typeof item !== 'object' || typeof item.path !== 'string') continue
    const itemPath = item.path.trim()
    if (!itemPath) continue
    if (!byExactPath.has(itemPath)) byExactPath.set(itemPath, item)
    const normalized = normalizePath(itemPath)
    if (!byNormalizedPath.has(normalized)) byNormalizedPath.set(normalized, item)
    const basename = normalized.split('/').pop()
    byBasename.set(basename, byBasename.has(basename) ? null : item)
  }

  // 输入侧 basename 计数：两个不同目录的同名文件无法用 basename 唯一确定，避免互相串标签
  const inputBasenameCounts = new Map()
  for (const file of files) {
    const basename = normalizePath(String(file.path)).split('/').pop()
    inputBasenameCounts.set(basename, (inputBasenameCounts.get(basename) || 0) + 1)
  }

  // 候选标签索引：小写 → 候选里的原写法（allowNewTags=false 时把模型输出映射回候选原写法）
  const candidateByLower = new Map()
  for (const raw of Array.isArray(candidateTags) ? candidateTags : []) {
    const tag = String(raw ?? '').trim()
    if (tag) candidateByLower.set(tag.toLowerCase(), tag)
  }

  const results = files.map((file) => {
    const inputPath = String(file.path)
    let item = byExactPath.get(inputPath)
    if (!item) item = byNormalizedPath.get(normalizePath(inputPath))
    if (!item) {
      const basename = normalizePath(inputPath).split('/').pop()
      if (inputBasenameCounts.get(basename) === 1) item = byBasename.get(basename) || undefined
    }
    if (!item) return { path: inputPath, tags: [], reason: '' }

    // 标签清洗：去空白/去重/最多 3 个；候选外的标签在 allowNewTags=false 时丢弃
    const tags = []
    for (const rawTag of Array.isArray(item.tags) ? item.tags : []) {
      if (typeof rawTag !== 'string') continue
      let tag = rawTag.trim()
      if (!tag) continue
      const candidateTag = candidateByLower.get(tag.toLowerCase())
      if (candidateTag) {
        tag = candidateTag // 统一回候选标签的原写法
      } else if (!allowNewTags) {
        continue // 默认不允许候选外标签
      } else {
        tag = tag.slice(0, 20) // 新标签最多 20 字
      }
      if (!tags.includes(tag)) tags.push(tag)
      if (tags.length >= 3) break
    }

    const reason = typeof item.reason === 'string' ? item.reason.trim().slice(0, 200) : ''
    return { path: inputPath, tags, reason }
  })

  return { results, usage: null }
}

// 高层入口：调 LLM 并解析；保留 chatCompletion 返回的真实 usage（前端设置面板/提示用）
// targetType 只影响 prompt 称呼（video / image），解析逻辑与输出形状不变
// max_tokens 随文件数放大：每条结果含完整 path + 标签 + 理由，固定 2000 在接近 50 个文件时会被截断
export async function suggestTagsForFiles({ files, candidateTags = [], allowNewTags = false, targetType = 'video', signal } = {}) {
  const messages = buildAutoTagMessages({ files, candidateTags, allowNewTags, targetType })
  const maxTokens = Math.min(8000, Math.max(1200, files.length * 200))
  const { content, usage } = await chatCompletion({ messages, maxTokens, signal })
  const parsed = parseAutoTagResponse(content, files, candidateTags, allowNewTags)
  return { results: parsed.results, usage: usage || parsed.usage }
}
