import { useState, useRef, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { downloadBackup, importData } from '../lib/backup'
import { sign_out, generate_invite, list_invites, list_members, get_local_name } from '../lib/auth'
import { loadDemoData } from '../lib/demo'
import { useAuth } from '../contexts/AuthContext'
import type { InviteRecord, MemberPublicProfile } from '../lib/types'

export function ProfilePage() {
  const { data_key, display_name, uid } = useAuth()

  const [invite_url, set_invite_url] = useState('')
  const [invite_loading, set_invite_loading] = useState(false)
  const [invite_copied, set_invite_copied] = useState(false)

  const [members, set_members] = useState<MemberPublicProfile[] | null>(null)
  const [invites, set_invites] = useState<InviteRecord[] | null>(null)
  const [admin_uid, set_admin_uid] = useState<string>('')
  const [members_loading, set_members_loading] = useState(true)

  const [signing_out, set_signing_out] = useState(false)
  const [sign_out_error, set_sign_out_error] = useState('')

  const file_input_ref = useRef<HTMLInputElement>(null)
  const [import_loading, set_import_loading] = useState(false)
  const [import_msg, set_import_msg] = useState('')

  const [demo_loading, set_demo_loading] = useState(false)
  const [demo_msg, set_demo_msg] = useState('')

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

  async function handle_generate_invite() {
    set_invite_loading(true)
    set_invite_url('')
    set_invite_copied(false)
    try {
      const code = await generate_invite()
      const url = `${window.location.origin}/signup?invite=${code}`
      set_invite_url(url)
      // Refresh invite list to include the new code
      list_invites().then(set_invites).catch(() => undefined)
    } finally {
      set_invite_loading(false)
    }
  }

  async function handle_share_invite() {
    const nav = navigator as unknown as { share?: (d: { title?: string; url?: string }) => Promise<void> }
    if (nav.share) {
      try {
        await nav.share({ title: 'SuperCalendar Invite', url: invite_url })
      } catch {
        // user cancelled the share sheet — ignore
      }
    } else {
      await navigator.clipboard.writeText(invite_url)
      set_invite_copied(true)
      setTimeout(() => set_invite_copied(false), 2000)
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

  const is_admin = !!uid && uid === admin_uid
  // display_name from auth context; fall back to localStorage for pre-name accounts
  const shown_name = display_name || get_local_name()

  return (
    <div className="p-4 space-y-4">
      <h1 className="text-xl font-semibold text-gray-900">Profile</h1>

      <Section title="Account">
        {shown_name && (
          <div className="flex items-center gap-2 py-2 border-b border-gray-100">
            <p className="text-sm font-medium text-gray-800">{shown_name}</p>
            {!members_loading && is_admin && (
              <span className="text-xs bg-indigo-100 text-indigo-700 font-medium px-1.5 py-0.5 rounded">
                Admin
              </span>
            )}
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
            {is_admin && members && members.length > 0 && (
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
                      <span className="text-xs text-gray-400">
                        {new Date(m.joinedAt).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {is_admin && invites && invites.length > 0 && (
                <div className="mb-3">
                  <p className="text-xs font-medium text-gray-400 uppercase tracking-wide mb-1.5">Invites</p>
                  <div className="space-y-1">
                    {invites.map(inv => (
                      <div key={inv.code} className="flex items-center justify-between py-1">
                        <span className="text-xs font-mono text-gray-500">{inv.code}</span>
                        <span className={`text-xs ${inv.used ? 'text-green-600' : 'text-amber-500'}`}>
                          {inv.used
                            ? `Accepted${inv.usedByName ? ` by ${inv.usedByName}` : ''}`
                            : 'Pending'}
                        </span>
                      </div>
                    ))}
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
                  <p className="text-xs text-gray-500">Share this one-time link:</p>
                  <p className="text-xs text-gray-700 break-all font-mono">{invite_url}</p>
                  <button
                    onClick={handle_share_invite}
                    className="text-sm font-medium text-indigo-600"
                  >
                    {invite_copied ? 'Copied!' : ((navigator as unknown as { share?: unknown }).share ? 'Share' : 'Copy link')}
                  </button>
                  <p className="text-xs text-gray-400">Valid until used once.</p>
                </div>
              )}
            </>
          )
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
        <input
          ref={file_input_ref}
          type="file"
          accept=".json"
          className="hidden"
          onChange={handle_import}
        />
        {import_msg && <p className="text-xs text-gray-500 mt-1">{import_msg}</p>}
        <Link
          to="/profile/settings"
          className="block text-sm text-gray-700 py-2 border-b border-gray-100"
        >
          Settings
        </Link>
        <Link
          to="/profile/recycle-bin"
          className="block text-sm text-gray-700 py-2"
        >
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
