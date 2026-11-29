import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { MediaProvider } from './lib/MediaContext'
import HomePage from './pages/Home'
import WatchPage from './pages/Watch'
import './index.css'

// 每个组件都是一个函数（或类），它们最终都会返回 HTML 标签（或另一个函数）。

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <MediaProvider>
        <Routes>
          {/* "当用户访问网站根目录（/）时，在页面上显示 <HomePage /> 这个组件" */}
          <Route path="/" element={<HomePage />} />   
          <Route path="/watch/:id" element={<WatchPage />} />
        </Routes>
      </MediaProvider>
    </BrowserRouter>
  </StrictMode>
)