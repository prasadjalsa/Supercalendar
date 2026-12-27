import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut as firebase_sign_out,
  updatePassword,
} from 'firebase/auth'
import {
  doc, getDoc, setDoc, deleteDoc, runTransaction, arrayUnion, arrayRemove,
  collection, getDocs, orderBy, query, where,
} from 'firebase/firestore'
import { remote_auth, remote_db } from './firebase'
import {
  derive_salt_from_username, derive_keys, generate_data_key,
  wrap_data_key, unwrap_data_key,
  generate_recovery_key, recovery_raw_to_keys, parse_recovery_key,
  encrypt_json, decrypt_json,
  bytes_to_hex, hex_to_bytes, sha256_hex,
} from './crypto'
import { db } from './db'
import type { KeyBundle, RecoveryIndexDoc, InviteRecord, MemberPublicProfile } from './types'

// ── Session key (data_key persisted in IndexedDB) ─────────────────────────────

export async function save_session_key(uid: string, data_key: CryptoKey): Promise<void> {
  await db.keystore.put({ uid, data_key })
}

export async function load_session_key(uid: string): Promise<CryptoKey | null> {
  const row = await db.keystore.get(uid)
  return row?.data_key ?? null
}

async function clear_session_key(uid: string): Promise<void> {
  await db.keystore.delete(uid)
}

// ── LocalStorage keys ─────────────────────────────────────────────────────────

const LS_USERNAME     = 'sc_username'      // convenience only — not secret
const LS_DISPLAY_NAME = 'sc_display_name'  // plaintext — shown on sign-in screen

// Legacy keys from pre-username design — only used as migration fallback
const LS_SALT_LEGACY        = 'sc_salt'
const LS_EMAIL_LOCAL_LEGACY = 'sc_email_local'

function synthetic_email(email_local: string): string {
  return `${email_local}@supercal.local`
}

export function get_local_username(): string | null {
  return localStorage.getItem(LS_USERNAME)
}

export function get_local_name(): string | null {
  return localStorage.getItem(LS_DISPLAY_NAME)
}

// Returns true when config/access exists and is locked (app has at least one user).
// Readable without auth per Firestore rules — safe to call from the sign-up page.
export async function check_app_claimed(): Promise<boolean> {
  const snap = await getDoc(doc(remote_db, 'config', 'access'))
  return snap.exists() && (snap.data() as { locked: boolean }).locked
}

// ── Invite codes ──────────────────────────────────────────────────────────────

export async function generate_invite(): Promise<string> {
  const code = bytes_to_hex(crypto.getRandomValues(new Uint8Array(4))).toUpperCase()
  const now = new Date()
  const expires_at = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString()
  await setDoc(doc(remote_db, 'invites', code), {
    createdAt: now.toISOString(),
    createdBy: remote_auth.currentUser?.uid ?? null,
    expiresAt: expires_at,
    used: false,
    usedBy: null,
  })
  return code
}

export async function withdraw_invite(code: string): Promise<void> {
  await deleteDoc(doc(remote_db, 'invites', code))
}

export async function remove_member(uid_to_remove: string): Promise<void> {
  const invite_snap = await getDocs(query(
    collection(remote_db, 'invites'),
    where('usedBy', '==', uid_to_remove)
  ))

  const access_ref = doc(remote_db, 'config', 'access')
  await runTransaction(remote_db, async (tx) => {
    tx.update(access_ref, { uids: arrayRemove(uid_to_remove) })
    for (const invite_doc of invite_snap.docs) {
      tx.delete(invite_doc.ref)
    }
  })
}

export async function list_invites(): Promise<InviteRecord[]> {
  const snap = await getDocs(query(collection(remote_db, 'invites'), orderBy('createdAt', 'desc')))
  return snap.docs.map(d => ({ code: d.id, ...(d.data() as Omit<InviteRecord, 'code'>) }))
}

// ── Members ───────────────────────────────────────────────────────────────────

