// Khai báo các phân hệ nghiệp vụ dùng bộ khung chứng từ chung. Quy tắc (đánh số, trạng thái, quyền) nằm ở CSDL (007_business.sql).
import { useEffect, useState } from 'react'
import { Input, Modal, Select, Table } from 'antd'
import { sb, q, rpc } from '../lib/supabase'
import { fmtMoney, fmtQty, today } from '../lib/format'
import { invalidate, loadRef, refLabel } from './lookup'
import type { DocDef, FieldDef, Rec, StatusDef } from './types'

// ---------- Dùng chung ----------
const S = (key: string, label: string, color: StatusDef['color']): StatusDef => ({ key, label, color })
const DRAFT = S('draft', 'Nháp', 'grey'), CANCELLED = S('cancelled', 'Đã hủy', 'red')
const isCustomer = (r: any) => r.is_customer, isSupplier = (r: any) => r.is_supplier
const notDraft = (r: Rec) => !!r.id && r.status !== 'draft'
const itemUnit = (_: any, item: any) => (item ? { unit_id: item.unit_id } : {})

const date: FieldDef = { name: 'date', label: 'Ngày', type: 'date', required: true, list: true, width: 110 }
const note: FieldDef = { name: 'note', label: 'Ghi chú', type: 'textarea' }
const project = (extra: Partial<FieldDef> = {}): FieldDef => ({ name: 'project_id', label: 'Dự án', type: 'ref', ref: 'projects', required: true, list: true, readOnly: (r) => !!r.id, ...extra })
const customer = (name = 'partner_id', label = 'Khách hàng'): FieldDef => ({ name, label, type: 'ref', ref: 'partners', refFilter: isCustomer, list: true })
const amountLines = (table: string, fk: string, title: string, extra: FieldDef[] = []): NonNullable<DocDef['lines']> => ({
  table, fk, title, excel: true, editable: ['draft'], amount: { qty: 'qty', price: 'unit_price' },
  fields: [
    ...extra,
    { name: 'item_id', label: 'Mã vật tư / đá', type: 'ref', ref: 'items', onPick: itemUnit, width: 220 } as FieldDef,
    { name: 'description', label: 'Diễn giải', required: true, width: 240 } as FieldDef,
    { name: 'spec', label: 'Quy cách, bề mặt', width: 180 } as FieldDef,
    { name: 'unit_id', label: 'ĐVT', type: 'ref', ref: 'units', width: 90 } as FieldDef,
    { name: 'qty', label: 'Khối lượng', type: 'qty', width: 110 } as FieldDef,
    { name: 'unit_price', label: 'Đơn giá', type: 'money', width: 130 } as FieldDef,
  ],
})
// Chép dòng từ chứng từ khác (vd. BOQ → hợp đồng): ghi thẳng vào CSDL khi chứng từ đích còn Nháp
async function copyLines(from: string, fk: string, fromId: string, to: string, toFk: string, toId: string, cols: string[]) {
  const src = await q<any[]>(sb.from(from).select(cols.join(', ')).eq(fk, fromId).order('sort'))
  const rows = src.map((r, i) => ({ ...Object.fromEntries(cols.map((c) => [c, r[c]])), [toFk]: toId, sort: i }))
  for (let i = 0; i < rows.length; i += 500) await q(sb.from(to).insert(rows.slice(i, i + 500)))
  return rows.length
}
function pickModal(title: string, options: { value: string; label: string }[], onOk: (v: string) => Promise<void>) {
  let v: string | undefined
  Modal.confirm({
    title, icon: null, okText: 'Chọn', cancelText: 'Thôi',
    content: <Select style={{ width: '100%' }} showSearch optionFilterProp="label" options={options} onChange={(x) => (v = x)} placeholder="Chọn…" />,
    onOk: async () => { if (!v) throw new Error('Chưa chọn'); await onOk(v) },
  })
}
const sum = (rows: Rec[], k: string) => rows.reduce((s, r) => s + Number(r[k] || 0), 0)

// ---------- Kinh doanh & Đấu thầu ----------
const STAGES: StatusDef[] = [S('lead', 'Tiếp cận', 'grey'), S('survey', 'Khảo sát & tư vấn', 'grey'), S('quote', 'Báo giá', 'amber'),
  S('bid', 'Đấu thầu', 'amber'), S('negotiate', 'Thương thảo HĐ', 'amber'), S('won', 'Thắng – ký HĐ', 'green'), S('lost', 'Thua / dừng', 'red')]
export const PROB: Record<string, number> = { lead: 10, survey: 20, quote: 40, bid: 40, negotiate: 70, won: 100, lost: 0 }

export const opportunities: DocDef = {
  key: 'opportunities', table: 'opportunities', module: 'sales', title: 'Dự án tiềm năng', noun: 'dự án tiềm năng',
  sub: 'Theo dõi từ lúc tiếp cận CĐT / tổng thầu / KTS đến khi ký hợp đồng. Thắng thì tạo dự án thi công.',
  statuses: STAGES, editable: STAGES.map((s) => s.key), freeStatus: true, search: ['no', 'name', 'location'],
  header: [
    { name: 'name', label: 'Tên dự án / công trình', required: true, list: true, width: 260 },
    { name: 'segment', label: 'Loại công trình', type: 'select', list: true, options: ['Chung cư', 'Khách sạn – Resort', 'Văn phòng – TTTM', 'Biệt thự – Nhà phố', 'Công trình công cộng', 'Nhà máy – Khác'].map((x) => [x, x]) },
    { name: 'location', label: 'Địa điểm' },
    customer('investor_id', 'Chủ đầu tư'),
    { name: 'contractor_id', label: 'Tổng thầu', type: 'ref', ref: 'partners', refFilter: isCustomer },
    { name: 'architect_id', label: 'KTS / tư vấn thiết kế', type: 'ref', ref: 'partners', refFilter: isCustomer },
    { name: 'source', label: 'Nguồn', type: 'select', options: ['KTS giới thiệu', 'Khách cũ', 'Đấu thầu công khai', 'Tổng thầu mời', 'Website / mạng xã hội', 'Showroom', 'Khác'].map((x) => [x, x]) },
    { name: 'stone_area', label: 'Khối lượng đá dự kiến (m²)', type: 'qty' },
    { name: 'est_value', label: 'Giá trị dự kiến (đ, trước VAT)', type: 'money', list: true },
    { name: 'expected_date', label: 'Dự kiến ký HĐ', type: 'date', list: true },
    { name: 'probability', label: 'Khả năng thắng (%)', type: 'pct', hint: 'Để trống = theo giai đoạn (Tiếp cận 10% … Thương thảo 70%)' },
    { name: 'owner_id', label: 'Người phụ trách', type: 'ref', ref: 'profiles', list: true },
    { name: 'lost_reason', label: 'Lý do thua / dừng', show: (r) => r.status === 'lost' },
    { name: 'project_id', label: 'Dự án thi công', type: 'ref', ref: 'projects', readOnly: true, show: (r) => !!r.project_id },
    { ...date, name: 'date', label: 'Ngày ghi nhận', list: false },
    note,
  ],
  defaults: (ctx) => ({ date: today(), owner_id: ctx.userId }),
  facts: (r) => [{ label: 'Giá trị kỳ vọng', value: fmtMoney(Math.round(Number(r.est_value || 0) * (r.probability ?? PROB[r.status] ?? 0) / 100)) }],
  actions: (r, _l, ctx) => [
    { label: '+ Báo giá', run: () => ctx.nav(`/d/quotations/new?opportunity=${r.id}`), show: ctx.perm('sales', 'edit') },
    { label: '+ Nhật ký chăm sóc', run: () => ctx.nav(`/d/activities/new?opportunity=${r.id}`), show: ctx.perm('sales', 'edit') },
    {
      label: 'Tạo dự án thi công', primary: true, show: r.status === 'won' && !r.project_id && ctx.perm('sales', 'approve'),
      run: () => {
        let code = ''
        Modal.confirm({
          title: 'Tạo dự án thi công', icon: null, okText: 'Tạo', cancelText: 'Thôi',
          content: <div><p>Mã dự án (vd. TS-Mas-004). Dự án mới gắn CĐT của cơ hội này.</p><Input onChange={(e) => (code = e.target.value)} /></div>,
          onOk: async () => { await rpc('opportunity_to_project', { p_id: r.id, p_code: code }); invalidate('projects'); ctx.reload() },
        })
      },
    },
  ],
}

