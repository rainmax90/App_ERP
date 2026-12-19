import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { App as AntApp, Button, Checkbox, Form, Input, Select, Spin } from 'antd'
import { sb, q } from '../../lib/supabase'
import { useApp } from '../../context'
import { Kbd, useHotkeys } from '../../hotkeys'
import { PageHead, RecordPage } from '../../components/templates'

const CUSTOMER_TYPES = ['CĐT', 'Tổng thầu', 'Kiến trúc sư', 'Đại lý', 'Khách lẻ']

/** ③ Hồ sơ: một đối tác (khách hàng / nhà cung cấp). Chế độ Xem → F2 Sửa → F3 Lưu */
export default function PartnerForm() {
  const { id } = useParams()
  const isNew = id === 'new'
  const nav = useNavigate()
  const { message } = AntApp.useApp()
  const { perm } = useApp()
  const [form] = Form.useForm()
  const [rec, setRec] = useState<any>(null)
  const [projects, setProjects] = useState<any[]>([])
  const [editing, setEditing] = useState(isNew)
  const [busy, setBusy] = useState(false)
  const canEdit = perm('catalog', 'edit')
  const isCustomer = Form.useWatch('is_customer', form)

  const load = async () => {
    if (isNew) { form.setFieldsValue({ is_customer: true, is_supplier: false }); return }
    try {
      const [r, p] = await Promise.all([
        q(sb.from('partners').select('*').eq('id', id).single()),
        q(sb.from('projects').select('id, code, name, active').eq('customer_id', id).order('code')),
      ])
      setRec(r); setProjects(p); form.setFieldsValue(r)
    } catch (e: any) { message.error(e.message) }
  }
  useEffect(() => { load() }, [id])

  const save = async () => {
    if (!editing) return
    const v = await form.validateFields()
    if (!v.is_customer) v.customer_type = null
    setBusy(true)
    try {
      if (isNew) {
        const r = await q(sb.from('partners').insert(v).select('id').single())
        message.success('Đã tạo đối tác'); nav('/catalog/partners/' + r.id, { replace: true })
      } else {
        await q(sb.from('partners').update(v).eq('id', id))
        message.success('Đã lưu'); setEditing(false); load()
      }
    } catch (e: any) { message.error(e.message) } finally { setBusy(false) }
  }
  const cancel = () => { if (isNew) nav('/catalog/partners'); else { form.setFieldsValue(rec); setEditing(false) } }
  useHotkeys({ F2: () => canEdit && setEditing(true), F3: save })

  if (!isNew && !rec) return <main className="page"><Spin /></main>
  const title = isNew ? 'Đối tác mới' : `${rec.code} – ${rec.name}`

  return (
    <RecordPage
      head={<PageHead back={{ to: '/catalog/partners', label: 'Khách hàng & nhà cung cấp' }} title={title}
        sub={editing ? 'Đang sửa' : 'Chế độ xem'}
        actions={canEdit && (editing
          ? <><Button size="large" onClick={cancel}>Hủy</Button><Button type="primary" size="large" loading={busy} onClick={save}>Lưu <Kbd k="F3" /></Button></>
          : <Button size="large" onClick={() => setEditing(true)}>Sửa <Kbd k="F2" /></Button>)} />}
      facts={isNew ? undefined : [
        { label: 'Loại', value: [rec.is_customer && 'Khách hàng', rec.is_supplier && 'Nhà cung cấp'].filter(Boolean).join(' · ') },
        { label: 'Phân loại khách hàng', value: rec.customer_type || '—' },
        { label: 'Dự án gắn với khách hàng', value: projects.length, hi: true },
      ]}
      logFor={isNew ? undefined : { table: 'partners', id }}
    >
      <section className="card card-pad">
        <Form form={form} layout="vertical" disabled={!editing} requiredMark="optional">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', columnGap: 16 }}>
            <Form.Item name="code" label="Mã" rules={[{ required: true, message: 'Nhập mã' }]}><Input placeholder="vd. KH-001" /></Form.Item>
            <Form.Item name="name" label="Tên" rules={[{ required: true, message: 'Nhập tên' }]}><Input /></Form.Item>
            <Form.Item label="Loại" required>
              <div style={{ display: 'flex', gap: 16 }}>
                <Form.Item name="is_customer" valuePropName="checked" noStyle><Checkbox>Khách hàng</Checkbox></Form.Item>
                <Form.Item name="is_supplier" valuePropName="checked" noStyle><Checkbox>Nhà cung cấp</Checkbox></Form.Item>
              </div>
            </Form.Item>
            {isCustomer && <Form.Item name="customer_type" label="Phân loại khách hàng"><Select allowClear options={CUSTOMER_TYPES.map((x) => ({ value: x, label: x }))} /></Form.Item>}
            <Form.Item name="tax_code" label="Mã số thuế"><Input /></Form.Item>
            <Form.Item name="phone" label="Điện thoại"><Input /></Form.Item>
            <Form.Item name="email" label="Email" rules={[{ type: 'email', message: 'Email không hợp lệ' }]}><Input /></Form.Item>
          </div>
          <Form.Item name="address" label="Địa chỉ"><Input /></Form.Item>
          <Form.Item name="note" label="Ghi chú" style={{ marginBottom: 0 }}><Input.TextArea rows={2} /></Form.Item>
        </Form>
      </section>
      {!isNew && !!projects.length && (
        <section className="card card-pad">
          <h2 style={{ marginBottom: 10 }}>Dự án của khách hàng</h2>
          {projects.map((p) => <div key={p.id} style={{ padding: '6px 0', borderBottom: '1px solid #EEF0EE' }}><b style={{ color: '#1F6B37' }}>{p.code}</b> {p.name} {!p.active && <span className="tag grey">Đã đóng</span>}</div>)}
        </section>
      )}
    </RecordPage>
  )
}
