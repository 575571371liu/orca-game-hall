// Strict office-LAN network security policy:
// - Allows ONLY RFC 1918 private IPv4 (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16)
//   and loopback (127.0.0.1, localhost, and ::1 for local socket peer checks).
// - Rejects ALL public IP addresses, link-local, multicast, external domains, and URLs.

export interface ParsedInviteCode {
  host: string
  port: number
  pin: string
}

export interface LocalInterfaceInfo {
  name: string
  address: string
}

const PIN_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** Strip IPv4-mapped IPv6 prefix (::ffff:) and brackets/whitespace. */
export function normalizeIpAddress(raw: string): string {
  let value = raw.trim()
  if (value.startsWith('[') && value.endsWith(']')) {
    value = value.slice(1, -1)
  }
  const zoneIdx = value.indexOf('%')
  if (zoneIdx !== -1) {
    value = value.slice(0, zoneIdx)
  }
  if (value.toLowerCase().startsWith('::ffff:')) {
    value = value.slice(7)
  }
  return value
}

/** Parse a strict dotted-quad IPv4 address into 4 octets, or null if invalid. */
export function parseStrictIPv4(ip: string): [number, number, number, number] | null {
  const parts = ip.split('.')
  if (parts.length !== 4) return null
  const octets: number[] = []
  for (const part of parts) {
    if (!/^(0|[1-9][0-9]{0,2})$/.test(part)) return null
    const num = Number(part)
    if (!Number.isInteger(num) || num < 0 || num > 255) return null
    octets.push(num)
  }
  return [octets[0], octets[1], octets[2], octets[3]]
}

/** True ONLY for RFC 1918 private IPv4 ranges: 10/8, 172.16/12, 192.168/16. */
export function isPrivateIPv4(rawIp: string): boolean {
  const ip = normalizeIpAddress(rawIp)
  const octets = parseStrictIPv4(ip)
  if (!octets) return false
  const [a, b] = octets
  if (a === 10) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  return false
}

/** True ONLY for loopback targets (127.0.0.1, localhost, or ::1). */
export function isLoopbackHost(rawHost: string): boolean {
  const host = normalizeIpAddress(rawHost).toLowerCase()
  return host === '127.0.0.1' || host === 'localhost' || host === '::1'
}

/** True if host is permitted for LAN Game Hall client connections (RFC 1918 IPv4 or 127.0.0.1/localhost). */
export function isAllowedLanHost(rawHost: string): boolean {
  const host = normalizeIpAddress(rawHost).toLowerCase()
  if (!host) return false
  if (host === '127.0.0.1' || host === 'localhost') return true
  return isPrivateIPv4(host)
}

/** True if a server socket's remoteAddress is permitted to connect (RFC 1918 IPv4 or loopback). */
export function isAllowedPeerAddress(remoteAddress: string | undefined): boolean {
  if (!remoteAddress) return false
  const normalized = normalizeIpAddress(remoteAddress)
  return isLoopbackHost(normalized) || isPrivateIPv4(normalized)
}

/** Validate and return normalized host, or throw a descriptive security error. */
export function assertAllowedLanHost(rawHost: string): string {
  const trimmed = rawHost.trim()
  if (!trimmed) {
    throw new Error('LAN security policy: host address cannot be empty.')
  }
  const normalized = normalizeIpAddress(trimmed)
  if (!isAllowedLanHost(normalized)) {
    throw new Error(
      `LAN security policy blocked host "${trimmed}": only RFC 1918 private IPv4 (10.x, 172.16-31.x, 192.168.x) and loopback (127.0.0.1, localhost) are allowed.`
    )
  }
  return normalized.toLowerCase() === 'localhost' ? '127.0.0.1' : normalized
}

/** Validate PIN format: 4 to 16 uppercase/lowercase alphanumeric characters. */
export function isValidPinFormat(pin: string): boolean {
  return /^[A-Za-z0-9]{4,16}$/.test(pin)
}

