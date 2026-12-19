// Hàm lịch & tham số lấy từ engine.js của HRM (phần tính lương chuyển ở đợt sau)
export const daysInMonth = (y, m) => new Date(y, m, 0).getDate();
export const defaultStdDays = (y, m) => daysInMonth(y, m) - 4;

// Lấy giá trị tham số có hiệu lực tại ngày `date` (bản ghi mới nhất có effective_from <= date)
export function effectiveParams(rows, date) {
  const best = {};
  for (const r of rows) {
    if (r.effective_from > date) continue;
    if (!best[r.code] || r.effective_from > best[r.code].effective_from) best[r.code] = r;
  }
  return Object.fromEntries(Object.entries(best).map(([k, r]) => [k, Number(r.value)]));
}
