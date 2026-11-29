import { useState } from 'react'
import { Tag } from 'lucide-react'
import {
  ContextMenuSub,
  ContextMenuSubTrigger,
  ContextMenuSubContent,
  ContextMenuCheckboxItem,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuLabel,
} from '@/components/ui/context-menu'

interface TagSubMenuProps {
  assignedTags: string[]      // 作用域内的公共标签（都有的才显示为已添加/勾选态）
  availableTags: string[]     // 所有已知标签名（用于"添加"候选列表）
  scopeCount?: number         // 批量作用域条目数：>1 时提示「已选 N 项 · 批量操作」
  onAdd: (tag: string) => void
  onRemove: (tag: string) => void
}

// 右键菜单的「打标签」子菜单：输入即筛选已有标签快速添加（回车优先命中已有标签，无命中则新建）；
// 下方为已添加（勾选态，点击移除）与候选标签列表（点击添加）。多选时所有操作作用于整个作用域。
export function TagSubMenu({ assignedTags, availableTags, scopeCount = 1, onAdd, onRemove }: TagSubMenuProps) {
  const [keyword, setKeyword] = useState('')
  const addable = availableTags.filter(t => !assignedTags.includes(t))
  const q = keyword.trim().toLowerCase()
  const visibleAddable = q ? addable.filter(t => t.toLowerCase().includes(q)) : addable
  const isBatch = scopeCount > 1

  // 回车：已有标签精确命中（忽略大小写）则用它，否则按输入新建
  const submit = () => {
    const t = keyword.trim()
    if (!t) return
    const exact = availableTags.find(x => x.toLowerCase() === t.toLowerCase())
    onAdd(exact || t)
    setKeyword('')
  }

  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger>
        <Tag />
        打标签
        {isBatch ? (
          <span className="ml-auto mr-1 text-[10px] tabular-nums text-blue-300/70">{scopeCount} 项</span>
        ) : assignedTags.length > 0 ? (
          <span className="ml-auto mr-1 text-[10px] tabular-nums text-white/30">{assignedTags.length} 个标签</span>
        ) : null}
      </ContextMenuSubTrigger>

      <ContextMenuSubContent className="w-56">
        {/* 批量作用域提示 */}
        {isBatch && (
          <div className="flex items-center gap-1.5 px-2 py-1.5 text-[11px] text-blue-300/80">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-400 shrink-0" />
            已选 {scopeCount} 项 · 批量操作
          </div>
        )}

        {/* 输入框：拦截键盘事件，避免被菜单的 typeahead 抢走 */}
        <div className="px-1 py-1" onKeyDown={e => e.stopPropagation()}>
          <input
            value={keyword}
            onChange={e => setKeyword(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault()
                submit()
              }
            }}
            placeholder={isBatch ? '输入筛选，回车批量添加' : '输入筛选，回车添加'}
            className="w-full text-xs bg-white/[0.06] text-white rounded-md px-2 py-1.5 outline-none border border-white/10 focus:border-blue-500/40 transition-colors placeholder:text-white/30"
          />
        </div>

        {assignedTags.length > 0 && (
          <>
            <ContextMenuSeparator />
            <ContextMenuLabel className="text-[10px] tracking-wide text-white/35">
              已添加{isBatch ? `（${scopeCount} 项公共）` : ''}
            </ContextMenuLabel>
            {assignedTags.map(tag => (
              <ContextMenuCheckboxItem
                key={tag}
                checked
                onSelect={e => e.preventDefault()}
                onCheckedChange={() => onRemove(tag)}
              >
                {tag}
              </ContextMenuCheckboxItem>
            ))}
          </>
        )}

        {visibleAddable.length > 0 && (
          <>
            <ContextMenuSeparator />
            <ContextMenuLabel className="text-[10px] tracking-wide text-white/35">
              添加{isBatch ? `到 ${scopeCount} 项` : ''}
            </ContextMenuLabel>
            {visibleAddable.map(tag => (
              <ContextMenuItem key={tag} onSelect={() => onAdd(tag)}>
                {tag}
              </ContextMenuItem>
            ))}
          </>
        )}

        {q && visibleAddable.length === 0 && (
          <>
            <ContextMenuSeparator />
            <div className="px-2 py-1.5 text-[11px] text-white/35">
              无匹配标签，回车新建「{keyword.trim()}」{isBatch ? `并加到 ${scopeCount} 项` : ''}
            </div>
          </>
        )}
      </ContextMenuSubContent>
    </ContextMenuSub>
  )
}
