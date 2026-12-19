// Danh sách chứng từ / hồ sơ dùng chung (mẫu ② ListPage): lọc nhanh theo trạng thái / loại, theo dự án, tìm kiếm,
// phím tắt F4 tạo mới · F5 tìm · F8 xóa mục đã tích · ↑ ↓ Enter mở · xuất Excel.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { App as AntApp, Button, Input, Modal, Select } from 'antd'
import type { InputRef } from 'antd'
import { sb, fetchAll, del } from '../lib/supabase'
import { viCompare } from '../lib/format'
import { exportExcel } from '../btc/lib/excel'
import { Kbd, ROW_SELECTED_BG, RowKeyHint, useHotkeys, useRowKeys } from '../hotkeys'
import { ListPage, PageHead } from '../components/templates'
import { useApp } from '../context'
import { fieldText } from './Field'
import { invalidate, useLookupTable, useRefMaps } from './lookup'
import type { DocDef, Rec } from './types'

export function StatusTag({ def, s }: { def: DocDef; s: string }) {
  const st = def.statuses.find((x) => x.key === s)
  return st ? <span className={`tag ${st.color}`}>{st.label}</span> : null
}

export default function DocList({ def }: { def: DocDef }) {
  const { message } = AntApp.useApp()
  const { perm } = useApp()
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const [rows, setRows] = useState<Rec[]>([])
  const [loading, setLoading] = useState(true)
  const [text, setText] = useState('')
  const [sel, setSel] = useState<string[]>([])
  const [cur, setCur] = useState<string | null>(null)
  const [project, setProject] = useState<string | undefined>(params.get('project') || undefined)
  const searchRef = useRef<InputRef>(null)
  const status = params.get('status') || 'all'
  const qtype = def.quickTypes ? params.get(def.quickTypes.field) || 'all' : 'all'
  const canEdit = perm(def.module, 'edit'), canDel = perm(def.module, 'delete')
  const projects = useLookupTable(def.projectScoped ? 'projects' : undefined)
  const listFields = def.header.filter((f) => f.list)
  const maps = useRefMaps(listFields.filter((f) => f.type === 'ref').map((f) => f.ref!))

  const load = async () => {
    setLoading(true)
    try {
      const order = def.order || [{ col: 'date' }, { col: 'no' }]
      setRows(await fetchAll(() => {
        let b: any = sb.from(def.table).select('*')
        if (project) b = b.eq('project_id', project)
        for (const o of order) b = b.order(o.col, { ascending: !!o.asc })
        return b.order('id')
      }))
    } catch (e: any) { message.error(e.message) } finally { setLoading(false) }
  }
  useEffect(() => { setSel([]); load() }, [def.key, project])

  const shown = useMemo(() => {
    const t = text.trim().toLowerCase()
    return rows.filter((r) => (status === 'all' || r.status === status)
      && (qtype === 'all' || r[def.quickTypes!.field] === qtype)
      && (!t || def.search.some((c) => String(r[c] ?? '').toLowerCase().includes(t))
        || listFields.some((f) => f.type === 'ref' && fieldText(f, r[f.name], maps).toLowerCase().includes(t))))
  }, [rows, text, status, qtype, maps])

  const setQ = (k: string, v: string) => { const p = new URLSearchParams(params); if (v === 'all') p.delete(k); else p.set(k, v); setParams(p, { replace: true }) }
  const open = (r: Rec) => nav(`/d/${def.key}/${r.id}`)
  const create = () => canEdit && nav(`/d/${def.key}/new${qtype !== 'all' ? `?${def.quickTypes!.field}=${qtype}` : ''}${project ? `${qtype !== 'all' ? '&' : '?'}project=${project}` : ''}`)
  const remove = () => {
    if (!sel.length) return
    const locked = rows.filter((r) => sel.includes(r.id) && def.statuses.length && !def.editable.includes(r.status))
    if (locked.length) return message.warning(`${locked.length} mục đã qua bước Nháp, không xóa được (chuyển về Nháp hoặc Hủy trước)`)
    Modal.confirm({
      title: `Xóa ${sel.length} ${def.noun} đã tích?`, okText: 'Xóa', okButtonProps: { danger: true }, cancelText: 'Hủy',
      onOk: async () => { try { await del(def.table, sel); invalidate(def.table); message.success('Đã xóa'); setSel([]); load() } catch (e: any) { message.error(e.message) } },
    })
  }
  useHotkeys({ F4: create, F5: () => searchRef.current?.focus(), F8: canDel || canEdit ? remove : null })
  useRowKeys(shown as any, cur, { select: (r: any) => setCur(r.id), open, toggle: (r: any) => setSel((s) => (s.includes(r.id) ? s.filter((x) => x !== r.id) : [...s, r.id])) })

  const cols: any[] = [
    ...(def.numbered !== false ? [{ title: 'Số', dataIndex: 'no', width: 130, sorter: (a: Rec, b: Rec) => viCompare(a.no, b.no), render: (v: string) => <b style={{ color: '#1F6B37' }}>{v}</b> }] : []),
    ...listFields.map((f) => ({
      title: f.label, key: f.name, width: f.width,
      align: ['qty', 'money', 'num', 'pct'].includes(f.type || '') ? 'right' as const : undefined,
      sorter: ['qty', 'money', 'num', 'pct'].includes(f.type || '') ? (a: Rec, b: Rec) => (a[f.name] ?? 0) - (b[f.name] ?? 0)
        : (a: Rec, b: Rec) => viCompare(fieldText(f, a[f.name], maps), fieldText(f, b[f.name], maps)),
      render: (_: any, r: Rec) => fieldText(f, r[f.name], maps),
    })),
    ...(def.statuses.length ? [{ title: 'Trạng thái', dataIndex: 'status', width: 140, render: (s: string) => <StatusTag def={def} s={s} /> }] : []),
  ]

  const counts = (k: string) => rows.filter((r) => r.status === k).length
  return (
    <ListPage
      head={<PageHead title={def.title} sub={def.sub}
        actions={<>
          <Button onClick={() => exportExcel(def.title, cols.filter((c) => c.title).map((c) => ({ title: c.title, value: (r: Rec) => (c.dataIndex === 'status' ? def.statuses.find((s) => s.key === r.status)?.label : c.dataIndex === 'no' ? r.no : fieldText(listFields.find((f) => f.name === c.key)!, r[c.key], maps)) })), shown)}>Xuất Excel</Button>
          {canEdit && <Button type="primary" size="large" onClick={create}>+ Tạo {def.noun} <Kbd k="F4" /></Button>}
        </>} />}
      quick={def.quickTypes
        ? [{ key: 'all', label: 'Tất cả' }, ...def.quickTypes.options.map(([key, label]) => ({ key, label, count: rows.filter((r) => r[def.quickTypes!.field] === key).length }))]
        : def.statuses.length ? [{ key: 'all', label: 'Tất cả', count: rows.length }, ...def.statuses.map((s) => ({ key: s.key, label: s.label, count: counts(s.key) }))] : undefined}
      quickValue={def.quickTypes ? qtype : status} onQuick={(k) => setQ(def.quickTypes ? def.quickTypes.field : 'status', k)}
      toolbar={<div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Input ref={searchRef} allowClear placeholder="Tìm số, tên, đối tác… (F5)" value={text} onChange={(e) => setText(e.target.value)} style={{ maxWidth: 320 }} />
        {def.quickTypes && def.statuses.length > 0 && <Select value={status} style={{ width: 170 }} onChange={(v) => setQ('status', v)}
          options={[{ value: 'all', label: 'Mọi trạng thái' }, ...def.statuses.map((s) => ({ value: s.key, label: `${s.label} · ${counts(s.key)}` }))]} />}
        {def.projectScoped && <Select allowClear showSearch optionFilterProp="label" placeholder="Mọi dự án được làm việc" value={project} onChange={setProject} style={{ minWidth: 260 }}
          options={projects.map((p) => ({ value: p.id, label: `${p.code} – ${p.name}` }))} />}
      </div>}
      selected={sel} onClearSelection={() => setSel([])}
      selectionActions={(canDel || canEdit) && <Button danger size="small" onClick={remove}>Xóa <Kbd k="F8" /></Button>}
      table={{
        loading, dataSource: shown as any, columns: cols,
        rowSelection: canDel || canEdit ? { selectedRowKeys: sel, onChange: (k) => setSel(k as string[]) } : undefined,
        onRow: (r: any) => ({ onClick: () => open(r), style: { cursor: 'pointer', background: r.id === cur ? ROW_SELECTED_BG : undefined } }),
      }}
      foot={<RowKeyHint>{canEdit && <span><span className="kbd">F4</span> tạo mới</span>}<span>Nháp mới xóa được; người lập xóa được bản nháp của mình</span></RowKeyHint>}
    />
  )
}
