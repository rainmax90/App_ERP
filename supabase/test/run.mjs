// Chạy thử quy tắc cơ sở dữ liệu trên Postgres nhúng (PGlite), không cần Supabase.
// Lệnh: cd supabase/test && npm install && npm test
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'

const db = new PGlite()
await db.exec(`
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create role authenticated nologin; create role anon nologin;
grant usage on schema public, auth to authenticated;
alter default privileges in schema public grant all on tables to authenticated;
alter default privileges in schema public grant all on sequences to authenticated;
alter default privileges in schema public grant execute on functions to authenticated;
`)
const dir = new URL('../migrations/', import.meta.url)
for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql') && !x.includes('storage')).sort()) await db.exec(readFileSync(new URL(f, dir), 'utf8'))

const U = {
  admin: '00000000-0000-0000-0000-000000000001', kd: '00000000-0000-0000-0000-000000000002',
  dm: '00000000-0000-0000-0000-000000000003', tc: '00000000-0000-0000-0000-000000000004',
  nv: '00000000-0000-0000-0000-000000000005', ns: '00000000-0000-0000-0000-000000000006',
  gd: '00000000-0000-0000-0000-000000000007',
}
for (const [k, id] of Object.entries(U)) await db.query(`insert into auth.users(id,email) values ($1,$2)`, [id, k + '@thiensonstone.vn'])

