// Form chứng từ / hồ sơ dùng chung (mẫu ③ RecordPage): đầu chứng từ + bảng dòng + nút chuyển trạng thái + nhật ký.
// Phím: F2 Sửa · F3 Ghi · F4 Tạo mới · F8 Xóa (khi còn Nháp) · Esc về danh sách (hỏi nếu chưa ghi). Enter sang ô tiếp theo.
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Alert, App as AntApp, Button, Form, Modal, Spin } from 'antd'
import { sb, q, fetchAll } from '../lib/supabase'
import { fmtDateTime, fmtMoney, fmtQty } from '../lib/format'
import { EscHint, HotkeyBar, enterToNext, focusFirst, useEditMode } from '../hotkeys'
import { PageHead, RecordPage } from '../components/templates'
import type { Fact, Step } from '../components/templates'
import { useApp } from '../context'
import { useApp as useProject } from '../btc/context'
import { FieldInput, fieldText, isRO } from './Field'
import { LinesEditor, lineAmount, linesTotal, newKey } from './LinesEditor'
import { invalidate, useRefMaps } from './lookup'
import { StatusTag } from './DocList'
import type { Ctx, DocDef, FieldDef, FlowDef, Rec } from './types'
import { PRINT } from '../pages/print/DocPrint'

const NEG = new Set(['cancelled', 'lost', 'superseded'])

