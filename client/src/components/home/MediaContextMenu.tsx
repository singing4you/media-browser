// 视频 / 图片文件夹共用的右键菜单（两边菜单结构必须完全一致）：
// 打标签（TagSubMenu，多选时批量生效）/ 收藏 / AI 自动打标签 / 打开所在位置 / 删除（危险色）。
// 视频额外有「JAV 信息」（打开 JAV 元数据弹窗，图片文件夹没有该项）。
// 批量范围：右键的卡片在当前类型选中集合中且选中数 > 1 → 作用于全部选中项；否则只作用于当前卡片。
// 也可由外部直接指定 scopePaths（标签管理行内右键复用），此时以传入作用域为准。
import { useState, type ReactNode } from 'react'
import { FolderOpen, Trash2, Sparkles, Heart, Clapperboard } from 'lucide-react'
import { useMediaStore } from '../../lib/MediaContext'
import { showInExplorer } from '../../api'
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
} from '@/components/ui/context-menu'
import { TagSubMenu } from './TagSubMenu'
import { JavInfoDialog } from '../jav/JavInfoDialog'

type Kind = 'video' | 'folder'

interface MediaContextMenuProps {
  kind: Kind
  path: string
  // 可选：外部直接指定作用域（标签管理行内右键批量标注用）；不传时按网格选中规则推导
  scopePaths?: string[]
  children: ReactNode
}

// 模块内专用：右键条目数据（标签公共集合 / 收藏状态 / 删除确认文案用）
interface ContextItem {
  path: string
  title: string
  tags: string[]
  isFavorite: boolean
}

// 模块内专用：取路径最后一段（数据源里暂时查不到条目时的兜底标题）
function baseName(path: string): string {
  const parts = path.split(/[\\/]/)
  return parts[parts.length - 1] || path
}

export function MediaContextMenu({ kind, path, scopePaths, children }: MediaContextMenuProps) {
  // JAV 信息弹窗的路径：状态放在菜单外层，菜单关闭（Content 卸载）后弹窗仍保留
  const [javPath, setJavPath] = useState<string | null>(null)

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
        {/* z-[130]：菜单在 body 下渲染，需高于 createPortal 的弹窗（TagManagerDialog/AutoTagDialog 为 z-[100]），
            否则标签管理行内右键菜单会被弹窗遮罩盖住；tailwind-merge 会覆盖 context-menu 默认的 z-50 */}
        <ContextMenuContent className="w-56 z-[130]">
          {/* 菜单主体只在菜单打开时挂载（Radix Content 用 Presence 门控），
              避免图库里每张卡片渲染时都遍历全量视频/文件夹数据 */}
          <MediaContextMenuBody
            kind={kind}
            path={path}
            scopePaths={scopePaths}
            onOpenJav={setJavPath}
          />
        </ContextMenuContent>
      </ContextMenu>
      {javPath && <JavInfoDialog path={javPath} onClose={() => setJavPath(null)} />}
    </>
  )
}

