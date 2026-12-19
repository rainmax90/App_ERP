// Ô chọn dùng chung, lấy từ Danh mục chung (nhập một nơi, nơi khác chọn)
import { useEffect, useState } from 'react'
import { Select } from 'antd'
import { sb } from '../lib/supabase'

/** Chọn đối tác: kind = 'customer' (khách hàng) hoặc 'supplier' (nhà cung cấp) */
export function PartnerSelect({ kind = 'customer', value, onChange, disabled, style }: {
  kind?: 'customer' | 'supplier'; value?: string | null; onChange?: (v: string | null) => void; disabled?: boolean; style?: React.CSSProperties
}) {
  const [opts, setOpts] = useState<any[]>([])
  useEffect(() => {
    sb.from('partners').select('id, code, name').eq(kind === 'customer' ? 'is_customer' : 'is_supplier', true).order('code')
      .then(({ data }) => setOpts((data || []).map((p) => ({ value: p.id, label: `${p.code} – ${p.name}` }))))
  }, [kind])
  return <Select allowClear showSearch optionFilterProp="label" value={value ?? undefined} onChange={(v) => onChange?.(v ?? null)} options={opts}
    disabled={disabled} style={style} placeholder={kind === 'customer' ? 'Chọn khách hàng' : 'Chọn nhà cung cấp'} />
}
