// Khai báo một loại chứng từ / hồ sơ cho bộ khung dùng chung (DocList + DocForm).
// Mỗi phân hệ mới chỉ cần khai báo ở docs/defs.tsx – không viết màn hình riêng.
import type { ReactNode } from 'react'
import type { Fact } from '../components/templates'

export type FType = 'text' | 'textarea' | 'qty' | 'money' | 'num' | 'pct' | 'date' | 'select' | 'bool' | 'ref'
export type Rec = Record<string, any>

export type FieldDef = {
  name: string
  label: string
  type?: FType                       // mặc định text
  required?: boolean
  options?: [string, string][]       // select: [giá trị, nhãn]
  ref?: string                       // ref: bảng danh mục (docs/lookup.ts)
  refFilter?: (row: any, rec: Rec) => boolean
  list?: boolean                     // hiện cột ở danh sách
  width?: number
  wide?: boolean                     // chiếm cả hàng trong form
  readOnly?: boolean | ((rec: Rec) => boolean)
  show?: (rec: Rec) => boolean
  hint?: string
  /** Khi đổi giá trị: trả về các ô khác cần đổi theo (vd. chọn vật tư → đơn vị tính) */
  onPick?: (value: any, row: any, rec: Rec) => Rec | void
}

export type LinesDef = {
  table: string
  fk: string
  title: string
  fields: FieldDef[]
  amount?: { qty: string; price: string; decimals?: 0 | 2; label?: string }   // thành tiền = làm tròn(qty × giá) – khớp cột sinh trong CSDL
  editable: string[]                 // trạng thái chứng từ cho sửa dòng
  excel?: boolean                    // cho nhập / xuất dòng bằng Excel
  computed?: string[]                // cột CSDL tự tính, không gửi lên
}

export type StatusDef = { key: string; label: string; color: 'green' | 'grey' | 'red' | 'amber' }
export type FlowDef = {
  from: string[]; to: string; label: string; act: 'edit' | 'approve'; danger?: boolean
  confirm?: string
  check?: (rec: Rec, lines: Rec[]) => string | null     // lỗi thì không cho chuyển
  ask?: FieldDef[]                                        // hỏi thêm khi chuyển (vd. giá trị CĐT duyệt)
}

export type Ctx = { perm: (m: string, a: any) => boolean; projectId: string | null; isAdmin: boolean; userId?: string; reload: () => void; nav: (to: string) => void }
export type ActionDef = { label: ReactNode; run: () => void | Promise<void>; show?: boolean; primary?: boolean; danger?: boolean }

export type DocDef = {
  key: string                        // đường dẫn /d/<key>
  table: string
  module: string                     // mã quyền
  title: string                      // tiêu đề danh sách
  noun: string                       // tên một chứng từ (vd. "báo giá")
  sub?: string
  projectScoped?: boolean            // có cột project_id, lọc theo dự án
  statuses: StatusDef[]              // [] = hồ sơ không có trạng thái
  editable: string[]                 // trạng thái còn sửa được
  freeStatus?: boolean               // đổi trạng thái tự do bằng ô chọn (vd. giai đoạn dự án tiềm năng)
  flow?: FlowDef[]
  numbered?: boolean                 // có cột "no" do CSDL đánh số (mặc định có)
  header: FieldDef[]
  lines?: LinesDef
  order?: { col: string; asc?: boolean }[]
  search: string[]                   // cột tìm kiếm
  defaults?: (ctx: Ctx, params: URLSearchParams) => Rec
  facts?: (rec: Rec, lines: Rec[]) => Fact[]
  actions?: (rec: Rec, lines: Rec[], ctx: Ctx) => ActionDef[]
  panel?: (rec: Rec, ctx: Ctx) => ReactNode          // khối thêm dưới bảng dòng (vd. lũy kế, tiến độ)
  quickTypes?: { field: string; options: [string, string][] }   // chip lọc theo loại (vd. loại phiếu kho)
}