export const activities: DocDef = {
  key: 'activities', table: 'sales_activities', module: 'sales', title: 'Nhật ký chăm sóc khách hàng', noun: 'nhật ký', numbered: false,
  sub: 'Mỗi lần gọi, gặp, gửi mẫu, khảo sát… ghi một dòng; đặt việc tiếp theo để không bỏ sót.',
  statuses: [], editable: [], search: ['content', 'next_action'], order: [{ col: 'date' }, { col: 'created_at' }],
  header: [
    { ...date },
    { name: 'kind', label: 'Hình thức', type: 'select', required: true, list: true, options: ['Gọi điện', 'Gặp mặt', 'Gửi mẫu đá', 'Khảo sát công trình', 'Gửi báo giá', 'Thăm nhà máy / kho', 'Khác'].map((x) => [x, x]) },
    customer('partner_id', 'Khách hàng'),
    { name: 'opportunity_id', label: 'Dự án tiềm năng', type: 'ref', ref: 'opportunities', list: true },
    { name: 'contact_id', label: 'Người liên hệ', type: 'ref', ref: 'partner_contacts', refFilter: (c, r) => !r.partner_id || c.partner_id === r.partner_id },
    { name: 'content', label: 'Nội dung', type: 'textarea', required: true, list: true },
    { name: 'next_action', label: 'Việc tiếp theo', list: true },
    { name: 'next_date', label: 'Hạn việc tiếp theo', type: 'date', list: true },
    { name: 'owner_id', label: 'Người phụ trách', type: 'ref', ref: 'profiles', list: true },
  ],
  defaults: (ctx, p) => ({ date: today(), owner_id: ctx.userId, opportunity_id: p.get('opportunity'), partner_id: p.get('partner'), kind: 'Gọi điện' }),
}

export const contacts: DocDef = {
  key: 'contacts', table: 'partner_contacts', module: 'sales', title: 'Người liên hệ', noun: 'người liên hệ', numbered: false,
  sub: 'Đầu mối ở CĐT, tổng thầu, KTS, đại lý. Khách hàng / NCC nhập ở Danh mục chung.',
  statuses: [], editable: [], search: ['full_name', 'phone', 'email', 'position'], order: [{ col: 'full_name', asc: true }],
  header: [
    { name: 'full_name', label: 'Họ tên', required: true, list: true },
    { name: 'partner_id', label: 'Thuộc đơn vị', type: 'ref', ref: 'partners', required: true, list: true },
    { name: 'position', label: 'Chức vụ', list: true },
    { name: 'phone', label: 'Điện thoại', list: true },
    { name: 'email', label: 'Email', list: true },
    { name: 'is_primary', label: 'Đầu mối chính', type: 'bool' },
    note,
  ],
  defaults: (_c, p) => ({ partner_id: p.get('partner') }),
}

export const quotations: DocDef = {
  key: 'quotations', table: 'quotations', module: 'sales', title: 'Báo giá & hồ sơ dự thầu', noun: 'báo giá',
  statuses: [DRAFT, S('sent', 'Đã duyệt & gửi', 'amber'), S('won', 'Khách chốt', 'green'), S('lost', 'Không chốt', 'red'), CANCELLED],
  editable: ['draft'], search: ['no', 'terms', 'note'],
  flow: [
    { from: ['draft'], to: 'sent', label: 'Duyệt & gửi khách', act: 'approve', check: (_r, l) => (l.length ? null : 'Báo giá chưa có dòng nào') },
    { from: ['sent'], to: 'won', label: 'Khách chốt', act: 'approve' },
    { from: ['sent'], to: 'lost', label: 'Không chốt', act: 'approve', danger: true },
    { from: ['sent'], to: 'draft', label: 'Về Nháp để sửa', act: 'edit' },
    { from: ['draft'], to: 'cancelled', label: 'Hủy', act: 'edit', danger: true, confirm: 'Báo giá hủy không dùng lại được.' },
  ],
  header: [
    { ...date },
    { name: 'kind', label: 'Loại', type: 'select', required: true, list: true, options: [['quote', 'Báo giá'], ['bid', 'Hồ sơ dự thầu']] },
    { ...customer(), required: true },
    { name: 'opportunity_id', label: 'Dự án tiềm năng', type: 'ref', ref: 'opportunities', list: true, onPick: (_v, o, r) => (o && !r.partner_id && o.investor_id ? { partner_id: o.investor_id } : {}) },
    { name: 'valid_until', label: 'Hiệu lực đến', type: 'date' },
    { name: 'vat_rate', label: 'Thuế GTGT (%)', type: 'pct', required: true },
    { name: 'terms', label: 'Điều kiện giao hàng, thanh toán, bảo hành', type: 'textarea' },
    note,
  ],
  lines: amountLines('quotation_lines', 'quotation_id', 'Hạng mục báo giá'),
  defaults: (_c, p) => ({ date: today(), kind: 'quote', vat_rate: 10, opportunity_id: p.get('opportunity') }),
  facts: (r, l) => { const t = l.reduce((s, x) => s + Math.round(Number(x.qty || 0) * Number(x.unit_price || 0)), 0); const v = Math.round(t * Number(r.vat_rate || 0) / 100); return [{ label: `Thuế GTGT ${fmtQty(r.vat_rate)}%`, value: fmtMoney(v) }, { label: 'Tổng thanh toán', value: fmtMoney(t + v), hi: true }] },
}

