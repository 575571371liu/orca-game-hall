import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual
} from 'node:crypto'

const ENVELOPE_VERSION = 0x01
const AAD_BYTES = Buffer.from([ENVELOPE_VERSION])
const IV_LENGTH = 12
const TAG_LENGTH = 16
const HEADER_LENGTH = 1 + IV_LENGTH + TAG_LENGTH // 29 bytes

// Neutral domain-separation constants (zero game/app fingerprints)
const HKDF_SALT = Buffer.from('lan-sync-v1-salt-9f2c8a41e7b3', 'utf8')
const INFO_CIPHER_KEY = Buffer.from('lan-sync-v1-aes256gcm', 'utf8')
const INFO_HANDSHAKE_KEY = Buffer.from('lan-sync-v1-handshake', 'utf8')

export interface LanCryptoKeys {
  cipherKey: Buffer
  handshakeKey: Buffer
}

/**
 * Derive separate 256-bit keys for AES-256-GCM frame encryption and
 * per-connection HMAC-SHA256 WebSocket handshake authentication from the PIN.
 */
export function deriveLanCryptoKeys(pin: string): LanCryptoKeys {
  const normalized = pin.trim().toUpperCase()
  const ikm = Buffer.from(normalized, 'utf8')
  const cipherRaw = hkdfSync('sha256', ikm, HKDF_SALT, INFO_CIPHER_KEY, 32)
  const handshakeRaw = hkdfSync('sha256', ikm, HKDF_SALT, INFO_HANDSHAKE_KEY, 32)
  return {
    cipherKey: Buffer.from(new Uint8Array(cipherRaw)),
    handshakeKey: Buffer.from(new Uint8Array(handshakeRaw))
  }
}

/**
 * Compute per-connection handshake bearer token bound to Sec-WebSocket-Key.
 * The raw PIN is never transmitted over HTTP headers or URL query params.
 */
export function computeHandshakeToken(handshakeKey: Buffer, secWebSocketKey: string): string {
  return createHmac('sha256', handshakeKey).update(secWebSocketKey.trim()).digest('base64')
}

/** Constant-time verification of the per-connection handshake bearer token. */
export function verifyHandshakeToken(
  handshakeKey: Buffer,
  secWebSocketKey: string,
  presentedToken: string
): boolean {
  const expected = computeHandshakeToken(handshakeKey, secWebSocketKey)
  const bufExpected = Buffer.from(expected, 'utf8')
  const bufPresented = Buffer.from(presentedToken.trim(), 'utf8')
  if (bufExpected.length !== bufPresented.length || bufExpected.length === 0) {
    return false
  }
  return timingSafeEqual(bufExpected, bufPresented)
}

/**
 * Encrypt a UTF-8 application payload into a compact authenticated binary envelope:
 *   [version:1 | iv:12 | authTag:16 | ciphertext:N]
 */
export function encryptPayload(cipherKey: Buffer, plaintext: string): Buffer {
  const iv = randomBytes(IV_LENGTH)
  const cipher = createCipheriv('aes-256-gcm', cipherKey, iv)
  cipher.setAAD(AAD_BYTES)
  const plainBuf = Buffer.from(plaintext, 'utf8')
  const ciphertext = Buffer.concat([cipher.update(plainBuf), cipher.final()])
  const authTag = cipher.getAuthTag()
  return Buffer.concat([AAD_BYTES, iv, authTag, ciphertext])
}

/**
 * Verify and decrypt an AES-256-GCM binary envelope.
 * Throws if the envelope is malformed, truncated, or tampered with.
 */
export function decryptPayload(cipherKey: Buffer, envelope: Buffer): string {
  if (envelope.length < HEADER_LENGTH) {
    throw new Error('Encrypted frame is truncated')
  }
  if (envelope[0] !== ENVELOPE_VERSION) {
    throw new Error(`Unsupported encrypted frame version: ${envelope[0]}`)
  }
  const iv = envelope.subarray(1, 1 + IV_LENGTH)
  const authTag = envelope.subarray(1 + IV_LENGTH, HEADER_LENGTH)
  const ciphertext = envelope.subarray(HEADER_LENGTH)

  const decipher = createDecipheriv('aes-256-gcm', cipherKey, iv)
  decipher.setAAD(AAD_BYTES)
  decipher.setAuthTag(authTag)
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()])
  return plain.toString('utf8')
}