export async function list_members(): Promise<{ members: MemberPublicProfile[]; admin_uid: string }> {
  const access_snap = await getDoc(doc(remote_db, 'config', 'access'))
  if (!access_snap.exists()) return { members: [], admin_uid: '' }
  const uids = (access_snap.data() as { uids: string[] }).uids

  const profiles = await Promise.all(
    uids.map(async (member_uid) => {
      const snap = await getDoc(doc(remote_db, 'users', member_uid, 'public', 'profile'))
      if (!snap.exists()) return null
      const data = snap.data() as Omit<MemberPublicProfile, 'uid'>
      return { uid: member_uid, ...data }
    })
  )
  return {
    members: profiles.filter((p): p is MemberPublicProfile => p !== null),
    admin_uid: uids[0] ?? '',
  }
}

// ── Profile name ──────────────────────────────────────────────────────────────

export async function update_profile_name(
  name: string,
  uid: string,
  data_key: CryptoKey,
): Promise<void> {
  const { c: profile_c, iv: profile_iv } = await encrypt_json({ name }, data_key)

  const [bundle_snap, pub_snap] = await Promise.all([
    getDoc(doc(remote_db, 'users', uid, 'private', 'keyBundle')),
    getDoc(doc(remote_db, 'users', uid, 'public', 'profile')),
  ])

  if (!bundle_snap.exists()) throw new Error('KEY_BUNDLE_MISSING')
  const bundle = bundle_snap.data() as KeyBundle
  const joined_at = (pub_snap.data() as { joinedAt?: string } | undefined)?.joinedAt
    ?? new Date().toISOString()

  await Promise.all([
    setDoc(doc(remote_db, 'users', uid, 'private', 'keyBundle'), { ...bundle, profile_c, profile_iv }),
    setDoc(doc(remote_db, 'users', uid, 'public', 'profile'), { name, joinedAt: joined_at }),
  ])

  localStorage.setItem(LS_DISPLAY_NAME, name)
}

// ── Sign up ───────────────────────────────────────────────────────────────────

export async function sign_up(
  username: string,
  password: string,
  name: string,
  invite_code?: string,
): Promise<{ recovery_display: string; data_key: CryptoKey }> {
  const salt = await derive_salt_from_username(username)
  const { auth_key, wrapping_key } = await derive_keys(password, salt)

  const credential = await createUserWithEmailAndPassword(
    remote_auth,
    synthetic_email(username),
    auth_key,
  )
  const uid = credential.user.uid

  const data_key = await generate_data_key()
  const { display: recovery_display, raw: recovery_raw } = generate_recovery_key()
  const { wrapping_key: rec_wk, enc_key: rec_ek } = await recovery_raw_to_keys(recovery_raw)

  const wrapped_dk      = await wrap_data_key(data_key, wrapping_key)
  const rec_wrapped_dk  = await wrap_data_key(data_key, rec_wk)
  const { c: rec_auth_c, iv: rec_auth_iv } = await encrypt_json(auth_key, rec_ek)
  const { c: profile_c, iv: profile_iv }   = await encrypt_json({ name }, data_key)

  const joined_at = new Date().toISOString()

  await runTransaction(remote_db, async (tx) => {
    const access_ref = doc(remote_db, 'config', 'access')
    const snap = await tx.get(access_ref)

    if (!snap.exists() || !(snap.data() as { locked: boolean }).locked) {
      tx.set(access_ref, { uids: [uid], locked: true })
    } else {
      if (!invite_code) throw new Error('INVITE_REQUIRED')
      const invite_ref = doc(remote_db, 'invites', invite_code.trim().toUpperCase())
      const invite_snap = await tx.get(invite_ref)
      if (!invite_snap.exists()) throw new Error('INVITE_INVALID')
      const invite_data = invite_snap.data() as { used: boolean; expiresAt?: string }
      if (invite_data.used) throw new Error('INVITE_USED')
      if (invite_data.expiresAt && new Date(invite_data.expiresAt) < new Date()) {
        throw new Error('INVITE_EXPIRED')
      }
      tx.update(access_ref, { uids: arrayUnion(uid) })
      tx.update(invite_ref, { used: true, usedBy: uid, usedByName: name })
    }

    tx.set(doc(remote_db, 'users', uid, 'private', 'keyBundle'), {
      salt: bytes_to_hex(salt),
      wrapped_data_key: wrapped_dk,
      recovery_wrapped_data_key: rec_wrapped_dk,
      email_local: username,
      profile_c,
      profile_iv,
    })

    // Register username → email_local mapping (email_local == username for new accounts)
    tx.set(doc(remote_db, 'usernames', username), { email_local: username })
  })

  await setDoc(doc(remote_db, 'users', uid, 'public', 'profile'), {
    name,
    joinedAt: joined_at,
  })

  const recovery_hash = await sha256_hex(recovery_raw)
  await setDoc(doc(remote_db, 'recovery', recovery_hash), {
    email_local: username,
    rec_auth_c,
    rec_auth_iv,
    rec_wrapped_dk,
  } satisfies RecoveryIndexDoc)

  localStorage.setItem(LS_USERNAME, username)
  localStorage.setItem(LS_DISPLAY_NAME, name)

  await save_session_key(uid, data_key)
  return { recovery_display, data_key }
}