// ---------- Thiết kế – BOQ ----------
export const boqs: DocDef = {
  key: 'boqs', table: 'boqs', module: 'design', title: 'BOQ – bảng khối lượng', noun: 'BOQ', projectScoped: true,
  sub: 'Khối lượng đá theo vị trí của từng dự án. BOQ đã duyệt dùng làm hợp đồng CĐT và căn cứ cấp vật tư.',
  statuses: [DRAFT, S('approved', 'Đã duyệt', 'green'), S('superseded', 'Đã thay thế', 'red')], editable: ['draft'], search: ['no', 'name'],
  flow: [
    { from: ['draft'], to: 'approved', label: 'Duyệt BOQ', act: 'approve', check: (_r, l) => (l.length ? null : 'BOQ chưa có dòng nào') },
    { from: ['approved'], to: 'draft', label: 'Mở lại để sửa', act: 'approve' },
    { from: ['approved'], to: 'superseded', label: 'Đánh dấu đã thay thế', act: 'approve', danger: true, confirm: 'BOQ này sẽ không dùng nữa (đã có bản mới).' },
  ],
  header: [
    project(),
    { name: 'name', label: 'Tên BOQ', required: true, list: true, width: 240 },
    { name: 'version', label: 'Lần', type: 'num', required: true, list: true, width: 70 },
    { ...date },
    { name: 'opportunity_id', label: 'Từ dự án tiềm năng', type: 'ref', ref: 'opportunities' },
    note,
  ],
  lines: amountLines('boq_lines', 'boq_id', 'Khối lượng', [{ name: 'location', label: 'Vị trí / hạng mục', width: 160 }]),
  defaults: () => ({ date: today(), version: 1 }),
}

// ---------- Thanh quyết toán ----------
const CLAIM_ST = [DRAFT, S('submitted', 'Đã gửi', 'amber'), S('approved', 'Đã xác nhận', 'green'), S('paid', 'Đã thanh toán', 'green'), CANCELLED]
export const contracts: DocDef = {
  key: 'contracts', table: 'sales_contracts', module: 'settlement', title: 'Hợp đồng CĐT / khách hàng', noun: 'hợp đồng', projectScoped: true,
  statuses: [S('draft', 'Nháp', 'amber'), S('active', 'Đang hiệu lực', 'green'), S('closed', 'Đã đóng', 'grey'), CANCELLED], editable: ['draft'],
  search: ['no', 'contract_no', 'name'],
  flow: [
    { from: ['draft'], to: 'active', label: 'Duyệt – hợp đồng hiệu lực', act: 'approve', check: (_r, l) => (l.length ? null : 'Hợp đồng chưa có dòng khối lượng – giá') },
    { from: ['active'], to: 'draft', label: 'Về Nháp (sửa phụ lục)', act: 'approve' },
    { from: ['active'], to: 'closed', label: 'Đóng hợp đồng (đã quyết toán)', act: 'approve', confirm: 'Đóng hợp đồng sau khi quyết toán xong.' },
    { from: ['draft'], to: 'cancelled', label: 'Hủy', act: 'edit', danger: true },
  ],
  header: [
    project({ onPick: (_v, p) => (p?.customer_id ? { partner_id: p.customer_id } : {}) }),
    { ...customer('partner_id', 'CĐT / khách hàng'), required: true },
    { name: 'contract_no', label: 'Số hợp đồng', required: true, list: true },
    { name: 'name', label: 'Tên hợp đồng' },
    { ...date, label: 'Ngày ký' },
    { name: 'end_date', label: 'Hạn hoàn thành', type: 'date' },
    { name: 'vat_rate', label: 'Thuế GTGT (%)', type: 'pct', required: true },
    { name: 'advance_amount', label: 'Tạm ứng HĐ (đ, trước VAT)', type: 'money' },
    { name: 'retention_pct', label: 'Giữ lại bảo hành (%)', type: 'pct', required: true },
    note,
  ],
  lines: amountLines('sales_contract_lines', 'contract_id', 'Khối lượng – đơn giá hợp đồng', [{ name: 'location', label: 'Vị trí / hạng mục', width: 160 }]),
  defaults: () => ({ date: today(), vat_rate: 10, retention_pct: 5, advance_amount: 0 }),
  actions: (r, l, ctx) => [
    {
      label: 'Lấy dòng từ BOQ đã duyệt', show: r.status === 'draft' && !l.length && ctx.perm('settlement', 'edit'),
      run: async () => {
        const bs = (await loadRef('boqs')).filter((b) => b.project_id === r.project_id && b.status === 'approved')
        if (!bs.length) return void Modal.info({ title: 'Dự án chưa có BOQ đã duyệt' })
        pickModal('Chọn BOQ', bs.map((b) => ({ value: b.id, label: refLabel('boqs', b) })), async (bid) => {
          await copyLines('boq_lines', 'boq_id', bid, 'sales_contract_lines', 'contract_id', r.id, ['location', 'item_id', 'description', 'spec', 'unit_id', 'qty', 'unit_price'])
          ctx.reload()
        })
      },
    },
    {
      label: '+ Đề nghị thanh toán', primary: true, show: r.status === 'active' && ctx.perm('settlement', 'edit'),
      run: async () => { const x = await q<any[]>(sb.from('payment_claims').insert({ contract_id: r.id }).select('id')); ctx.nav(`/d/claims/${x[0].id}`) },
    },
  ],
  panel: (r) => <ContractPanel id={r.id} vat={r.vat_rate} advance={r.advance_amount} />,
}

