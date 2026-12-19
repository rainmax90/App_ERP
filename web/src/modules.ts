// Danh sách phân hệ: KHAI BÁO MỘT NƠI. Trang chủ, thanh trên cùng (tab + menu con), tìm kiếm đều đọc từ đây.
// Mã quyền (perm) trùng modules.code trong cơ sở dữ liệu (001_core.sql, 002_construction.sql, 004_hr.sql).
// ready = false: phân hệ chưa làm, bấm vào hiện trang "Đang xây dựng".

export type Need = [module: string, act: 'view' | 'edit' | 'delete' | 'approve'] | 'admin'
export type Tab = { label: string; path?: string; need?: Need; children?: Tab[] }
export type ModuleDef = {
  key: string
  name: string
  group: string
  icon: string          // đường vẽ SVG (24×24)
  path: string
  ready: boolean
  need?: Need           // quyền để thấy phân hệ (mặc định: Xem ở chính mã key)
  anyOf?: string[]      // hoặc: có Xem ở BẤT KỲ mã nào trong danh sách
  projectBar?: boolean  // hiện thanh chọn Dự án / Năm (phân hệ theo dự án)
  tabs?: Tab[]
}

export const GROUPS = [
  'Ban KTKT & Đấu thầu',
  'Ban Thi công',
  'Vật tư & Sản xuất',
  'Tài chính – Kế toán',
  'Hành chính – Nhân sự',
  'Quản trị hệ thống',
]

const I = {
  bid: 'M6 3h9l5 5v13H6zM14 3v6h6M9 13h6M9 17h6',
  ruler: 'M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3',
  build: 'M3 20h18M5 20V9l7-5 7 5v11M9 20v-6h6v6',
  money: 'M3 6h18v12H3zM12 9a3 3 0 100 6 3 3 0 000-6',
  truck: 'M2 7h12v9H2zM14 10h4l3 3v3h-7M6 19a2 2 0 100-4 2 2 0 000 4M17 19a2 2 0 100-4 2 2 0 000 4',
  box: 'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10',
  factory: 'M3 21V10l6 4v-4l6 4V5h6v16z',
  ledger: 'M5 3h12a2 2 0 012 2v16H7a2 2 0 01-2-2zM9 7h6M9 11h6',
  users: 'M9 11a3 3 0 100-6 3 3 0 000 6M3 20a6 6 0 0112 0M16 5a3 3 0 010 6M18 14a5 5 0 013 6',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  key: 'M15 7a4 4 0 11-3.5 6L4 20.5V17h3v-3h3l1.5-1.5A4 4 0 0115 7z',
  spark: 'M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2zM19 15l1 2 2 1-2 1-1 2-1-2-2-1 2-1z',
  log: 'M12 7v5l3 2M12 21a9 9 0 100-18 9 9 0 000 18',
}

// Danh mục chung: gồm cả danh mục của Ban Thi công (vật tư, dự án – vị trí – hạng mục, tổ đội, lý do hủy, chi phí, kho)
const CATALOG_TABS: Tab[] = [
  { label: 'Tổng quan', path: '/catalog' },
  { label: 'Khách hàng & NCC', path: '/catalog/partners', need: ['catalog', 'view'] },
  { label: 'Dự án, vị trí, hạng mục', path: '/catalog/projects', need: ['zone', 'view'] },
  { label: 'Danh mục vật tư', path: '/catalog/items', need: ['catalog', 'view'] },
  { label: 'Phòng ban', path: '/catalog/departments', need: ['catalog', 'view'] },
  { label: 'Danh mục khác', path: '/catalog/small', need: ['catalog', 'view'] },
]

