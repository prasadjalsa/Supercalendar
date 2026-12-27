import { describe, it, expect } from 'vitest'
import {
  bytes_to_hex, hex_to_bytes,
  bytes_to_b64, b64_to_bytes,
  generate_salt, generate_recovery_key, parse_recovery_key,
  recovery_raw_to_keys, generate_data_key,
  wrap_data_key, unwrap_data_key,
  encrypt_json, decrypt_json,
  derive_keys,
} from '../lib/crypto'

describe('binary helpers', () => {
  it('bytes_to_hex / hex_to_bytes roundtrip', () => {
    const bytes = new Uint8Array([0x00, 0xde, 0xad, 0xbe, 0xef, 0xff])
    expect(hex_to_bytes(bytes_to_hex(bytes))).toEqual(bytes)
  })

  it('bytes_to_b64 / b64_to_bytes roundtrip', () => {
    const bytes = new Uint8Array([1, 2, 3, 4, 5, 255])
    expect(b64_to_bytes(bytes_to_b64(bytes))).toEqual(bytes)
  })

  it('bytes_to_hex zero-pads single-digit bytes', () => {
    expect(bytes_to_hex(new Uint8Array([0, 1, 15]))).toBe('00010f')
  })
})

describe('recovery key', () => {
  it('generate_recovery_key returns 8 groups of 4 hex chars separated by dashes', () => {
    const { display, raw } = generate_recovery_key()
    expect(display).toMatch(/^[0-9A-F]{4}(-[0-9A-F]{4}){7}$/)
    expect(raw).toHaveLength(16)
  })

  it('parse_recovery_key roundtrips through display format', () => {
    const { display, raw } = generate_recovery_key()
    expect(parse_recovery_key(display)).toEqual(raw)
  })

  it('parse_recovery_key tolerates lowercase and spaces', () => {
    const hex = 'deadbeef1234567890abcdef12345678'
    const spaced = hex.match(/.{4}/g)!.join(' ')
    expect(bytes_to_hex(parse_recovery_key(spaced))).toBe(hex)
  })

  it('parse_recovery_key rejects too-short input', () => {
    expect(() => parse_recovery_key('tooshort')).toThrow()
  })

  it('parse_recovery_key rejects non-hex chars', () => {
    expect(() => parse_recovery_key('ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ')).toThrow()
  })
})

describe('recovery_raw_to_keys', () => {
  it('derives wrapping_key (AES-KW) and enc_key (AES-GCM) from the same raw', async () => {
    const raw = generate_salt() // random 16 bytes
    const { wrapping_key, enc_key } = await recovery_raw_to_keys(raw)
    expect(wrapping_key.algorithm.name).toBe('AES-KW')
    expect(enc_key.algorithm.name).toBe('AES-GCM')
  })
})

describe('wrap / unwrap data key', () => {
  it('roundtrips the data key through AES-KW', async () => {
    const raw = generate_salt()
    const { wrapping_key } = await recovery_raw_to_keys(raw)
    const data_key = await generate_data_key()
    const wrapped = await wrap_data_key(data_key, wrapping_key)
    const restored = await unwrap_data_key(wrapped, wrapping_key)
    expect(restored.algorithm.name).toBe('AES-GCM')
  })

  it('unwrapped key can encrypt and decrypt', async () => {
    const raw = generate_salt()
    const { wrapping_key } = await recovery_raw_to_keys(raw)
    const data_key = await generate_data_key()
    const wrapped = await wrap_data_key(data_key, wrapping_key)
    const restored = await unwrap_data_key(wrapped, wrapping_key)
    const { c, iv } = await encrypt_json({ x: 1 }, restored)
    expect(await decrypt_json(c, iv, restored)).toEqual({ x: 1 })
  })
})

describe('encrypt_json / decrypt_json', () => {
  it('roundtrips arbitrary JSON', async () => {
    const key = await generate_data_key()
    const payload = { name: 'Alice', items: [1, 2, 3], nested: { flag: true } }
    const { c, iv } = await encrypt_json(payload, key)
    expect(await decrypt_json(c, iv, key)).toEqual(payload)
  })

  it('produces different ciphertext on each call (random IV)', async () => {
    const key = await generate_data_key()
    const { c: c1 } = await encrypt_json('hello', key)
    const { c: c2 } = await encrypt_json('hello', key)
    expect(c1).not.toBe(c2)
  })

  it('fails to decrypt with the wrong key', async () => {
    const key1 = await generate_data_key()
    const key2 = await generate_data_key()
    const { c, iv } = await encrypt_json({ secret: 42 }, key1)
    await expect(decrypt_json(c, iv, key2)).rejects.toThrow()
  })
})

describe('derive_keys', () => {
  it('derives auth_key as 64-char hex and wrapping_key as AES-KW', async () => {
    const salt = generate_salt()
    const { auth_key, wrapping_key } = await derive_keys('test-password', salt)
    expect(auth_key).toMatch(/^[0-9a-f]{64}$/)
    expect(wrapping_key.algorithm.name).toBe('AES-KW')
  }, 15000)

  it('produces deterministic output for the same password and salt', async () => {
    const salt = generate_salt()
    const r1 = await derive_keys('password123', salt)
    const r2 = await derive_keys('password123', salt)
    expect(r1.auth_key).toBe(r2.auth_key)
  }, 30000)
})