export const claims: DocDef = {
  key: 'claims', table: 'payment_claims', module: 'settlement', title: 'Nghiệm thu & đề nghị thanh toán', noun: 'đề nghị thanh toán', projectScoped: true,
  sub: 'Mỗi đợt nghiệm thu khối lượng với CĐT. Tích "Hồ sơ quyết toán" cho đợt cuối.',
  statuses: CLAIM_ST, editable: ['draft'], search: ['no', 'note'],
  flow: [
    { from: ['draft'], to: 'submitted', label: 'Gửi CĐT', act: 'edit', check: (_r, l) => (l.length ? null : 'Chưa có dòng khối lượng') },
    { from: ['submitted'], to: 'draft', label: 'Về Nháp', act: 'edit' },
    {
      from: ['submitted'], to: 'approved', label: 'CĐT xác nhận', act: 'approve', ask: [
        { name: 'approved_amount', label: 'Giá trị CĐT xác nhận (đ, trước VAT)', type: 'money', required: true },
        { name: 'advance_recovery', label: 'Thu hồi tạm ứng (đ)', type: 'money' },
        { name: 'retention', label: 'Giữ lại bảo hành (đ)', type: 'money' },
      ],
    },
    { from: ['approved'], to: 'paid', label: 'Đã thu tiền', act: 'approve' },
    { from: ['approved', 'paid'], to: 'submitted', label: 'Bỏ xác nhận', act: 'approve', danger: true },
    { from: ['draft', 'submitted'], to: 'cancelled', label: 'Hủy', act: 'edit', danger: true },
  ],
  header: [
    { name: 'contract_id', label: 'Hợp đồng', type: 'ref', ref: 'sales_contracts', required: true, list: true, readOnly: (r) => !!r.id, refFilter: (c) => c.status === 'active' },
    { name: 'project_id', label: 'Dự án', type: 'ref', ref: 'projects', readOnly: true, list: true },
    { name: 'period_no', label: 'Đợt', type: 'num', readOnly: true, list: true, width: 60 },
    { ...date },
    { name: 'from_date', label: 'Khối lượng từ ngày', type: 'date' },
    { name: 'to_date', label: 'đến ngày', type: 'date' },
    { name: 'is_final', label: 'Hồ sơ quyết toán (đợt cuối)', type: 'bool' },
    { name: 'approved_amount', label: 'CĐT xác nhận (đ)', type: 'money', readOnly: true, list: true, show: notDraft },
    { name: 'advance_recovery', label: 'Thu hồi tạm ứng (đ)', type: 'money' },
    { name: 'retention', label: 'Giữ lại bảo hành (đ)', type: 'money' },
    note,
  ],
  lines: {
    ...amountLines('payment_claim_lines', 'claim_id', 'Khối lượng đợt này'),
    fields: [
      { name: 'description', label: 'Diễn giải', required: true, width: 260 },
      { name: 'unit_id', label: 'ĐVT', type: 'ref', ref: 'units', width: 90 },
      { name: 'qty', label: 'KL đợt này', type: 'qty', width: 110 },
      { name: 'unit_price', label: 'Đơn giá', type: 'money', width: 130 },
    ],
  },
  defaults: (_c, p) => ({ date: today(), contract_id: p.get('contract') }),
  facts: (r, l) => {
    const t = l.reduce((s, x) => s + Math.round(Number(x.qty || 0) * Number(x.unit_price || 0)), 0)
    const base = r.approved_amount ?? t
    const due = base - Number(r.advance_recovery || 0) - Number(r.retention || 0)
    return [{ label: 'Còn đề nghị thanh toán (trước VAT)', value: fmtMoney(due), hi: true }]
  },
  actions: (r, l, ctx) => [{
    label: 'Lấy dòng từ hợp đồng (KL còn lại)', show: r.status === 'draft' && !l.length && ctx.perm('settlement', 'edit'),
    run: async () => {
      const cl = await q<any[]>(sb.from('sales_contract_lines').select('id, description, unit_id, qty, unit_price, sort').eq('contract_id', r.contract_id).order('sort'))
      const pr = await q<any[]>(sb.from('v_contract_line_progress').select('contract_line_id, claimed_qty').eq('contract_id', r.contract_id))
      const done = new Map(pr.map((p) => [p.contract_line_id, Number(p.claimed_qty)]))
      const rows = cl.map((c, i) => ({ claim_id: r.id, sort: i, contract_line_id: c.id, description: c.description, unit_id: c.unit_id, unit_price: c.unit_price, qty: Math.max(0, Number(c.qty) - (done.get(c.id) || 0)) }))
      if (rows.length) await q(sb.from('payment_claim_lines').insert(rows))
      ctx.reload()
    },
  }],
  panel: (r) => <ClaimPanel claim={r} />,
}

export const crewSettlements: DocDef = {
  key: 'crew-settlements', table: 'crew_settlements', module: 'settlement', title: 'Thanh toán tổ đội', noun: 'phiếu thanh toán tổ đội', projectScoped: true,
  sub: 'Khối lượng thi công tổ đội (thầu phụ nhân công) theo đơn giá khoán, trừ tạm ứng và khấu trừ.',
  statuses: CLAIM_ST, editable: ['draft'], search: ['no', 'note', 'deduction_note'],
  flow: [
    { from: ['draft'], to: 'submitted', label: 'Gửi duyệt', act: 'edit', check: (_r, l) => (l.length ? null : 'Chưa có dòng khối lượng') },
    { from: ['submitted'], to: 'draft', label: 'Về Nháp', act: 'edit' },
    { from: ['submitted'], to: 'approved', label: 'Duyệt thanh toán', act: 'approve' },
    { from: ['approved'], to: 'paid', label: 'Đã chi trả', act: 'approve' },
    { from: ['approved', 'paid'], to: 'submitted', label: 'Bỏ duyệt', act: 'approve', danger: true },
    { from: ['draft', 'submitted'], to: 'cancelled', label: 'Hủy', act: 'edit', danger: true },
  ],
  header: [
    project(),
    { name: 'crew_id', label: 'Tổ đội', type: 'ref', ref: 'crews', required: true, list: true },
    { ...date },
    { name: 'from_date', label: 'Khối lượng từ ngày', type: 'date' },
    { name: 'to_date', label: 'đến ngày', type: 'date' },
    { name: 'advance_paid', label: 'Đã tạm ứng (đ)', type: 'money' },
    { name: 'deduction', label: 'Khấu trừ (đ)', type: 'money' },
    { name: 'deduction_note', label: 'Lý do khấu trừ' },
    note,
  ],
  lines: {
    ...amountLines('crew_settlement_lines', 'settlement_id', 'Khối lượng thi công'),
    fields: [
      { name: 'location', label: 'Vị trí', width: 140 },
      { name: 'description', label: 'Công việc', required: true, width: 240 },
      { name: 'unit_id', label: 'ĐVT', type: 'ref', ref: 'units', width: 90 },
      { name: 'qty', label: 'Khối lượng', type: 'qty', width: 110 },
      { name: 'unit_price', label: 'Đơn giá khoán', type: 'money', width: 130 },
    ],
  },
  defaults: () => ({ date: today(), advance_paid: 0, deduction: 0 }),
  facts: (r, l) => { const t = l.reduce((s, x) => s + Math.round(Number(x.qty || 0) * Number(x.unit_price || 0)), 0); return [{ label: 'Còn phải trả', value: fmtMoney(t - Number(r.advance_paid || 0) - Number(r.deduction || 0)), hi: true }] },
}

