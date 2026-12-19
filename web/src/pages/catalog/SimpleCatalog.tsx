import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { App as AntApp, Button, Checkbox, Form, Input, InputNumber, Modal, Select } from 'antd'
import type { InputRef } from 'antd'
import { sb, q, del } from '../../lib/supabase'
import { fmtDate, fmtQty, viCompare } from '../../lib/format'
import { useApp } from '../../context'
import { Kbd, useHotkeys } from '../../hotkeys'
import { ListPage, PageHead } from '../../components/templates'

// Danh mục nhỏ của khung ERP (Phòng ban; Nhân sự: chức vụ, địa điểm làm việc, tham số): một màn hình chung, khai báo bằng cấu hình.
// Đơn vị tính, tổ đội, lý do hủy, chi phí, kho: dùng màn "Danh mục khác" (từ BTC). Dự án: "Dự án, vị trí, hạng mục".
type Field = { name: string; label: string; type?: 'text' | 'number' | 'bool' | 'ref' | 'select' | 'date'; required?: boolean; ref?: { table: string; filter?: Record<string, any> }; options?: [string, string][]; width?: number }
// module: mã quyền (mặc định Danh mục chung); order: cột sắp xếp (mặc định code)
type Config = { table: string; title: string; fields: Field[]; defaults?: Record<string, any>; module?: string; order?: string; sub?: string }

const CONFIGS: Record<string, Config> = {
  departments: {
    table: 'departments', title: 'Phòng ban',
    fields: [{ name: 'code', label: 'Mã', required: true, width: 140 }, { name: 'name', label: 'Tên phòng ban', required: true }, { name: 'sort', label: 'Thứ tự', type: 'number', width: 100 }],
    defaults: { sort: 0 },
  },
  positions: {
    table: 'positions', title: 'Chức vụ', module: 'hr', order: 'sort',
    fields: [{ name: 'code', label: 'Mã', width: 140 }, { name: 'name', label: 'Tên chức vụ', required: true }, { name: 'sort', label: 'Thứ tự', type: 'number', width: 100 }],
    defaults: { sort: 0 },
  },
  work_sites: {
    table: 'work_sites', title: 'Địa điểm làm việc', module: 'hr', order: 'name',
    sub: 'Tên đúng như cột "Ca làm" trong file máy chấm công (phần trước dấu " - "). Nhóm khu vực dùng để tách công dự án trong / ngoài Hà Nội.',
    fields: [{ name: 'name', label: 'Tên địa điểm', required: true }, { name: 'khu_vuc', label: 'Nhóm khu vực', type: 'select', required: true, width: 200,
      options: [['van_phong', 'Văn phòng'], ['trong_hn', 'Dự án trong Hà Nội'], ['ngoai_hn', 'Dự án ngoài Hà Nội']] }],
  },
  hr_params: {
    table: 'hr_params', title: 'Tham số nhân sự', module: 'hr', order: 'code',
    sub: 'Có hiệu lực theo ngày: muốn đổi thì thêm dòng mới cùng mã, ngày hiệu lực mới (giữ dòng cũ để tra lại). PHEP_NAM = số ngày phép năm tiêu chuẩn. Mã BHXH_*, BHYT_*, BHTN_*, KPCD_DN, LUONG_CO_SO, LUONG_TT_VUNG, GTGC_*, TC_* dùng cho Tính lương.',
    fields: [{ name: 'code', label: 'Mã', required: true, width: 140 }, { name: 'name', label: 'Tên tham số', required: true },
      { name: 'value', label: 'Giá trị', type: 'number', required: true, width: 120 }, { name: 'effective_from', label: 'Hiệu lực từ', type: 'date', required: true, width: 140 },
      { name: 'note', label: 'Ghi chú' }],
  },
}

