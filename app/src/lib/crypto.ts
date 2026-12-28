import { argon2id } from 'hash-wasm'

// Pinned Argon2id parameters — NEVER change without migrating existing key bundles
const ARGON2_MEMORY_KIB = 65536   // 64 MB
const ARGON2_TIME = 3
const ARGON2_PARALLELISM = 1
const ARGON2_OUTPUT_BYTES = 64

// ── Binary helpers ────────────────────────────────────────────────────────────

export function bytes_to_hex(b: Uint8Array<ArrayBuffer>): string {
  return Array.from(b, x => x.toString(16).padStart(2, '0')).join('')
}

export function hex_to_bytes(hex: string): Uint8Array<ArrayBuffer> {
  const a = new Uint8Array(hex.length / 2)
  for (let i = 0; i < hex.length; i += 2) {
    a[i / 2] = parseInt(hex.slice(i, i + 2), 16)
  }
  return a
}

export function bytes_to_b64(b: Uint8Array<ArrayBuffer>): string {
  return btoa(String.fromCharCode(...b))
}

export function b64_to_bytes(s: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(s), c => c.charCodeAt(0))
}

// ── Key derivation ────────────────────────────────────────────────────────────

export function generate_salt(): Uint8Array<ArrayBuffer> {
  return crypto.getRandomValues(new Uint8Array(16))
}

function hkdf_params(info: string): HkdfParams {
  return {
    name: 'HKDF',
    hash: 'SHA-256',
    salt: new Uint8Array(32),
    info: new TextEncoder().encode(info),
  }
}

export async function derive_keys(password: string, salt: Uint8Array<ArrayBuffer>): Promise<{
  auth_key: string        // hex — used as Firebase Auth password
  wrapping_key: CryptoKey // AES-KW — wraps/unwraps the data_key
}> {
  // hash-wasm types the binary output as Uint8Array<ArrayBufferLike>; cast to the
  // concrete ArrayBuffer variant that SubtleCrypto requires.
  const raw = (await argon2id({
    password,
    salt,
    iterations: ARGON2_TIME,
    memorySize: ARGON2_MEMORY_KIB,
    parallelism: ARGON2_PARALLELISM,
    hashLength: ARGON2_OUTPUT_BYTES,
    outputType: 'binary',
  })) as unknown as Uint8Array<ArrayBuffer>

  const hkdf_key = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveBits'])

  const [auth_bits, wrap_bits] = await Promise.all([
    crypto.subtle.deriveBits(hkdf_params('auth'), hkdf_key, 256),
    crypto.subtle.deriveBits(hkdf_params('wrap'), hkdf_key, 256),
  ])

  const wrapping_key = await crypto.subtle.importKey(
    'raw', wrap_bits, { name: 'AES-KW' }, false, ['wrapKey', 'unwrapKey']
  )

  return { auth_key: bytes_to_hex(new Uint8Array(auth_bits)), wrapping_key }
}

// ── Data key ──────────────────────────────────────────────────────────────────

export async function generate_data_key(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'])
}

export async function wrap_data_key(data_key: CryptoKey, wrapping_key: CryptoKey): Promise<string> {
  const wrapped = await crypto.subtle.wrapKey('raw', data_key, wrapping_key, 'AES-KW')
  return bytes_to_b64(new Uint8Array(wrapped))
}

export async function unwrap_data_key(wrapped_b64: string, wrapping_key: CryptoKey): Promise<CryptoKey> {
  return crypto.subtle.unwrapKey(
    'raw',
    b64_to_bytes(wrapped_b64),
    wrapping_key,
    'AES-KW',
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  )
}

// ── Recovery key ─────────────────────────────────────────────────────────────

export function generate_recovery_key(): { display: string; raw: Uint8Array<ArrayBuffer> } {
  const raw = crypto.getRandomValues(new Uint8Array(16))
  const display = bytes_to_hex(raw).toUpperCase().match(/.{4}/g)!.join('-')
  return { display, raw }
}

export function parse_recovery_key(input: string): Uint8Array<ArrayBuffer> {
  const hex = input.replace(/[-\s]/g, '').toLowerCase()
  if (hex.length !== 32 || !/^[0-9a-f]+$/.test(hex)) {
    throw new Error('Invalid recovery key format.')
  }
  return hex_to_bytes(hex)
}

export async function recovery_raw_to_keys(raw: Uint8Array<ArrayBuffer>): Promise<{
  wrapping_key: CryptoKey // AES-KW — wraps/unwraps the data_key
  enc_key: CryptoKey      // AES-GCM — encrypts the auth_key string for local storage
}> {
  const hkdf_key = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey'])

  const [wrapping_key, enc_key] = await Promise.all([
    crypto.subtle.deriveKey(
      hkdf_params('recovery-wrap'),
      hkdf_key,
      { name: 'AES-KW', length: 256 },
      false,
      ['wrapKey', 'unwrapKey']
    ),
    crypto.subtle.deriveKey(
      hkdf_params('recovery-enc'),
      hkdf_key,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    ),
  ])

  return { wrapping_key, enc_key }
}

// ── Symmetric encryption ──────────────────────────────────────────────────────

export async function encrypt_json(obj: unknown, key: CryptoKey): Promise<{ c: string; iv: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const plaintext = new TextEncoder().encode(JSON.stringify(obj))
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext)
  return { c: bytes_to_b64(new Uint8Array(ciphertext)), iv: bytes_to_b64(iv) }
}

export async function decrypt_json(c: string, iv: string, key: CryptoKey): Promise<unknown> {
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64_to_bytes(iv) },
    key,
    b64_to_bytes(c)
  )
  return JSON.parse(new TextDecoder().decode(plaintext))
}

export async function encrypt_bytes(bytes: Uint8Array<ArrayBuffer>, key: CryptoKey): Promise<{ c: string; iv: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes)
  return { c: bytes_to_b64(new Uint8Array(ciphertext)), iv: bytes_to_b64(iv) }
}

export async function decrypt_bytes(c: string, iv: string, key: CryptoKey): Promise<Uint8Array<ArrayBuffer>> {
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64_to_bytes(iv) },
    key,
    b64_to_bytes(c)
  )
  return new Uint8Array(plaintext)
}

// ── Username-based deterministic salt ────────────────────────────────────────

// Derives a deterministic 16-byte Argon2id salt from a username so the same
// salt can be reproduced on any device — no localStorage dependency.
// HKDF(IKM=utf8(username), salt=zeros, info="supercal-v1-salt", len=16)
export async function derive_salt_from_username(username: string): Promise<Uint8Array<ArrayBuffer>> {
  const ikm = new TextEncoder().encode(username)
  const hkdf_key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new Uint8Array(32),
      info: new TextEncoder().encode('supercal-v1-salt'),
    },
    hkdf_key,
    128,  // 16 bytes
  )
  return new Uint8Array(bits) as Uint8Array<ArrayBuffer>
}

// ── Hashing ───────────────────────────────────────────────────────────────────

export async function sha256_hex(data: Uint8Array<ArrayBuffer>): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', data)
  return bytes_to_hex(new Uint8Array(hash) as Uint8Array<ArrayBuffer>)
}
