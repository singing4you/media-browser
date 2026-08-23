import { MediaHeader } from '../components/home/MediaHeader'
import { MediaToolbar } from '../components/home/MediaToolbar'
import { MediaGrid } from '../components/home/MediaGrid'
import { ImageLightbox } from '../components/home/ImageLightbox'

export default function HomePage() {
  return (
    <div className="bg-[#0f0f0f] text-white min-h-screen">
      <MediaHeader />
      <main className="overflow-y-auto custom-scrollbar">
        <MediaToolbar />
        <div className="p-4 md:p-6 max-w-[2200px]">
          <MediaGrid />
        </div>
      </main>
      <ImageLightbox />
    </div>
  )
}
