// =============================================================================
// 全局标签数据访问：video_files + image_folders 的 json_each 聚合与重写
// =============================================================================

import { queryAll, queryRun, runTransaction } from './connection.js'

export function getAllTags() {
  return queryAll(`
    SELECT value AS name, COUNT(*) AS count FROM (
      SELECT je.value FROM video_files, json_each(video_files.tags) je
      UNION ALL
      SELECT je.value FROM image_folders, json_each(image_folders.tags) je
    )
    GROUP BY value
    ORDER BY value
  `)
}

// 对两张表逐行重写标签数组（仅精确匹配该元素，"-子标签" 不受影响）
function rewriteTagEverywhere(mapper, matchTag) {
  runTransaction(() => {
    for (const [table, keyCol] of [['video_files', 'path'], ['image_folders', 'dir_path']]) {
      const rows = queryAll(
        `SELECT ${keyCol} AS key, tags FROM ${table} WHERE EXISTS (SELECT 1 FROM json_each(tags) je WHERE je.value = ?)`,
        matchTag
      )
      for (const row of rows) {
        const tags = [...new Set(mapper(JSON.parse(row.tags || '[]')))].filter(Boolean)
        queryRun(`UPDATE ${table} SET tags = ? WHERE ${keyCol} = ?`, JSON.stringify(tags), row.key)
      }
    }
  })
}

export function renameTagEverywhere(from, to) {
  rewriteTagEverywhere(tags => tags.map(t => (t === from ? to : t)), from)
}

export function deleteTagEverywhere(tag) {
  rewriteTagEverywhere(tags => tags.filter(t => t !== tag), tag)
}
