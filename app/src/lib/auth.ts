import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut as firebase_sign_out,
  updatePassword,
} from 'firebase/auth'
import { doc, getDoc, setDoc, runTransaction } from 'firebase/firestore'
import { remote_auth, remote_db } from './firebase'
import {
  generate_salt, derive_keys, generate_data_key,
  wrap_data_key, unwrap_data_key,
  generate_recovery_key, recovery_raw_to_keys, parse_recovery_key,
  encrypt_json, decrypt_json,
  bytes_to_hex, hex_to_bytes,
} from './crypto'

// ── LocalStorage keys ─────────────────────────────────────────────────────────

const LS_SALT           = 'sc_salt'
const LS_EMAIL_LOCAL    = 'sc_email_local'
const LS_RECOVERY_DK    = 'sc_recovery_dk'      // recovery-wrapped data_key (b64)
const LS_RECOVERY_AUTH_C  = 'sc_recovery_auth_c'  // AES-GCM ciphertext of auth_key
const LS_RECOVERY_AUTH_IV = 'sc_recovery_auth_iv' // IV for the above

function synthetic_email(uid_local: string): string {
  return `${uid_local}@supercal.local`
}

export function has_local_account(): boolean {
  return !!localStorage.getItem(LS_SALT)
}

// ── Sign up ───────────────────────────────────────────────────────────────────

export async function sign_up(password: string): Promise<{
  recovery_display: string
  data_key: CryptoKey
}> {
  const salt = generate_salt()
  const salt_hex = bytes_to_hex(salt)
  const { auth_key, wrapping_key } = await derive_keys(password, salt)

  const uid_local = crypto.randomUUID().replace(/-/g, '')
  const credential = await createUserWithEmailAndPassword(
    remote_auth,
    synthetic_email(uid_local),
    auth_key
  )
  const uid = credential.user.uid

  const data_key = await generate_data_key()
  const { display: recovery_display, raw: recovery_raw } = generate_recovery_key()
  const { wrapping_key: rec_wk, enc_key: rec_ek } = await recovery_raw_to_keys(recovery_raw)

  const wrapped_dk      = await wrap_data_key(data_key, wrapping_key)
  const rec_wrapped_dk  = await wrap_data_key(data_key, rec_wk)
  const { c: rec_auth_c, iv: rec_auth_iv } = await encrypt_json(auth_key, rec_ek)

  // Claim the allow-list spot and store the key bundle atomically
  await runTransaction(remote_db, async (tx) => {
    const access_ref = doc(remote_db, 'config', 'access')
    const snap = await tx.get(access_ref)
    if (snap.exists() && (snap.data() as { locked: boolean }).locked) {
      throw new Error('APP_CLAIMED')
    }
    tx.set(access_ref, { uids: [uid], locked: true })
    tx.set(doc(remote_db, 'users', uid, 'private', 'keyBundle'), {
      salt: salt_hex,
      wrapped_data_key: wrapped_dk,
      recovery_wrapped_data_key: rec_wrapped_dk,
      email_local: uid_local,
    })
  })

  localStorage.setItem(LS_SALT, salt_hex)
  localStorage.setItem(LS_EMAIL_LOCAL, uid_local)
  localStorage.setItem(LS_RECOVERY_DK, rec_wrapped_dk)
  localStorage.setItem(LS_RECOVERY_AUTH_C, rec_auth_c)
  localStorage.setItem(LS_RECOVERY_AUTH_IV, rec_auth_iv)

  return { recovery_display, data_key }
}

// ── Sign in ───────────────────────────────────────────────────────────────────

export async function sign_in(password: string): Promise<CryptoKey> {
  const salt_hex   = localStorage.getItem(LS_SALT)
  const uid_local  = localStorage.getItem(LS_EMAIL_LOCAL)
  if (!salt_hex || !uid_local) throw new Error('NO_LOCAL_ACCOUNT')

  const salt = hex_to_bytes(salt_hex)
  const { auth_key, wrapping_key } = await derive_keys(password, salt)

  const credential = await signInWithEmailAndPassword(
    remote_auth,
    synthetic_email(uid_local),
    auth_key
  )

  const bundle_snap = await getDoc(
    doc(remote_db, 'users', credential.user.uid, 'private', 'keyBundle')
  )
  if (!bundle_snap.exists()) throw new Error('KEY_BUNDLE_MISSING')

  const { wrapped_data_key } = bundle_snap.data() as { wrapped_data_key: string }
  return unwrap_data_key(wrapped_data_key, wrapping_key)
}

// ── Recover ───────────────────────────────────────────────────────────────────

export async function recover(
  recovery_key_input: string,
  new_password: string
): Promise<{ recovery_display: string; data_key: CryptoKey }> {
  const uid_local   = localStorage.getItem(LS_EMAIL_LOCAL)
  const rec_dk      = localStorage.getItem(LS_RECOVERY_DK)
  const rec_auth_c  = localStorage.getItem(LS_RECOVERY_AUTH_C)
  const rec_auth_iv = localStorage.getItem(LS_RECOVERY_AUTH_IV)

  if (!uid_local || !rec_dk || !rec_auth_c || !rec_auth_iv) {
    throw new Error('Recovery data not found on this device.')
  }

  const recovery_raw = parse_recovery_key(recovery_key_input)
  const { wrapping_key: rec_wk, enc_key: rec_ek } = await recovery_raw_to_keys(recovery_raw)

  const auth_key = (await decrypt_json(rec_auth_c, rec_auth_iv, rec_ek)) as string
  const data_key = await unwrap_data_key(rec_dk, rec_wk)

  // Sign in with old credentials (makes the user "recently authenticated")
  const credential = await signInWithEmailAndPassword(
    remote_auth,
    synthetic_email(uid_local),
    auth_key
  )
  const uid = credential.user.uid

  // Derive new keys from the new password
  const new_salt = generate_salt()
  const new_salt_hex = bytes_to_hex(new_salt)
  const { auth_key: new_auth_key, wrapping_key: new_wk } = await derive_keys(new_password, new_salt)

  // Generate a new recovery key
  const { display: new_recovery_display, raw: new_recovery_raw } = generate_recovery_key()
  const { wrapping_key: new_rec_wk, enc_key: new_rec_ek } = await recovery_raw_to_keys(new_recovery_raw)

  const new_wrapped_dk     = await wrap_data_key(data_key, new_wk)
  const new_rec_wrapped_dk = await wrap_data_key(data_key, new_rec_wk)
  const { c: new_rec_auth_c, iv: new_rec_auth_iv } = await encrypt_json(new_auth_key, new_rec_ek)

  await updatePassword(credential.user, new_auth_key)

  await setDoc(doc(remote_db, 'users', uid, 'private', 'keyBundle'), {
    salt: new_salt_hex,
    wrapped_data_key: new_wrapped_dk,
    recovery_wrapped_data_key: new_rec_wrapped_dk,
    email_local: uid_local,
  })

  localStorage.setItem(LS_SALT, new_salt_hex)
  localStorage.setItem(LS_RECOVERY_DK, new_rec_wrapped_dk)
  localStorage.setItem(LS_RECOVERY_AUTH_C, new_rec_auth_c)
  localStorage.setItem(LS_RECOVERY_AUTH_IV, new_rec_auth_iv)

  return { recovery_display: new_recovery_display, data_key }
}

// ── Sign out ──────────────────────────────────────────────────────────────────

export async function sign_out(): Promise<void> {
  await firebase_sign_out(remote_auth)
}
