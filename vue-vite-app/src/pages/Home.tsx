import { useState } from 'react'
import { MediaHeader } from '../components/home/MediaHeader'
import { MediaToolbar } from '../components/home/MediaToolbar'
import { MediaGrid } from '../components/home/MediaGrid'
import { ImageLightbox } from '../components/home/ImageLightbox'
import { VideoSourceDialog, bindVideoSourceDialog } from '../components/home/VideoSourceDialog'

export default function HomePage() {
  const [videoSourceOpen, setVideoSourceOpen] = useState(false)
  bindVideoSourceDialog(setVideoSourceOpen)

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
      <VideoSourceDialog open={videoSourceOpen} onClose={() => setVideoSourceOpen(false)} />
    </div>
  )
}