export default function DocForm({ def }: { def: DocDef }) {
  const { id = 'new' } = useParams()
  const [params] = useSearchParams()
  const nav = useNavigate()
  const { message, modal } = AntApp.useApp()
  const { perm, isAdmin, session } = useApp()
  const { projectId } = useProject()
  const isNew = id === 'new'
  const [rec, setRec] = useState<Rec | null>(null)
  const [lines, setLines] = useState<Rec[]>([])
  const [orig, setOrig] = useState<Rec[]>([])
  const [busy, setBusy] = useState(false)
  const [ask, setAsk] = useState<{ flow: FlowDef; vals: Rec } | null>(null)
  const back = () => nav(`/d/${def.key}`)
  const em = useEditMode({ isNew, onExit: back })

  const ctx: Ctx = { perm, projectId, isAdmin, userId: session?.user.id, reload: () => load(), nav }
  const statusField: FieldDef | null = def.freeStatus ? { name: 'status', label: 'Giai đoạn', type: 'select', required: true, options: def.statuses.map((s) => [s.key, s.label]) } : null
  const headerFields = statusField ? [statusField, ...def.header] : def.header
  const refTables = [...headerFields, ...(def.lines?.fields || [])].filter((f) => f.type === 'ref').map((f) => f.ref!)
  const maps = useRefMaps(refTables)

  const load = async () => {
    if (isNew) {
      const base: Rec = { ...(def.defaults?.(ctx, params) || {}) }
      if (def.projectScoped && !base.project_id) base.project_id = params.get('project') || projectId
      if (def.freeStatus && !base.status) base.status = def.statuses[0].key
      setRec(base); setLines([]); setOrig([]); focusFirst()
      return
    }
    try {
      const h = await q(sb.from(def.table).select('*').eq('id', id).maybeSingle())
      if (!h) { message.error(`Không tìm thấy ${def.noun} (hoặc bạn không có quyền xem)`); return back() }
      setRec(h)
      if (def.lines) {
        const ls = (await fetchAll(() => sb.from(def.lines!.table).select('*').eq(def.lines!.fk, id).order('sort').order('id'))).map((l) => ({ ...l, _key: l.id }))
        setLines(ls); setOrig(ls)
      }
      if (em.takeAutoEdit()) em.startEdit()
    } catch (e: any) { message.error(e.message) }
  }
  useEffect(() => { load() }, [id])

  const editableStatus = !def.statuses.length || def.freeStatus || def.editable.includes(rec?.status)
  const canEdit = perm(def.module, 'edit') && editableStatus
  const canDelete = !isNew && editableStatus && (perm(def.module, 'delete') || (rec?.created_by === session?.user.id && perm(def.module, 'edit')))
  const linesEditable = !!def.lines && (isNew || def.lines.editable.includes(rec?.status) || !def.statuses.length)

  const setField = (f: FieldDef, v: any, row?: any) => { em.setDirty(); setRec((r) => ({ ...r!, [f.name]: v, ...(f.onPick?.(v, row, r!) || {}) })) }

  const save = async () => {
    if (!rec) return
    const vis = headerFields.filter((f) => !f.show || f.show(rec))
    const miss = vis.filter((f) => f.required && (rec[f.name] === null || rec[f.name] === undefined || rec[f.name] === ''))
    if (miss.length) return message.error(`Nhập ${miss.map((m) => m.label).join(', ')}`)
    if (def.lines) {
      const bad = lines.findIndex((l) => def.lines!.fields.some((f) => f.required && (l[f.name] === null || l[f.name] === undefined || l[f.name] === '')))
      if (bad >= 0) return message.error(`Dòng ${bad + 1}: nhập đủ ${def.lines.fields.filter((f) => f.required).map((f) => f.label).join(', ')}`)
    }
    setBusy(true)
    try {
      const payload: Rec = {}
      for (const f of headerFields) if (!(f.name in payload) && (isNew || !isRO(f, rec))) payload[f.name] = rec[f.name] ?? null
      let hid = id
      if (isNew) {
        const r = await q<any[]>(sb.from(def.table).insert(payload).select('id'))
        hid = r[0].id
      } else {
        await q(sb.from(def.table).update(payload).eq('id', id))
      }
      if (def.lines && linesEditable) await saveLines(hid)
      invalidate(def.table)
      message.success('Đã ghi')
      em.stopEdit()
      if (isNew) nav(`/d/${def.key}/${hid}`, { replace: true }); else load()
    } catch (e: any) { message.error(e.message) } finally { setBusy(false) }
  }

  const saveLines = async (hid: string) => {
    const L = def.lines!
    const skip = new Set(['id', '_key', 'amount', ...(L.computed || [])])
    const clean = (r: Rec, i: number) => {
      const o: Rec = { [L.fk]: hid, sort: i }
      for (const f of L.fields) if (!skip.has(f.name)) o[f.name] = r[f.name] ?? null
      return o
    }
    const keep = new Set(lines.filter((l) => l.id).map((l) => l.id))
    const gone = orig.filter((o) => !keep.has(o.id)).map((o) => o.id)
    if (gone.length) await q(sb.from(L.table).delete().in('id', gone))
    for (const [i, l] of lines.entries()) {
      if (!l.id) continue
      const o = orig.find((x) => x.id === l.id)
      const c = clean(l, i)
      if (!o || Object.keys(c).some((k) => (o[k] ?? null) !== (c[k] ?? null))) await q(sb.from(L.table).update(c).eq('id', l.id))
    }
    const fresh = lines.map((l, i) => ({ l, i })).filter((x) => !x.l.id).map((x) => clean(x.l, x.i))
    for (let i = 0; i < fresh.length; i += 500) await q(sb.from(L.table).insert(fresh.slice(i, i + 500)))
  }

  const move = async (flow: FlowDef, extra: Rec = {}) => {
    const err = flow.check?.(rec!, lines)
    if (err) return message.error(err)
    if (flow.ask?.length && !ask) return setAsk({ flow, vals: Object.fromEntries(flow.ask.map((f) => [f.name, rec![f.name]])) })
    const go = async () => {
      setBusy(true)
      try {
        await q(sb.from(def.table).update({ status: flow.to, ...extra }).eq('id', id))
        invalidate(def.table); message.success(`Đã chuyển: ${def.statuses.find((s) => s.key === flow.to)?.label}`); setAsk(null); load()
      } catch (e: any) { message.error(e.message) } finally { setBusy(false) }
    }
    if (flow.confirm && !flow.ask?.length) modal.confirm({ title: flow.label + '?', content: flow.confirm, okText: flow.label, okButtonProps: { danger: flow.danger }, cancelText: 'Thôi', onOk: go })
    else go()
  }

  const remove = () => modal.confirm({
    title: `Xóa ${def.noun} ${rec?.no ?? ''}?`, content: 'Chỉ xóa được khi còn Nháp / chưa phát sinh.', okText: 'Xóa', okButtonProps: { danger: true }, cancelText: 'Hủy',
    onOk: async () => { try { await q(sb.from(def.table).delete().eq('id', id)); invalidate(def.table); message.success('Đã xóa'); back() } catch (e: any) { message.error(e.message) } },
  })

  const steps: Step[] | undefined = useMemo(() => {
    if (!rec || !def.statuses.length || def.freeStatus) return undefined
    const main = def.statuses.filter((s) => !NEG.has(s.key))
    const i = main.findIndex((s) => s.key === rec.status)
    return main.map((s, j) => ({ label: s.label, state: i < 0 ? 'todo' : j < i ? 'done' : j === i ? 'current' : 'todo' }))
  }, [rec?.status])

  if (!rec) return <div style={{ padding: 80, textAlign: 'center' }}><Spin size="large" /></div>

  const total = linesTotal(def.lines, lines)
  const facts: Fact[] = [
    ...(def.numbered !== false ? [{ label: 'Số', value: rec.no || '(tự đánh khi ghi)' }] : []),
    ...(def.statuses.length ? [{ label: def.freeStatus ? 'Giai đoạn' : 'Trạng thái', value: <StatusTag def={def} s={rec.status} /> }] : []),
    ...(def.lines?.amount ? [{ label: def.lines.amount.label || 'Cộng tiền hàng', value: def.lines.amount.decimals === 2 ? fmtQty(total) : fmtMoney(total), hi: true }] : []),
    ...(def.facts?.(rec, lines) || []),
    ...(rec.status_at ? [{ label: 'Đổi trạng thái lần cuối', value: fmtDateTime(rec.status_at) }] : []),
  ]
  const flows = (def.flow || []).filter((f) => f.from.includes(rec.status) && perm(def.module, f.act))
  const extra = isNew ? [] : (def.actions?.(rec, lines, ctx) || []).filter((a) => a.show !== false)
  const vis = headerFields.filter((f) => !f.show || f.show(rec))

  return (
    <RecordPage
      head={<PageHead back={{ to: `/d/${def.key}`, label: def.title }}
        title={isNew ? `Tạo ${def.noun}` : `${def.noun[0].toUpperCase() + def.noun.slice(1)} ${rec.no ?? rec.name ?? ''}`}
        sub={!isNew && rec.created_at ? `Lập ${fmtDateTime(rec.created_at)}` : undefined} />}
      steps={steps} facts={facts} logFor={isNew ? undefined : { table: def.table, id }}>
      <HotkeyBar actions={[
        { k: 'F2', run: !em.editing && canEdit && !isNew && em.startEdit, hint: canEdit ? 'Sửa' : editableStatus ? 'Bạn không có quyền Sửa' : 'Đã qua bước Nháp – chuyển về Nháp để sửa' },
        { k: 'F3', run: em.editing && save, primary: em.editing, loading: busy, label: 'Ghi' },
        { k: 'F4', run: !em.editing && perm(def.module, 'edit') && (() => nav(`/d/${def.key}/new`)) },
        { k: 'F8', run: !em.editing && canDelete && remove, danger: true, hint: canDelete ? 'Xóa' : 'Chỉ xóa khi còn Nháp' },
      ]} extra={<>
        {!em.editing && flows.map((f) => <Button key={f.to + f.label} danger={f.danger} type={f.danger ? 'default' : 'primary'} ghost={!f.danger} loading={busy} onClick={() => move(f)}>{f.label}</Button>)}
        {!em.editing && extra.map((a, i) => <Button key={i} type={a.primary ? 'primary' : 'default'} danger={a.danger} onClick={() => a.run()}>{a.label}</Button>)}
        {!em.editing && !isNew && PRINT[def.key] && <Button onClick={() => window.open(`/print/doc/${def.key}/${id}`, '_blank')}>In</Button>}
        <EscHint editing={em.editing} />
      </>} />
      {NEG.has(rec.status) && <Alert type="warning" showIcon title={`${def.noun[0].toUpperCase() + def.noun.slice(1)} đang ở trạng thái "${def.statuses.find((s) => s.key === rec.status)?.label}"`} />}
      <section className="card card-pad voucher-form" onKeyDownCapture={em.editing ? enterToNext() : undefined}>
        <Form layout="vertical" component="div">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', columnGap: 16 }}>
            {vis.map((f) => (
              <Form.Item key={f.name} label={f.type === 'bool' ? undefined : f.label} required={em.editing && f.required} help={em.editing ? f.hint : undefined}
                style={f.wide || f.type === 'textarea' ? { gridColumn: '1 / -1' } : undefined}>
                {em.editing && !(f.readOnly === true)
                  ? <FieldInput f={f} value={rec[f.name]} rec={rec} disabled={!isNew && isRO(f, rec)} onChange={(v, row) => setField(f, v, row)} />
                  : <div className="ro-val" style={{ minHeight: 32, padding: '5px 0', whiteSpace: 'pre-wrap' }}>{f.type === 'bool' ? (rec[f.name] ? `✓ ${f.label}` : `— ${f.label}`) : fieldText(f, rec[f.name], maps) || <span style={{ color: '#9AA39C' }}>—</span>}</div>}
              </Form.Item>
            ))}
          </div>
        </Form>
      </section>
      {def.lines && (
        <LinesEditor def={def.lines} rows={lines} setRows={(r) => { em.setDirty(); setLines(r) }} editing={em.editing && linesEditable} rec={rec} maps={maps} />
      )}
      {!isNew && def.panel?.(rec, ctx)}
      {ask && (
        <Modal open title={ask.flow.label} okText={ask.flow.label} cancelText="Thôi" confirmLoading={busy} onCancel={() => setAsk(null)}
          onOk={() => {
            const miss = ask.flow.ask!.filter((f) => f.required && (ask.vals[f.name] === null || ask.vals[f.name] === undefined || ask.vals[f.name] === ''))
            if (miss.length) return message.error(`Nhập ${miss.map((m) => m.label).join(', ')}`)
            move(ask.flow, ask.vals)
          }}>
          <Form layout="vertical" component="div">
            {ask.flow.ask!.map((f) => (
              <Form.Item key={f.name} label={f.label} required={f.required} help={f.hint}>
                <FieldInput f={f} value={ask.vals[f.name]} rec={rec} onChange={(v) => setAsk({ ...ask, vals: { ...ask.vals, [f.name]: v } })} />
              </Form.Item>
            ))}
          </Form>
        </Modal>
      )}
    </RecordPage>
  )
}

export { lineAmount, newKey }
