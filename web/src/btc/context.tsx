// Ngữ cảnh của Ban Thi công (chuyển từ app BTC): dự án đang chọn, năm tài chính, danh mục tra cứu.
// Tài khoản, quyền (dấu tích) lấy từ khung ERP (web/src/context.tsx) – không nạp lại lần hai.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import dayjs from 'dayjs'
import type { Dayjs } from 'dayjs'
import type { Session } from '@supabase/supabase-js'
import { sb, q, fetchAll } from './lib/supabase'
import { buildZoneTree } from './lib/tree'
import type { ZoneTree } from './lib/tree'
import type { Act } from './lib/constants'
import { useApp as useErp } from '../context'

type Ctx = {
  session: Session | null
  profile: any
  isAdmin: boolean
  myProjects: string[]     // dự án được làm việc
  perms: Record<string, Partial<Record<Act, boolean>>>   // dấu tích theo phân hệ
  projects: any[]          // dự án được phân quyền (Quản trị: tất cả)
  allProjects: any[]
  projectId: string | null
  project: any
  setProjectId: (id: string) => void
  perm: (module: string, act: Act) => boolean   // có dấu tích (Quản trị: luôn có). DB kiểm lại lần nữa.
  reload: () => Promise<void>
  loading: boolean
  years: number[]          // năm tài chính đã tạo
  year: number             // năm đang chọn: danh sách, báo cáo, phiếu mới chỉ trong năm này
  setYear: (y: number) => void
  recovery: boolean
  endRecovery: () => void
}
const AppCtx = createContext<Ctx>(null as any)
export const useApp = () => useContext(AppCtx)

export function AppProvider({ children }: { children: ReactNode }) {
  const erp = useErp()
  const [allProjects, setAllProjects] = useState<any[]>([])
  const [projectId, setPid] = useState<string | null>(localStorage.getItem('projectId'))
  const [years, setYears] = useState<number[]>([])
  const [yearSel, setYearSel] = useState<number>(Number(localStorage.getItem('fiscalYear')) || dayjs().year())
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    if (!erp.session) { setLoading(false); return }
    const [pr, fy] = await Promise.all([
      q(sb.from('projects').select('*').order('code')).catch(() => []),
      q(sb.from('fiscal_years').select('year').order('year')).catch(() => []),
    ])
    setAllProjects(pr); setYears(fy.map((x: any) => x.year)); setLoading(false)
  }, [erp.session])
  useEffect(() => { load() }, [load])
  const reload = useCallback(async () => { await Promise.all([erp.reload(), load()]) }, [erp.reload, load])

  const { isAdmin, myProjects } = erp
  const projects = isAdmin ? allProjects.filter((p) => p.active) : allProjects.filter((p) => p.active && myProjects.includes(p.id))
  const pid = projects.some((p) => p.id === projectId) ? projectId : projects[0]?.id ?? null
  const project = projects.find((p) => p.id === pid) || null
  const setProjectId = (id: string) => { localStorage.setItem('projectId', id); setPid(id) }
  // Năm đang chọn phải là năm đã tạo; chưa chọn thì lấy năm hiện tại (hoặc năm cuối)
  const year = years.includes(yearSel) ? yearSel : years.includes(dayjs().year()) ? dayjs().year() : years[years.length - 1] ?? dayjs().year()
  const setYear = (y: number) => { localStorage.setItem('fiscalYear', String(y)); setYearSel(y) }

  return (
    <AppCtx.Provider value={{
      session: erp.session, profile: erp.profile, isAdmin, myProjects, perms: erp.perms as any, projects, allProjects, projectId: pid, project,
      setProjectId, perm: erp.perm, reload, years, year, setYear, loading: loading || erp.loading, recovery: erp.recovery, endRecovery: erp.endRecovery,
    }}>
      {children}
    </AppCtx.Provider>
  )
}

// ---------- Năm tài chính (v3.0) ----------
/** Ngày mặc định cho phiếu mới: hôm nay nếu thuộc năm đang chọn, không thì 01/01 của năm đó */
export const yearDefaultDate = (y: number) => (dayjs().year() === y ? dayjs() : dayjs(`${y}-01-01`))
/** Ô chọn ngày chỉ cho chọn trong năm y */
export const outsideYear = (y: number) => (d: Dayjs) => !!d && d.year() !== y
/**
 * Khoảng ngày lọc của danh sách / báo cáo, theo năm đang chọn.
 * Năm hiện tại: dùng khoảng mặc định của màn hình (cắt trong năm); năm khác: cả năm. Đổi năm thì đặt lại.
 * Trả về [khoảng, đặt khoảng, hàm chặn ngày ngoài năm cho RangePicker].
 */
