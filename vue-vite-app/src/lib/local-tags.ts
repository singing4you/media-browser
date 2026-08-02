const STORAGE_KEY = 'mediatube-local-tags'

export interface LocalTagMap {
  [videoPath: string]: string[]
}

export function loadLocalTags(): LocalTagMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

export function saveLocalTags(tagMap: LocalTagMap): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tagMap))
}

export function getTagsForVideo(videoPath: string): string[] {
  const tagMap = loadLocalTags()
  return tagMap[videoPath] || []
}

export function setTagsForVideo(videoPath: string, tags: string[]): void {
  const tagMap = loadLocalTags()
  if (tags.length === 0) {
    delete tagMap[videoPath]
  } else {
    tagMap[videoPath] = tags
  }
  saveLocalTags(tagMap)
}

export function addTagToVideo(videoPath: string, tag: string): string[] {
  const tags = getTagsForVideo(videoPath)
  if (!tags.includes(tag)) {
    tags.push(tag)
    setTagsForVideo(videoPath, tags)
  }
  return tags
}

export function removeTagFromVideo(videoPath: string, tag: string): string[] {
  const tags = getTagsForVideo(videoPath).filter(t => t !== tag)
  setTagsForVideo(videoPath, tags)
  return tags
}

export function getAllUniqueTags(): string[] {
  const tagMap = loadLocalTags()
  const tagSet = new Set<string>()
  for (const tags of Object.values(tagMap)) {
    for (const t of tags) {
      tagSet.add(t)
    }
  }
  return Array.from(tagSet).sort()
}

export function getVideosWithTag(tag: string): string[] {
  const tagMap = loadLocalTags()
  const paths: string[] = []
  for (const [path, tags] of Object.entries(tagMap)) {
    if (tags.includes(tag)) {
      paths.push(path)
    }
  }
  return paths
}

export function removeTagFromAll(tagName: string): void {
  const tagMap = loadLocalTags()
  for (const [path, tags] of Object.entries(tagMap)) {
    const filtered = tags.filter(t => t !== tagName)
    if (filtered.length === 0) {
      delete tagMap[path]
    } else {
      tagMap[path] = filtered
    }
  }
  saveLocalTags(tagMap)
}

export function renameTagForAll(oldName: string, newName: string): void {
  const tagMap = loadLocalTags()
  for (const [path, tags] of Object.entries(tagMap)) {
    if (tags.includes(oldName)) {
      const updated = tags.map(t => t === oldName ? newName : t)
      tagMap[path] = updated
    }
  }
  saveLocalTags(tagMap)
}
