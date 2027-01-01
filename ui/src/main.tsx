import { createRoot } from 'react-dom/client'
import { BrowserRouter, MemoryRouter } from 'react-router'
import './index.css'
import App from './App.tsx'
import { initDataSource, refreshOnReturn } from './lib/data'
import { followLight } from './lib/plate-light'

// Boot the data source BEFORE first render: tries the live RealMemory API
// (?api= → localStorage → http://127.0.0.1:9333), then a persisted import,
// then the demo simulation. Async — the graph hot-swaps via dataVersion.
void initDataSource()
refreshOnReturn()
followLight()

// A static demo build (VITE_ROUTER=memory) keeps routes in memory, so it works
// from any path and never changes the host page's address.
const Router = import.meta.env.VITE_ROUTER === 'memory' ? MemoryRouter : BrowserRouter

createRoot(document.getElementById('root')!).render(
  <Router>
    <App />
  </Router>,
)
