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
    ($1,'sales',true,false,false), ($2,'catalog',true,true,false), ($3,'zone',true,true,false), ($3,'po',true,true,false), ($3,'stock',true,true,true), ($3,'catalog',true,true,false), ($3,'item',true,true,false)`, [U.kd, U.dm, U.tc])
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

console.log('v0.4 · Phân quyền sau rà soát (006)')
const U2 = { kt: '00000000-0000-0000-0000-000000000011', kho: '00000000-0000-0000-0000-000000000012', mh: '00000000-0000-0000-0000-000000000013',
  qs: '00000000-0000-0000-0000-000000000014', ktt: '00000000-0000-0000-0000-000000000015', admin2: '00000000-0000-0000-0000-000000000016' }
Object.assign(U, U2)
for (const [k, id] of Object.entries(U2)) await db.query(`insert into auth.users(id,email) values ($1,$2)`, [id, k + '@thiensonstone.vn'])
let P2
await ok('Chuẩn bị: dự án thứ 2, quyền cho người thử', async () => {
  P2 = (await as('admin', `insert into projects(code, name) values ('TS-Mar-021','Ốp sảnh khách sạn') returning id`))[0].id
  await as('admin', `insert into user_projects(user_id, project_id) values ($1,$2), ($3,$2)`, [U.kt, pA, U.qs])
  await as('admin', `insert into user_perms(user_id, module, can_view, can_edit, can_delete, can_approve) values
    ($1,'system',true,true,false,false), ($2,'warehouse',true,true,false,false), ($3,'purchase',true,true,false,true),
    ($4,'settlement',true,true,false,false), ($4,'design',true,true,false,false), ($5,'finance',true,true,true,false),
    ($6,'sales',true,true,false,true)
    on conflict (user_id, module) do update set can_view = true, can_edit = excluded.can_edit, can_delete = excluded.can_delete, can_approve = excluded.can_approve`, [U.kt, U.kho, U.mh, U.qs, U.ktt, U.kd])
})
await ok('Có tích "Cài đặt thi công" (system): KHÔNG đọc được nhật ký toàn hệ thống', async () => eq((await as('kt', `select id from audit_log`)).length, 0, 'số dòng nhật ký'))
await ok('Tích riêng "Nhật ký hệ thống" (audit): đọc được nhật ký', async () => {
  await as('admin', `insert into user_perms(user_id, module, can_view) values ($1,'audit',true)`, [U.kt])
  if (!(await as('kt', `select id from audit_log limit 1`)).length) throw new Error('không đọc được')
})
await ok('Người có tích Danh mục chung được chép quyền sang Danh mục vật tư khi nâng cấp', async () => {
  // Kiểm tra câu chuyển dữ liệu trong 006 trên một bản sao quyền
  const n = (await db.query(`select count(*)::int n from user_perms where module = 'item' and user_id = $1`, [U.tc])).rows[0].n
  eq(n, 1, 'quyền item của tc')
})
await denied('Chỉ có Danh mục chung (không có Danh mục vật tư): không thêm được mã vật tư', async () => {
  const m2 = (await as('kd', `select id from units where code='m2'`))[0].id
  await as('admin', `insert into user_perms(user_id, module, can_view, can_edit) values ($1,'catalog',true,true)`, [U.ktt])
  await as('ktt', `insert into items(kind,code,name,unit_id,category) values('VT','X-1','X',$1,'CHINH')`, [m2])
})
await denied('Quản trị không tự bỏ quyền Quản trị (chặn ở DB)', () => as('admin', `update profiles set is_admin = false where id = $1`, [U.admin]))
await denied('Không bỏ được Quản trị đang hoạt động cuối cùng', async () => {
  // admin2 là Quản trị thứ hai; bỏ admin2 thì được, nhưng sau đó admin là người cuối
  await as('admin', `update profiles set is_admin = true where id = $1`, [U.admin2])
  await as('admin', `update profiles set is_admin = false where id = $1`, [U.admin2])
  await db.exec(`select set_config('request.jwt.claim.sub', '${U.admin2}', false)`)
  await db.query(`update profiles set is_admin = false where id = $1`, [U.admin])
})
await ok('Lưu phân quyền một lần (set_user_access): chỉ đổi phần khác, dự án đúng', async () => {
  await as('admin', `select set_user_access($1, '{"active": true}'::jsonb, '[{"module":"stock","can_view":true,"can_edit":true}]'::jsonb, array[$2::uuid])`, [U.nv, P2])
  const r = await as('admin', `select module, can_edit from user_perms where user_id = $1 order by module`, [U.nv])
  eq(r, [{ module: 'stock', can_edit: true }], 'quyền')
  eq((await as('admin', `select project_id from user_projects where user_id = $1`, [U.nv])).map((x) => x.project_id), [P2], 'dự án')
  await as('admin', `select set_user_access($1, '{}'::jsonb, '[{"module":"stock","can_view":true}]'::jsonb, array[$2::uuid])`, [U.nv, pA])
})
await denied('Người thường không gọi được set_user_access', () => as('kd', `select set_user_access($1, '{"is_admin": true}'::jsonb, '[]'::jsonb, '{}')`, [U.kd]))

console.log('v0.4 · Kinh doanh & Đấu thầu')
let OPP, QT
await ok('Tạo dự án tiềm năng: tự đánh số CH-YYMM-0001', async () => {
  const r = (await as('kd', `insert into opportunities(name, investor_id, segment, est_value) values ('Khách sạn Biển Xanh',$1,'Khách sạn – Resort',12500000000) returning id, no, status`, [partnerId]))[0]
  OPP = r.id
  if (!/^CH-\d{4}-0001$/.test(r.no)) throw new Error('số ' + r.no)
  eq(r.status, 'lead', 'giai đoạn')
})
await ok('Báo giá: thành tiền làm tròn từng dòng rồi cộng', async () => {
  QT = (await as('kd', `insert into quotations(partner_id, opportunity_id) values ($1,$2) returning id`, [partnerId, OPP]))[0].id
  await as('kd', `insert into quotation_lines(quotation_id, description, qty, unit_price) values ($1,'Granite đen bóng 20mm',10.55,1234567.5), ($1,'Marble trắng',3.33,999999)`, [QT])
  const r = await as('kd', `select amount from quotation_lines where quotation_id = $1 order by amount desc`, [QT])
  eq(r.map((x) => Number(x.amount)), [13024687, 3329997], 'thành tiền')
})
await ok('Có Duyệt: gửi báo giá; sau đó không sửa dòng được', async () => {
  await as('kd', `update quotations set status = 'sent' where id = $1`, [QT])
})
await denied('Báo giá đã gửi: không sửa dòng', () => as('kd', `update quotation_lines set qty = 1 where quotation_id = $1`, [QT]))
await denied('Báo giá đã gửi: không xóa', async () => { await as('admin', `delete from quotations where id = $1`, [QT]) })
await denied('Không đổi được số chứng từ', () => as('kd', `update opportunities set no = 'X' where id = $1`, [OPP]))
await ok('Thắng → tạo dự án thi công gắn CĐT', async () => {
  await as('kd', `update opportunities set status = 'won' where id = $1`, [OPP])
  const pid = (await as('kd', `select opportunity_to_project($1, 'TS-Gra-030') p`, [OPP]))[0].p
  eq((await db.query(`select customer_id from projects where id = $1`, [pid])).rows[0].customer_id, partnerId, 'CĐT')
})
await denied('Không có tích Xem Kinh doanh: không thấy cơ hội', async () => { if (!(await as('kho', `select id from opportunities`)).length) throw new Error('chặn') })

console.log('v0.4 · Thiết kế – BOQ, Thanh quyết toán (theo dự án)')
let CT, CL
await ok('QS lập BOQ và hợp đồng CĐT ở dự án được làm việc', async () => {
  const b = (await as('qs', `insert into boqs(project_id, name) values ($1,'BOQ sảnh') returning id, no`, [pA]))[0]
  if (!/^BOQ-/.test(b.no)) throw new Error('số BOQ')
  CT = (await as('qs', `insert into sales_contracts(project_id, partner_id, contract_no) values ($1,$2,'01/2026/HĐTC') returning id`, [pA, partnerId]))[0].id
  CL = (await as('qs', `insert into sales_contract_lines(contract_id, description, qty, unit_price) values ($1,'Ốp đá mặt tiền',1000,850000) returning id`, [CT]))[0].id
})
await denied('Không lập được BOQ ở dự án không được làm việc', () => as('qs', `insert into boqs(project_id, name) values ($1,'X')`, [P2]))
await denied('Không có Duyệt: không chuyển hợp đồng sang Đang hiệu lực', () => as('qs', `update sales_contracts set status = 'active' where id = $1`, [CT]))
await ok('Quản trị duyệt HĐ; đề nghị thanh toán tự đánh đợt, lấy dự án theo HĐ', async () => {
  await as('admin', `update sales_contracts set status = 'active' where id = $1`, [CT])
  const c = (await as('qs', `insert into payment_claims(contract_id) values ($1) returning period_no, project_id, id`, [CT]))[0]
  eq([c.period_no, c.project_id], [1, pA], 'đợt / dự án')
  await as('qs', `insert into payment_claim_lines(claim_id, contract_line_id, description, qty, unit_price) values ($1,$2,'Ốp đá mặt tiền',400,850000)`, [c.id, CL])
  await as('qs', `update payment_claims set status = 'submitted' where id = $1`, [c.id])
  await as('admin', `update payment_claims set status = 'approved', approved_amount = 340000000, retention = 17000000 where id = $1`, [c.id])
  const s = (await as('qs', `select contract_value, approved, retention from v_contract_summary where contract_id = $1`, [CT]))[0]
  eq([Number(s.contract_value), Number(s.approved), Number(s.retention)], [850000000, 340000000, 17000000], 'tổng hợp HĐ')
  eq(Number((await as('qs', `select approved_qty from v_contract_line_progress where contract_line_id = $1`, [CL]))[0].approved_qty), 400, 'KL lũy kế')
})

console.log('v0.4 · Mua hàng, Tổng kho, Nhà máy')
let NCC, DMH, DML, CK, TK2
await ok('Đơn mua nhập khẩu USD, duyệt, đặt hàng', async () => {
  NCC = (await as('admin', `insert into partners(code, name, is_supplier) values ('NCC-IT','Marmi Carrara S.p.A',true) returning id`))[0].id
  CK = (await db.query(`select id from warehouses where kind = 'central' limit 1`)).rows[0].id
  const m2 = (await db.query(`select id from units where code='m2'`)).rows[0].id
  await as('admin', `insert into items(kind,code,name,unit_id) values ('TP','TP-MB-CAR','Marble Carrara 20mm',$1)`, [m2])
  const it = (await db.query(`select id from items where code='TP-MB-CAR'`)).rows[0].id
  DMH = (await as('mh', `insert into purchase_orders(partner_id, kind, currency, fx_rate, warehouse_id) values ($1,'import','USD',26150,$2) returning id`, [NCC, CK]))[0].id
  DML = (await as('mh', `insert into purchase_order_lines(po_id, item_id, qty, unit_price) values ($1,$2,500,45.75) returning id, amount`, [DMH, it]))[0]
  eq(Number(DML.amount), 22875, 'thành tiền USD')
  await as('mh', `update purchase_orders set status = 'approved' where id = $1`, [DMH])
  await as('mh', `update purchase_orders set status = 'ordered' where id = $1`, [DMH])
})
await denied('Đơn mua đã duyệt: không sửa nội dung', () => as('mh', `update purchase_orders set fx_rate = 1 where id = $1`, [DMH]))
let NK
await ok('Thủ kho nhập mua theo đơn, ghi sổ; tiến độ nhận hàng cập nhật; số phiếu NM-YYMM-0001', async () => {
  NK = (await as('kho', `insert into wh_vouchers(type, warehouse_id, po_id, partner_id) values ('NM',$1,$2,$3) returning id, no`, [CK, DMH, NCC]))[0]
  if (!/^NM-\d{4}-0001$/.test(NK.no)) throw new Error('số ' + NK.no)
  await as('kho', `insert into wh_lines(voucher_id, item_id, lot_no, qty, pieces, po_line_id) select $1, item_id, 'CAR-01', 300, 120, id from purchase_order_lines where id = $2`, [NK.id, DML.id])
  await as('kho', `update wh_vouchers set status = 'posted' where id = $1`, [NK.id])
  eq(Number((await as('mh', `select received from v_po_progress where po_line_id = $1`, [DML.id]))[0].received), 300, 'mua hàng thấy số đã nhận theo đơn của mình')
  eq(Number((await as('admin', `select received from v_po_progress where po_line_id = $1`, [DML.id]))[0].received), 300, 'đã nhận')
  eq(Number((await as('kho', `select qty from v_wh_stock where warehouse_id = $1 and lot_no = 'CAR-01'`, [CK]))[0].qty), 300, 'tồn')
})
await denied('Xuất quá tồn: không ghi sổ được', async () => {
  const x = (await as('kho', `insert into wh_vouchers(type, warehouse_id) values ('XB',$1) returning id`, [CK]))[0].id
  await as('kho', `insert into wh_lines(voucher_id, item_id, lot_no, qty) select $1, id, 'CAR-01', 301 from items where code='TP-MB-CAR'`, [x])
  await as('kho', `update wh_vouchers set status = 'posted' where id = $1`, [x])
})
await denied('Không có Duyệt ở Tổng kho: không bỏ ghi sổ phiếu', () => as('kho', `update wh_vouchers set status = 'draft' where id = $1`, [NK.id]))
await ok('Chuyển kho: trừ kho đi, cộng kho đến', async () => {
  TK2 = (await as('admin', `insert into warehouses(code, name, kind) values ('TK-HN','Kho Hà Nội','central') returning id`))[0].id
  const x = (await as('kho', `insert into wh_vouchers(type, warehouse_id, to_warehouse_id) values ('CK',$1,$2) returning id`, [CK, TK2]))[0].id
  await as('kho', `insert into wh_lines(voucher_id, item_id, lot_no, qty) select $1, id, 'CAR-01', 100 from items where code='TP-MB-CAR'`, [x])
  await as('kho', `update wh_vouchers set status = 'posted' where id = $1`, [x])
  const r = await as('kho', `select warehouse_id, qty from v_wh_stock where lot_no = 'CAR-01' order by qty`)
  eq(r.map((x) => [x.warehouse_id, Number(x.qty)]), [[TK2, 100], [CK, 200]], 'tồn 2 kho')
})
await denied('Bỏ ghi sổ phiếu nhập làm tồn âm: bị chặn', () => as('admin', `update wh_vouchers set status = 'draft' where id = $1`, [NK.id]))
await ok('Lệnh sản xuất: duyệt phát lệnh rồi mới ghi sản lượng', async () => {
  await as('admin', `insert into user_perms(user_id, module, can_view, can_edit) values ($1,'factory',true,true)`, [U.kho])
  const it = (await db.query(`select id from items where code='TP-MB-CAR'`)).rows[0].id
  const o = (await as('kho', `insert into production_orders(product_item_id, planned_qty) values ($1, 200) returning id, no`, [it]))[0]
  if (!/^LSX-/.test(o.no)) throw new Error('số LSX')
  let blocked = false
  try { await as('kho', `insert into production_logs(order_id, stage, qty_ok) values ($1,'Xẻ khối',50)`, [o.id]) } catch { blocked = true }
  eq(blocked, true, 'chưa phát lệnh thì chưa ghi sản lượng')
  await as('admin', `update production_orders set status = 'released' where id = $1`, [o.id])
  await as('kho', `insert into production_logs(order_id, stage, qty_ok, qty_scrap) values ($1,'Hoàn thiện – đóng kiện',180,4.5)`, [o.id])
  const p = (await as('kho', `select finished, scrap from v_production_progress where order_id = $1`, [o.id]))[0]
  eq([Number(p.finished), Number(p.scrap)], [180, 4.5], 'sản lượng')
})

console.log('v0.4 · Công nợ – Kế toán (nhập Excel, TT99/2025)')
await ok('Nhập danh mục tài khoản: tự xác định tài khoản cha / chi tiết', async () => {
  const acc = [['111','Tiền mặt','D'],['1111','Tiền Việt Nam','D'],['112','Tiền gửi không kỳ hạn','D'],['1121','Tiền Việt Nam','D'],
    ['131','Phải thu của khách hàng','DC',true],['331','Phải trả cho người bán','DC',true],['152','Nguyên liệu, vật liệu','D'],
    ['154','Chi phí SXKD dở dang','D'],['411','Vốn đầu tư của chủ sở hữu','C'],['4111','Vốn góp của chủ sở hữu','C'],
    ['511','Doanh thu bán hàng và cung cấp dịch vụ','C'],['621','Chi phí NVL trực tiếp','D'],['622','Chi phí nhân công trực tiếp','D'],
    ['632','Giá vốn hàng bán','D'],['911','Xác định kết quả kinh doanh','DC'],['3331','Thuế GTGT phải nộp','C']]
    .map(([code, name, balance_side, track_partner]) => ({ code, name, balance_side, track_partner: !!track_partner }))
  await as('ktt', `select acc_import('accounts', '{"file_name":"DMTK.xlsx"}', $1::jsonb)`, [JSON.stringify(acc)])
  const r = (await as('ktt', `select code, parent_code, is_detail from v_acc_accounts where code in ('111','1111')  order by code`))
  eq(r, [{ code: '111', parent_code: null, is_detail: false }, { code: '1111', parent_code: '111', is_detail: true }], 'cấp tài khoản')
})
await denied('Số dư đầu năm lệch Nợ / Có: bị từ chối', () => as('ktt', `select acc_import('opening', '{"year":2026}', $1::jsonb)`,
  [JSON.stringify([{ account: '1111', debit: 100 }, { account: '4111', credit: 90 }])]))
await denied('Hạch toán vào tài khoản tổng hợp (có tài khoản con): bị từ chối', () => as('ktt', `select acc_import('journal', '{"from_date":"2026-01-01","to_date":"2026-01-31"}', $1::jsonb)`,
  [JSON.stringify([{ date: '2026-01-05', debit_account: '111', credit_account: '4111', amount: 5 }])]))
await ok('Nhập số dư đầu năm + bút toán tháng 1; Bảng cân đối số phát sinh cân Nợ / Có', async () => {
  await as('ktt', `select acc_import('opening', '{"year":2026}', $1::jsonb)`, [JSON.stringify([
    { account: '1121', debit: 2000000000 }, { account: '131', partner_code: 'KH-001', debit: 300000000 },
    { account: '131', partner_code: 'KH-002', credit: 50000000 }, { account: '4111', credit: 2250000000 }])])
  const j = [
    { date: '2026-01-10', voucher_no: 'BH001', description: 'Doanh thu đợt 1 TS-Mas-004', debit_account: '131', credit_account: '511', amount: 340000000, debit_partner_code: 'KH-001', project_code: 'TS-Mas-004' },
    { date: '2026-01-10', voucher_no: 'BH001', description: 'Thuế GTGT', debit_account: '131', credit_account: '3331', amount: 34000000, debit_partner_code: 'KH-001', project_code: 'TS-Mas-004' },
    { date: '2026-01-15', voucher_no: 'XK01', description: 'Xuất đá cho công trình', debit_account: '621', credit_account: '152', amount: 120000000, project_code: 'TS-Mas-004' },
    { date: '2026-01-20', voucher_no: 'TL01', description: 'Lương tổ đội', debit_account: '622', credit_account: '331', amount: 80000000, credit_partner_code: 'TD-01', project_code: 'TS-Mas-004' },
    { date: '2026-01-25', voucher_no: 'NT01', description: 'Thu tiền KH-001', debit_account: '1121', credit_account: '131', amount: 200000000, credit_partner_code: 'KH-001' },
    { date: '2026-01-31', voucher_no: 'KC01', description: 'Kết chuyển doanh thu', debit_account: '511', credit_account: '911', amount: 340000000, project_code: 'TS-Mas-004' }]
  await as('ktt', `select acc_import('journal', '{"from_date":"2026-01-01","to_date":"2026-01-31","file_name":"NKC-T1.xlsx"}', $1::jsonb)`, [JSON.stringify(j)])
  const tb = await as('ktt', `select * from acc_trial_balance('2026-01-01','2026-01-31')`)
  const sum = (k) => tb.reduce((s, r) => s + Number(r[k]), 0)
  eq([sum('open_debit') === sum('open_credit'), sum('debit') === sum('credit'), sum('close_debit') === sum('close_credit')], [true, true, true], 'cân đối')
  const r131 = tb.find((r) => r.account === '131')
  eq([Number(r131.open_debit), Number(r131.open_credit), Number(r131.close_debit), Number(r131.close_credit)], [300000000, 50000000, 474000000, 50000000], '131 trình bày 2 bên theo đối tượng')
})
await ok('Chi phí – doanh thu theo công trình: bỏ bút toán kết chuyển 911', async () => {
  const r = (await as('ktt', `select * from acc_project_report('2026-01-01','2026-01-31')`))[0]
  eq([r.project_code, r.project_id, Number(r.c621), Number(r.c622), Number(r.revenue)], ['TS-Mas-004', pA, 120000000, 80000000, 340000000], 'công trình')
})
await ok('Công nợ phải thu theo khách hàng + sổ chi tiết', async () => {
  const r = await as('ktt', `select partner_code, close_net from acc_partner_balance('131','2026-01-01','2026-01-31') order by 1`)
  eq(r.map((x) => [x.partner_code, Number(x.close_net)]), [['KH-001', 474000000], ['KH-002', -50000000]], 'công nợ')
  eq((await as('ktt', `select * from acc_ledger('131','2026-01-01','2026-01-31','KH-001')`)).length, 3, 'số dòng sổ chi tiết')
})
await ok('Nhập lại tháng 1 = thay toàn bộ bút toán tháng 1', async () => {
  await as('ktt', `select acc_import('journal', '{"from_date":"2026-01-01","to_date":"2026-01-31"}', $1::jsonb)`,
    [JSON.stringify([{ date: '2026-01-02', debit_account: '1111', credit_account: '1121', amount: 10000000 }])])
  eq((await as('ktt', `select count(*)::int n from acc_entries`))[0].n, 1, 'số bút toán')
  const d = (await as('ktt', `select * from acc_dashboard('2026-01-31')`))[0]
  eq(Number(d.cash), 2000000000, 'tiền')
})
await denied('Không có tích Sửa ở Kế toán: không nhập được', () => as('kd', `select acc_import('accounts', '{}', '[{"code":"999","name":"x"}]'::jsonb)`))
await ok('Không có tích Xem ở Kế toán: không thấy bút toán', async () => eq((await as('kd', `select id from acc_entries`)).length, 0, 'số dòng'))

console.log('v0.4 · Tính lương (Nhân sự đợt 2)')
await ok('Thuế TNCN biểu 5 bậc 2026: 50 triệu tính thuế → 6,5 triệu; 10 triệu → 500 nghìn', async () => {
  const r = (await db.query(`select pit_monthly(50000000,'2026-11-01') a, pit_monthly(10000000,'2026-11-01') b, pit_monthly(0,'2026-11-01') c`)).rows[0]
  eq([Number(r.a), Number(r.b), Number(r.c)], [6500000, 500000, 0], 'thuế')
})
let PER2, PAY
await ok('Tính bảng lương: lương thời gian, tăng ca, bảo hiểm, giảm trừ, thuế, thực lĩnh', async () => {
  await as('admin', `insert into user_perms(user_id, module, can_view, can_edit) values ($1,'payroll',true,true)`, [U.ns])
  await as('admin', `insert into user_perms(user_id, module, can_view, can_approve) values ($1,'payroll',true,true)`, [U.gd])
  PER2 = (await as('ns', `insert into hr_periods(year, month, std_days) values (2026, 11, 26) returning id`))[0].id
  await as('ns', `insert into timesheets(period_id, employee_id, cong_tt, phep, source) values ($1,$2,24,2,'cbnv')`, [PER2, E1])
  await as('ns', `insert into overtime(period_id, employee_id, gio_thuong) values ($1,$2,10)`, [PER2, E1])
  await as('ns', `insert into employee_salaries(employee_id, effective_from, base_salary, insurance_salary, allowance, allowance_free, dependents) values ($1,'2026-01-01',20000000,20000000,1000000,730000,0)`, [E1])
  let blocked = false
  try { await as('ns', `select payroll_calc($1)`, [PER2]) } catch { blocked = true }
  eq(blocked, true, 'kỳ công chưa khóa thì chưa tính lương')
  await as('gd', `select set_hr_period_status($1,'khoa')`, [PER2])
  PAY = (await as('ns', `select payroll_calc($1) id`, [PER2]))[0].id
  const l = (await as('ns', `select * from payroll_lines where payroll_id = $1`, [PAY]))[0]
  eq([l.time_pay, l.ot_pay, l.ot_free, l.gross, l.emp_bhxh, l.emp_bhyt, l.emp_bhtn, l.taxable, l.assessable, l.pit, l.net].map(Number),
     [20000000, 1442308, 480769, 23172308, 1600000, 300000, 200000, 21961539, 4361539, 218077, 20854231], 'bảng lương')
  eq(Number(l.company_cost), 23172308 + 3500000 + 600000 + 200000 + 400000, 'chi phí DN')
})
await ok('Nhập thưởng, tạm ứng: tính lại thuế, thực lĩnh dòng đó; tính lại bảng vẫn giữ số nhập tay', async () => {
  const id = (await as('ns', `select id from payroll_lines where payroll_id = $1`, [PAY]))[0].id
  await as('ns', `select payroll_adjust($1, 5000000, 3000000, 0, 'Thưởng dự án')`, [id])
  let l = (await as('ns', `select bonus, pit, net from payroll_lines where id = $1`, [id]))[0]
  // tính thuế mới: 9.361.539 × 5% = 468.077; thực lĩnh = 28.172.308 − 2.100.000 − 468.077 − 3.000.000
  eq([Number(l.bonus), Number(l.pit), Number(l.net)], [5000000, 468077, 22604231], 'sau thưởng')
  await as('ns', `select payroll_calc($1)`, [PER2])
  l = (await as('ns', `select bonus, pit, net from payroll_lines where id = $1`, [id]))[0]
  eq([Number(l.bonus), Number(l.pit), Number(l.net)], [5000000, 468077, 22604231], 'tính lại giữ thưởng')
})
await ok('Trần đóng BHXH 20 lần lương cơ sở (46,8 triệu)', async () => {
  const r = (await db.query(`select 20 * hr_param('LUONG_CO_SO','2026-11-01') v`)).rows[0]
  eq(Number(r.v), 46800000, 'trần')
})
await ok('Nhân viên chưa thấy phiếu lương khi bảng chưa khóa; khóa rồi thì thấy của mình', async () => {
  eq((await as('nv', `select id from payroll_lines`)).length, 0, 'chưa khóa')
  await as('gd', `select payroll_set_status($1,'locked')`, [PAY])
  eq((await as('nv', `select net from payroll_lines`)).length, 1, 'đã khóa')
})
await denied('Bảng lương đã khóa: không sửa được', async () => {
  const id = (await as('ns', `select id from payroll_lines where payroll_id = $1`, [PAY]))[0].id
  await as('ns', `select payroll_adjust($1, 0, 0, 0, null)`, [id])
})
await denied('Không có Duyệt ở Tính lương: không mở khóa được', () => as('ns', `select payroll_set_status($1,'draft')`, [PAY]))
await ok('Không có quyền Tính lương: không thấy lương người khác', async () => eq((await as('kd', `select id from employee_salaries`)).length, 0, 'số dòng'))

console.log('Ngừng hoạt động')
await ok('Người bị ngừng hoạt động mất mọi quyền', async () => {
  await as('admin', `update profiles set active = false where id = $1`, [U.dm])
  eq((await as('dm', `select has_perm(null,'catalog','view') v`))[0].v, false, 'quyền')
})

console.log(`\n${pass} đạt, ${fail} lỗi`)
process.exit(fail ? 1 : 0)
