import { motion } from 'framer-motion'
import { Image as ImageIcon } from 'lucide-react'
import { getThumbnailUrl, type ImageItem, type MediaFile } from '../../lib/media-adapter'

export function ImageCard({ image, onClick }: { image: ImageItem; onClick: () => void }) {
  const thumbnailUrl = getThumbnailUrl(image as unknown as MediaFile)

  return (
    <motion.div
      className="group cursor-pointer"
      onClick={onClick}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      whileHover={{ y: -2 }}
      transition={{ duration: 0.25 }}
    >
      <div className="relative rounded-xl overflow-hidden bg-neutral-800" style={{ aspectRatio: '16/9' }}>
        <img
          src={thumbnailUrl}
          alt={image.title}
          className="w-full h-full object-cover"
          loading="lazy"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/30 via-transparent to-transparent" />
        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors duration-200 flex items-center justify-center">
          <motion.div
            initial={{ opacity: 0, scale: 0.8 }}
            whileHover={{ opacity: 1, scale: 1 }}
            className="opacity-0 group-hover:opacity-100 transition-opacity w-10 h-10 rounded-full bg-black/40 backdrop-blur-sm flex items-center justify-center"
          >
            <ImageIcon className="w-5 h-5 text-white" />
          </motion.div>
        </div>
      </div>
      <div className="mt-2 px-0.5">
        <h3 className="text-[13px] font-medium text-white/90 line-clamp-1 group-hover:text-white transition-colors">{image.title}</h3>
        <p className="text-[11px] text-white/40 mt-0.5">{image.author}</p>
      </div>
    </motion.div>
  )
}
