// Danh sách con có thêm/sửa/xóa (người phụ thuộc, hợp đồng, lịch sử tăng lương…)
import { useState } from 'react';
import { supabase, uploadHrFile, openHrFile } from '../lib/supabase';
import { dmy, money, parseNum } from '../lib/format';
import { AsyncButton, Empty, Field, Modal, notify } from './ui';
import { HK, KButton } from './hotkeys';

// fields: [{ k, label, type: 'text'|'date'|'money'|'select'|'file', options: [[value,label]], list: true(hiện ở bảng) }]
export default function CrudList({ table, empId, rows, fields, canEdit, canDelete = canEdit, onChanged, title, order, onBeforeSave, renderExtra, folder = 'hr-hd' }) {
  const [edit, setEdit] = useState(null);
  const listFields = fields.filter((f) => f.list !== false);
  const show = (f, v) => {
    if (v == null || v === '') return '';
    if (f.type === 'date') return dmy(v);
    if (f.type === 'money') return money(v);
    if (f.type === 'select') return (f.options.find((o) => o[0] === v) || [v, v])[1];
    if (f.type === 'file') return <FileLink path={v} />;
    return v;
  };
  const sorted = order ? [...rows].sort(order) : rows;

  const save = async (rec) => {
    const row = { employee_id: empId };
    for (const f of fields) {
      if (f.type === 'file') continue;
      let v = rec[f.k];
      if ((v == null || v === '') && f.default) v = f.default(rec);
      if (f.type === 'money') v = v === '' || v == null ? null : parseNum(v);
      if ((f.type === 'date' || f.type === 'select') && v === '') v = null;
      row[f.k] = v;
    }
    if (rec.__file) {
      row[fields.find((f) => f.type === 'file').k] = await uploadHrFile(folder, empId, rec.__file);
    }
    const final = onBeforeSave ? await onBeforeSave(row, rec) : row;
    const { error } = rec.id ? await supabase.from(table).update(final).eq('id', rec.id) : await supabase.from(table).insert(final);
    if (error) throw error;
    notify('Đã lưu'); setEdit(null); onChanged();
  };
  const del = async (r) => {
    const { error } = await supabase.from(table).delete().eq('id', r.id);
    if (error) throw error;
    notify('Đã xóa'); onChanged();
  };

  return (
    <div className="card flush">
      <div className="row" style={{ padding: '12px 14px', justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>{title}</h2>
        {canEdit && <KButton className="btn sm" hotkey={HK.create} onClick={() => setEdit({})}>Thêm</KButton>}
      </div>
      {!sorted.length ? <Empty /> : (
        <table className="t">
          <thead><tr>{listFields.map((f) => <th key={f.k} className={f.type === 'money' ? 'n' : ''}>{f.label}</th>)}{canEdit && <th />}</tr></thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.id}>
                {listFields.map((f) => <td key={f.k} className={f.type === 'money' ? 'n' : ''}>{show(f, r[f.k])}</td>)}
                {canEdit && (
                  <td className="row" style={{ flexWrap: 'nowrap' }}>
                    {renderExtra && renderExtra(r)}
                    <button className="btn sm" onClick={() => setEdit({ ...r })}>Sửa</button>
                    {canDelete && <AsyncButton className="btn sm danger" onClick={() => del(r)} confirm="Xóa dòng này?">Xóa</AsyncButton>}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {edit && (
        <Modal title={`${edit.id ? 'Sửa' : 'Thêm'} · ${title}`} onClose={() => setEdit(null)} footer={<AsyncButton className="btn primary" hotkey={HK.save} onClick={() => save(edit)}>Lưu</AsyncButton>}>
          <div className="form-grid">
            {fields.map((f) => (
              <Field key={f.k} label={f.label}>
                {f.type === 'select' ? (
                  <select value={edit[f.k] ?? ''} onChange={(e) => setEdit({ ...edit, [f.k]: e.target.value })}>
                    <option value="" />{f.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                ) : f.type === 'file' ? (
                  <input type="file" accept="image/*,.pdf" onChange={(e) => setEdit({ ...edit, __file: e.target.files?.[0] })} />
                ) : (
                  <input type={f.type === 'date' ? 'date' : 'text'} value={edit[f.k] ?? (f.default ? f.default(edit) : '')} onChange={(e) => setEdit({ ...edit, [f.k]: e.target.value })} />
                )}
              </Field>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}

// Mở file trong kho riêng tư bằng link tạm 5 phút
export function FileLink({ path, label = 'Xem file' }) {
  const open = () => openHrFile(path);
  return path ? <AsyncButton className="btn sm" onClick={open}>{label}</AsyncButton> : null;
}
