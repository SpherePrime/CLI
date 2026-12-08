import React from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/inter/cyrillic-400.css'
import '@fontsource/inter/cyrillic-500.css'
import '@fontsource/inter/cyrillic-600.css'
import '@fontsource/inter/cyrillic-700.css'
import '@fontsource/ibm-plex-sans/400.css'
import '@fontsource/ibm-plex-sans/500.css'
import '@fontsource/ibm-plex-sans/600.css'
import '@fontsource/ibm-plex-sans/cyrillic-400.css'
import '@fontsource/ibm-plex-sans/cyrillic-500.css'
import '@fontsource/jetbrains-mono/400.css'
import './styles/global.css'
import './styles/brand.css'
import './styles/composer.css'
import './styles/files.css'
import './styles/tasks.css'
import './styles/browser.css'
import './styles/motion.css'
import './styles/welcome.css'
import './styles/navigation.css'
import './styles/workbench.css'
import './styles/context.css'
import './styles/polish.css'
import './styles/responsive-layout.css'
import './styles/shell.css'
import './styles/dictation.css'
import './styles/design/index.css'
import './styles/glass/index.css'
import './styles/max-reasoning.css'
import './styles/loading-state.css'
import './features/auth/auth-gate.css'

async function start() {
  if (import.meta.env.VITE_NATIVE_HOST === 'true') {
    const { installNativeHost } = await import('./host/installNativeHost')
    await installNativeHost()
  } else if (import.meta.env.VITE_PREVIEW_HOST === 'true') {
    const { installPreviewHost } = await import('./host/installPreviewHost')
    installPreviewHost()
  }
  createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  )
}

void start().catch((error) => {
  const root = document.getElementById('root')!
  root.textContent = error instanceof Error ? error.message : String(error)
  root.setAttribute('role', 'alert')
})
