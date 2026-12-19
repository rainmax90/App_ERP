import { useEffect, useMemo, useState } from 'react'
import { App as AntApp, Button, Checkbox, Drawer, Form, Input, Modal, Select, Switch, Table } from 'antd'
import { sb, q, callFn } from '../../lib/supabase'
import { viCompare } from '../../lib/format'
import { useApp } from '../../context'
import { Kbd, useHotkeys } from '../../hotkeys'
import { ListPage, PageHead } from '../../components/templates'

type Perm = { can_view: boolean; can_edit: boolean; can_delete: boolean; can_approve: boolean }
const ACTS: { key: keyof Perm; label: string }[] = [
  { key: 'can_view', label: 'Xem' }, { key: 'can_edit', label: 'Sửa' }, { key: 'can_delete', label: 'Xóa' }, { key: 'can_approve', label: 'Duyệt' },
]
const EMPTY: Perm = { can_view: false, can_edit: false, can_delete: false, can_approve: false }

/** Người dùng & phân quyền (chỉ Quản trị). Đăng nhập bằng email; quyền = dự án được làm việc + tích theo phân hệ. */
export default function Users() {
  const { message } = AntApp.useApp()
  const { session, reload: reloadMe } = useApp()
  const [rows, setRows] = useState<any[]>([])
  const [perms, setPerms] = useState<any[]>([])
  const [modules, setModules] = useState<any[]>([])
  const [depts, setDepts] = useState<any[]>([])
  const [projects, setProjects] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [text, setText] = useState('')
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<any>(null)

  const load = async () => {
    setLoading(true)
    try {
      const [u, p, m, d, pr] = await Promise.all([
        q(sb.from('profiles').select('*').order('email')), q(sb.from('user_perms').select('*')),
        q(sb.from('modules').select('*').order('sort')), q(sb.from('departments').select('id, code, name').order('sort').order('code')),
        q(sb.from('projects').select('id, code, name').eq('active', true).order('code')),
      ])
      setRows(u); setPerms(p); setModules(m); setDepts(d); setProjects(pr)
    } catch (e: any) { message.error(e.message) } finally { setLoading(false) }
  }
  useEffect(() => { load() }, [])
  useHotkeys({ F4: () => setCreating(true) })

  const deptName = (id: string) => depts.find((d) => d.id === id)?.name ?? ''
  const shown = useMemo(() => {
    const t = text.trim().toLowerCase()
    return t ? rows.filter((r) => [r.email, r.full_name, deptName(r.department_id)].some((v) => (v || '').toLowerCase().includes(t))) : rows
  }, [rows, text, depts])

  return (
    <>
      <ListPage
        head={<PageHead title="Người dùng & phân quyền" sub="Đăng nhập bằng email · không có email thì không có tài khoản"
          actions={<Button type="primary" size="large" onClick={() => setCreating(true)}>+ Tạo tài khoản <Kbd k="F4" /></Button>} />}
        toolbar={<Input allowClear placeholder="Tìm email, họ tên, phòng ban…" value={text} onChange={(e) => setText(e.target.value)} style={{ maxWidth: 340 }} />}
        table={{
          loading, dataSource: shown,
          onRow: (r) => ({ onClick: () => setEditing(r), style: { cursor: 'pointer' } }),
          columns: [
            { title: 'Họ tên', dataIndex: 'full_name', sorter: (a, b) => viCompare(a.full_name, b.full_name), render: (v, r) => <><b>{v}</b> {r.is_admin && <span className="tag red">Quản trị</span>}</> },
            { title: 'Email', dataIndex: 'email', width: 260 },
            { title: 'Phòng ban', dataIndex: 'department_id', width: 200, render: deptName },
            { title: 'Phân hệ được tích', width: 160, render: (_, r) => r.is_admin ? 'Toàn quyền' : `${perms.filter((p) => p.user_id === r.id && p.can_view).length} phân hệ` },
            { title: 'Trạng thái', dataIndex: 'active', width: 130, render: (v, r) => <>{v ? <span className="tag green">Hoạt động</span> : <span className="tag grey">Ngừng</span>} {r.must_change_password && <span className="tag amber">Chờ đổi MK</span>}</> },
          ],
        }}
        foot="Bấm vào dòng để sửa phân quyền, đặt lại mật khẩu hoặc ngừng hoạt động"
      />
      {creating && <CreateUser depts={depts} onClose={() => setCreating(false)} onDone={() => { setCreating(false); load() }} />}
      {editing && (
        <EditUser user={editing} isMe={editing.id === session?.user.id} modules={modules} depts={depts} projects={projects}
          perms={perms.filter((p) => p.user_id === editing.id)}
          onClose={() => setEditing(null)} onDone={async () => { setEditing(null); await load(); if (editing.id === session?.user.id) reloadMe() }} />
      )}
    </>
  )
}

