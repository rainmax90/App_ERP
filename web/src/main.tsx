import { StrictMode, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { App as AntApp, ConfigProvider } from 'antd'
import viVN from 'antd/locale/vi_VN'
import 'dayjs/locale/vi'
import dayjs from 'dayjs'
import customParseFormat from 'dayjs/plugin/customParseFormat'
import { AppProvider } from './context'
import { AppProvider as ProjectProvider, LookupProvider } from './btc/context'
import App from './App'
import './index.css'

dayjs.extend(customParseFormat)
dayjs.locale('vi')

// Ctrl+K: nhảy tới ô "Hỏi, tìm hoặc ra lệnh" ở bất kỳ màn hình nào
function CtrlK() {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        const el = (document.getElementById('global-search') || document.getElementById('global-search-bar')) as HTMLInputElement | null
        if (el) { e.preventDefault(); el.focus() }
      }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])
  return null
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ConfigProvider locale={viVN} theme={{ token: { colorPrimary: '#1F6B37', colorLink: '#1F6B37', colorError: '#C62F28', borderRadius: 8, fontFamily: "'Be Vietnam Pro', system-ui, sans-serif" } }}>
      <AntApp>
        <BrowserRouter>
          <AppProvider>
            <ProjectProvider>
              <LookupProvider>
                <CtrlK />
                <App />
              </LookupProvider>
            </ProjectProvider>
          </AppProvider>
        </BrowserRouter>
      </AntApp>
    </ConfigProvider>
  </StrictMode>,
)
