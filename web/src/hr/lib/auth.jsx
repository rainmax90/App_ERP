// Cầu nối quyền: HRM dùng vai trò (admin/hr/ketoan…), ERP dùng dấu tích theo phân hệ.
// hr = Hồ sơ nhân viên · hr_private = CCCD & ngân hàng · timesheet = Chấm công · leave = Nghỉ phép. DB kiểm lại bằng RLS.
import { useApp } from '../../context';

export function useAuth() {
  const { session, profile, isAdmin, perm } = useApp();
  return {
    session, profile, isAdmin,
    canHr: perm('hr', 'edit'), canHrDel: perm('hr', 'delete'),
    canPriv: perm('hr_private', 'view'), canPrivEdit: perm('hr_private', 'edit'),
    canTs: perm('timesheet', 'edit'), canTsDel: perm('timesheet', 'delete'), canTsApprove: perm('timesheet', 'approve'),
    canLeave: perm('leave', 'edit'), canLeaveDel: perm('leave', 'delete'), canLeaveApprove: perm('leave', 'approve'),
  };
}