function CreateUser({ depts, onClose, onDone }: { depts: any[]; onClose: () => void; onDone: () => void }) {
  const { message } = AntApp.useApp()
  const [form] = Form.useForm()
  const [busy, setBusy] = useState(false)
  const save = async () => {
    const v = await form.validateFields()
    setBusy(true)
    try {
      await callFn('admin-users', { action: 'create', ...v, must_change: v.must_change !== false })
      message.success(`Đã tạo tài khoản ${v.email}. Báo mật khẩu tạm cho người dùng; lần đầu đăng nhập sẽ phải đổi.`)
      onDone()
    } catch (e: any) { message.error(e.message) } finally { setBusy(false) }
  }
  return (
    <Modal open title="Tạo tài khoản" onCancel={onClose} onOk={save} okText="Tạo" cancelText="Hủy" confirmLoading={busy}>
      <Form form={form} layout="vertical" requiredMark="optional" initialValues={{ must_change: true }}>
        <Form.Item name="full_name" label="Họ tên" rules={[{ required: true, message: 'Nhập họ tên' }]}><Input /></Form.Item>
        <Form.Item name="email" label="Email (dùng để đăng nhập)" rules={[{ required: true, message: 'Nhập email' }, { type: 'email', message: 'Email không hợp lệ' }]}><Input placeholder="ten@thiensonstone.vn" /></Form.Item>
        <Form.Item name="department_id" label="Phòng ban"><Select allowClear showSearch optionFilterProp="label" options={depts.map((d) => ({ value: d.id, label: d.name }))} /></Form.Item>
        <Form.Item name="password" label="Mật khẩu tạm" rules={[{ required: true, min: 8, message: 'Ít nhất 8 ký tự' }]}><Input.Password autoComplete="new-password" /></Form.Item>
        <Form.Item name="must_change" valuePropName="checked" style={{ marginBottom: 0 }}><Checkbox>Bắt buộc đổi mật khẩu khi đăng nhập lần đầu</Checkbox></Form.Item>
      </Form>
      <p style={{ margin: '12px 0 0', fontSize: 12, color: '#5B635D' }}>Tạo xong, bấm vào dòng của người đó để tích quyền theo phân hệ.</p>
    </Modal>
  )
}

