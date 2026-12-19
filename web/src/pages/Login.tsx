import { useState } from 'react'
import { App as AntApp, Button, Checkbox, Form, Input } from 'antd'
import { sb } from '../lib/supabase'
import { viError } from '../lib/supabase'
import { useApp } from '../context'

const MIN_PASSWORD = 8

/** Màn đăng nhập: chỉ bằng email (không có email = không có tài khoản) */
export default function Login() {
  const { message } = AntApp.useApp()
  const [busy, setBusy] = useState(false)
  const [forgot, setForgot] = useState(false)
  const [form] = Form.useForm()

  const submit = async (v: any) => {
    setBusy(true)
    try {
      const email = String(v.email).trim().toLowerCase()
      if (forgot) {
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin })
        if (error) throw error
        message.success('Đã gửi link đặt lại mật khẩu, hãy mở email để tiếp tục')
        setForgot(false)
      } else {
        const { error } = await sb.auth.signInWithPassword({ email, password: v.password })
        if (error) throw error
      }
    } catch (e: any) {
      message.error(viError(e.message))
    } finally { setBusy(false) }
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexWrap: 'wrap', background: '#fff' }}>
      <section style={{ flex: '1 1 480px', boxSizing: 'border-box', background: '#1F6B37', color: '#fff', padding: '48px 56px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 40 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{ background: '#fff', borderRadius: 12, padding: 6, display: 'flex' }}><img src="/logo-mark.png" alt="Logo Thiên Sơn Stone Group" style={{ width: 52, height: 52, objectFit: 'contain' }} /></div>
          <span style={{ fontSize: 16, fontWeight: 700, letterSpacing: '.06em' }}>THIENSON STONE GROUP</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 520 }}>
          <h1 style={{ margin: 0, fontSize: 44, lineHeight: 1.15 }}>Thiên Sơn ERP</h1>
          <p style={{ margin: 0, fontSize: 16, lineHeight: 1.6, color: '#D6E8DB' }}>Hệ thống quản trị doanh nghiệp thống nhất. Một tài khoản, một dữ liệu cho mọi phòng ban.</p>
        </div>
        <span style={{ fontSize: 13, color: '#B9D7C1' }}>Đá granite &amp; marble tự nhiên · Since 2002</span>
      </section>
      <section style={{ flex: '1 1 420px', boxSizing: 'border-box', padding: '48px 28px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ width: '100%', maxWidth: 380 }}>
          <h2 style={{ margin: '0 0 6px', fontSize: 26 }}>{forgot ? 'Quên mật khẩu' : 'Đăng nhập'}</h2>
          <p style={{ margin: '0 0 20px', color: '#5B635D' }}>{forgot ? 'Nhập email, hệ thống gửi link đặt lại mật khẩu.' : 'Đăng nhập bằng email công ty do Ban Quản trị hệ thống cấp.'}</p>
          <Form form={form} layout="vertical" onFinish={submit} requiredMark={false}>
            <Form.Item name="email" label="Email" rules={[{ required: true, message: 'Nhập email' }, { type: 'email', message: 'Email không hợp lệ' }]}>
              <Input size="large" placeholder="ten@thiensonstone.vn" autoComplete="username" autoFocus />
            </Form.Item>
            {!forgot && (
              <Form.Item name="password" label="Mật khẩu" rules={[{ required: true, message: 'Nhập mật khẩu' }]}>
                <Input.Password size="large" autoComplete="current-password" />
              </Form.Item>
            )}
            {!forgot && <Form.Item name="remember" valuePropName="checked" initialValue style={{ marginBottom: 8 }}><Checkbox>Ghi nhớ đăng nhập</Checkbox></Form.Item>}
            <Button type="primary" htmlType="submit" size="large" block loading={busy}>{forgot ? 'Gửi link qua email' : 'Đăng nhập'}</Button>
          </Form>
          <Button type="link" style={{ padding: 0, marginTop: 12 }} onClick={() => setForgot(!forgot)}>{forgot ? '‹ Quay lại đăng nhập' : 'Quên mật khẩu?'}</Button>
        </div>
      </section>
    </div>
  )
}

/** Đổi mật khẩu (dùng trong menu tài khoản và màn bắt buộc đổi lần đầu) */
export function PasswordForm({ onDone }: { onDone?: () => void }) {
  const { message } = AntApp.useApp()
  const { reload, endRecovery } = useApp()
  const [busy, setBusy] = useState(false)
  const save = async (v: any) => {
    setBusy(true)
    try {
      const { error } = await sb.auth.updateUser({ password: v.password })
      if (error) throw error
      await sb.rpc('password_changed')
      message.success('Đã đổi mật khẩu')
      endRecovery(); await reload(); onDone?.()
    } catch (e: any) { message.error(viError(e.message)) } finally { setBusy(false) }
  }
  return (
    <Form layout="vertical" onFinish={save} requiredMark={false}>
      <Form.Item name="password" label="Mật khẩu mới" rules={[{ required: true, min: MIN_PASSWORD, message: `Ít nhất ${MIN_PASSWORD} ký tự` }]}><Input.Password autoComplete="new-password" /></Form.Item>
      <Form.Item name="again" label="Nhập lại" dependencies={['password']}
        rules={[{ required: true, message: 'Nhập lại mật khẩu' }, ({ getFieldValue }) => ({ validator: (_, v) => (v === getFieldValue('password') ? Promise.resolve() : Promise.reject(new Error('Hai lần nhập không khớp'))) })]}>
        <Input.Password autoComplete="new-password" />
      </Form.Item>
      <Button type="primary" htmlType="submit" block loading={busy}>Lưu mật khẩu</Button>
    </Form>
  )
}

export function ChangePasswordPage() {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div className="card card-pad" style={{ width: '100%', maxWidth: 400 }}>
        <h2 style={{ marginBottom: 6 }}>Đặt mật khẩu mới</h2>
        <p style={{ margin: '0 0 16px', color: '#5B635D' }}>Lần đầu đăng nhập hoặc vừa đặt lại mật khẩu: hãy đặt mật khẩu của riêng anh/chị.</p>
        <PasswordForm />
        <Button type="link" style={{ padding: 0, marginTop: 8 }} onClick={() => sb.auth.signOut()}>Đăng xuất</Button>
      </div>
    </div>
  )
}

export function SetupHelp() {
  return (
    <div className="page" style={{ maxWidth: 640 }}>
      <div className="card card-pad">
        <h2>Chưa kết nối cơ sở dữ liệu</h2>
        <p>Đổi tên file <code>web/.env.example</code> thành <code>web/.env.local</code>, điền <b>VITE_SUPABASE_URL</b> và <b>VITE_SUPABASE_ANON_KEY</b> (Supabase → Project Settings → API), rồi chạy lại <code>npm run dev</code>. Xem HUONG_DAN.md mục 1.</p>
      </div>
    </div>
  )
}
