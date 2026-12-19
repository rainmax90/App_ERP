import dayjs from 'dayjs'

const qtyFmt = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
const moneyFmt = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 })

export const fmtQty = (n: any) => (n === null || n === undefined || n === '' ? '' : qtyFmt.format(Number(n)))
export const fmtMoney = (n: any) => (n === null || n === undefined || n === '' ? '' : moneyFmt.format(Number(n)))
export const fmtDate = (d: any) => (d ? dayjs(d).format('DD/MM/YYYY') : '')
export const fmtDateTime = (d: any) => (d ? dayjs(d).format('DD/MM/YYYY HH:mm') : '')
export const fmtPct = (n: any) => (n === null || n === undefined || isNaN(n) ? '—' : qtyFmt.format(Math.round(Number(n) * 10) / 10) + '%')
export const toISO = (d: any) => (d ? dayjs(d).format('YYYY-MM-DD') : null)

// Ô nhập số: dấu chấm nghìn
export const numFormatter = (v: any) => (v === undefined || v === null || v === '' ? '' : String(v).replace(/\B(?=(\d{3})+(?!\d))/g, '.'))
export const numParser = (v: any) => (v ? v.replace(/\./g, '').replace(',', '.') : '') as any

// Ô nhập số có phần lẻ (khối lượng, tỷ giá): hiện 1.234,56 (chấm nghìn, phẩy thập phân).
// Lúc đang gõ giữ nguyên chữ người dùng gõ. Đọc: "1.250,5" → 1250.5 · "12,5" → 12.5 · "1.250.000" → 1250000 · "10.55" → 10.55
export const decFormatter = (v: any, info?: { userTyping: boolean; input: string }) => {
  if (info?.userTyping) return info.input
  if (v === undefined || v === null || v === '') return ''
  const [i, d] = String(v).split('.')
  return i.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (d !== undefined ? ',' + d : '')
}
export const decParser = (v: any) => {
  let s = String(v ?? '').replace(/\s/g, '')
  if (!s) return '' as any
  if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.')
  else if (s.includes(',')) s = s.replace(',', '.')
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '')
  return s as any
}
// Ngày hôm nay theo giờ máy người dùng (không dùng toISOString vì đó là giờ quốc tế, lệch ngày từ 0h–7h sáng ở Việt Nam)
export const today = () => dayjs().format('YYYY-MM-DD')

// Đọc số tiền bằng chữ (dùng cho phiếu thu / chi)
const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín']
function readTriple(n: number, full: boolean): string {
  const h = Math.floor(n / 100), t = Math.floor((n % 100) / 10), u = n % 10
  const out: string[] = []
  if (full || h > 0) out.push(DIGITS[h] + ' trăm')
  if (t > 1) out.push(DIGITS[t] + ' mươi')
  else if (t === 1) out.push('mười')
  else if ((full || h > 0) && u > 0) out.push('lẻ')
  if (u > 0) {
    if (u === 1 && t > 1) out.push('mốt')
    else if (u === 5 && t > 0) out.push('lăm')
    else if (u === 4 && t > 1) out.push('tư')
    else out.push(DIGITS[u])
  }
  return out.join(' ')
}
export function moneyToWords(amount: number): string {
  let n = Math.round(Math.abs(Number(amount) || 0))
  if (n === 0) return 'Không đồng'
  const units = ['', ' nghìn', ' triệu', ' tỷ']
  const groups: number[] = []
  while (n > 0) { groups.push(n % 1000); n = Math.floor(n / 1000) }
  const parts: string[] = []
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i]
    if (g === 0) continue
    const unit = units[i % 4] + (i >= 4 ? ' tỷ'.repeat(Math.floor(i / 4)) : '')
    parts.push(readTriple(g, i < groups.length - 1) + unit)
  }
  const s = parts.join(' ').replace(/\s+/g, ' ').trim()
  return s.charAt(0).toUpperCase() + s.slice(1) + ' đồng'
}

// So sánh chữ tiếng Việt (Đ sau D) – dùng khi sắp xếp cột
export const viCompare = (a: string, b: string) => (a || '').localeCompare(b || '', 'vi')