// ── Sign in ───────────────────────────────────────────────────────────────────

export async function sign_in(
  username: string,
  password: string,
): Promise<{ data_key: CryptoKey; name: string }> {
  // Derive salt + look up email_local in parallel to hide Firestore latency
  const salt = await derive_salt_from_username(username)
  const [{ auth_key, wrapping_key }, username_snap] = await Promise.all([
    derive_keys(password, salt),
    getDoc(doc(remote_db, 'usernames', username)),
  ])

  let used_legacy = false
  let active_wk   = wrapping_key
  let legacy_email_local: string | null = null

  let credential
  if (username_snap.exists()) {
    // Known username — sign in using the stored email_local (may be a UUID for migrated accounts)
    const { email_local } = username_snap.data() as { email_local: string }
    credential = await signInWithEmailAndPassword(remote_auth, synthetic_email(email_local), auth_key)
  } else {
    // Unknown username — try legacy localStorage credentials on this device
    const old_salt_hex  = localStorage.getItem(LS_SALT_LEGACY)
    const old_uid_local = localStorage.getItem(LS_EMAIL_LOCAL_LEGACY)
    if (!old_salt_hex || !old_uid_local) throw new Error('USERNAME_NOT_FOUND')
    const old_salt = hex_to_bytes(old_salt_hex)
    const { auth_key: old_ak, wrapping_key: old_wk } = await derive_keys(password, old_salt)
    credential = await signInWithEmailAndPassword(remote_auth, synthetic_email(old_uid_local), old_ak)
    active_wk          = old_wk
    used_legacy        = true
    legacy_email_local = old_uid_local
  }

  const uid = credential.user.uid
  const bundle_snap = await getDoc(doc(remote_db, 'users', uid, 'private', 'keyBundle'))
  if (!bundle_snap.exists()) throw new Error('KEY_BUNDLE_MISSING')
  const bundle = bundle_snap.data() as KeyBundle

  const data_key = await unwrap_data_key(bundle.wrapped_data_key, active_wk)

  let name = ''
  if (bundle.profile_c && bundle.profile_iv) {
    const profile = (await decrypt_json(bundle.profile_c, bundle.profile_iv, data_key)) as { name: string }
    name = profile.name
  }

  // Migrate legacy account: register username, re-wrap data_key with new derived keys,
  // update Firebase Auth password. Firebase Auth email is left unchanged (no updateEmail needed).
  if (used_legacy && legacy_email_local) {
    const new_wrapped_dk = await wrap_data_key(data_key, wrapping_key)
    // Register username first — throws if already taken (leaves legacy creds intact for retry)
    await setDoc(doc(remote_db, 'usernames', username), { email_local: legacy_email_local })
    await Promise.all([
      setDoc(doc(remote_db, 'users', uid, 'private', 'keyBundle'), {
        ...bundle,
        salt: bytes_to_hex(salt),
        wrapped_data_key: new_wrapped_dk,
      }),
      updatePassword(credential.user, auth_key),
    ])
    localStorage.removeItem(LS_SALT_LEGACY)
    localStorage.removeItem(LS_EMAIL_LOCAL_LEGACY)
  }

  localStorage.setItem(LS_USERNAME, username)
  localStorage.setItem(LS_DISPLAY_NAME, name)
  await save_session_key(uid, data_key)
  return { data_key, name }
}

