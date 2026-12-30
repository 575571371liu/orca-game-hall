import { assert, describe, test } from 'orca/testing'
import {
  assertAllowedLanHost,
  extractPrivateIPv4Interfaces,
  formatInviteCode,
  generatePin,
  isAllowedLanHost,
  isAllowedPeerAddress,
  isPrivateIPv4,
  parseInviteCode
} from '../src/shared/network-policy'

describe('network-policy: strict office LAN allowlist', () => {
  test('accepts RFC 1918 private IPv4 and loopback hosts', () => {
    for (const host of [
      '10.0.0.1',
      '10.255.255.254',
      '172.16.0.1',
      '172.24.10.5',
      '172.31.255.254',
      '192.168.0.1',
      '192.168.100.200',
      '127.0.0.1',
      'localhost'
    ]) {
      assert.equal(isAllowedLanHost(host), true, `expected ${host} to be allowed`)
      const normalized = assertAllowedLanHost(host)
      assert.ok(normalized.length > 0)
    }

    assert.equal(isPrivateIPv4('192.168.1.5'), true)
    assert.equal(isPrivateIPv4('127.0.0.1'), false)
    assert.equal(assertAllowedLanHost('localhost'), '127.0.0.1')
  })

  test('rejects public IPs, CGNAT, link-local, and external domains', () => {
    for (const bad of [
      '8.8.8.8',
      '1.1.1.1',
      '11.0.0.1',
      '172.15.255.255',
      '172.32.0.1',
      '192.167.1.1',
      '192.169.1.1',
      '169.254.1.10',
      '100.64.0.1',
      '0.0.0.0',
      'example.com',
      'google.com',
      'intranet.corp.example',
      '192.168.1.999',
      ''
    ]) {
      assert.equal(isAllowedLanHost(bad), false, `expected ${bad} to be rejected`)
      assert.throws(() => assertAllowedLanHost(bad))
    }
  })

  test('peer address check handles IPv4-mapped IPv6 and rejects public peers', () => {
    assert.equal(isAllowedPeerAddress('::ffff:192.168.1.22'), true)
    assert.equal(isAllowedPeerAddress('::ffff:10.1.2.3'), true)
    assert.equal(isAllowedPeerAddress('::ffff:127.0.0.1'), true)
    assert.equal(isAllowedPeerAddress('::1'), true)
    assert.equal(isAllowedPeerAddress('127.0.0.1'), true)

    assert.equal(isAllowedPeerAddress('::ffff:8.8.8.8'), false)
    assert.equal(isAllowedPeerAddress('203.0.113.10'), false)
    assert.equal(isAllowedPeerAddress('2001:db8::1'), false)
    assert.equal(isAllowedPeerAddress(undefined), false)
  })

  test('invite code format and strict parser', () => {
    const code = formatInviteCode('192.168.3.42', 48291, 'a7k9m2')
    assert.equal(code, '192.168.3.42:48291#A7K9M2')

    const parsed = parseInviteCode('  192.168.3.42:48291#a7k9m2  ')
    assert.deepEqual(parsed, { host: '192.168.3.42', port: 48291, pin: 'A7K9M2' })

    const localParsed = parseInviteCode('localhost:50000#ABCD12')
    assert.deepEqual(localParsed, { host: '127.0.0.1', port: 50000, pin: 'ABCD12' })

    // Missing PIN, bad port, URL scheme, public IP, external domain
    assert.throws(() => parseInviteCode('192.168.1.10:48291'))
    assert.throws(() => parseInviteCode('192.168.1.10:48291#AB'))
    assert.throws(() => parseInviteCode('192.168.1.10:99999#ABCDEF'))
    assert.throws(() => parseInviteCode('ws://192.168.1.10:48291#ABCDEF'))
    assert.throws(() => parseInviteCode('8.8.8.8:48291#ABCDEF'))
    assert.throws(() => parseInviteCode('play.example.com:48291#ABCDEF'))
  })

  test('PIN generator and private interface extraction', () => {
    let idx = 0
    const pin = generatePin((_min, max) => (idx++ * 7) % max, 6)
    assert.equal(pin.length, 6)
    assert.match(pin, /^[A-Z2-9]{6}$/)

    const ifaces = extractPrivateIPv4Interfaces({
      lo0: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
      utun0: [{ address: '8.8.4.4', family: 'IPv4', internal: false }],
      en0: [
        { address: 'fe80::1', family: 'IPv6', internal: false },
        { address: '192.168.10.25', family: 'IPv4', internal: false }
      ],
      en1: [{ address: '10.20.30.40', family: 'IPv4', internal: false }]
    })

    assert.deepEqual(ifaces, [
      { name: 'en0', address: '192.168.10.25' },
      { name: 'en1', address: '10.20.30.40' }
    ])
  })
})
