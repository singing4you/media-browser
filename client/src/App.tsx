import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { MediaProvider } from './lib/MediaContext'
import HomePage from './pages/Home'
import WatchPage from './pages/Watch'

// function App() {
//   return React.createElement(
//     'div',                          // 标签名
//     { className: 'app' },           // 属性
//     React.createElement('h1', null, '标题'),  // 子节点 1
//     React.createElement('p', null, '内容')    // 子节点 2
//   );
// }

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