// Ban Thi công: giữ đúng menu app BTC
const CONSTRUCTION_TABS: Tab[] = [
  { label: 'Tổng quan', path: '/thi-cong' },
  { label: 'Danh mục', children: [
    { label: 'Danh mục vật tư', path: '/catalog/items', need: ['catalog', 'view'] },
    { label: 'Dự án, vị trí, hạng mục', path: '/catalog/projects', need: ['zone', 'view'] },
    { label: 'Danh mục khác', path: '/catalog/small', need: ['catalog', 'view'] },
  ] },
  { label: 'Cấp vật tư (PO)', path: '/po', need: ['po', 'view'] },
  { label: 'Kho dự án', need: ['stock', 'view'], children: [
    { label: '1. Nhập kho dự án', path: '/stock?type=NK' },
    { label: '2. Xuất thi công', path: '/stock?type=XK' },
    { label: '3. Trả lại kho dự án', path: '/stock?type=TL' },
    { label: '4. Trả kho tổng', path: '/stock?type=TT' },
    { label: '5. Xuất hủy', path: '/stock?type=XH' },
    { label: 'Tất cả phiếu', path: '/stock' },
  ] },
  { label: 'Tài sản & CCDC', need: ['asset', 'view'], children: [
    { label: 'Sổ tài sản & CCDC', path: '/assets' },
    { label: 'Phiếu bàn giao TS, CCDC', path: '/assets/vouchers' },
  ] },
  { label: 'Tiến độ thi công', path: '/progress/update', need: ['progress', 'view'] },
  { label: 'Quỹ tiền mặt', path: '/cash', need: ['cash', 'view'] },
  { label: 'Báo cáo', need: ['report', 'view'], children: [
    { label: 'Tồn kho dự án & thẻ kho', path: '/reports/stock' },
    { label: 'Xuất thi công theo vị trí', path: '/reports/issue' },
    { label: 'Tổng trả lại & hủy', path: '/reports/return-cancel' },
    { label: 'Tiến độ cấp hàng', path: '/reports/supply' },
    { label: 'Tiến độ thi công', path: '/reports/progress' },
    { label: 'Sổ quỹ & chi phí', path: '/reports/cash', need: ['cash', 'view'] },
  ] },
  { label: 'Hệ thống', children: [
    { label: 'Năm tài chính', path: '/system/years' },
    { label: 'Số dư đầu kỳ', path: '/system/opening', need: ['system', 'view'] },
    { label: 'Đánh số phiếu', path: '/system/numbering', need: ['system', 'view'] },
    { label: 'Khóa sổ', path: '/system/locks', need: ['lock', 'view'] },
    { label: 'Nhật ký', path: '/system/log', need: ['system', 'view'] },
    { label: 'Người dùng & phân quyền', path: '/system/users', need: 'admin' },
  ] },
]
// Hành chính – Nhân sự: theo menu app HRM V2.0 (đợt 1, chưa có phần lương)
const HR_TABS: Tab[] = [
  { label: 'Tổng quan', path: '/hr' },
  { label: 'Hồ sơ nhân viên', path: '/hr/nhan-vien', need: ['hr', 'view'] },
  { label: 'Chấm công & tăng ca', path: '/hr/cham-cong', need: ['timesheet', 'view'] },
  { label: 'Nghỉ phép & công tác', path: '/hr/nghi-phep', need: ['leave', 'view'] },
  { label: 'Danh mục', children: [
    { label: 'Chức vụ', path: '/hr/danh-muc/chuc-vu', need: ['hr', 'view'] },
    { label: 'Địa điểm làm việc', path: '/hr/danh-muc/dia-diem', need: ['hr', 'view'] },
    { label: 'Tham số (phép năm)', path: '/hr/danh-muc/tham-so', need: ['hr', 'view'] },
    { label: 'Phòng ban (Danh mục chung)', path: '/catalog/departments', need: ['catalog', 'view'] },
  ] },
  { label: 'Của tôi', path: '/hr/cua-toi' },
]
export const HR_PERMS = ['hr', 'hr_private', 'timesheet', 'leave']

export const CONSTRUCTION_PERMS = ['zone', 'po', 'stock', 'asset', 'cash', 'progress', 'report', 'lock']