let pass = 0, fail = 0
async function as(user, sql, params = []) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${U[user]}', false); set role authenticated;`)
  try { return (await db.query(sql, params)).rows } finally { await db.exec('reset role') }
}
async function ok(name, fn) {
  try { await fn(); pass++; console.log('  ✓', name) } catch (e) { fail++; console.log('  ✗', name, '→', e.message) }
}
async function denied(name, fn) {
  try { await fn(); fail++; console.log('  ✗', name, '→ lẽ ra phải bị chặn') } catch { pass++; console.log('  ✓', name) }
}
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`) }

console.log('Tài khoản')
await ok('Người đầu tiên là Quản trị, người sau thì không', async () => {
  const r = (await db.query(`select email, is_admin from profiles order by email`)).rows
  eq(r.filter((x) => x.is_admin).map((x) => x.email), ['admin@thiensonstone.vn'], 'Quản trị')
})
await denied('Tài khoản không có email bị từ chối', () => db.query(`insert into auth.users(id,email) values ('00000000-0000-0000-0000-000000000009', null)`))
await denied('Người thường không tự nâng mình thành Quản trị', async () => {
  const r = await as('kd', `update profiles set is_admin = true where id = $1 returning id`, [U.kd])
  if (!r.length) throw new Error('chặn')
})

console.log('Phân quyền tích')
await ok('Quản trị tích quyền cho người dùng', async () => {
  await as('admin', `insert into user_perms(user_id, module, can_view, can_edit, can_delete) values
    ($1,'sales',true,false,false), ($2,'catalog',true,true,false), ($3,'zone',true,true,false), ($3,'po',true,true,false), ($3,'stock',true,true,true), ($3,'catalog',true,true,false)`, [U.kd, U.dm, U.tc])
})
await denied('Tích Sửa mà không tích Xem bị chặn', () => as('admin', `insert into user_perms(user_id, module, can_edit) values ($1,'hr',true)`, [U.kd]))
await denied('Người thường không tự tích quyền', () => as('kd', `insert into user_perms(user_id, module, can_view, can_edit) values ($1,'catalog',true,true)`, [U.kd]))

console.log('Danh mục chung')
let partnerId
await ok('Có tích Sửa ở Danh mục chung: tạo được đối tác', async () => {
  const r = await as('dm', `insert into partners(code, name, is_customer, customer_type) values ('KH-001','Công ty Đầu tư A',true,'CĐT') returning id, created_by`)
  partnerId = r[0].id
  eq(r[0].created_by, U.dm, 'người tạo')
})
await denied('Chỉ có Xem ở Kinh doanh: không tạo được đối tác', () => as('kd', `insert into partners(code, name, is_supplier) values ('NCC-001','NCC B',true)`))
await ok('Có Xem ở Kinh doanh: thấy danh sách đối tác', async () => eq((await as('kd', `select code from partners`)).length, 1, 'số đối tác'))
await ok('Không có quyền nào liên quan: không thấy đối tác', async () => eq((await as('nv', `select code from partners`)).length, 0, 'số đối tác'))
await denied('Đối tác phải là khách hàng hoặc nhà cung cấp', () => as('dm', `insert into partners(code, name) values ('X-1','Không loại')`))
await ok('Không có tích Xóa: lệnh xóa không xóa được dòng nào', async () => {
  await as('dm', `delete from partners where id = $1`, [partnerId])
  eq((await db.query(`select count(*)::int n from partners`)).rows[0].n, 1, 'còn đối tác')
})

console.log('Dự án và phân hệ theo dự án')
let pA, pB
await ok('Quản trị tạo 2 dự án, gắn khách hàng', async () => {
  pA = (await as('admin', `insert into projects(code, name, customer_id) values ('TS-Mas-004','Ốp mặt tiền Tháp T1',$1) returning id`, [partnerId]))[0].id
  pB = (await as('admin', `insert into projects(code, name) values ('TS-Gra-011','Ốp thang máy') returning id`))[0].id
  await as('admin', `insert into user_projects(user_id, project_id) values ($1,$2), ($3,$2)`, [U.tc, pA, U.nv])
  await as('admin', `insert into user_perms(user_id, module, can_view) values ($1,'stock',true)`, [U.nv])
})
await ok('Người chỉ có quyền Kho dự án: chỉ thấy dự án được làm việc', async () => eq((await as('nv', `select code from projects`)).map((x) => x.code), ['TS-Mas-004'], 'dự án'))
await ok('has_perm theo dự án: đúng dự án thì có, dự án khác thì không', async () => {
  eq((await as('tc', `select has_perm($1,'stock','edit') a, has_perm($2,'stock','edit') b`, [pA, pB]))[0], { a: true, b: false }, 'quyền')
})
await denied('Đã phát sinh (dự án gắn khách hàng): không xóa được khách hàng', () => as('admin', `delete from partners where id = $1`, [partnerId]))

console.log('Ban Thi công (chuyển từ BTC)')
let VT, Z, W, PO, POL, WH
await ok('Tạo dự án thì tự có kho dự án (như BTC)', async () => {
  WH = (await db.query(`select warehouse_id w from projects where id = $1`, [pA])).rows[0].w
  if (!WH) throw new Error('chưa có kho dự án')
})
await ok('Có sẵn dữ liệu khởi tạo: đơn vị tính, lý do hủy, Tổng kho, năm tài chính', async () => {
  const r = (await db.query(`select (select count(*) from units)::int u, (select count(*) from cancel_reasons)::int c,
    (select count(*) from warehouses where kind='central')::int k, (select count(*) from fiscal_years)::int y`)).rows[0]
  eq([r.u >= 10, r.c, r.k, r.y], [true, 5, 1, 1], 'khởi tạo')
})
await ok('Người Thi công tạo vật tư, vị trí, hạng mục ở dự án được làm việc', async () => {
  const m2 = (await as('tc', `select id from units where code='m2'`))[0].id
  VT = (await as('tc', `insert into items(kind,code,name,unit_id,category) values('VT','DA-GR-018','Granite đen 20mm',$1,'CHINH') returning id`, [m2]))[0].id
  Z = (await as('tc', `insert into zones(project_id,code,name) values($1,'T1','Tháp T1') returning id`, [pA]))[0].id
  W = (await as('tc', `insert into work_items(zone_id,code,name,design_qty) values($1,'OP','Ốp mặt tiền',100) returning id`, [Z]))[0].id
})
await denied('Không tạo được vị trí ở dự án không được làm việc', () => as('tc', `insert into zones(project_id,code,name) values($1,'X','X')`, [pB]))
await ok('Lập PO, số tự động, gửi Tổng kho', async () => {
  const r = (await as('tc', `insert into pos(project_id,basis) values($1,'BOQ bản 3') returning id,no`, [pA]))[0]
  PO = r.id
  if (!/^PO-TS-Mas-004-\d{4}-0001$/.test(r.no)) throw new Error('số PO ' + r.no)
  POL = (await as('tc', `insert into po_lines(po_id,zone_id,work_item_id,item_id,qty) values($1,$2,$3,$4,100) returning id`, [PO, Z, W, VT]))[0].id
  eq((await as('tc', `select po_action($1,'send') s`, [PO]))[0].s, 'sent', 'trạng thái PO')
})
await ok('Nhập kho dự án theo PO: ghi sổ, cấp số phiếu, tồn tăng, PO đủ hàng', async () => {
  const v = (await as('tc', `insert into stock_vouchers(project_id,type,warehouse_id,po_id) values($1,'NK',$2,$3) returning id,no`, [pA, WH, PO]))[0]
  eq(v.no, null, 'Nháp chưa có số')
  await as('tc', `insert into stock_lines(voucher_id,item_id,qty,po_line_id) values($1,$2,100,$3)`, [v.id, VT, POL])
  eq((await as('tc', `select stock_action($1,'submit',null) s`, [v.id]))[0].s, 'posted', 'ghi sổ')
  const no = (await as('tc', `select no from stock_vouchers where id=$1`, [v.id]))[0].no
  if (!/^\d\d\.\d\d-NK-001$/.test(no)) throw new Error('số phiếu ' + no)
  eq(Number((await as('tc', `select coalesce(sum(qty),0) q from stock_balance where warehouse_id=$1 and item_id=$2`, [WH, VT]))[0].q), 100, 'tồn')
  eq((await as('tc', `select status from pos where id=$1`, [PO]))[0].status, 'done', 'PO')
})
await denied('Dự án đã phát sinh phiếu kho: không xóa được', () => as('admin', `select project_delete($1)`, [pA]))
await ok('Dự án chưa phát sinh: xóa được qua project_delete', async () => {
  await as('admin', `select project_delete($1)`, [pB])
  eq((await db.query(`select count(*)::int n from projects where id=$1`, [pB])).rows[0].n, 0, 'còn dự án')
})
await ok('Phiếu kho ghi nhật ký kèm chuyển trạng thái', async () => {
  const n = (await db.query(`select count(*)::int n from audit_log where table_name='stock_vouchers' and action like 'status:%posted'`)).rows[0].n
  if (n < 1) throw new Error('không thấy nhật ký ghi sổ')
})

console.log('Nhân sự')
let D1, E1, E2, PER, LV
await ok('Quản trị tích quyền Nhân sự (ns: Hồ sơ + Chấm công + Nghỉ phép; gd: duyệt)', async () => {
  await as('admin', `insert into user_perms(user_id, module, can_view, can_edit, can_delete, can_approve) values
    ($1,'hr',true,true,true,false), ($1,'timesheet',true,true,true,false), ($1,'leave',true,true,false,false),
    ($2,'timesheet',true,false,false,true), ($2,'leave',true,false,false,true), ($2,'hr',true,false,false,false)`, [U.ns, U.gd])
  D1 = (await as('admin', `insert into departments(code, name) values ('BTC','Ban Thi công') returning id`))[0].id
})
await ok('Có Sửa ở Hồ sơ: tạo chức vụ, hồ sơ nhân viên, nối tài khoản', async () => {
  const pos = (await as('ns', `insert into positions(code, name) values ('CBKT','Cán bộ kỹ thuật') returning id`))[0].id
  E1 = (await as('ns', `insert into employees(code, full_name, department_id, position_id, user_id) values ('NV0001','Nguyễn Văn A',$1,$2,$3) returning id, created_by`, [D1, pos, U.nv]))[0]
  eq(E1.created_by, U.ns, 'người tạo'); E1 = E1.id
  E2 = (await as('ns', `insert into employees(code, full_name, department_id) values ('NV0002','Trần Thị B',$1) returning id`, [D1]))[0].id
})
await denied('Mã nhân viên trùng bị chặn', () => as('ns', `insert into employees(code, full_name) values ('NV0001','Trùng')`))
await denied('Không có tích CCCD & ngân hàng: không ghi được CCCD', () => as('ns', `insert into employee_private(employee_id, cccd) values ($1,'001090001234')`, [E1]))
await ok('Quản trị ghi CCCD; nhân viên tự xem được CCCD của mình, người khác (không tích) không xem', async () => {
  await as('admin', `insert into employee_private(employee_id, cccd, bank_account) values ($1,'001090001234','0123456789')`, [E1])
  eq((await as('nv', `select cccd from employee_private`)).map((x) => x.cccd), ['001090001234'], 'nhân viên tự xem')
  eq((await as('ns', `select cccd from employee_private`)).length, 0, 'ns không có tích')
})
await denied('CCCD phải đủ 12 số', () => as('admin', `insert into employee_private(employee_id, cccd) values ($1,'123')`, [E2]))
await ok('Nhân viên chỉ thấy hồ sơ của mình; không có quyền nào thì không thấy', async () => {
  eq((await as('nv', `select code from employees`)).map((x) => x.code), ['NV0001'], 'nhân viên')
  eq((await as('kd', `select code from employees`)).length, 0, 'người ngoài')
})
await denied('Nhân viên không tự sửa hồ sơ', async () => {
  const r = await as('nv', `update employees set full_name = 'X' where id = $1 returning id`, [E1]); if (!r.length) throw new Error('chặn')
})
await ok('Tạo kỳ công, nhập chấm công + chi tiết ngày', async () => {
  PER = (await as('ns', `insert into hr_periods(year, month, std_days) values (2026, 12, 27) returning id`))[0].id
  await as('ns', `insert into timesheets(period_id, employee_id, cong_tt, source) values ($1,$2,26,'cbnv')`, [PER, E1])
  await as('ns', `insert into overtime(period_id, employee_id, gio_thuong) values ($1,$2,6)`, [PER, E1])
  await as('ns', `insert into timesheet_days(period_id, employee_id, day, cong) values ($1,$2,1,1), ($1,$2,2,0.5)`, [PER, E1])
})
await denied('Không có tích Duyệt: không khóa được kỳ', () => as('ns', `select set_hr_period_status($1,'khoa')`, [PER]))
await denied('Không đổi trạng thái kỳ bằng lệnh sửa trực tiếp', async () => {
  const r = await as('ns', `update hr_periods set status = 'khoa' where id = $1 returning id`, [PER]); if (!r.length) throw new Error('chặn')
})
await ok('Có tích Duyệt: khóa kỳ', async () => {
  await as('gd', `select set_hr_period_status($1,'khoa')`, [PER])
  eq((await db.query(`select status from hr_periods where id=$1`, [PER])).rows[0].status, 'khoa', 'trạng thái')
})
await denied('Kỳ đã khóa: không sửa được chấm công', () => as('ns', `update timesheets set cong_tt = 20 where period_id = $1`, [PER]))
await denied('Kỳ đã khóa: không xóa được kỳ', () => as('admin', `delete from hr_periods where id = $1`, [PER]))
await ok('Mở lại kỳ, xóa kỳ đang nhập liệu thì xóa luôn số liệu của kỳ', async () => {
  await as('gd', `select set_hr_period_status($1,'nhap')`, [PER])
  await as('ns', `delete from hr_periods where id = $1`, [PER])
  eq((await db.query(`select (select count(*) from timesheets)::int + (select count(*) from timesheet_days)::int n`)).rows[0].n, 0, 'còn số liệu')
})
await ok('Nhân viên tự gửi đơn nghỉ phép của mình', async () => {
  LV = (await as('nv', `insert into leave_requests(employee_id, type, from_date, to_date, days) values ($1,'phep_nam','2026-12-21','2026-12-22',2) returning id`, [E1]))[0].id
})
await denied('Nhân viên không gửi đơn thay người khác', () => as('nv', `insert into leave_requests(employee_id, type, from_date, to_date, days) values ($1,'phep_nam','2026-12-21','2026-12-21',1)`, [E2]))
await denied('Nhân viên không tự duyệt đơn', () => as('nv', `update leave_requests set status = 'da_duyet' where id = $1`, [LV]))
await denied('Có Sửa nhưng không có Duyệt: không duyệt được', () => as('ns', `update leave_requests set status = 'da_duyet' where id = $1`, [LV]))
await ok('Có tích Duyệt: duyệt đơn, ghi người duyệt', async () => {
  await as('gd', `update leave_requests set status = 'da_duyet' where id = $1`, [LV])
  eq((await db.query(`select decided_by from leave_requests where id=$1`, [LV])).rows[0].decided_by, U.gd, 'người duyệt')
})
await denied('Đơn đã duyệt không sửa được', () => as('gd', `update leave_requests set days = 1 where id = $1`, [LV]))
await ok('Nhân viên không rút được đơn đã duyệt (lệnh xóa không xóa dòng nào)', async () => {
  await as('nv', `delete from leave_requests where id = $1`, [LV])
  eq((await db.query(`select count(*)::int n from leave_requests`)).rows[0].n, 1, 'còn đơn')
})
await denied('Nhân viên đã có đơn: không xóa được hồ sơ (đã phát sinh)', () => as('ns', `delete from employees where id = $1`, [E1]))
await ok('Nhân viên chưa phát sinh: xóa được hồ sơ', async () => {
  await as('ns', `delete from employees where id = $1`, [E2])
  eq((await db.query(`select count(*)::int n from employees`)).rows[0].n, 1, 'còn hồ sơ')
})
await ok('Thư mục file nhân sự theo quyền', async () => {
  const r = (await as('ns', `select can_use_folder('hr-hd') hd, can_use_folder('hr-cccd') cc, can_write_folder('hr-hd') whd`))[0]
  eq([r.hd, r.cc, r.whd], [true, false, true], 'ns')
  const g = (await as('gd', `select can_write_folder('hr-hd') w`))[0]
  eq(g.w, false, 'gd chỉ xem')
})

console.log('Nhật ký')
await ok('Thay đổi được ghi nhật ký, có người làm', async () => {
  const r = (await db.query(`select user_id from audit_log where table_name = 'partners' and action = 'insert'`)).rows
  eq(r[0]?.user_id, U.dm, 'người làm')
})
await ok('Không có tích Xem ở Nhật ký: không đọc được nhật ký', async () => eq((await as('dm', `select id from audit_log`)).length, 0, 'số dòng'))
await denied('Không ai sửa được nhật ký', async () => {
  const r = await as('admin', `update audit_log set action = 'x' returning id`)
  if (!r.length) throw new Error('chặn')
})

console.log('Ngừng hoạt động')
await ok('Người bị ngừng hoạt động mất mọi quyền', async () => {
  await as('admin', `update profiles set active = false where id = $1`, [U.dm])
  eq((await as('dm', `select has_perm(null,'catalog','view') v`))[0].v, false, 'quyền')
})

console.log(`\n${pass} đạt, ${fail} lỗi`)
process.exit(fail ? 1 : 0)
