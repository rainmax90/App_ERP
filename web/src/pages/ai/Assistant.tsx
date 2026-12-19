// Trợ lý AI: hỏi đáp cách dùng ERP / nghiệp vụ. Quản trị chọn nhà cung cấp, model và nhập khóa (khóa chỉ lưu ở máy chủ).
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Alert, App as AntApp, Button, Input, Select, Switch } from 'antd'
import { sb, q, rpc, callFn } from '../../lib/supabase'
import { PageHead } from '../../components/templates'
import { useApp } from '../../context'

type Msg = { role: 'user' | 'assistant'; content: string }
const PROVIDERS = [{ value: 'none', label: 'Chưa dùng' }, { value: 'gemini', label: 'Google Gemini' }, { value: 'openai', label: 'OpenAI ChatGPT' }, { value: 'anthropic', label: 'Anthropic Claude' }]

export default function Assistant() {
  const { message } = AntApp.useApp()
  const { isAdmin } = useApp()
  const [params] = useSearchParams()
  const [st, setSt] = useState<any>(null)
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [text, setText] = useState(params.get('q') || '')
  const [busy, setBusy] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  const load = () => rpc('ai_status', {}).then((r) => setSt(r?.[0] || null)).catch(() => setSt(null))
  useEffect(() => { load() }, [])
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }) }, [msgs])
  const ready = st?.enabled && st?.has_key && st?.provider !== 'none'

  const ask = async () => {
    const t = text.trim()
    if (!t || busy) return
    const next = [...msgs, { role: 'user' as const, content: t }]
    setMsgs(next); setText(''); setBusy(true)
    try { const r = await callFn('ai-assistant', { action: 'ask', messages: next }); setMsgs([...next, { role: 'assistant', content: r.answer }]) }
    catch (e: any) { message.error(e.message); setMsgs(next) } finally { setBusy(false) }
  }

  return (
    <main className="page">
      <PageHead title="Trợ lý AI" sub="Hỏi cách dùng phần mềm, quy trình, phím tắt… Trợ lý không đọc dữ liệu trong ERP." />
      {!ready && <Alert type="info" showIcon title={isAdmin ? 'Trợ lý chưa bật – cài đặt ở khung bên dưới.' : 'Trợ lý chưa được Quản trị bật. Ô tìm kiếm (Ctrl+K) vẫn dùng được.'} />}
      <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12, minHeight: 360 }}>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10, maxHeight: '55vh', overflow: 'auto' }}>
          {!msgs.length && <div style={{ color: '#5B635D' }}>Ví dụ: "Cách nhập phiếu xuất cho dự án từ PO cấp vật tư?", "Hợp đồng CĐT giữ lại bảo hành 5% thì đề nghị thanh toán tính thế nào?"</div>}
          {msgs.map((m, i) => (
            <div key={i} style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '85%', whiteSpace: 'pre-wrap', padding: '10px 14px', borderRadius: 14,
              background: m.role === 'user' ? '#1F6B37' : '#F1F4F1', color: m.role === 'user' ? '#fff' : 'inherit' }}>{m.content}</div>
          ))}
          {busy && <div style={{ color: '#5B635D' }}>Đang trả lời…</div>}
          <div ref={end} />
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Input.TextArea autoSize={{ minRows: 1, maxRows: 5 }} value={text} disabled={!ready} placeholder="Nhập câu hỏi, Enter để gửi (Shift+Enter xuống dòng)"
            onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask() } }} />
          <Button type="primary" disabled={!ready} loading={busy} onClick={ask}>Gửi</Button>
          {!!msgs.length && <Button onClick={() => setMsgs([])}>Cuộc mới</Button>}
        </div>
      </section>
      {isAdmin && <AiSettings st={st} onSaved={load} />}
    </main>
  )
}

function AiSettings({ st, onSaved }: { st: any; onSaved: () => void }) {
  const { message } = AntApp.useApp()
  const [provider, setProvider] = useState('none')
  const [model, setModel] = useState('')
  const [enabled, setEnabled] = useState(false)
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (st) { setProvider(st.provider); setModel(st.model || ''); setEnabled(st.enabled) } }, [st])
  const save = async () => {
    if (provider !== 'none' && !model.trim()) return message.error('Nhập tên model (xem trên trang của nhà cung cấp)')
    setBusy(true)
    try {
      if (key.trim()) await callFn('ai-assistant', { action: 'set_key', provider, api_key: key.trim() })
      await q(sb.from('ai_settings').update({ provider, model: model.trim() || null, enabled: enabled && provider !== 'none' }).eq('id', 1))
      setKey(''); message.success('Đã lưu cài đặt AI'); onSaved()
    } catch (e: any) { message.error(e.message) } finally { setBusy(false) }
  }
  return (
    <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 720 }}>
      <h2>Cài đặt AI (Quản trị)</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
        <label>Nhà cung cấp<Select value={provider} onChange={setProvider} options={PROVIDERS} style={{ width: '100%' }} /></label>
        <label>Model<Input value={model} onChange={(e) => setModel(e.target.value)} placeholder="Tên model đúng như nhà cung cấp công bố" /></label>
      </div>
      <label>Khóa API {st?.has_key && st.provider === provider ? <span className="tag green">đã cài</span> : <span className="tag grey">chưa cài</span>}
        <Input.Password value={key} onChange={(e) => setKey(e.target.value)} placeholder="Dán khóa mới (để trống = giữ khóa cũ)" autoComplete="off" /></label>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Switch checked={enabled} onChange={setEnabled} /> Bật trợ lý cho người có tích Xem ở "Trợ lý AI"</label>
      <small style={{ color: '#5B635D' }}>Khóa gửi thẳng lên máy chủ (Edge Function "ai-assistant"), không lưu trên trình duyệt, web không đọc lại được. Gemini có gói miễn phí giới hạn lượt dùng (tạo khóa ở Google AI Studio); ChatGPT và Claude tính phí theo lượt.</small>
      <Button type="primary" loading={busy} onClick={save} style={{ alignSelf: 'flex-start' }}>Lưu cài đặt</Button>
    </section>
  )
}