export default function SimpleCatalog({ kind }: { kind: keyof typeof CONFIGS }) {
  const cfg = CONFIGS[kind]
  const { message } = AntApp.useApp()
  const { perm } = useApp()
  const [params] = useSearchParams()
  const [rows, setRows] = useState<any[]>([])
  const [refs, setRefs] = useState<Record<string, any[]>>({})
  const [loading, setLoading] = useState(true)
  const [text, setText] = useState(params.get('q') || '')
  const [sel, setSel] = useState<string[]>([])
  const [editing, setEditing] = useState<any>(null)   // dòng đang sửa; {} = tạo mới
  const [form] = Form.useForm()
  const searchRef = useRef<InputRef>(null)
  const mod = cfg.module || 'catalog'
  // Tham số nhân sự: phép năm theo Hồ sơ nhân viên, tham số lương / bảo hiểm / thuế theo Tính lương (CSDL kiểm lại theo từng mã)
  const canEdit = perm(mod, 'edit') || (kind === 'hr_params' && perm('payroll', 'edit')), canDel = perm(mod, 'delete')

  const load = async () => {
    setLoading(true)
    try {
      setRows(await q(sb.from(cfg.table).select('*').order(cfg.order || 'code')))
      const out: Record<string, any[]> = {}
      for (const f of cfg.fields.filter((x) => x.type === 'ref')) {
        let b: any = sb.from(f.ref!.table).select('id, code, name').order('code')
        for (const [k, v] of Object.entries(f.ref!.filter || {})) b = b.eq(k, v)
        out[f.name] = await q(b)
      }
      setRefs(out)
    } catch (e: any) { message.error(e.message) } finally { setLoading(false) }
  }
  useEffect(() => { setSel([]); setText(params.get('q') || ''); load() }, [kind])

  const shown = useMemo(() => {
    const t = text.trim().toLowerCase()
    return t ? rows.filter((r) => [r.code, r.name].some((v) => (v || '').toLowerCase().includes(t))) : rows
  }, [rows, text])

  const open = (r: any) => { setEditing(r); form.resetFields(); form.setFieldsValue(r.id ? r : cfg.defaults || {}) }
  const save = async () => {
    const v = await form.validateFields()
    try {
      if (editing.id) await q(sb.from(cfg.table).update(v).eq('id', editing.id))
      else await q(sb.from(cfg.table).insert(v))
      message.success('Đã lưu'); setEditing(null); load()
    } catch (e: any) { message.error(e.message) }
  }
  const remove = () => {
    if (!sel.length || !canDel) return
    Modal.confirm({
      title: `Xóa ${sel.length} mục đã tích?`, content: 'Mục đã phát sinh ở nơi khác sẽ không xóa được.', okText: 'Xóa', okButtonProps: { danger: true }, cancelText: 'Hủy',
      onOk: async () => { try { await del(cfg.table, sel); message.success('Đã xóa'); setSel([]); load() } catch (e: any) { message.error(e.message) } },
    })
  }
  useHotkeys({ F4: () => canEdit && open({}), F5: () => searchRef.current?.focus(), F8: remove })

  const refName = (f: Field, id: string) => { const r = refs[f.name]?.find((x) => x.id === id); return r ? `${r.code} – ${r.name}` : '' }

  return (
    <>
      <ListPage
        head={<PageHead title={cfg.title} sub={cfg.sub} actions={canEdit && <Button type="primary" size="large" onClick={() => open({})}>+ Thêm <Kbd k="F4" /></Button>} />}
        toolbar={<Input ref={searchRef} allowClear placeholder="Tìm mã, tên… (F5)" value={text} onChange={(e) => setText(e.target.value)} style={{ maxWidth: 320 }} />}
        selected={sel} onClearSelection={() => setSel([])}
        selectionActions={canDel && <Button danger size="small" onClick={remove}>Xóa <Kbd k="F8" /></Button>}
        table={{
          loading, dataSource: shown,
          rowSelection: canDel ? { selectedRowKeys: sel, onChange: (k) => setSel(k as string[]) } : undefined,
          onRow: (r) => ({ onClick: () => canEdit && open(r), style: { cursor: canEdit ? 'pointer' : 'default' } }),
          columns: cfg.fields.map((f) => ({
            title: f.label, dataIndex: f.name, width: f.width,
            sorter: f.type === 'number' ? (a: any, b: any) => (a[f.name] ?? 0) - (b[f.name] ?? 0) : (a: any, b: any) => viCompare(String(a[f.name] ?? ''), String(b[f.name] ?? '')),
            render: (v: any) => f.type === 'bool' ? (v ? <span className="tag green">Có</span> : <span className="tag grey">Không</span>)
              : f.type === 'ref' ? refName(f, v) : f.type === 'select' ? (f.options!.find((o) => o[0] === v)?.[1] ?? v)
              : f.type === 'date' ? fmtDate(v) : f.type === 'number' ? fmtQty(v) : f.name === 'code' ? <b style={{ color: '#1F6B37' }}>{v}</b> : v,
          })),
        }}
        foot={canEdit ? 'F4 thêm · bấm vào dòng để sửa · tích rồi F8 xóa (chưa phát sinh)' : 'Chế độ xem'}
      />
      {editing && (
        <Modal open title={editing.id ? `Sửa ${cfg.title.toLowerCase()}` : `Thêm ${cfg.title.toLowerCase()}`} onCancel={() => setEditing(null)} onOk={save} okText={<>Lưu <Kbd k="F3" /></>} cancelText="Hủy">
          <Form form={form} layout="vertical" requiredMark="optional">
            {cfg.fields.map((f) => (
              <Form.Item key={f.name} name={f.name} label={f.type === 'bool' ? undefined : f.label} valuePropName={f.type === 'bool' ? 'checked' : 'value'}
                rules={f.required ? [{ required: true, message: `Nhập ${f.label.toLowerCase()}` }] : undefined}>
                {f.type === 'number' ? <InputNumber style={{ width: '100%' }} />
                  : f.type === 'bool' ? <Checkbox>{f.label}</Checkbox>
                  : f.type === 'select' ? <Select options={f.options!.map(([value, label]) => ({ value, label }))} />
                  : f.type === 'date' ? <Input type="date" />
                  : f.type === 'ref' ? <Select allowClear showSearch optionFilterProp="label" options={(refs[f.name] || []).map((r) => ({ value: r.id, label: `${r.code} – ${r.name}` }))} />
                  : <Input />}
              </Form.Item>
            ))}
          </Form>
        </Modal>
      )}
    </>
  )
}
