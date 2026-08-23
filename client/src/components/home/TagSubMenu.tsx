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
  assignedTags: string[]
  availableTags: string[]  // 所有已知标签名（用于"添加"候选列表）
  onAdd: (tag: string) => void
  onRemove: (tag: string) => void
}

// 右键菜单的「分类」子菜单：输入即筛选已有标签快速添加（回车优先命中已有标签，无命中则新建）；
// 下方为已添加（勾选态，点击移除）与候选标签列表（点击添加）
export function TagSubMenu({ assignedTags, availableTags, onAdd, onRemove }: TagSubMenuProps) {
  const [keyword, setKeyword] = useState('')
  const addable = availableTags.filter(t => !assignedTags.includes(t))
  const q = keyword.trim().toLowerCase()
  const visibleAddable = q ? addable.filter(t => t.toLowerCase().includes(q)) : addable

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
        分类
        {assignedTags.length > 0 && (
          <span className="ml-auto text-xs text-muted-foreground">{assignedTags.length}</span>
        )}
      </ContextMenuSubTrigger>
      <ContextMenuSubContent className="w-48">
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
            placeholder="输入筛选，回车添加"
            className="w-full text-xs bg-white/[0.06] text-white rounded px-2 py-1.5 outline-none border border-white/10 placeholder:text-white/30"
          />
        </div>

        {assignedTags.length > 0 && (
          <>
            <ContextMenuSeparator />
            <ContextMenuLabel className="text-xs text-muted-foreground">已添加</ContextMenuLabel>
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
            <ContextMenuLabel className="text-xs text-muted-foreground">添加</ContextMenuLabel>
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
            <div className="px-2 py-1.5 text-xs text-muted-foreground">
              无匹配标签，回车新建「{keyword.trim()}」
            </div>
          </>
        )}
      </ContextMenuSubContent>
    </ContextMenuSub>
  )
}
