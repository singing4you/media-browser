import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { MediaProvider } from './lib/MediaContext'
import HomePage from './pages/Home'
import WatchPage from './pages/Watch'

function App() {
  return (
    <BrowserRouter>
      <MediaProvider>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/watch/:id" element={<WatchPage />} />
        </Routes>
      </MediaProvider>
    </BrowserRouter>
  )
}

export default App
