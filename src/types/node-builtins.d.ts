// Ambient declarations for Node.js built-ins used by the plugin worker
// so strict `tsc --noEmit` works cleanly without committing node_modules/@types/node.

interface Buffer extends Uint8Array {
  toString(encoding?: 'utf8' | 'utf-8' | 'base64' | 'hex' | 'latin1' | 'ascii', start?: number, end?: number): string
  readUInt16BE(offset?: number): number
  readUInt32BE(offset?: number): number
  writeUInt16BE(value: number, offset?: number): number
  writeUInt32BE(value: number, offset?: number): number
  indexOf(value: string | number | Uint8Array, byteOffset?: number): number
  subarray(start?: number, end?: number): Buffer
  copy(target: Uint8Array, targetStart?: number, sourceStart?: number, sourceEnd?: number): number
}

interface BufferConstructor {
  alloc(size: number, fill?: string | number | Uint8Array): Buffer
  allocUnsafe(size: number): Buffer
  from(data: string, encoding?: 'utf8' | 'utf-8' | 'base64' | 'hex' | 'latin1' | 'ascii'): Buffer
  from(data: Uint8Array | ArrayLike<number>): Buffer
  concat(list: readonly Uint8Array[], totalLength?: number): Buffer
  isBuffer(obj: unknown): obj is Buffer
  byteLength(str: string, encoding?: string): number
}

declare var Buffer: BufferConstructor

declare module 'node:events' {
  export class EventEmitter {
    on(event: string | symbol, listener: (...args: any[]) => void): this
    once(event: string | symbol, listener: (...args: any[]) => void): this
    off(event: string | symbol, listener: (...args: any[]) => void): this
    removeListener(event: string | symbol, listener: (...args: any[]) => void): this
    removeAllListeners(event?: string | symbol): this
    emit(event: string | symbol, ...args: any[]): boolean
  }
}

declare module 'node:net' {
  import type { EventEmitter } from 'node:events'

  export interface AddressInfo {
    address: string
    family: string
    port: number
  }

  export interface Socket extends EventEmitter {
    remoteAddress?: string
    remotePort?: number
    destroyed: boolean
    writable: boolean
    setNoDelay(noDelay?: boolean): this
    setKeepAlive(enable?: boolean, initialDelay?: number): this
    write(chunk: string | Uint8Array, cb?: (err?: Error | null) => void): boolean
    end(chunk?: string | Uint8Array, cb?: () => void): this
    destroy(error?: Error): this
  }

  export interface NetConnectOpts {
    host?: string
    port: number
    timeout?: number
  }

  export interface TcpServer extends EventEmitter {
    listen(port?: number, hostname?: string, listeningListener?: () => void): this
    close(callback?: (err?: Error) => void): this
    address(): AddressInfo | string | null
  }

  export function createServer(connectionListener?: (socket: Socket) => void): TcpServer
  export function connect(options: NetConnectOpts, connectionListener?: () => void): Socket
  export function isIPv4(input: string): boolean
  export function isIPv6(input: string): boolean
  export function isIP(input: string): number
}

declare module 'node:http' {
  import type { EventEmitter } from 'node:events'
  import type { AddressInfo, Socket } from 'node:net'

  export interface IncomingMessage extends EventEmitter {
    method?: string
    url?: string
    headers: Record<string, string | string[] | undefined>
    socket: Socket
  }

  export interface ServerResponse extends EventEmitter {
    statusCode: number
    writeHead(statusCode: number, headers?: Record<string, string>): this
    end(data?: string | Uint8Array): this
  }

  export interface Server extends EventEmitter {
    listening: boolean
    listen(port?: number, hostname?: string, listeningListener?: () => void): this
    close(callback?: (err?: Error) => void): this
    address(): AddressInfo | string | null
  }

  export function createServer(
    requestListener?: (req: IncomingMessage, res: ServerResponse) => void
  ): Server
}

declare module 'node:crypto' {
  export interface Hash {
    update(data: string | Uint8Array): this
    digest(encoding: 'base64' | 'hex'): string
    digest(): Buffer
  }
  export interface Hmac {
    update(data: string | Uint8Array): this
    digest(encoding: 'base64' | 'hex'): string
    digest(): Buffer
  }
  export interface CipherGCM {
    setAAD(buffer: Uint8Array): this
    update(data: Uint8Array): Buffer
    final(): Buffer
    getAuthTag(): Buffer
  }
  export interface DecipherGCM {
    setAAD(buffer: Uint8Array): this
    setAuthTag(buffer: Uint8Array): this
    update(data: Uint8Array): Buffer
    final(): Buffer
  }
  export function createHash(algorithm: string): Hash
  export function createHmac(algorithm: string, key: string | Uint8Array): Hmac
  export function createCipheriv(algorithm: 'aes-256-gcm', key: Uint8Array, iv: Uint8Array): CipherGCM
  export function createDecipheriv(algorithm: 'aes-256-gcm', key: Uint8Array, iv: Uint8Array): DecipherGCM
  export function hkdfSync(
    digest: string,
    ikm: string | Uint8Array,
    salt: string | Uint8Array,
    info: string | Uint8Array,
    keylen: number
  ): ArrayBuffer
  export function randomBytes(size: number): Buffer
  export function randomInt(min: number, max: number): number
  export function randomUUID(): string
  export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean
}

declare module 'node:os' {
  export interface NetworkInterfaceInfo {
    address: string
    netmask: string
    family: 'IPv4' | 'IPv6' | 4 | 6
    mac: string
    internal: boolean
    cidr: string | null
  }
  export function networkInterfaces(): Record<string, NetworkInterfaceInfo[] | undefined>
  export function userInfo(): { username: string }
  export function hostname(): string
}
