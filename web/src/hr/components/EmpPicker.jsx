// Ô chọn nhân viên có gõ tìm (dùng trong các form tạo đơn thay nhân viên)
import { useState } from 'react';

export default function EmpPicker({ emps, value, onChange }) {
  const [q, setQ] = useState('');
  const list = emps.filter((e) => e.status !== 'nghi_viec' && (!q || `${e.code} ${e.full_name}`.toLowerCase().includes(q.toLowerCase()))).slice(0, 200);
  return (
    <div className="row" style={{ flexWrap: 'nowrap' }}>
      <input placeholder="Gõ mã/tên để lọc" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 150 }} aria-label="Lọc nhân viên" />
      <select value={value || ''} onChange={(e) => onChange(e.target.value)} aria-label="Nhân viên" style={{ flex: 1 }}>
        <option value="">— Chọn nhân viên —</option>
        {list.map((e) => <option key={e.id} value={e.id}>{e.code} · {e.full_name}</option>)}
      </select>
    </div>
  );
}