/** Generate a 6-character human-readable PIN using a supplied randomInt or crypto fallback. */
export function generatePin(
  randomIntFn: (min: number, max: number) => number,
  length = 6
): string {
  let out = ''
  for (let i = 0; i < length; i++) {
    out += PIN_ALPHABET[randomIntFn(0, PIN_ALPHABET.length)]
  }
  return out
}

/** Format an invite code like `192.168.1.10:48291#A7K9M2`. */
export function formatInviteCode(host: string, port: number, pin: string): string {
  const safeHost = assertAllowedLanHost(host)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid port: ${port}`)
  }
  const cleanPin = pin.trim().toUpperCase()
  if (!isValidPinFormat(cleanPin)) {
    throw new Error('Invalid PIN format: must be 4-16 alphanumeric characters.')
  }
  return `${safeHost}:${port}#${cleanPin}`
}

/**
 * Parse and strictly validate an invite code (`<private-ip|localhost>:<port>#<PIN>`).
 * Rejects URLs, public IPs, external domains, invalid ports, and missing/bad PINs.
 */
export function parseInviteCode(rawInput: string): ParsedInviteCode {
  const trimmed = rawInput.trim()
  if (!trimmed) {
    throw new Error('请输入邀请短码，格式例如 192.168.1.10:48291#A7K9M2')
  }
  if (/^[a-zA-Z]+:\/\//.test(trimmed)) {
    throw new Error('邀请短码不允许包含 URL 协议头，请使用 IP:端口#PIN 格式')
  }

  const hashIndex = trimmed.indexOf('#')
  if (hashIndex === -1) {
    throw new Error('邀请短码缺少 #PIN 校验码，格式应为 IP:端口#PIN')
  }
  if (trimmed.indexOf('#', hashIndex + 1) !== -1) {
    throw new Error('邀请短码格式无效：包含多余的 #')
  }

  const hostPort = trimmed.slice(0, hashIndex).trim()
  const pin = trimmed.slice(hashIndex + 1).trim().toUpperCase()

  if (!isValidPinFormat(pin)) {
    throw new Error('PIN 格式无效：应为 4-16 位字母或数字')
  }

  const colonIndex = hostPort.lastIndexOf(':')
  if (colonIndex <= 0) {
    throw new Error('邀请短码缺少端口号，格式应为 IP:端口#PIN')
  }

  const rawHost = hostPort.slice(0, colonIndex).trim()
  const portStr = hostPort.slice(colonIndex + 1).trim()
  if (!/^[0-9]+$/.test(portStr)) {
    throw new Error(`端口号无效: "${portStr}"`)
  }
  const port = Number(portStr)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`端口超出合法范围 (1-65535): ${port}`)
  }

  const host = assertAllowedLanHost(rawHost)
  return { host, port, pin }
}

/** Extract non-internal RFC 1918 private IPv4 addresses from os.networkInterfaces() output. */
export function extractPrivateIPv4Interfaces(
  interfaces: Record<
    string,
    Array<{ address: string; family: string | number; internal: boolean }> | undefined
  >
): LocalInterfaceInfo[] {
  const results: LocalInterfaceInfo[] = []
  const seen = new Set<string>()

  for (const [name, list] of Object.entries(interfaces)) {
    if (!list) continue
    for (const entry of list) {
      const isV4 = entry.family === 'IPv4' || entry.family === 4
      if (!isV4 || entry.internal) continue
      if (!isPrivateIPv4(entry.address)) continue
      if (seen.has(entry.address)) continue
      seen.add(entry.address)
      results.push({ name, address: entry.address })
    }
  }

  // Prefer common office Wi-Fi/Ethernet prefixes (en0/eth0, 192.168 / 10 / 172)
  results.sort((a, b) => {
    const score = (item: LocalInterfaceInfo): number => {
      let s = 0
      if (/^(en0|eth0|wlan0)$/i.test(item.name)) s -= 10
      if (item.address.startsWith('192.168.')) s -= 3
      else if (item.address.startsWith('10.')) s -= 2
      else s -= 1
      return s
    }
    return score(a) - score(b) || a.address.localeCompare(b.address)
  })

  return results
}