// 模块内专用：菜单主体（打标签 / 收藏 / AI 自动打标签 / 打开所在位置 / 删除）
function MediaContextMenuBody({
  kind, path, scopePaths: externalScope, onOpenJav,
}: {
  kind: Kind
  path: string
  scopePaths?: string[]
  onOpenJav: (path: string) => void
}) {
  const {
    rawVideos, imageFoldersData,
    selectedPaths, selectedFolderPaths,
    availableTags,
    addTagsToVideos, addTagsToFolders,
    removeVideoTag, removeFolderTag,
    deleteVideo, deleteFolder,
    openAutoTag,
    setVideoFavorites, setFolderFavorites,
  } = useMediaStore()

  const isVideo = kind === 'video'
  const selection = isVideo ? selectedPaths : selectedFolderPaths

  // 当前类型的数据源：标题 / 标签 / 收藏状态（视频取全量视频，图片取文件夹元数据）
  const items: ContextItem[] = isVideo
    ? rawVideos.map(v => ({ path: v.path, title: v.title, tags: v.tags, isFavorite: v.isFavorite }))
    : imageFoldersData.map(f => ({ path: f.path, title: f.name, tags: f.tags, isFavorite: f.isFavorite }))
  const itemByPath = new Map(items.map(item => [item.path, item]))
  const current = itemByPath.get(path)

  // 作用域：外部传入优先（标签管理行内复用）；否则右键卡片在选中集合中且选中数 > 1 时作用于全部选中项
  const scopePaths = externalScope
    ?? (selection.has(path) && selection.size > 1 ? Array.from(selection) : [path])
  const isBatch = scopePaths.length > 1
  const scopeItems = scopePaths.map(p => itemByPath.get(p)).filter((item): item is ContextItem => !!item)
  // AI 自动打标签只接受当前类型数据源里存在的路径（外部作用域可能含已被删除的旧项）
  const validScopePaths = scopePaths.filter(p => itemByPath.has(p))
  // 已选标签 = 作用域内所有条目的公共标签（都有的才算已添加，点击可批量移除）
  const commonTags = scopeItems.length > 0
    ? scopeItems[0].tags.filter(tag => scopeItems.every(item => item.tags.includes(tag)))
    : (current?.tags ?? [])
  // 作用域内全部已收藏 → 菜单显示「取消收藏」；否则显示「收藏」
  const allFavorited = scopeItems.length > 0 && scopeItems.every(item => item.isFavorite)

  // 分类-添加：单条也走批量接口，保证两种类型同一套写回路径
  const addTag = async (tag: string) => {
    const assignments = scopePaths.map(p => ({ path: p, tags: [tag] }))
    const ok = isVideo ? await addTagsToVideos(assignments) : await addTagsToFolders(assignments)
    if (!ok) console.error(`[MediaContextMenu] 添加标签失败（${kind}）: ${tag}`)
  }

  // 分类-移除：对作用域逐条移除（视频 / 文件夹各自独立接口）
  const removeTag = (tag: string) => {
    for (const p of scopePaths) {
      if (isVideo) void removeVideoTag(p, tag)
      else void removeFolderTag(p, tag)
    }
  }

  // 收藏切换：全部已收藏 → 取消收藏；否则（含部分收藏）→ 全部收藏
  const setFavorite = async () => {
    const favorite = !allFavorited
    const ok = isVideo
      ? await setVideoFavorites(scopePaths, favorite)
      : await setFolderFavorites(scopePaths, favorite)
    if (!ok) console.error(`[MediaContextMenu] 设置收藏失败（${kind}）:`, favorite)
  }

  const title = current?.title ?? baseName(path)

  const handleDelete = async () => {
    if (isVideo) {
      if (window.confirm(`确定要删除 "${title}" 吗？\n此操作将永久删除文件，无法恢复。`)) {
        await deleteVideo(path)
      }
      return
    }
    if (window.confirm(`确定要删除文件夹 "${title}" 吗？\n该文件夹下的所有图片将被删除。`)) {
      // deleteFolder：删除目录 → 重新扫描索引 → 从文件夹多选集合移除
      const ok = await deleteFolder(path)
      if (!ok) alert('删除失败，请检查路径: ' + path)
    }
  }

  return (
    <>
      {/* 多选批量作用域提示（网格多选 / 标签管理行内批量勾选都走这里） */}
      {isBatch && (
        <>
          <div className="flex items-center gap-1.5 px-2 py-1.5 text-[11px] text-blue-300/80">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-400 shrink-0" />
            打标签 / 收藏 / AI 将作用于已选的 {scopePaths.length} 项
          </div>
          <ContextMenuSeparator />
        </>
      )}

      <TagSubMenu
        assignedTags={commonTags}
        availableTags={availableTags.map(t => t.name)}
        scopeCount={scopePaths.length}
        onAdd={tag => { void addTag(tag) }}
        onRemove={removeTag}
      />

      <ContextMenuSeparator />

      {/* 收藏 / 取消收藏：与打标签同作用域（批量时作用于全部选中项） */}
      <ContextMenuItem onSelect={() => { void setFavorite() }}>
        <Heart className={allFavorited ? 'text-red-500' : undefined} fill={allFavorited ? 'currentColor' : 'none'} />
        {allFavorited ? '取消收藏' : '收藏'}{isBatch ? `（${scopePaths.length} 项）` : ''}
      </ContextMenuItem>

      <ContextMenuSeparator />

      {/* AI 自动打标签：与分类同作用域，打开全局 AI 弹窗（Home 顶层渲染） */}
      {validScopePaths.length > 0 && (
        <>
          <ContextMenuItem
            onSelect={() => openAutoTag(isVideo ? 'video' : 'image', validScopePaths)}
            // 紫色点缀：内联 color 避免被菜单项的 focus:text-accent-foreground 覆盖
            style={{ color: '#d8b4fe' }}
            className="focus:bg-purple-500/10"
          >
            <Sparkles className="text-purple-400" />
            AI 自动打标签{validScopePaths.length > 1 ? `（${validScopePaths.length} 项）` : ''}
          </ContextMenuItem>
          <ContextMenuSeparator />
        </>
      )}

      {/* JAV 信息：仅视频（番号从文件名识别，后台抓取元数据）；图片文件夹没有该入口 */}
      {isVideo && (
        <>
          <ContextMenuItem
            onSelect={() => onOpenJav(path)}
            // 红色点缀：与 JAV 设置页的主题色一致
            style={{ color: '#fca5a5' }}
            className="focus:bg-red-500/10"
          >
            <Clapperboard className="text-red-400" />
            JAV 信息
          </ContextMenuItem>
          <ContextMenuSeparator />
        </>
      )}

      <ContextMenuItem onSelect={() => showInExplorer(path, kind === 'folder')}>
        <FolderOpen />
        打开所在位置
      </ContextMenuItem>

      <ContextMenuSeparator />
      <ContextMenuItem variant="destructive" onSelect={() => { void handleDelete() }}>
        <Trash2 />
        删除
      </ContextMenuItem>
    </>
  )
}
