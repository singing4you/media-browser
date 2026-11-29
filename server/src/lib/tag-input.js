// =============================================================================
// 标签输入清洗（批量加标签接口共用）：视频批量加标签与图片文件夹批量加标签
// 同一套规则，避免两处各写一份后行为漂移
// =============================================================================

// 批量加标签的输入清洗（只留字符串、去空、每标签 ≤50 字、去重、每文件 ≤20 个）
export function cleanAssignmentTags(rawTags) {
  if (!Array.isArray(rawTags)) return [];
  const tags = [];
  for (const raw of rawTags) {
    if (typeof raw !== 'string') continue;
    const tag = raw.trim();
    if (!tag || tag.length > 50) continue;
    if (!tags.includes(tag)) tags.push(tag);
    if (tags.length >= 20) break;
  }
  return tags;
}
