// 3 mẫu màn hình chuẩn của Thiên Sơn ERP. Mọi phân hệ chỉ dùng 3 mẫu này để giao diện thống nhất.
//   ① WorkspacePage – trang phân hệ: chỉ số, lối tắt, nội dung chính + cột phải
//   ② ListPage      – danh sách: lọc nhanh, thanh công cụ, bảng tích chọn, thanh thao tác khi đã tích
//   ③ RecordPage    – hồ sơ / chứng từ: thanh trạng thái, ô tóm tắt, nội dung, nhật ký
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Empty, Table } from 'antd'
import type { TableProps } from 'antd'
import { sb } from '../lib/supabase'
import { fmtDateTime as dateTime } from '../lib/format'
import { useApp } from '../context'
import { Icon } from './Icon'

// ---------- Phần dùng chung ----------
export function PageHead({ title, sub, actions, back }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; back?: { to: string; label: string } }) {
  return (
    <>
      {back && <Link to={back.to} style={{ fontSize: 13, fontWeight: 600, textDecoration: 'none' }}>‹ {back.label}</Link>}
      <div className="page-head">
        <div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
        {actions && <div className="page-actions">{actions}</div>}
      </div>
    </>
  )
}

export type Kpi = { label: string; value: ReactNode; sub?: ReactNode; warn?: boolean }
export function Kpis({ items }: { items: Kpi[] }) {
  return (
    <section className="kpis" aria-label="Chỉ số">
      {items.map((k) => (
        <div key={k.label} className={'kpi' + (k.warn ? ' warn' : '')}>
          <span className="l">{k.label}</span><span className="v">{k.value}</span>{k.sub && <span className="s">{k.sub}</span>}
        </div>
      ))}
    </section>
  )
}

export type Shortcut = { label: string; sub?: string; to: string; icon?: string }
export function Shortcuts({ title = 'Lối tắt', items }: { title?: string; items: Shortcut[] }) {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <h2 className="grp-title">{title}</h2>
      <div className="tiles">
        {items.map((s) => (
          <Link key={s.to + s.label} to={s.to} className="tile">
            {s.icon && <span className="ic"><Icon d={s.icon} /></span>}
            <span><b>{s.label}</b>{s.sub && <small>{s.sub}</small>}</span>
          </Link>
        ))}
      </div>
    </section>
  )
}

// ---------- ① Trang phân hệ ----------
export function WorkspacePage({ head, kpis, shortcuts, main, side }: {
  head: ReactNode; kpis?: Kpi[]; shortcuts?: Shortcut[]; main?: ReactNode; side?: ReactNode
}) {
  return (
    <main className="page">
      {head}
      {kpis && <Kpis items={kpis} />}
      <div className="split">
        <div className="main">{shortcuts && <Shortcuts items={shortcuts} />}{main}</div>
        {side && <aside className="side">{side}</aside>}
      </div>
    </main>
  )
}

// ---------- ② Danh sách ----------
export type QuickFilter = { key: string; label: string; count?: number }
export function ListPage<T extends { id: string }>({ head, quick, quickValue, onQuick, toolbar, selected, selectionActions, onClearSelection, table, foot }: {
  head: ReactNode
  quick?: QuickFilter[]; quickValue?: string; onQuick?: (k: string) => void
  toolbar?: ReactNode
  selected?: string[]; selectionActions?: ReactNode; onClearSelection?: () => void
  table: TableProps<T>
  foot?: ReactNode
}) {
  return (
    <main className="page">
      {head}
      {quick && (
        <div className="chips" role="group" aria-label="Lọc nhanh">
          {quick.map((f) => (
            <button key={f.key} type="button" className={'chip' + (quickValue === f.key ? ' on' : '')} aria-pressed={quickValue === f.key} onClick={() => onQuick?.(f.key)}>
              {f.label}{f.count != null && ` · ${f.count}`}
            </button>
          ))}
        </div>
      )}
      <section className="card" style={{ overflow: 'hidden' }}>
        {toolbar && <div className="list-toolbar">{toolbar}</div>}
        {!!selected?.length && (
          <div className="list-selbar">
            <b>Đã tích {selected.length}</b>{selectionActions}
            <button type="button" onClick={onClearSelection} style={{ border: 'none', background: 'transparent', font: 'inherit', color: '#4A524C', cursor: 'pointer' }}>Bỏ tích</button>
          </div>
        )}
        <Table<T> rowKey="id" size="middle" scroll={{ x: 'max-content' }} pagination={{ pageSize: 50, showSizeChanger: false, showTotal: (t, r) => `Dòng ${r[0]}–${r[1]} / ${t}` }} {...table} />
        {foot && <div className="list-foot">{foot}</div>}
      </section>
    </main>
  )
}

