// Edge Function: Trợ lý AI của Thiên Sơn ERP.
// Khóa API (Gemini / ChatGPT / Claude) chỉ nằm ở máy chủ (bảng ai_secrets, web không đọc được).
//   action 'set_key' : { provider, api_key }          – chỉ Quản trị
//   action 'ask'     : { messages: [{role, content}] } – người có tích Xem ở "Trợ lý AI"
// Trợ lý KHÔNG đọc dữ liệu ERP: chỉ hướng dẫn sử dụng phần mềm và nghiệp vụ chung.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

function serviceKey(): string {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (legacy) return legacy
  try { const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'); const k = keys.default ?? Object.values(keys)[0]; if (k) return String(k) } catch { /* bỏ qua */ }
  throw new Error('Edge Function chưa có khóa bí mật của Supabase')
}

const SYSTEM = `Bạn là trợ lý của phần mềm Thiên Sơn ERP – Công ty CP Đá Granite & Marble tự nhiên Thiên Sơn (sản xuất, thương mại, thi công ốp lát đá tự nhiên, khoảng 1.000 nhân sự).
Phân hệ: Kinh doanh & Đấu thầu (khách hàng, CĐT, dự án tiềm năng, báo giá), Thiết kế – BOQ, Thi công (PO cấp vật tư, kho dự án 5 luồng, tài sản & CCDC, quỹ, tiến độ), Thanh quyết toán (hợp đồng CĐT, nghiệm thu – đề nghị thanh toán, thanh toán tổ đội), Mua hàng – XNK, Tổng kho, Nhà máy, Công nợ – Kế toán (nhập Excel từ app kế toán, Thông tư 99/2025/TT-BTC), Nhân sự, Danh mục chung, Người dùng & phân quyền.
Phím tắt: F2 sửa, F3 ghi, F4 tạo mới, F5 tìm, F8 xóa, Esc thoát, Ctrl+K tìm toàn hệ thống.
Trả lời tiếng Việt, ngắn gọn, dễ hiểu cho người không chuyên CNTT, có ví dụ công trường / kho đá khi hữu ích.
Bạn KHÔNG xem được dữ liệu trong ERP; nếu người dùng hỏi số liệu cụ thể, hướng dẫn họ mở báo cáo phù hợp.
Với câu hỏi về thuế, kế toán, lao động: nêu nguyên tắc chung và khuyên đối chiếu văn bản hiện hành / kế toán trưởng.`

type Msg = { role: 'user' | 'assistant'; content: string }

async function callProvider(provider: string, model: string, key: string, messages: Msg[]): Promise<string> {
  if (provider === 'gemini') {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM }] }, contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })) }),
    })
    const d = await r.json()
    if (!r.ok) throw new Error(d?.error?.message || `Gemini lỗi ${r.status}`)
    return d?.candidates?.[0]?.content?.parts?.map((p: any) => p.text).join('') || '(không có trả lời)'
  }
  if (provider === 'openai') {
    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages: [{ role: 'system', content: SYSTEM }, ...messages] }),
    })
    const d = await r.json()
    if (!r.ok) throw new Error(d?.error?.message || `ChatGPT lỗi ${r.status}`)
    return d?.choices?.[0]?.message?.content || '(không có trả lời)'
  }
  if (provider === 'anthropic') {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, max_tokens: 1500, system: SYSTEM, messages }),
    })
    const d = await r.json()
    if (!r.ok) throw new Error(d?.error?.message || `Claude lỗi ${r.status}`)
    return (d?.content || []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('') || '(không có trả lời)'
  }
  throw new Error('Chưa chọn nhà cung cấp AI')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Chỉ nhận POST' }, 405)
  try {
    const url = Deno.env.get('SUPABASE_URL')!
    const admin = createClient(url, serviceKey(), { auth: { persistSession: false, autoRefreshToken: false } })
    const auth = req.headers.get('Authorization') || ''
    const token = auth.replace(/^Bearer\s+/i, '')
    const { data: who, error: whoErr } = await admin.auth.getUser(token)
    if (whoErr || !who?.user) return json({ error: 'Phiên đăng nhập đã hết, hãy đăng nhập lại' }, 401)
    // Kiểm quyền bằng chính hàm has_perm trong CSDL, chạy dưới danh nghĩa người gọi
    const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY') || serviceKey(), { global: { headers: { Authorization: auth } }, auth: { persistSession: false } })
    const b = await req.json().catch(() => ({}))

    if (b.action === 'set_key') {
      const { data: me } = await admin.from('profiles').select('is_admin, active').eq('id', who.user.id).maybeSingle()
      if (!me?.is_admin || !me.active) return json({ error: 'Chỉ Quản trị được cài khóa AI' }, 403)
      const provider = String(b.provider || '')
      if (!['gemini', 'openai', 'anthropic'].includes(provider)) return json({ error: 'Nhà cung cấp không hợp lệ' }, 400)
      const key = String(b.api_key || '').trim()
      if (!key) { await admin.from('ai_secrets').delete().eq('provider', provider); return json({ ok: true, removed: true }) }
      if (key.length < 20) return json({ error: 'Khóa API không hợp lệ' }, 400)
      const { error } = await admin.from('ai_secrets').upsert({ provider, api_key: key, updated_at: new Date().toISOString() })
      if (error) return json({ error: error.message }, 400)
      await admin.from('audit_log').insert({ user_id: who.user.id, table_name: 'ai_secrets', record_id: provider, action: 'set_key', new_data: { provider } })
      return json({ ok: true })
    }

    if (b.action === 'ask') {
      const { data: ok } = await asUser.rpc('has_perm', { p: null, m: 'ai', act: 'view' })
      if (!ok) return json({ error: 'Cần tích Xem ở "Trợ lý AI"' }, 403)
      const { data: s } = await admin.from('ai_settings').select('*').eq('id', 1).maybeSingle()
      if (!s?.enabled || s.provider === 'none' || !s.model) return json({ error: 'Trợ lý AI chưa được Quản trị bật' }, 400)
      const { data: k } = await admin.from('ai_secrets').select('api_key').eq('provider', s.provider).maybeSingle()
      if (!k?.api_key) return json({ error: 'Chưa cài khóa API cho nhà cung cấp đã chọn' }, 400)
      const messages: Msg[] = (Array.isArray(b.messages) ? b.messages : []).slice(-12)
        .filter((m: any) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
        .map((m: any) => ({ role: m.role, content: m.content.slice(0, 4000) }))
      if (!messages.length || messages[messages.length - 1].role !== 'user') return json({ error: 'Chưa có câu hỏi' }, 400)
      const answer = await callProvider(s.provider, s.model, k.api_key, messages)
      return json({ answer })
    }
    return json({ error: 'Thao tác không hợp lệ' }, 400)
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500)
  }
})