// ---------- Mua hàng – XNK ----------
export const purchaseOrders: DocDef = {
  key: 'purchase-orders', table: 'purchase_orders', module: 'purchase', title: 'Đơn mua hàng', noun: 'đơn mua hàng',
  sub: 'Mua đá khối, đá tấm, vật tư phụ trong nước và nhập khẩu. Nhập kho theo đơn ở Tổng kho.',
  statuses: [DRAFT, S('approved', 'Đã duyệt', 'amber'), S('ordered', 'Đã đặt NCC', 'amber'), S('done', 'Hoàn thành', 'green'), CANCELLED],
  editable: ['draft'], search: ['no', 'note', 'incoterm'],
  flow: [
    { from: ['draft'], to: 'approved', label: 'Duyệt đơn', act: 'approve', check: (_r, l) => (l.length ? null : 'Đơn chưa có dòng nào') },
    { from: ['approved'], to: 'ordered', label: 'Đã gửi đặt NCC', act: 'approve' },
    { from: ['approved'], to: 'draft', label: 'Về Nháp', act: 'approve' },
    { from: ['ordered'], to: 'done', label: 'Hoàn thành (đã nhận đủ / chốt)', act: 'approve' },
    { from: ['draft'], to: 'cancelled', label: 'Hủy', act: 'edit', danger: true },
    { from: ['approved', 'ordered'], to: 'cancelled', label: 'Hủy đơn', act: 'approve', danger: true, confirm: 'Hủy đơn đã duyệt / đã đặt NCC?' },
  ],
  header: [
    { ...date },
    { name: 'kind', label: 'Loại', type: 'select', required: true, list: true, options: [['domestic', 'Trong nước'], ['import', 'Nhập khẩu']] },
    { name: 'partner_id', label: 'Nhà cung cấp', type: 'ref', ref: 'partners', refFilter: isSupplier, required: true, list: true },
    { name: 'currency', label: 'Tiền tệ', type: 'select', required: true, list: true, width: 80, options: ['VND', 'USD', 'EUR', 'CNY', 'INR', 'TRY', 'BRL'].map((x) => [x, x]) },
    { name: 'fx_rate', label: 'Tỷ giá quy đổi VND', type: 'num', required: true, show: (r) => r.currency !== 'VND' },
    { name: 'warehouse_id', label: 'Kho nhận', type: 'ref', ref: 'warehouses', refFilter: (w) => w.kind === 'central' },
    { name: 'project_id', label: 'Mua cho dự án', type: 'ref', ref: 'projects' },
    { name: 'expected_date', label: 'Ngày dự kiến về', type: 'date', list: true },
    { name: 'incoterm', label: 'Điều kiện giao hàng (FOB, CIF…)', show: (r) => r.kind === 'import' },
    { name: 'payment_terms', label: 'Điều kiện thanh toán' },
    { name: 'vat_rate', label: 'Thuế GTGT (%)', type: 'pct', required: true },
    note,
  ],
  lines: {
    table: 'purchase_order_lines', fk: 'po_id', title: 'Hàng đặt mua', excel: true, editable: ['draft'],
    amount: { qty: 'qty', price: 'unit_price', decimals: 2, label: 'Thành tiền (nguyên tệ)' },
    fields: [
      { name: 'item_id', label: 'Mã vật tư / đá', type: 'ref', ref: 'items', required: true, width: 240 },
      { name: 'spec', label: 'Quy cách', width: 200 },
      { name: 'qty', label: 'Số lượng', type: 'qty', width: 110 },
      { name: 'unit_price', label: 'Đơn giá', type: 'num', width: 120 },
      { name: 'note', label: 'Ghi chú', width: 160 },
    ],
  },
  defaults: () => ({ date: today(), kind: 'domestic', currency: 'VND', fx_rate: 1, vat_rate: 10 }),
  facts: (r, l) => { const t = l.reduce((s, x) => s + Math.round(Number(x.qty || 0) * Number(x.unit_price || 0) * 100) / 100, 0); return r.currency === 'VND' ? [] : [{ label: 'Quy đổi VND (tham khảo)', value: fmtMoney(Math.round(t * Number(r.fx_rate || 0))) }] },
  actions: (r, _l, ctx) => [
    { label: '+ Lô hàng nhập khẩu', show: r.kind === 'import' && ['approved', 'ordered'].includes(r.status) && ctx.perm('purchase', 'edit'), run: () => ctx.nav(`/d/shipments/new?po=${r.id}`) },
    {
      label: 'Tạo phiếu nhập kho theo đơn', primary: true, show: ['approved', 'ordered'].includes(r.status) && ctx.perm('warehouse', 'edit'),
      run: async () => {
        if (!r.warehouse_id) return void Modal.warning({ title: 'Đơn chưa chọn kho nhận' })
        const v = await q<any[]>(sb.from('wh_vouchers').insert({ type: 'NM', warehouse_id: r.warehouse_id, po_id: r.id, partner_id: r.partner_id }).select('id'))
        await fillFromPo(v[0].id, r.id)
        ctx.nav(`/d/wh/${v[0].id}`)
      },
    },
  ],
  panel: (r) => <PoPanel id={r.id} />,
}
async function fillFromPo(voucherId: string, poId: string) {
  const ls = await q<any[]>(sb.from('purchase_order_lines').select('id, item_id, qty, sort').eq('po_id', poId).order('sort'))
  const pr = await q<any[]>(sb.from('v_po_progress').select('po_line_id, received').eq('po_id', poId))
  const got = new Map(pr.map((p) => [p.po_line_id, Number(p.received)]))
  const rows = ls.map((l, i) => ({ voucher_id: voucherId, sort: i, item_id: l.item_id, po_line_id: l.id, qty: Math.max(0, Number(l.qty) - (got.get(l.id) || 0)), lot_no: '' })).filter((x) => x.qty > 0)
  if (rows.length) await q(sb.from('wh_lines').insert(rows))
}