function EditUser({ user, isMe, modules, depts, projects, perms, onClose, onDone }: {
  user: any; isMe: boolean; modules: any[]; depts: any[]; projects: any[]; perms: any[]; onClose: () => void; onDone: () => void
}) {
  const { message } = AntApp.useApp()
  const [info, setInfo] = useState({ full_name: user.full_name, department_id: user.department_id, active: user.active, is_admin: user.is_admin })
  const [ticks, setTicks] = useState<Record<string, Perm>>(() => Object.fromEntries(perms.map((p) => [p.module, { can_view: p.can_view, can_edit: p.can_edit, can_delete: p.can_delete, can_approve: p.can_approve }])))
  const [myProjects, setMyProjects] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [pwOpen, setPwOpen] = useState(false)

  useEffect(() => { sb.from('user_projects').select('project_id').eq('user_id', user.id).then(({ data }) => setMyProjects((data || []).map((x) => x.project_id))) }, [user.id])

  // Tích Sửa / Xóa / Duyệt tự tích Xem; bỏ Xem thì bỏ hết quyền của phân hệ đó (giống BTC)
  const toggle = (m: string, k: keyof Perm, v: boolean) => setTicks((t) => {
    const cur = { ...(t[m] || EMPTY), [k]: v }
    if (k === 'can_view' && !v) Object.assign(cur, EMPTY)
    if (k !== 'can_view' && v) cur.can_view = true
    return { ...t, [m]: cur }
  })
  const needProjects = modules.some((m) => m.project_scoped && ticks[m.code]?.can_view)

  const save = async () => {
    if (isMe && (!info.active || !info.is_admin) && user.is_admin) return message.error('Không tự bỏ quyền Quản trị hoặc tự ngừng hoạt động tài khoản của mình')
    setBusy(true)
    try {
      await q(sb.from('profiles').update(info).eq('id', user.id))
      await q(sb.from('user_perms').delete().eq('user_id', user.id))
      const rows = Object.entries(ticks).filter(([, p]) => p.can_view).map(([module, p]) => ({ user_id: user.id, module, ...p }))
      if (rows.length) await q(sb.from('user_perms').insert(rows))
      await q(sb.from('user_projects').delete().eq('user_id', user.id))
      if (myProjects.length) await q(sb.from('user_projects').insert(myProjects.map((project_id) => ({ user_id: user.id, project_id }))))
      message.success('Đã lưu phân quyền'); onDone()
    } catch (e: any) { message.error(e.message) } finally { setBusy(false) }
  }

  return (
    <Drawer open onClose={onClose} size={720} title={`${user.full_name} · ${user.email}`}
      extra={<Button type="primary" loading={busy} onClick={save}>Lưu</Button>}>
      <Form layout="vertical">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', columnGap: 16 }}>
          <Form.Item label="Họ tên"><Input value={info.full_name} onChange={(e) => setInfo({ ...info, full_name: e.target.value })} /></Form.Item>
          <Form.Item label="Phòng ban"><Select allowClear value={info.department_id} onChange={(v) => setInfo({ ...info, department_id: v ?? null })} options={depts.map((d) => ({ value: d.id, label: d.name }))} /></Form.Item>
        </div>
        <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginBottom: 16 }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Switch checked={info.active} onChange={(v) => setInfo({ ...info, active: v })} /> Hoạt động</label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Switch checked={info.is_admin} onChange={(v) => setInfo({ ...info, is_admin: v })} /> Quản trị (toàn quyền)</label>
          <Button onClick={() => setPwOpen(true)}>Đặt lại mật khẩu</Button>
        </div>
      </Form>
      {info.is_admin ? <p className="alert-row red" style={{ margin: 0 }}>Quản trị có toàn quyền ở mọi phân hệ, không cần tích.</p> : (
        <>
          <h3 style={{ margin: '0 0 8px' }}>Quyền theo phân hệ</h3>
          <Table size="small" rowKey="code" pagination={false} dataSource={modules}
            columns={[
              { title: 'Phân hệ', render: (_, m) => <><b>{m.name}</b><br /><small style={{ color: '#5B635D' }}>{m.grp}{m.project_scoped ? ' · theo dự án' : ''}</small></> },
              ...ACTS.map((a) => ({
                title: a.label, width: 70, align: 'center' as const,
                render: (_: any, m: any) => <Checkbox aria-label={`${a.label} ở ${m.name}`} checked={!!ticks[m.code]?.[a.key]} onChange={(e) => toggle(m.code, a.key, e.target.checked)} />,
              })),
            ]} />
          <h3 style={{ margin: '16px 0 8px' }}>Dự án được làm việc {needProjects ? '' : <small style={{ fontWeight: 400, color: '#5B635D' }}>(chỉ cần khi có tích ở phân hệ theo dự án)</small>}</h3>
          <Select mode="multiple" style={{ width: '100%' }} placeholder="Chọn dự án" value={myProjects} onChange={setMyProjects} optionFilterProp="label"
            options={projects.map((p) => ({ value: p.id, label: `${p.code} – ${p.name}` }))} />
        </>
      )}
      {pwOpen && <ResetPassword user={user} onClose={() => setPwOpen(false)} />}
    </Drawer>
  )
}

function ResetPassword({ user, onClose }: { user: any; onClose: () => void }) {
  const { message } = AntApp.useApp()
  const [form] = Form.useForm()
  const [busy, setBusy] = useState(false)
  const save = async () => {
    const v = await form.validateFields()
    setBusy(true)
    try { await callFn('admin-users', { action: 'reset_password', user_id: user.id, password: v.password, must_change: true }); message.success('Đã đặt lại mật khẩu'); onClose() }
    catch (e: any) { message.error(e.message) } finally { setBusy(false) }
  }
  return (
    <Modal open title={`Đặt lại mật khẩu · ${user.email}`} onCancel={onClose} onOk={save} okText="Đặt lại" cancelText="Hủy" confirmLoading={busy}>
      <Form form={form} layout="vertical">
        <Form.Item name="password" label="Mật khẩu tạm mới" rules={[{ required: true, min: 8, message: 'Ít nhất 8 ký tự' }]}><Input.Password autoComplete="new-password" /></Form.Item>
      </Form>
      <small style={{ color: '#5B635D' }}>Người dùng sẽ phải đổi mật khẩu khi đăng nhập lại.</small>
    </Modal>
  )
}