// ── Recover (works from any device via Firestore recovery index) ──────────────

export async function recover(
  username: string,
  recovery_key_input: string,
  new_password: string,
): Promise<{ recovery_display: string; data_key: CryptoKey; name: string }> {
  const recovery_raw = parse_recovery_key(recovery_key_input)
  const recovery_hash = await sha256_hex(recovery_raw)
  const { wrapping_key: rec_wk, enc_key: rec_ek } = await recovery_raw_to_keys(recovery_raw)

  const idx_snap = await getDoc(doc(remote_db, 'recovery', recovery_hash))
  if (!idx_snap.exists()) throw new Error('Recovery key not recognised. Check the key and try again.')
  const idx = idx_snap.data() as RecoveryIndexDoc

  const auth_key = (await decrypt_json(idx.rec_auth_c, idx.rec_auth_iv, rec_ek)) as string
  const data_key = await unwrap_data_key(idx.rec_wrapped_dk, rec_wk)

  // Sign in using the email_local stored in the recovery index (UUID or old username)
  const credential = await signInWithEmailAndPassword(
    remote_auth,
    synthetic_email(idx.email_local),
    auth_key,
  )
  const uid = credential.user.uid

  const old_snap = await getDoc(doc(remote_db, 'users', uid, 'private', 'keyBundle'))
  const old_bundle = old_snap.exists() ? (old_snap.data() as KeyBundle) : null

  // Derive new credentials from the chosen username — deterministic on any device
  const new_salt = await derive_salt_from_username(username)
  const { auth_key: new_auth_key, wrapping_key: new_wk } = await derive_keys(new_password, new_salt)

  const { display: new_recovery_display, raw: new_recovery_raw } = generate_recovery_key()
  const { wrapping_key: new_rec_wk, enc_key: new_rec_ek } = await recovery_raw_to_keys(new_recovery_raw)

  const new_wrapped_dk     = await wrap_data_key(data_key, new_wk)
  const new_rec_wrapped_dk = await wrap_data_key(data_key, new_rec_wk)
  const { c: new_rec_auth_c, iv: new_rec_auth_iv } = await encrypt_json(new_auth_key, new_rec_ek)

  // Update Firebase Auth password only (no email change — avoids verification requirement)
  await updatePassword(credential.user, new_auth_key)

  // Register username → original email_local so any device can sign in with username
  await setDoc(doc(remote_db, 'usernames', username), { email_local: idx.email_local })

  await setDoc(doc(remote_db, 'users', uid, 'private', 'keyBundle'), {
    salt: bytes_to_hex(new_salt),
    wrapped_data_key: new_wrapped_dk,
    recovery_wrapped_data_key: new_rec_wrapped_dk,
    email_local: idx.email_local,  // keep original Firebase email prefix unchanged
    profile_c:  old_bundle?.profile_c  ?? null,
    profile_iv: old_bundle?.profile_iv ?? null,
  })

  const new_recovery_hash = await sha256_hex(new_recovery_raw)
  await deleteDoc(doc(remote_db, 'recovery', recovery_hash))
  await setDoc(doc(remote_db, 'recovery', new_recovery_hash), {
    email_local: idx.email_local,  // unchanged — still the original Firebase email prefix
    rec_auth_c: new_rec_auth_c,
    rec_auth_iv: new_rec_auth_iv,
    rec_wrapped_dk: new_rec_wrapped_dk,
  } satisfies RecoveryIndexDoc)

  let name = ''
  if (old_bundle?.profile_c && old_bundle.profile_iv) {
    const profile = (await decrypt_json(old_bundle.profile_c, old_bundle.profile_iv, data_key)) as { name: string }
    name = profile.name
  }

  localStorage.setItem(LS_USERNAME, username)
  localStorage.setItem(LS_DISPLAY_NAME, name)
  await save_session_key(uid, data_key)
  return { recovery_display: new_recovery_display, data_key, name }
}

// ── Sign out ──────────────────────────────────────────────────────────────────

export async function sign_out(): Promise<void> {
  const uid = remote_auth.currentUser?.uid
  await firebase_sign_out(remote_auth)
  if (uid) await clear_session_key(uid)
}
