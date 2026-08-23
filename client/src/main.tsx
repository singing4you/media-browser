import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

//  每个组件都是一个函数（或类），它们最终都会返回 HTML 标签（或另一个函数）。

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// 理论上的 JS 代码（逻辑等价）
// createRoot(document.getElementById('root')).render(
//   React.createElement(
//     StrictMode,           // 第一个参数：组件本身
//     null,                 // 第二个参数：props（没有属性）
//     React.createElement(App, null)  // 第三个参数：子组件
//   )
// );

// 执行顺序（从外到内）
// 1. App() 执行
//    ↓ 返回 <BrowserRouter>
// 2. BrowserRouter() 执行
//    ↓ 返回 <MediaProvider>
// 3. MediaProvider() 执行
//    ↓ 返回 <Routes>
// 4. Routes() 执行
//    ↓ 返回 <Route>（根据当前 URL 匹配）
// 5. Route() 执行
//    ↓ 返回 element={<HomePage />} 或 <WatchPage />
// 6. HomePage() 或 WatchPage() 执行
//    ↓ 返回 HTML 标签（如 <div>、<h1>）
// 7. 返回 HTML 标签（'div'、'h1' 等字符串）
//    ↓ 递归结束，生成完整的虚拟 DOM 树