export const shipments: DocDef = {
  key: 'shipments', table: 'import_shipments', module: 'purchase', title: 'Lô hàng nhập khẩu', noun: 'lô hàng',
  sub: 'Theo dõi container từ cảng đi đến khi thông quan, nhập kho. Chi phí (cước, bảo hiểm, thuế NK, VAT NK) để tham khảo giá về kho.',
  statuses: [S('planned', 'Chuẩn bị', 'grey'), S('shipping', 'Đang vận chuyển', 'amber'), S('arrived', 'Đã về cảng', 'amber'), S('cleared', 'Đã thông quan', 'amber'), S('received', 'Đã nhập kho', 'green'), CANCELLED],
  editable: ['planned', 'shipping', 'arrived', 'cleared'], search: ['no', 'bl_no', 'containers', 'customs_no', 'vessel'],
  flow: [
    { from: ['planned'], to: 'shipping', label: 'Đã xuất cảng', act: 'edit' },
    { from: ['shipping'], to: 'arrived', label: 'Đã về cảng', act: 'edit' },
    { from: ['arrived'], to: 'cleared', label: 'Đã thông quan', act: 'edit' },
    { from: ['cleared'], to: 'received', label: 'Đã nhập kho', act: 'edit' },
    { from: ['received'], to: 'cleared', label: 'Mở lại', act: 'approve' },
    { from: ['planned', 'shipping'], to: 'cancelled', label: 'Hủy', act: 'edit', danger: true },
  ],
  header: [
    { name: 'po_id', label: 'Đơn mua', type: 'ref', ref: 'purchase_orders', required: true, list: true, readOnly: (r) => !!r.id },
    { ...date },
    { name: 'bl_no', label: 'Số vận đơn (B/L)', list: true },
    { name: 'containers', label: 'Số container', list: true },
    { name: 'vessel', label: 'Tàu / chuyến' },
    { name: 'etd', label: 'ETD (ngày đi)', type: 'date' },
    { name: 'eta', label: 'ETA (dự kiến đến)', type: 'date', list: true },
    { name: 'arrival_date', label: 'Ngày về thực tế', type: 'date' },
    { name: 'customs_no', label: 'Số tờ khai hải quan', list: true },
    { name: 'customs_date', label: 'Ngày tờ khai', type: 'date' },
    { name: 'freight', label: 'Cước vận chuyển (đ)', type: 'money' },
    { name: 'insurance', label: 'Bảo hiểm (đ)', type: 'money' },
    { name: 'import_duty', label: 'Thuế nhập khẩu (đ)', type: 'money' },
    { name: 'import_vat', label: 'Thuế GTGT hàng NK (đ)', type: 'money' },
    { name: 'other_costs', label: 'Chi phí khác (đ)', type: 'money' },
    note,
  ],
  defaults: (_c, p) => ({ date: today(), po_id: p.get('po'), status: 'planned' }),
  facts: (r) => [{ label: 'Tổng chi phí (trừ VAT NK)', value: fmtMoney(['freight', 'insurance', 'import_duty', 'other_costs'].reduce((s, k) => s + Number(r[k] || 0), 0)), hi: true }],
}

// ---------- Nhà máy ----------
const STAGE_OPTS = ['Xẻ khối', 'Cắt quy cách', 'Mài – đánh bóng', 'Khò lửa / xử lý bề mặt', 'Hoàn thiện – đóng kiện', 'Khác']
export const productionOrders: DocDef = {
  key: 'production', table: 'production_orders', module: 'factory', title: 'Lệnh sản xuất', noun: 'lệnh sản xuất',
  sub: 'Lệnh xẻ / gia công đá. Nguyên liệu xuất và thành phẩm nhập qua Tổng kho; sản lượng ghi theo ca, công đoạn.',
  statuses: [S('planned', 'Kế hoạch', 'grey'), S('released', 'Đã phát lệnh', 'amber'), S('in_progress', 'Đang sản xuất', 'amber'), S('done', 'Hoàn thành', 'green'), CANCELLED],
  editable: ['planned'], search: ['no', 'spec', 'note'],
  flow: [
    { from: ['planned'], to: 'released', label: 'Duyệt – phát lệnh', act: 'approve' },
    { from: ['released'], to: 'planned', label: 'Về Kế hoạch', act: 'edit' },
    { from: ['released'], to: 'in_progress', label: 'Bắt đầu sản xuất', act: 'edit' },
    { from: ['in_progress'], to: 'done', label: 'Hoàn thành', act: 'edit', confirm: 'Sau khi hoàn thành không ghi thêm sản lượng.' },
    { from: ['done'], to: 'in_progress', label: 'Mở lại', act: 'approve' },
    { from: ['planned'], to: 'cancelled', label: 'Hủy', act: 'edit', danger: true },
  ],
  header: [
    { ...date },
    { name: 'product_item_id', label: 'Thành phẩm', type: 'ref', ref: 'items', refFilter: (i) => i.kind === 'TP' || i.kind === 'VT', required: true, list: true, width: 240 },
    { name: 'spec', label: 'Quy cách, bề mặt' },
    { name: 'planned_qty', label: 'Số lượng kế hoạch', type: 'qty', required: true, list: true },
    { name: 'due_date', label: 'Hạn hoàn thành', type: 'date', list: true },
    { name: 'warehouse_id', label: 'Kho', type: 'ref', ref: 'warehouses', refFilter: (w) => w.kind === 'central' },
    { name: 'project_id', label: 'Cho dự án', type: 'ref', ref: 'projects' },
    { name: 'partner_id', label: 'Cho khách hàng', type: 'ref', ref: 'partners', refFilter: isCustomer },
    note,
  ],
  lines: {
    table: 'production_logs', fk: 'order_id', title: 'Sản lượng theo ca / công đoạn', excel: true, editable: ['released', 'in_progress'],
    fields: [
      { name: 'date', label: 'Ngày', type: 'date', required: true, width: 130 },
      { name: 'shift', label: 'Ca', type: 'select', options: ['Ca 1', 'Ca 2', 'Ca 3', 'Hành chính'].map((x) => [x, x]), width: 110 },
      { name: 'stage', label: 'Công đoạn', type: 'select', required: true, options: STAGE_OPTS.map((x) => [x, x]), width: 190 },
      { name: 'machine', label: 'Máy', width: 120 },
      { name: 'worker', label: 'Người / tổ', width: 140 },
      { name: 'qty_ok', label: 'Đạt', type: 'qty', width: 100 },
      { name: 'qty_scrap', label: 'Hỏng / hao hụt', type: 'qty', width: 110 },
      { name: 'note', label: 'Ghi chú', width: 160 },
    ],
  },
  defaults: () => ({ date: today(), status: 'planned' }),
  facts: (_r, l) => {
    const ok = sum(l.filter((x) => x.stage === 'Hoàn thiện – đóng kiện'), 'qty_ok'), sc = sum(l, 'qty_scrap'), all = sum(l, 'qty_ok') + sc
    return [{ label: 'Hoàn thiện (đóng kiện)', value: fmtQty(ok), hi: true }, { label: 'Tỷ lệ hỏng', value: all ? fmtQty((sc / all) * 100) + '%' : '—' }]
  },
  actions: (r, _l, ctx) => {
    const can = ['released', 'in_progress', 'done'].includes(r.status) && ctx.perm('warehouse', 'edit')
    const make = async (type: 'XSX' | 'NSX') => {
      if (!r.warehouse_id) return void Modal.warning({ title: 'Lệnh chưa chọn kho' })
      const v = await q<any[]>(sb.from('wh_vouchers').insert({ type, warehouse_id: r.warehouse_id, production_order_id: r.id, project_id: r.project_id }).select('id'))
      if (type === 'NSX') await q(sb.from('wh_lines').insert({ voucher_id: v[0].id, item_id: r.product_item_id, qty: r.planned_qty, lot_no: r.no }))
      ctx.nav(`/d/wh/${v[0].id}`)
    }
    return [
      { label: 'Xuất nguyên liệu (phiếu XSX)', show: can, run: () => make('XSX') },
      { label: 'Nhập thành phẩm (phiếu NSX)', show: can, primary: true, run: () => make('NSX') },
    ]
  },
}

