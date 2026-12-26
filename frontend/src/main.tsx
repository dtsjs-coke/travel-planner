import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { installBackGuard } from './lib/backGuard.ts'
import { registerServiceWorker } from './lib/registerServiceWorker.ts'

registerServiceWorker()
installBackGuard()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
