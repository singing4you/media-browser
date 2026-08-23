// Media Gallery Configuration
// 媒体画廊配置

// API Configuration
// 动态获取API地址，支持外部设备访问
const getApiBase = () => {
  const hostname = window.location.hostname
  return `http://${hostname}:3002`
}

export const API_BASE = getApiBase()

// Number of images to preload before and after current image in lightbox
export const IMAGE_PRELOAD_COUNT = 20

// Determine if we should only show compressed images (no originals)
const getCompressedOnly = () => {
  try {
    // Read from meta tag or query param; defaults to false
    const meta = document.querySelector('meta[name="compressed-images"]')
    if (meta) return meta.getAttribute('content') === 'true'
  } catch {}
  return false
}
export const USE_COMPRESSED_ONLY = getCompressedOnly()