// ---------- Tổng kho ----------
const WH_TYPES: [string, string][] = [['NM', 'Nhập mua'], ['NSX', 'Nhập thành phẩm SX'], ['NTL', 'Nhập trả lại'], ['XDA', 'Xuất cho dự án'], ['XSX', 'Xuất cho sản xuất'],
  ['XB', 'Xuất bán'], ['XH', 'Xuất hủy'], ['CK', 'Chuyển kho'], ['KK', 'Điều chỉnh kiểm kê']]
const T = (...ts: string[]) => (r: Rec) => ts.includes(r.type)
export const whVouchers: DocDef = {
  key: 'wh', table: 'wh_vouchers', module: 'warehouse', title: 'Phiếu Tổng kho', noun: 'phiếu kho',
  sub: 'Nhập – xuất – chuyển kho theo số lượng, số lô / kiện, số tấm. Ghi sổ mới tính tồn; không cho xuất quá tồn.',
  statuses: [DRAFT, S('posted', 'Đã ghi sổ', 'green'), CANCELLED], editable: ['draft'], search: ['no', 'person', 'note'],
  quickTypes: { field: 'type', options: WH_TYPES },
  flow: [
    { from: ['draft'], to: 'posted', label: 'Ghi sổ', act: 'edit', check: (_r, l) => (l.length ? null : 'Phiếu chưa có dòng nào') },
    { from: ['posted'], to: 'draft', label: 'Bỏ ghi sổ', act: 'approve', danger: true, confirm: 'Bỏ ghi sổ thì tồn kho tính lại (không cho nếu làm tồn âm).' },
    { from: ['draft'], to: 'cancelled', label: 'Hủy phiếu', act: 'edit', danger: true },
  ],
  header: [
    { name: 'type', label: 'Loại phiếu', type: 'select', required: true, list: true, options: WH_TYPES, readOnly: (r) => !!r.id, width: 150 },
    { ...date },
    { name: 'warehouse_id', label: 'Kho', type: 'ref', ref: 'warehouses', refFilter: (w) => w.kind === 'central', required: true, list: true },
    { name: 'to_warehouse_id', label: 'Chuyển đến kho', type: 'ref', ref: 'warehouses', refFilter: (w, r) => w.kind === 'central' && w.id !== r.warehouse_id, show: T('CK'), required: true },
    { name: 'po_id', label: 'Theo đơn mua', type: 'ref', ref: 'purchase_orders', refFilter: (p) => ['approved', 'ordered'].includes(p.status), show: T('NM'),
      onPick: (_v, p) => (p ? { partner_id: p.partner_id } : {}) },
    { name: 'partner_id', label: 'Nhà cung cấp / khách hàng', type: 'ref', ref: 'partners', list: true, show: T('NM', 'XB', 'NTL') },
    { name: 'project_id', label: 'Dự án', type: 'ref', ref: 'projects', list: true, show: T('XDA', 'NTL') },
    { name: 'btc_po_id', label: 'Theo PO cấp vật tư (Ban Thi công)', type: 'ref', ref: 'pos', refFilter: (p, r) => (!r.project_id || p.project_id === r.project_id) && ['sent', 'supplying'].includes(p.status), show: T('XDA'),
      onPick: (_v, p) => (p ? { project_id: p.project_id } : {}) },
    { name: 'production_order_id', label: 'Lệnh sản xuất', type: 'ref', ref: 'production_orders', show: T('XSX', 'NSX') },
    { name: 'person', label: 'Người giao / nhận' },
    note,
  ],
  lines: {
    table: 'wh_lines', fk: 'voucher_id', title: 'Hàng nhập / xuất', excel: true, editable: ['draft'],
    fields: [
      { name: 'item_id', label: 'Mã vật tư / đá', type: 'ref', ref: 'items', required: true, width: 260 },
      { name: 'lot_no', label: 'Số lô / kiện', width: 130 },
      { name: 'qty', label: 'Số lượng', type: 'qty', required: true, width: 110, hint: 'Kiểm kê: âm = thiếu, dương = thừa' },
      { name: 'pieces', label: 'Số tấm / viên', type: 'num', width: 100 },
      { name: 'note', label: 'Ghi chú', width: 160 },
    ],
  },
  defaults: (_c, p) => ({ date: today(), type: p.get('type') || 'NM' }),
  facts: (_r, l) => [{ label: 'Tổng số lượng', value: fmtQty(sum(l, 'qty')), hi: true }, { label: 'Tổng số tấm', value: fmtQty(sum(l, 'pieces')) }],
  actions: (r, l, ctx) => [
    { label: 'Lấy hàng còn thiếu của đơn mua', show: r.type === 'NM' && !!r.po_id && r.status === 'draft' && !l.length && ctx.perm('warehouse', 'edit'), run: async () => { await fillFromPo(r.id, r.po_id); ctx.reload() } },
    {
      label: 'Lấy dòng từ PO cấp vật tư', show: r.type === 'XDA' && !!r.btc_po_id && r.status === 'draft' && !l.length && ctx.perm('warehouse', 'edit'),
      run: async () => {
        const ls = await q<any[]>(sb.from('po_lines').select('item_id, qty, sort').eq('po_id', r.btc_po_id).order('sort'))
        const agg = new Map<string, number>(); ls.forEach((x) => agg.set(x.item_id, (agg.get(x.item_id) || 0) + Number(x.qty)))
        const rows = [...agg].map(([item_id, qty], i) => ({ voucher_id: r.id, sort: i, item_id, qty, lot_no: '' }))
        if (rows.length) await q(sb.from('wh_lines').insert(rows))
        ctx.reload()
      },
    },
  ],
}