export const MODULES: ModuleDef[] = [
  { key: 'sales', name: 'Kinh doanh & Đấu thầu', group: 'Ban KTKT & Đấu thầu', icon: I.bid, path: '/m/sales', ready: false },
  { key: 'design', name: 'Thiết kế – BOQ', group: 'Ban KTKT & Đấu thầu', icon: I.ruler, path: '/m/design', ready: false },
  { key: 'construction', name: 'Thi công', group: 'Ban Thi công', icon: I.build, path: '/thi-cong', ready: true, anyOf: CONSTRUCTION_PERMS, projectBar: true, tabs: CONSTRUCTION_TABS },
  { key: 'settlement', name: 'Thanh quyết toán', group: 'Ban Thi công', icon: I.money, path: '/m/settlement', ready: false },
  { key: 'purchase', name: 'Mua hàng – XNK', group: 'Vật tư & Sản xuất', icon: I.truck, path: '/m/purchase', ready: false },
  { key: 'warehouse', name: 'Tổng kho', group: 'Vật tư & Sản xuất', icon: I.box, path: '/m/warehouse', ready: false },
  { key: 'factory', name: 'Nhà máy', group: 'Vật tư & Sản xuất', icon: I.factory, path: '/m/factory', ready: false },
  { key: 'finance', name: 'Công nợ – Kế toán', group: 'Tài chính – Kế toán', icon: I.ledger, path: '/m/finance', ready: false },
  { key: 'hr', name: 'Nhân sự', group: 'Hành chính – Nhân sự', icon: I.users, path: '/hr', ready: true, anyOf: HR_PERMS, tabs: HR_TABS },
  { key: 'catalog', name: 'Danh mục chung', group: 'Quản trị hệ thống', icon: I.list, path: '/catalog', ready: true, anyOf: ['catalog', 'zone'], tabs: CATALOG_TABS },
  { key: 'users', name: 'Người dùng & phân quyền', group: 'Quản trị hệ thống', icon: I.key, path: '/system/users', ready: true, need: 'admin' },
  { key: 'ai', name: 'Trợ lý AI', group: 'Quản trị hệ thống', icon: I.spark, path: '/m/ai', ready: false },
  { key: 'system', name: 'Nhật ký hệ thống', group: 'Quản trị hệ thống', icon: I.log, path: '/system/log', ready: true },
]

export const moduleByKey = (k?: string) => MODULES.find((m) => m.key === k)

const flat = (tabs: Tab[] = []): Tab[] => tabs.flatMap((t) => (t.children ? flat(t.children) : [t]))
const bare = (p?: string) => (p || '').split('?')[0]
const hit = (path: string, p?: string) => !!p && (path === bare(p) || path.startsWith(bare(p) + '/'))

/** Phân hệ của một đường dẫn: ưu tiên phân hệ có đường dẫn gốc khớp (vd. /catalog/... thuộc Danh mục chung), sau đó tới tab. */
export function moduleOfPath(path: string): ModuleDef | undefined {
  if (path.startsWith('/m/')) return moduleByKey(path.split('/')[2])
  const byRoot = MODULES.filter((m) => hit(path, m.path)).sort((a, b) => b.path.length - a.path.length)[0]
  if (byRoot) return byRoot
  return MODULES.find((m) => flat(m.tabs).some((t) => hit(path, t.path)))
}

/** Tab (cấp 1) đang mở của phân hệ */
export function activeTab(m: ModuleDef | undefined, path: string, search: string): Tab | undefined {
  if (!m?.tabs) return
  const full = path + search
  const score = (t: Tab): number => {
    const leaves = t.children ? flat(t.children) : [t]
    return Math.max(0, ...leaves.map((l) => (l.path === full ? 1000 : hit(path, l.path) ? bare(l.path).length : 0)))
  }
  return [...m.tabs].sort((a, b) => score(b) - score(a)).find((t) => score(t) > 0)
}
