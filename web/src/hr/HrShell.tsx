// Vỏ cho các màn hình chuyển từ HRM: bọc trong .hrm để giao diện HRM (hr.css) không lẫn với phần còn lại của ERP,
// dùng chung kỳ công (PeriodProvider) và thông báo góc màn hình của HRM.
import type { ReactNode } from 'react'
import { PeriodProvider } from './components/Period'
import { Toasts } from './components/ui'
import './hr.css'

export default function HrShell({ children, period }: { children: ReactNode; period?: boolean }) {
  return (
    <div className="hrm">
      <div className="hrm-main">{period ? <PeriodProvider>{children}</PeriodProvider> : children}</div>
      <Toasts />
    </div>
  )
}
