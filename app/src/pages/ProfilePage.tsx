import { useState, useRef, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { downloadBackup, importData } from '../lib/backup'
import {
  sign_out, generate_invite, list_invites, list_members,
  get_local_name, update_profile_name, withdraw_invite, remove_member,
} from '../lib/auth'
import { loadDemoData } from '../lib/demo'
import { useAuth } from '../contexts/AuthContext'
import type { InviteRecord, MemberPublicProfile } from '../lib/types'

export function ProfilePage() {
  const { data_key, display_name, uid, set_display_name } = useAuth()

  const shown_name = display_name || get_local_name()

  const [editing_name, set_editing_name] = useState(!shown_name)
  const [name_input, set_name_input] = useState(shown_name ?? '')
  const [name_saving, set_name_saving] = useState(false)
  const [name_error, set_name_error] = useState('')

  const [invite_url, set_invite_url] = useState('')
  const [invite_loading, set_invite_loading] = useState(false)
  const [invite_copied, set_invite_copied] = useState(false)

  const [members, set_members] = useState<MemberPublicProfile[] | null>(null)
  const [invites, set_invites] = useState<InviteRecord[] | null>(null)
  const [admin_uid, set_admin_uid] = useState<string>('')
  const [members_loading, set_members_loading] = useState(true)
  const [removing_uid, set_removing_uid] = useState<string | null>(null)

  const [signing_out, set_signing_out] = useState(false)
  const [sign_out_error, set_sign_out_error] = useState('')

  const file_input_ref = useRef<HTMLInputElement>(null)
  const [import_loading, set_import_loading] = useState(false)
  const [import_msg, set_import_msg] = useState('')

  const [demo_loading, set_demo_loading] = useState(false)
  const [demo_msg, set_demo_msg] = useState('')

  const is_admin = !!uid && uid === admin_uid

  useEffect(() => {
    set_members_loading(true)
    Promise.all([list_members(), list_invites()])
      .then(([{ members: mem, admin_uid: adm }, inv]) => {
        set_members(mem)
        set_admin_uid(adm)
        set_invites(inv)
      })
      .catch(() => { set_members([]); set_admin_uid(''); set_invites([]) })
      .finally(() => set_members_loading(false))
  }, [])

  async function handle_save_name() {
    if (name_input.trim().length < 2) {
      set_name_error('Name must be at least 2 characters.')
      return
    }
    if (!uid || !data_key) return
    set_name_saving(true)
    set_name_error('')
    try {
      await update_profile_name(name_input.trim(), uid, data_key)
      set_display_name(name_input.trim())
      set_editing_name(false)
      // Refresh members list so the updated name shows there too
      list_members().then(({ members: mem, admin_uid: adm }) => {
        set_members(mem); set_admin_uid(adm)
      }).catch(() => undefined)
    } catch (e) {
      set_name_error(e instanceof Error ? e.message : 'Failed to save.')
    } finally {
      set_name_saving(false)
    }
  }

  async function handle_generate_invite() {
    set_invite_loading(true)
    set_invite_url('')
    set_invite_copied(false)
    try {
      const code = await generate_invite()
      set_invite_url(`${window.location.origin}/signup?invite=${code}`)
      list_invites().then(set_invites).catch(() => undefined)
    } finally {
      set_invite_loading(false)
    }
  }

  async function handle_share_invite() {
    const nav = navigator as unknown as { share?: (d: { title?: string; url?: string }) => Promise<void> }
    if (nav.share) {
      try { await nav.share({ title: 'SuperCalendar Invite', url: invite_url }) } catch { /* cancelled */ }
    } else {
      await navigator.clipboard.writeText(invite_url)
      set_invite_copied(true)
      setTimeout(() => set_invite_copied(false), 2000)
    }
  }

  async function handle_withdraw(code: string) {
    try {
      await withdraw_invite(code)
      set_invites(prev => prev ? prev.filter(i => i.code !== code) : prev)
    } catch { /* ignore */ }
  }

  async function handle_remove_member(member_uid: string) {
    set_removing_uid(member_uid)
    try {
      await remove_member(member_uid)
      set_members(prev => prev ? prev.filter(m => m.uid !== member_uid) : prev)
      // Also remove any invites belonging to that member from local state
      set_invites(prev => prev ? prev.filter(i => i.usedBy !== member_uid) : prev)
    } catch { /* ignore */ } finally {
      set_removing_uid(null)
    }
  }

  async function handle_sign_out() {
    set_signing_out(true)
    set_sign_out_error('')
    try {
      await sign_out()
    } catch (err) {
      set_sign_out_error(err instanceof Error ? err.message : 'Sign out failed.')
      set_signing_out(false)
    }
  }

  async function handle_import(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    set_import_loading(true)
    set_import_msg('')
    try {
      const result = await importData(file, data_key ?? undefined)
      set_import_msg(result.success ? 'Backup imported successfully.' : (result.error ?? 'Import failed.'))
    } finally {
      set_import_loading(false)
      if (file_input_ref.current) file_input_ref.current.value = ''
    }
  }

  async function handle_demo() {
    set_demo_loading(true)
    set_demo_msg('')
    try {
      await loadDemoData()
      set_demo_msg('Demo data loaded! Browse the app to see it.')
    } catch (e) {
      set_demo_msg('Error loading demo data.')
      console.error(e)
    } finally {
      set_demo_loading(false)
    }
  }

  const now = new Date()

  // Build a map of member uid → uid of whoever invited them, using accepted invites
  const inviter_of: Record<string, string> = {}
  if (invites) {
    for (const inv of invites) {
      if (inv.used && inv.usedBy && inv.createdBy) {
        inviter_of[inv.usedBy] = inv.createdBy
      }
    }
  }

  function can_remove(member_uid: string): boolean {
    if (member_uid === uid) return false           // can't remove yourself
    if (member_uid === admin_uid) return false     // can't remove the admin
    if (is_admin) return true                      // admin can remove anyone
    return inviter_of[member_uid] === uid          // inviter can remove who they invited
  }

  return (
    <div className="p-4 space-y-4">
      <h1 className="text-xl font-semibold text-gray-900">Profile</h1>

      <Section title="Account">
        {editing_name ? (
          <div className="py-2 border-b border-gray-100">
            {!shown_name && (
              <p className="text-xs text-amber-600 mb-1.5">Set your name so others can identify you.</p>
            )}
            <input
              type="text"
              value={name_input}
              onChange={e => set_name_input(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handle_save_name()}
              placeholder="Your name"
              className="w-full text-sm border border-gray-300 rounded-lg px-3 py-1.5 mb-1 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              autoFocus
            />
            {name_error && <p className="text-xs text-red-500 mb-1">{name_error}</p>}
            <div className="flex gap-3 mt-1">
              <button
                onClick={handle_save_name}
                disabled={name_saving}
                className="text-sm text-indigo-600 font-medium disabled:opacity-50"
              >
                {name_saving ? 'Saving…' : 'Save'}
              </button>
              {shown_name && (
                <button onClick={() => set_editing_name(false)} className="text-sm text-gray-400">
                  Cancel
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 py-2 border-b border-gray-100">
            <p className="text-sm font-medium text-gray-800">{shown_name}</p>
            {!members_loading && is_admin && (
              <span className="text-xs bg-indigo-100 text-indigo-700 font-medium px-1.5 py-0.5 rounded">
                Admin
              </span>
            )}
            <button
              onClick={() => { set_name_input(shown_name ?? ''); set_editing_name(true) }}
              className="ml-auto text-xs text-gray-400 hover:text-gray-600"
            >
              Edit
            </button>
          </div>
        )}
        <button
          onClick={handle_sign_out}
          disabled={signing_out}
          className="w-full text-left text-sm text-red-600 py-2 disabled:opacity-50"
        >
          {signing_out ? 'Signing out…' : 'Sign out'}
        </button>
        {sign_out_error && <p className="text-xs text-red-500 mt-1">{sign_out_error}</p>}
      </Section>

      <Section title="Members">
        {members_loading ? (
          <p className="text-sm text-gray-400 py-2">Loading…</p>
        ) : (
          <>
            {members && members.length > 0 && (
              <div className="mb-3 space-y-1">
                {members.map(m => (
                  <div key={m.uid} className="flex items-center justify-between py-1.5 border-b border-gray-50 last:border-0">
                    <span className="text-sm text-gray-800 flex items-center gap-1.5">
                      {m.name}
                      {m.uid === admin_uid && (
                        <span className="text-xs bg-indigo-100 text-indigo-700 font-medium px-1.5 py-0.5 rounded">Admin</span>
                      )}
                      {m.uid === uid && (
                        <span className="text-xs text-gray-400">(you)</span>
                      )}
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="text-xs text-gray-400">
                        {new Date(m.joinedAt).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}
                      </span>
                      {can_remove(m.uid) && (
                        removing_uid === m.uid ? (
                          <span className="flex items-center gap-2">
                            <span className="text-xs text-gray-500">Remove?</span>
                            <button
                              onClick={() => handle_remove_member(m.uid)}
                              className="text-xs text-red-600 font-medium"
                            >
                              Yes
                            </button>
                            <button
                              onClick={() => set_removing_uid(null)}
                              className="text-xs text-gray-400"
                            >
                              No
                            </button>
                          </span>
                        ) : (
                          <button
                            onClick={() => set_removing_uid(m.uid)}
                            className="text-xs text-red-400 hover:text-red-600"
                          >
                            Remove
                          </button>
                        )
                      )}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {invites && invites.filter(i => is_admin || i.createdBy === uid).length > 0 && (
              <div className="mb-3">
                <p className="text-xs font-medium text-gray-400 uppercase tracking-wide mb-1.5">Invites</p>
                <div className="space-y-1">
                  {invites.filter(i => is_admin || i.createdBy === uid).map(inv => {
                    const expired = !inv.used && !!inv.expiresAt && new Date(inv.expiresAt) < now
                    return (
                      <div key={inv.code} className="flex items-center justify-between py-1">
                        <span className="text-xs font-mono text-gray-500">{inv.code}</span>
                        <span className="flex items-center gap-2">
                          <span className={`text-xs ${inv.used ? 'text-green-600' : expired ? 'text-gray-400' : 'text-amber-500'}`}>
                            {inv.used
                              ? `Accepted${inv.usedByName ? ` by ${inv.usedByName}` : ''}`
                              : expired ? 'Expired' : 'Pending'}
                          </span>
                          {!inv.used && (
                            <button
                              onClick={() => handle_withdraw(inv.code)}
                              className="text-xs text-red-400 hover:text-red-600"
                            >
                              Withdraw
                            </button>
                          )}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            <button
              onClick={handle_generate_invite}
              disabled={invite_loading}
              className="w-full text-left text-sm text-indigo-600 py-2 disabled:opacity-50"
            >
              {invite_loading ? 'Generating…' : 'Generate invite link'}
            </button>
            {invite_url && (
              <div className="mt-2 bg-gray-50 rounded-lg p-3 space-y-2">
                <p className="text-xs text-gray-500">Share this link — valid for 30 days:</p>
                <p className="text-xs text-gray-700 break-all font-mono">{invite_url}</p>
                <button onClick={handle_share_invite} className="text-sm font-medium text-indigo-600">
                  {invite_copied ? 'Copied!' : ((navigator as unknown as { share?: unknown }).share ? 'Share' : 'Copy link')}
                </button>
              </div>
            )}
          </>
        )}
      </Section>

      <Section title="Finance profile">
        <p className="text-sm text-gray-500">Accounts, loans, FDs, RDs built in Phase 3.</p>
      </Section>

      <Section title="Data">
        <button
          onClick={() => downloadBackup(data_key ?? undefined)}
          className="w-full text-left text-sm text-gray-700 py-2 border-b border-gray-100"
        >
          Export backup (encrypted JSON)
        </button>
        <button
          onClick={() => file_input_ref.current?.click()}
          disabled={import_loading}
          className="w-full text-left text-sm text-gray-700 py-2 border-b border-gray-100 disabled:opacity-50"
        >
          {import_loading ? 'Importing…' : 'Import backup'}
        </button>
        <input ref={file_input_ref} type="file" accept=".json" className="hidden" onChange={handle_import} />
        {import_msg && <p className="text-xs text-gray-500 mt-1">{import_msg}</p>}
        <Link to="/profile/settings" className="block text-sm text-gray-700 py-2 border-b border-gray-100">
          Settings
        </Link>
        <Link to="/profile/recycle-bin" className="block text-sm text-gray-700 py-2">
          Recycle bin
        </Link>
      </Section>

      <Section title="Demo">
        <button
          onClick={handle_demo}
          disabled={demo_loading}
          className="w-full text-sm font-medium text-indigo-600 py-2 disabled:opacity-50"
        >
          {demo_loading ? 'Loading…' : 'Load demo data'}
        </button>
        {demo_msg && <p className="text-xs text-gray-500 mt-1">{demo_msg}</p>}
      </Section>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
      <h2 className="text-xs font-semibold text-gray-400 uppercase tracking-wide px-4 pt-3 pb-1">
        {title}
      </h2>
      <div className="px-4 pb-3">{children}</div>
    </div>
  )
}
