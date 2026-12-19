import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { sb, q } from './lib/supabase'

export type Act = 'view' | 'edit' | 'delete' | 'approve'

type Ctx = {
  session: Session | null
  profile: any
  isAdmin: boolean
  perms: Record<string, Partial<Record<Act, boolean>>>   // dấu tích theo phân hệ
  myProjects: string[]                                    // dự án được làm việc
  perm: (module: string, act: Act) => boolean             // có dấu tích (Quản trị: luôn có). DB kiểm lại lần nữa.
  reload: () => Promise<void>
  loading: boolean
  recovery: boolean                                       // vừa bấm link "Quên mật khẩu" trong email
  endRecovery: () => void
}
const AppCtx = createContext<Ctx>(null as any)
export const useApp = () => useContext(AppCtx)

// Đọc ngay khi tải trang, trước khi Supabase xử lý và xóa phần #... trên địa chỉ
const openedFromRecoveryLink = /type=recovery/.test(window.location.hash)

export function AppProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<any>(null)
  const [perms, setPerms] = useState<Record<string, any>>({})
  const [myProjects, setMyProjects] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [recovery, setRecovery] = useState(openedFromRecoveryLink)

  useEffect(() => {
    sb.auth.getSession().then(({ data }) => { setSession(data.session); if (!data.session) setLoading(false) })
    const { data } = sb.auth.onAuthStateChange((e, s) => { setSession(s); if (e === 'PASSWORD_RECOVERY') setRecovery(true) })
    return () => data.subscription.unsubscribe()
  }, [])

  const reload = useCallback(async () => {
    if (!session) return
    const uid = session.user.id
    const [p, pm, up] = await Promise.all([
      q(sb.from('profiles').select('*').eq('id', uid).maybeSingle()),
      q(sb.from('user_perms').select('*').eq('user_id', uid)),
      q(sb.from('user_projects').select('project_id').eq('user_id', uid)),
    ])
    setProfile(p)
    setPerms(Object.fromEntries(pm.map((x: any) => [x.module, { view: x.can_view, edit: x.can_edit, delete: x.can_delete, approve: x.can_approve }])))
    setMyProjects(up.map((x: any) => x.project_id))
    setLoading(false)
  }, [session])

  useEffect(() => { reload().catch(() => setLoading(false)) }, [reload])

  const isAdmin = !!profile?.is_admin && !!profile?.active
  const perm = (module: string, act: Act) => !!profile?.active && (isAdmin || !!perms[module]?.[act])

  return (
    <AppCtx.Provider value={{ session, profile, isAdmin, perms, myProjects, perm, reload, loading, recovery, endRecovery: () => setRecovery(false) }}>
      {children}
    </AppCtx.Provider>
  )
}