export function useYearRange(def: () => [Dayjs, Dayjs] | null) {
  const { year } = useApp()
  const make = (): [Dayjs, Dayjs] => {
    const s = dayjs(`${year}-01-01`), e = dayjs(`${year}-12-31`)
    const d = dayjs().year() === year ? def() : null
    if (!d) return [s, e]
    return [d[0].isBefore(s) ? s : d[0], d[1].isAfter(e) ? e : d[1]]
  }
  const [range, setRange] = useState<any>(make)
  const [forYear, setForYear] = useState(year)
  if (forYear !== year) { setForYear(year); setRange(make()) }
  return [range, setRange, outsideYear(year)] as const
}

// ---------- Danh mục tra cứu (nạp một lần, có nút tải lại) ----------
type Lookups = {
  units: any[]; crews: any[]; reasons: any[]; expenseCats: any[]; warehouses: any[]; items: any[]
  zones: any[]; workItems: any[]; profiles: any[]
  unitName: (id: string) => string; itemById: (id: string) => any; userName: (id: string) => string
  itemLabel: (id: string) => string        // 'MÃ – Tên (ĐVT)' dùng trong thông báo
  zoneById: (id: string) => any; wiById: (id: string) => any
  tree: ZoneTree                          // cây vị trí nhiều cấp của dự án đang chọn
  reload: () => Promise<void>; ready: boolean
}
const LookCtx = createContext<Lookups>(null as any)
export const useLookups = () => useContext(LookCtx)

export function LookupProvider({ children }: { children: ReactNode }) {
  const { projectId, session } = useApp()
  const [s, setS] = useState<any>({ units: [], crews: [], reasons: [], expenseCats: [], warehouses: [], items: [], zones: [], workItems: [], profiles: [], ready: false })

  const reload = useCallback(async () => {
    if (!session) return
    const [units, crews, reasons, expenseCats, warehouses, items, profiles] = await Promise.all([
      q(sb.from('units').select('*').order('code')),
      q(sb.from('crews').select('*').order('code')),
      q(sb.from('cancel_reasons').select('*').order('code')),
      q(sb.from('expense_categories').select('*').order('code')),
      q(sb.from('warehouses').select('*').order('code')),
      q(sb.from('items').select('*').order('code').limit(10000)),
      q(sb.from('profiles').select('id, full_name, email, active, is_admin')),
    ])
    let zones: any[] = [], workItems: any[] = []
    if (projectId) {
      // Chung cư có thể vài nghìn hạng mục: lấy theo trang, lọc theo dự án qua bảng zones
      zones = await fetchAll(() => sb.from('zones').select('*').eq('project_id', projectId).order('sort').order('code').order('id'))
      if (zones.length) workItems = (await fetchAll(() => sb.from('work_items').select('*, zones!inner(project_id)').eq('zones.project_id', projectId).order('sort').order('code').order('id')))
        .map((w: any) => { delete w.zones; return w })
    }
    setS({ units, crews, reasons, expenseCats, warehouses, items, zones, workItems, profiles, ready: true })
  }, [projectId, session])

  useEffect(() => { reload() }, [reload])

  const byId = (arr: any[]) => { const m = new Map(arr.map((x) => [x.id, x])); return (id: string) => m.get(id) }
  const unitMap = byId(s.units), itemMap = byId(s.items), userMap = byId(s.profiles), zoneMap = byId(s.zones), wiMap = byId(s.workItems)
  const tree = useMemo(() => buildZoneTree(s.zones, s.workItems), [s.zones, s.workItems])
  const value: Lookups = {
    ...s, reload, tree,
    unitName: (id) => unitMap(id)?.name ?? '',
    itemById: itemMap,
    itemLabel: (id) => { const i = itemMap(id); return i ? `${i.code} – ${i.name} (${unitMap(i.unit_id)?.name ?? ''})` : '' },
    userName: (id) => { const u = userMap(id); return u ? u.full_name || u.email : '' },
    zoneById: zoneMap, wiById: wiMap,
  }
  return <LookCtx.Provider value={value}>{children}</LookCtx.Provider>
}