// ---------- ③ Hồ sơ / chứng từ ----------
export type Step = { label: string; sub?: string; state: 'done' | 'current' | 'todo' }
export function StatusBar({ steps }: { steps: Step[] }) {
  return (
    <ol className="status-bar" aria-label="Trạng thái">
      {steps.map((s) => (
        <li key={s.label} className={s.state === 'todo' ? '' : s.state} aria-current={s.state === 'current' ? 'step' : undefined}>
          <b>{s.state === 'done' ? '✓ ' : ''}{s.label}</b>{s.sub && <small>{s.sub}</small>}
        </li>
      ))}
    </ol>
  )
}

export type Fact = { label: string; value: ReactNode; hi?: boolean }
export function RecordPage({ head, steps, facts, children, logFor }: {
  head: ReactNode; steps?: Step[]; facts?: Fact[]; children: ReactNode
  logFor?: { table: string; id: string }     // hiện Nhật ký của hồ sơ này
}) {
  return (
    <main className="page">
      {head}
      {steps && <StatusBar steps={steps} />}
      {facts && (
        <div className="facts">
          {facts.map((f) => (
            <div key={f.label} className="fact" style={f.hi ? { background: '#EAF3EC', borderColor: '#B9D7C1' } : undefined}>
              <div className="l">{f.label}</div><div className="v" style={f.hi ? { color: '#1F6B37' } : undefined}>{f.value}</div>
            </div>
          ))}
        </div>
      )}
      <div className="split">
        <div className="main">{children}</div>
        {logFor && <aside className="side"><ActivityLog table={logFor.table} id={logFor.id} /></aside>}
      </div>
    </main>
  )
}

// Nhật ký một hồ sơ: ai sửa gì, lúc nào (đọc audit_log; cần tích Xem ở "Nhật ký hệ thống")
const ACTION: Record<string, string> = { insert: 'tạo', update: 'sửa', delete: 'xóa' }
export function ActivityLog({ table, id }: { table: string; id: string }) {
  const { perm } = useApp()
  const [rows, setRows] = useState<any[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const can = perm('system', 'view')
  useEffect(() => {
    if (!can || !id) return
    sb.from('audit_log').select('*').eq('table_name', table).eq('record_id', id).order('at', { ascending: false }).limit(30)
      .then(async ({ data }) => {
        setRows(data || [])
        const ids = [...new Set((data || []).map((r) => r.user_id).filter(Boolean))]
        if (ids.length) {
          const { data: p } = await sb.from('profiles').select('id, full_name, email').in('id', ids)
          setNames(Object.fromEntries((p || []).map((x) => [x.id, x.full_name || x.email])))
        }
      })
  }, [table, id, can])

  return (
    <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }} aria-label="Nhật ký">
      <h2>Nhật ký</h2>
      {!can ? <small style={{ color: '#5B635D' }}>Cần tích Xem ở "Nhật ký hệ thống" để xem lịch sử.</small>
        : !rows.length ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có thay đổi" />
        : rows.map((r) => {
          const who = names[r.user_id] || 'Hệ thống'
          return (
            <div key={r.id} className="log-item">
              <span className="who" aria-hidden="true">{who.trim().split(/\s+/).pop()![0]}</span>
              <div><b>{who}</b> {ACTION[r.action] ?? r.action}{changedFields(r)}<br /><small>{dateTime(r.at)}</small></div>
            </div>
          )
        })}
    </section>
  )
}

const HIDE = new Set(['updated_at', 'updated_by', 'created_at', 'created_by'])
function changedFields(r: any) {
  if (r.action !== 'update' || !r.old_data || !r.new_data) return ''
  const keys = Object.keys(r.new_data).filter((k) => !HIDE.has(k) && JSON.stringify(r.old_data[k]) !== JSON.stringify(r.new_data[k]))
  return keys.length ? `: ${keys.map((k) => `${k} ${fmt(r.old_data[k])} → ${fmt(r.new_data[k])}`).join('; ')}` : ''
}
const fmt = (v: any) => (v == null || v === '' ? '(trống)' : typeof v === 'boolean' ? (v ? 'có' : 'không') : String(v))