// ---------- Khối thêm dưới form ----------
function useRows(fn: () => PromiseLike<any>, deps: any[]) {
  const [rows, setRows] = useState<any[]>([])
  useEffect(() => { Promise.resolve(fn()).then((r: any) => setRows(r?.data || r || [])).catch(() => setRows([])) }, deps)
  return rows
}
function ContractPanel({ id, vat, advance }: { id: string; vat: number; advance: number }) {
  const s = useRows(() => sb.from('v_contract_summary').select('*').eq('contract_id', id), [id])[0]
  if (!s) return null
  const v = Number(s.contract_value), a = Number(s.approved)
  return (
    <section className="card card-pad"><h2>Tình hình thực hiện hợp đồng</h2>
      <div className="facts" style={{ marginTop: 12 }}>
        {[['Giá trị HĐ (trước VAT)', fmtMoney(v)], ['Giá trị HĐ gồm VAT', fmtMoney(Math.round(v * (1 + Number(vat) / 100)))], ['Đã nghiệm thu (CĐT xác nhận)', fmtMoney(a)],
          ['Tỷ lệ hoàn thành', v ? fmtQty((a / v) * 100) + '%' : '—'], ['Đã thu', fmtMoney(s.paid)], ['Giữ lại bảo hành', fmtMoney(s.retention)],
          ['Tạm ứng chưa thu hồi', fmtMoney(Number(advance) - Number(s.advance_recovered))]].map(([l, x]) => <div key={l} className="fact"><div className="l">{l}</div><div className="v">{x}</div></div>)}
      </div>
    </section>
  )
}
function ClaimPanel({ claim }: { claim: Rec }) {
  const rows = useRows(() => sb.from('v_contract_line_progress').select('*').eq('contract_id', claim.contract_id), [claim.contract_id, claim.status])
  const lines = useRows(() => sb.from('sales_contract_lines').select('id, description, unit_price').eq('contract_id', claim.contract_id).order('sort'), [claim.contract_id])
  if (!rows.length) return null
  const byId = new Map(lines.map((l) => [l.id, l]))
  return (
    <section className="card" style={{ overflow: 'hidden' }}>
      <div className="list-toolbar"><h2 style={{ margin: 0 }}>Lũy kế theo hợp đồng</h2></div>
      <Table size="small" rowKey="contract_line_id" pagination={false} scroll={{ x: 'max-content' }} dataSource={rows}
        columns={[
          { title: 'Hạng mục HĐ', render: (_, r) => byId.get(r.contract_line_id)?.description },
          { title: 'KL hợp đồng', align: 'right', render: (_, r) => fmtQty(r.qty) },
          { title: 'Đã xác nhận', align: 'right', render: (_, r) => fmtQty(r.approved_qty) },
          { title: 'Đã đề nghị (gồm đợt chờ)', align: 'right', render: (_, r) => fmtQty(r.claimed_qty) },
          { title: 'Còn lại', align: 'right', render: (_, r) => { const x = Number(r.qty) - Number(r.claimed_qty); return <b style={{ color: x < 0 ? '#C62F28' : undefined }}>{fmtQty(x)}</b> } },
        ]} />
    </section>
  )
}
function PoPanel({ id }: { id: string }) {
  const rows = useRows(() => sb.from('v_po_progress').select('*').eq('po_id', id), [id])
  const items = useRows(() => loadRef('items'), [])
  if (!rows.length) return null
  const it = new Map(items.map((i: any) => [i.id, i]))
  return (
    <section className="card" style={{ overflow: 'hidden' }}>
      <div className="list-toolbar"><h2 style={{ margin: 0 }}>Tiến độ nhận hàng (phiếu nhập kho đã ghi sổ)</h2></div>
      <Table size="small" rowKey="po_line_id" pagination={false} dataSource={rows}
        columns={[
          { title: 'Vật tư', render: (_, r) => refLabel('items', it.get(r.item_id)) },
          { title: 'Đặt', align: 'right', render: (_, r) => fmtQty(r.qty) },
          { title: 'Đã nhận', align: 'right', render: (_, r) => fmtQty(r.received) },
          { title: 'Còn thiếu', align: 'right', render: (_, r) => <b>{fmtQty(Math.max(0, r.qty - r.received))}</b> },
        ]} />
    </section>
  )
}

// ---------- Lương nhân viên (Nhân sự đợt 2) ----------
export const salaries: DocDef = {
  key: 'salaries', table: 'employee_salaries', module: 'payroll', title: 'Lương nhân viên', noun: 'mức lương', numbered: false,
  sub: 'Mỗi lần thay đổi lương thêm một dòng với ngày hiệu lực mới (giữ lịch sử). Bảng lương lấy dòng mới nhất có hiệu lực trong tháng.',
  statuses: [], editable: [], search: ['note'], order: [{ col: 'effective_from' }],
  header: [
    { name: 'employee_id', label: 'Nhân viên', type: 'ref', ref: 'employees', required: true, list: true, width: 240 },
    { name: 'effective_from', label: 'Hiệu lực từ', type: 'date', required: true, list: true },
    { name: 'base_salary', label: 'Lương cơ bản / tháng', type: 'money', required: true, list: true },
    { name: 'insurance_salary', label: 'Lương đóng bảo hiểm', type: 'money', required: true, list: true, hint: 'Không thấp hơn lương tối thiểu vùng; trần BHXH 20 × lương cơ sở' },
    { name: 'allowance', label: 'Phụ cấp chịu thuế / tháng', type: 'money', list: true },
    { name: 'allowance_free', label: 'Phụ cấp không chịu thuế / tháng', type: 'money', hint: 'Ăn ca, điện thoại… theo quy chế (trong mức miễn thuế)' },
    { name: 'dependents', label: 'Số người phụ thuộc', type: 'num', list: true },
    note,
  ],
  defaults: () => ({ effective_from: today(), allowance: 0, allowance_free: 0, dependents: 0 }),
}

export const DOCS: Record<string, DocDef> = Object.fromEntries([
  opportunities, salaries, activities, contacts, quotations, boqs, contracts, claims, crewSettlements,
  purchaseOrders, shipments, productionOrders, whVouchers,
].map((d) => [d.key, d]))

