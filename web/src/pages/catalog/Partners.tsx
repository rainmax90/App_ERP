import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { App as AntApp, Button, Input, Modal } from 'antd'
import type { InputRef } from 'antd'
import { sb, q, del } from '../../lib/supabase'
import { viCompare } from '../../lib/format'
import { useApp } from '../../context'
import { Kbd, useHotkeys } from '../../hotkeys'
import { ListPage, PageHead } from '../../components/templates'

/** ② Danh sách: Khách hàng & nhà cung cấp */
export default function Partners() {
  const { message } = AntApp.useApp()
  const nav = useNavigate()
  const { perm } = useApp()
  const [rows, setRows] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [kind, setKind] = useState('all')
  const [text, setText] = useState('')
  const [sel, setSel] = useState<string[]>([])
  const searchRef = useRef<InputRef>(null)
  const canEdit = perm('catalog', 'edit'), canDel = perm('catalog', 'delete')

  const load = async () => {
    setLoading(true)
    try { setRows(await q(sb.from('partners').select('*').order('code'))) } catch (e: any) { message.error(e.message) } finally { setLoading(false) }
  }
  useEffect(() => { load() }, [])

  const shown = useMemo(() => {
    const t = text.trim().toLowerCase()
    return rows.filter((r) => (kind === 'all' || (kind === 'kh' ? r.is_customer : r.is_supplier))
      && (!t || [r.code, r.name, r.tax_code, r.phone, r.email].some((v) => (v || '').toLowerCase().includes(t))))
  }, [rows, kind, text])

  const remove = () => {
    if (!sel.length || !canDel) return
    Modal.confirm({
      title: `Xóa ${sel.length} đối tác đã tích?`, content: 'Đối tác đã gắn với dự án, phiếu… sẽ không xóa được.', okText: 'Xóa', okButtonProps: { danger: true }, cancelText: 'Hủy',
      onOk: async () => {
        try { await del('partners', sel); message.success('Đã xóa'); setSel([]); load() } catch (e: any) { message.error(e.message) }
      },
    })
  }
  useHotkeys({ F4: () => canEdit && nav('/catalog/partners/new'), F5: () => searchRef.current?.focus(), F8: remove })

  return (
    <ListPage
      head={<PageHead title="Khách hàng & nhà cung cấp" actions={canEdit && <Button type="primary" size="large" onClick={() => nav('/catalog/partners/new')}>+ Đối tác mới <Kbd k="F4" /></Button>} />}
      quick={[
        { key: 'all', label: 'Tất cả', count: rows.length },
        { key: 'kh', label: 'Khách hàng', count: rows.filter((r) => r.is_customer).length },
        { key: 'ncc', label: 'Nhà cung cấp', count: rows.filter((r) => r.is_supplier).length },
      ]}
      quickValue={kind} onQuick={setKind}
      toolbar={<Input ref={searchRef} allowClear placeholder="Tìm mã, tên, MST, điện thoại, email… (F5)" value={text} onChange={(e) => setText(e.target.value)} style={{ maxWidth: 360 }} />}
      selected={sel} onClearSelection={() => setSel([])}
      selectionActions={canDel && <Button danger size="small" onClick={remove}>Xóa <Kbd k="F8" /></Button>}
      table={{
        loading, dataSource: shown,
        rowSelection: canDel ? { selectedRowKeys: sel, onChange: (k) => setSel(k as string[]) } : undefined,
        onRow: (r) => ({ onClick: () => nav('/catalog/partners/' + r.id), style: { cursor: 'pointer' } }),
        columns: [
          { title: 'Mã', dataIndex: 'code', width: 120, sorter: (a, b) => viCompare(a.code, b.code), render: (v) => <b style={{ color: '#1F6B37' }}>{v}</b> },
          { title: 'Tên', dataIndex: 'name', sorter: (a, b) => viCompare(a.name, b.name) },
          { title: 'Loại', width: 200, render: (_, r) => <>{r.is_customer && <span className="tag green">Khách hàng</span>} {r.is_supplier && <span className="tag amber">Nhà cung cấp</span>}</> },
          { title: 'Phân loại KH', dataIndex: 'customer_type', width: 130 },
          { title: 'MST', dataIndex: 'tax_code', width: 130 },
          { title: 'Điện thoại', dataIndex: 'phone', width: 130 },
          { title: 'Email', dataIndex: 'email', width: 200 },
        ],
      }}
      foot="F4 tạo mới · F5 tìm · bấm vào dòng để mở · tích rồi F8 xóa (chưa phát sinh)"
    />
  )
}
