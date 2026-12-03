import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// 部署后，旧页面里懒加载的是旧 hash 的 chunk（已被新构建删掉），import 失败会整页白屏。
// 自动刷新一次拿到新 index.html；10s 内不重复刷，防止 chunk 真的坏了时死循环。
const CHUNK_RELOAD_KEY = 'selftend_chunk_reload_at'
window.addEventListener('vite:preloadError', (event) => {
  let last = 0
  try { last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0) } catch { /* 隐私模式等 */ }
  if (Date.now() - last < 10_000) return
  try { sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now())) } catch { /* ignore */ }
  event.preventDefault()
  window.location.reload()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
