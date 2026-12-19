import { Suspense, lazy } from 'react'
import type { ComponentType, ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { Spin } from 'antd'
import { configured } from './lib/supabase'
import { useApp } from './context'
import type { Act } from './context'
import { useApp as useProject } from './btc/context'
import { ShellBar } from './components/ShellBar'
import { CONSTRUCTION_PERMS, HR_PERMS } from './modules'
import Login, { ChangePasswordPage, SetupHelp } from './pages/Login'
import Home from './pages/Home'
import { DOCS } from './docs/defs'

// Màn hình tải khi mở tới (chia nhỏ gói web: điện thoại ở công trường mở nhanh hơn)
const L = (f: () => Promise<{ default: ComponentType<any> }>) => lazy(f)
const N = <T extends Record<string, any>>(f: () => Promise<T>, name: keyof T) => lazy(() => f().then((m) => ({ default: m[name] as ComponentType<any> })))
const ComingSoon = L(() => import('./pages/ComingSoon'))
const CatalogHome = L(() => import('./pages/catalog/CatalogHome'))
const Partners = L(() => import('./pages/catalog/Partners'))
const PartnerForm = L(() => import('./pages/catalog/PartnerForm'))
const SimpleCatalog = L(() => import('./pages/catalog/SimpleCatalog'))
const Users = L(() => import('./pages/system/Users'))
const AuditLog = L(() => import('./pages/system/AuditLog'))
// Ban Thi công (chuyển nguyên từ app BTC)
const Dashboard = L(() => import('./btc/pages/Dashboard'))
const Items = L(() => import('./btc/pages/catalog/Items'))
const ProjectTree = L(() => import('./btc/pages/catalog/ProjectTree'))
const SmallCatalogs = L(() => import('./btc/pages/catalog/SmallCatalogs'))
const PoList = L(() => import('./btc/pages/po/PoList'))
const PoForm = L(() => import('./btc/pages/po/PoForm'))
const StockList = L(() => import('./btc/pages/stock/StockList'))
const StockForm = L(() => import('./btc/pages/stock/StockForm'))
const AssetRegister = L(() => import('./btc/pages/assets/AssetRegister'))
const AssetCardForm = L(() => import('./btc/pages/assets/AssetCardForm'))
const AssetVoucherList = L(() => import('./btc/pages/assets/AssetVoucherList'))
const AssetVoucherForm = L(() => import('./btc/pages/assets/AssetVoucherForm'))
const CashList = L(() => import('./btc/pages/cash/CashList'))
const CashForm = L(() => import('./btc/pages/cash/CashForm'))
const StockReport = L(() => import('./btc/pages/reports/StockReport'))
const IssueReport = L(() => import('./btc/pages/reports/IssueReport'))
const ReturnCancelReport = L(() => import('./btc/pages/reports/ReturnCancelReport'))
const SupplyReport = L(() => import('./btc/pages/reports/SupplyReport'))
const CashReport = L(() => import('./btc/pages/reports/CashReport'))
const ProgressReport = L(() => import('./btc/pages/reports/ProgressReport'))
const ProgressUpdate = L(() => import('./btc/pages/progress/ProgressUpdate'))
const FiscalYears = L(() => import('./btc/pages/system/FiscalYears'))
const OpeningBalances = L(() => import('./btc/pages/system/OpeningBalances'))
const Numbering = L(() => import('./btc/pages/system/Numbering'))
const Locks = L(() => import('./btc/pages/system/Locks'))
const PrintPage = L(() => import('./btc/pages/print/PrintPage'))
const DocPrint = L(() => import('./pages/print/DocPrint'))
// Nhân sự (chuyển từ HRM V2.0)
const HrShell = L(() => import('./hr/HrShell'))
const HrHome = L(() => import('./hr/HrHome'))
const NhanVien = L(() => import('./hr/pages/NhanVien'))
const ChamCong = L(() => import('./hr/pages/ChamCong'))
const NghiPhep = L(() => import('./hr/pages/NghiPhep'))
const CuaToi = L(() => import('./hr/pages/CuaToi'))
// Phân hệ nghiệp vụ (v0.4): khung chứng từ chung + trang tổng quan + báo cáo
const DocList = L(() => import('./docs/DocList'))
const DocForm = L(() => import('./docs/DocForm'))
const homes = () => import('./pages/biz/Homes')
const SalesHome = N(homes, 'SalesHome'), DesignHome = N(homes, 'DesignHome'), SettlementHome = N(homes, 'SettlementHome')
const PurchaseHome = N(homes, 'PurchaseHome'), WarehouseHome = N(homes, 'WarehouseHome'), FactoryHome = N(homes, 'FactoryHome')
const reports = () => import('./pages/biz/Reports')
const WhStock = N(reports, 'WhStock'), PurchaseReport = N(reports, 'PurchaseReport'), ProductionReport = N(reports, 'ProductionReport'), SettlementReport = N(reports, 'SettlementReport')
const fin = () => import('./pages/finance/Finance')
const FinanceHome = N(fin, 'FinanceHome'), AccImport = N(fin, 'AccImport'), TrialBalance = N(fin, 'TrialBalance'), Ledger = N(fin, 'Ledger')
const Debts = N(fin, 'Debts'), FinProjects = N(fin, 'ProjectReport'), Accounts = N(fin, 'Accounts')
const Assistant = L(() => import('./pages/ai/Assistant'))
const pay = () => import('./pages/payroll/Payroll')
const PayrollPage = N(pay, 'PayrollPage'), MyPayslips = N(pay, 'MyPayslips')
const NoProject = () => <p style={{ padding: 24, color: '#5B635D' }}>Bạn chưa được giao dự án nào. Nhờ Quản trị tích dự án và quyền ở mục Hệ thống → Người dùng & phân quyền.</p>
const Loading = () => <div style={{ padding: 80, textAlign: 'center' }}><Spin size="large" /></div>

const Denied = () => <main className="page"><div className="card card-pad">Bạn không có quyền xem trang này.</div></main>

/** Chặn trang khi không có quyền (DB cũng chặn lần nữa bằng RLS) */
function Need({ module, act = 'view', admin, any, children }: { module?: string; act?: Act; admin?: boolean; any?: string[]; children: ReactNode }) {
  const { perm, isAdmin } = useApp()
  const ok = admin ? isAdmin : any ? any.some((m) => perm(m, 'view')) : perm(module!, act)
  return ok ? <>{children}</> : <Denied />
}

/** Màn hình Ban Thi công: giữ khung trang của BTC (.content) và yêu cầu có dự án như BTC */
function Btc({ module, any, children }: { module?: string; any?: string[]; children: ReactNode }) {
  const { projectId, isAdmin } = useProject()
  return (
    <Need module={module} any={any}>
      <div className="content">{!projectId && !isAdmin ? <NoProject /> : children}</div>
    </Need>
  )
}

/** Chứng từ của phân hệ mới: /d/<mã> danh sách, /d/<mã>/<id | new> form (quyền Xem; tạo mới cần Sửa) */
function DocRoute({ form }: { form?: boolean }) {
  const { doc = '', id } = useParams()
  const def = DOCS[doc]
  if (!def) return <Navigate to="/" />
  return <Need module={def.module} act={form && id === 'new' ? 'edit' : 'view'}>{form ? <DocForm key={doc + id} def={def} /> : <DocList key={doc} def={def} />}</Need>
}

export default function App() {
  const { session, loading, profile, recovery } = useApp()
  const loc = useLocation()
  if (!configured) return <SetupHelp />
  if (loading) return <Loading />
  if (!session) return <Login />
  if (profile && !profile.active) return <main className="page"><div className="card card-pad">Tài khoản đã ngừng hoạt động. Liên hệ Ban Quản trị hệ thống.</div></main>
  if (profile?.must_change_password || recovery) return <ChangePasswordPage />
  if (loc.pathname === '/') return <Home />
  if (loc.pathname.startsWith('/print/')) return <Suspense fallback={<Loading />}><Routes><Route path="/print/doc/:doc/:id" element={<DocPrint />} /><Route path="/print/:kind/:id" element={<PrintPage />} /></Routes></Suspense>

  return (
    <>
      <ShellBar />
      <Suspense fallback={<Loading />}>
      <Routes>
        {/* Danh mục chung */}
        <Route path="/catalog" element={<Need any={['catalog', 'zone', 'item']}><CatalogHome /></Need>} />
        <Route path="/catalog/partners" element={<Need module="catalog"><Partners /></Need>} />
        <Route path="/catalog/partners/:id" element={<Need module="catalog"><PartnerForm /></Need>} />
        <Route path="/catalog/departments" element={<Need module="catalog"><SimpleCatalog kind="departments" /></Need>} />
        <Route path="/catalog/items" element={<Need module="item"><div className="content"><Items /></div></Need>} />
        <Route path="/catalog/projects" element={<Need module="zone"><div className="content"><ProjectTree /></div></Need>} />
        <Route path="/catalog/small" element={<Need module="item"><div className="content"><SmallCatalogs /></div></Need>} />
        <Route path="/catalog/units" element={<Navigate to="/catalog/small" replace />} />

        {/* Ban Thi công – đúng menu app BTC */}
        <Route path="/thi-cong" element={<Btc any={CONSTRUCTION_PERMS}><Dashboard /></Btc>} />
        <Route path="/po" element={<Btc module="po"><PoList /></Btc>} />
        <Route path="/po/:id" element={<Btc module="po"><PoForm key={loc.pathname} /></Btc>} />
        <Route path="/stock" element={<Btc module="stock"><StockList /></Btc>} />
        <Route path="/stock/:id" element={<Btc module="stock"><StockForm key={loc.pathname + loc.search} /></Btc>} />
        <Route path="/assets" element={<Btc module="asset"><AssetRegister /></Btc>} />
        <Route path="/assets/card/:id" element={<Btc module="asset"><AssetCardForm key={loc.pathname} /></Btc>} />
        <Route path="/assets/vouchers" element={<Btc module="asset"><AssetVoucherList /></Btc>} />
        <Route path="/assets/vouchers/:id" element={<Btc module="asset"><AssetVoucherForm key={loc.pathname + loc.search} /></Btc>} />
        <Route path="/cash" element={<Btc module="cash"><CashList /></Btc>} />
        <Route path="/cash/:id" element={<Btc module="cash"><CashForm key={loc.pathname + loc.search} /></Btc>} />
        <Route path="/progress/update" element={<Btc module="progress"><ProgressUpdate /></Btc>} />
        <Route path="/reports/stock" element={<Btc module="report"><StockReport /></Btc>} />
        <Route path="/reports/issue" element={<Btc module="report"><IssueReport /></Btc>} />
        <Route path="/reports/return-cancel" element={<Btc module="report"><ReturnCancelReport /></Btc>} />
        <Route path="/reports/supply" element={<Btc module="report"><SupplyReport /></Btc>} />
        <Route path="/reports/progress" element={<Btc module="report"><ProgressReport /></Btc>} />
        <Route path="/reports/cash" element={<Btc module="cash"><CashReport /></Btc>} />
        <Route path="/system/years" element={<Btc any={CONSTRUCTION_PERMS}><FiscalYears /></Btc>} />
        <Route path="/system/opening" element={<Btc module="system"><OpeningBalances /></Btc>} />
        <Route path="/system/numbering" element={<Btc module="system"><Numbering /></Btc>} />
        <Route path="/system/locks" element={<Btc module="lock"><Locks /></Btc>} />

        {/* Hành chính – Nhân sự */}
        <Route path="/hr" element={<Need any={HR_PERMS}><HrHome /></Need>} />
        <Route path="/hr/nhan-vien" element={<Need module="hr"><HrShell><NhanVien /></HrShell></Need>} />
        <Route path="/hr/cham-cong" element={<Need module="timesheet"><HrShell period><ChamCong /></HrShell></Need>} />
        <Route path="/hr/nghi-phep" element={<Need module="leave"><HrShell><NghiPhep /></HrShell></Need>} />
        <Route path="/hr/cua-toi" element={<HrShell><CuaToi /></HrShell>} />
        <Route path="/hr/danh-muc/chuc-vu" element={<Need module="hr"><SimpleCatalog key="pos" kind="positions" /></Need>} />
        <Route path="/hr/danh-muc/dia-diem" element={<Need module="hr"><SimpleCatalog key="ws" kind="work_sites" /></Need>} />
        <Route path="/hr/danh-muc/tham-so" element={<Need any={['hr', 'payroll']}><SimpleCatalog key="par" kind="hr_params" /></Need>} />
        <Route path="/hr/luong" element={<Need module="payroll"><PayrollPage /></Need>} />
        <Route path="/hr/phieu-luong" element={<MyPayslips />} />

        {/* Phân hệ nghiệp vụ (v0.4) */}
        <Route path="/d/:doc" element={<DocRoute />} />
        <Route path="/d/:doc/:id" element={<DocRoute form />} />
        <Route path="/sales" element={<Need module="sales"><SalesHome /></Need>} />
        <Route path="/design" element={<Need module="design"><DesignHome /></Need>} />
        <Route path="/settlement" element={<Need module="settlement"><SettlementHome /></Need>} />
        <Route path="/settlement/report" element={<Need module="settlement"><SettlementReport /></Need>} />
        <Route path="/purchase" element={<Need module="purchase"><PurchaseHome /></Need>} />
        <Route path="/purchase/report" element={<Need module="purchase"><PurchaseReport /></Need>} />
        <Route path="/warehouse" element={<Need module="warehouse"><WarehouseHome /></Need>} />
        <Route path="/wh/stock" element={<Need module="warehouse"><WhStock /></Need>} />
        <Route path="/factory" element={<Need module="factory"><FactoryHome /></Need>} />
        <Route path="/production/report" element={<Need module="factory"><ProductionReport /></Need>} />
        <Route path="/finance" element={<Need module="finance"><FinanceHome /></Need>} />
        <Route path="/finance/import" element={<Need module="finance"><AccImport /></Need>} />
        <Route path="/finance/trial-balance" element={<Need module="finance"><TrialBalance /></Need>} />
        <Route path="/finance/ledger" element={<Need module="finance"><Ledger /></Need>} />
        <Route path="/finance/debts" element={<Need module="finance"><Debts /></Need>} />
        <Route path="/finance/projects" element={<Need module="finance"><FinProjects /></Need>} />
        <Route path="/finance/accounts" element={<Need module="finance"><Accounts /></Need>} />
        <Route path="/ai" element={<Need module="ai"><Assistant /></Need>} />

        {/* Quản trị hệ thống */}
        <Route path="/system/users" element={<Need admin><Users /></Need>} />
        <Route path="/system/log" element={<Need module="audit"><AuditLog /></Need>} />
        <Route path="/m/:key" element={<ComingSoon />} />
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
      </Suspense>
    </>
  )
}
