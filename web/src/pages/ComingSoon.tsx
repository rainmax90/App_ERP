import { Link, useParams } from 'react-router-dom'
import { moduleByKey } from '../modules'
import { useAllowed } from '../components/ShellBar'

/** Phân hệ chưa làm */
export default function ComingSoon() {
  const { key } = useParams()
  const m = moduleByKey(key)
  const allowed = useAllowed()
  if (!m || !allowed(m)) return <main className="page"><div className="card card-pad">Bạn không có quyền xem phân hệ này. <Link to="/">Về trang chủ</Link></div></main>
  return (
    <main className="page">
      <div className="card card-pad" style={{ maxWidth: 640 }}>
        <h2 style={{ marginBottom: 8 }}>{m.name} – đang xây dựng</h2>
        <p style={{ margin: 0, color: '#5B635D' }}>Phân hệ này sẽ được làm theo lộ trình đã duyệt, dùng chung khung và 3 mẫu màn hình chuẩn của Thiên Sơn ERP.</p>
        <p><Link to="/">‹ Về trang chủ</Link></p>
      </div>
    </main>
  )
}
