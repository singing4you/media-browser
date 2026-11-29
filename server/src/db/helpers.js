// =============================================================================
// db 层共用：通用行 CRUD + 标签操作（仅供 db/ 下领域模块使用，不直接对外导出；
// 对外 API 是 videos.js / images.js 里的领域薄封装）
// table 只传 database.js 的 TABLES 常量（入口白名单校验）；where / row 的列名只传硬编码常量
// =============================================================================

import { queryAll, queryRun, runTransaction, TABLES } from './database.js'

// =============================================================================
// 内部工具
// =============================================================================
const VALID_TABLES = new Set(Object.values(TABLES))

// 表名白名单校验：表名拼进 SQL 无法参数化，TABLES 之外的值一律拒绝
function checkTable(table) {
    if (!VALID_TABLES.has(table)) throw new Error(`未知表名: ${table}`)
}

// 把 where 对象转成 SQL 片段：{ path: 'a' } → { sql: 'path = ?', params: ['a'] }
function whereClause(where) {
    const keys = Object.keys(where)
    if (keys.length === 0) throw new Error('where 不能为空')
    return { sql: keys.map(k => `${k} = ?`).join(' AND '), params: keys.map(k => where[k]) }
}

// =============================================================================
// 表的增删查改
// =============================================================================

// INSERT：row 是 { 列名: 值 } 对象；唯一约束冲突返回 null（扫描重入时跳过已存在文件）
export function insertRow(table, row) {
    checkTable(table)
    const keys = Object.keys(row)
    if (keys.length === 0) throw new Error('row 不能为空')
    try {
        const { lastInsertRowid } = queryRun(
            `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
            ...keys.map(k => row[k])
        )
        return lastInsertRowid
    } catch (e) {
        if (e.message.includes('UNIQUE constraint')) return null
        throw e
    }
}

// DELETE：按 where 对象定位删除
export function deleteRow(table, where) {
    checkTable(table)
    const { sql, params } = whereClause(where)
    queryRun(`DELETE FROM ${table} WHERE ${sql}`, ...params)
}

// UPDATE：部分更新 patch 中的字段；定位列与 updated_at 由本函数排除/维护，无有效字段返回 false
// options.touchUpdatedAt === false 时不刷新 updated_at（如收藏状态：不是文件内容变化，不应改写前端的「上传时间」）
export function updateRow(table, where, patch, options = {}) {
    checkTable(table)
    const whereKeys = Object.keys(where)
    const { sql, params } = whereClause(where)
    const keys = Object.keys(patch).filter(k =>
        !whereKeys.includes(k) && k !== 'updated_at' && patch[k] !== undefined // 防止更新时改定位键
    )
    if (keys.length === 0) return false
    const touchUpdatedAt = options.touchUpdatedAt !== false
    queryRun(
        `UPDATE ${table} SET ${keys.map(k => `${k} = ?`).join(', ')}${touchUpdatedAt ? ", updated_at = strftime('%s', 'now')" : ''} WHERE ${sql}`,
        ...keys.map(k => patch[k]),
        ...params
    )
    return true
}

export function getRows(table, options) {
    checkTable(table)
    const { where = {}, query, searchColumns = ['name', 'path'], limit, orderBy = 'created_at DESC' } = options || {}
    const conditions = []
    const params = []
    const whereKeys = Object.keys(where)
    if (whereKeys.length > 0) {
        const { sql, params: whereParams } = whereClause(where)
        conditions.push(sql)
        params.push(...whereParams)
    }
    if (query) {
        conditions.push(`(${searchColumns.map(c => `${c} LIKE ?`).join(' OR ')})`)
        params.push(...searchColumns.map(() => `%${query}%`))
    }

    let sql = `SELECT * FROM ${table}${conditions.length > 0 ? ` WHERE ${conditions.join(' AND ')}` : ''}`
    if (orderBy) sql += ` ORDER BY ${orderBy}`
    if (limit) {
        sql += ' LIMIT ?'
        params.push(limit)
    }
    return queryAll(sql, ...params)
}

export const getRow = (table, where) => getRows(table, { where, limit: 1, orderBy: null })[0]

// =============================================================================
// 标签（table 走白名单校验；对外 API 是 videos.js/images.js 的薄封装）
// =============================================================================

// tags 列是 JSON 字符串，读出时统一解析为数组
export function parseTags(row) {
    return row ? { ...row, tags: JSON.parse(row.tags || '[]') } : row
}

export function mutateTags(table, locator, transform) {
    checkTable(table)
    if (!locator.where && locator.hasTag === undefined) throw new Error('locator 必须提供 where 或 hasTag')
    const normalize = (tags) => [...new Set(transform(tags))].filter(Boolean)

    if (locator.where) {
        const row = getRow(table, locator.where)
        if (!row) return false
        updateRow(table, locator.where, { tags: JSON.stringify(normalize(JSON.parse(row.tags || '[]'))) })
        return true
    }

    let changed = false
    runTransaction(() => {
        const rows = queryAll(
            `SELECT rowid AS rid, tags FROM ${table} WHERE EXISTS (SELECT 1 FROM json_each(tags) je WHERE je.value = ?)`,
            locator.hasTag
        )
        for (const row of rows) {
            queryRun(`UPDATE ${table} SET tags = ? WHERE rowid = ?`, JSON.stringify(normalize(JSON.parse(row.tags || '[]'))), row.rid)
            changed = true
        }
    })
    return changed
}

export function getTags(table) {
    checkTable(table)
    return queryAll(`
    SELECT je.value AS name, COUNT(*) AS count
    FROM ${table}, json_each(${table}.tags) je
    GROUP BY je.value
    ORDER BY je.value
  `)
}

export const renameTag = (table, from, to) =>
    mutateTags(table, { hasTag: from }, tags => tags.map(t => (t === from ? to : t)))

export const deleteTag = (table, tag) =>
    mutateTags(table, { hasTag: tag }, tags => tags.filter(t => t !== tag))
