import { generateKeyPairSync } from 'node:crypto'
import { readFileSync, promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import ts from 'typescript'
import { afterEach, expect, it, vi } from 'vitest'
import { accountAppearance } from '../shared/accountProfile'
import { DeviceAccount } from './deviceAccount'
import { sha256 } from './linkApi'

const folders: string[] = []
afterEach(async () => { await Promise.all(folders.splice(0).map(folder => fs.rm(folder, { recursive: true, force: true }))) })
const seal = { encrypt: (text: string) => Buffer.from(text), decrypt: (bytes: Buffer) => bytes.toString() }
const origin = 'https://site.example'
const ast = ts.createSourceFile('index.ts', readFileSync('src/main/index.ts', 'utf8'), ts.ScriptTarget.Latest, true)
const functions = ['readAccountProfile', 'sameDeviceCredentials'].map(name => ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name)!.getText(ast)).join('\n')
const code = ts.transpileModule(functions, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText

async function fixture(options: { expired?: boolean; missing?: boolean; username?: string } = {}) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'modmind-avatar-upgrade-')); folders.push(folder)
  const file = path.join(folder, 'device-link-v1', sha256(origin).slice(0, 24), 'device.sealed')
  const keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const tokens = { deviceId: 'native-device', accountId: 'account-admin', username: 'admin',
    accessToken: 'native-access', refreshToken: 'native-refresh', remoteControlAllowed: false,
    accessExpiresAt: new Date(Date.now() + (options.expired ? -60_000 : 900_000)).toISOString(),
    refreshExpiresAt: new Date(Date.now() + 86400_000).toISOString(), avatarUrl: 'https://cdn.example/real-avatar.png' }
  if (!options.missing) {
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.writeFile(file, seal.encrypt(JSON.stringify({ privateKey: keys.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
      publicKey: keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url'), tokens })))
  }
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const route = new URL(String(input)).pathname
    expect(route).not.toContain('/api/device/usage')
    const bearer = new Headers(init?.headers).get('Authorization')
    expect(bearer).not.toBe('Bearer model-key')
    if (route.endsWith('/tokens/refresh')) {
      expect(bearer).toBe('Bearer native-refresh')
      return new Response(JSON.stringify({ success: true, data: { ...tokens, accessToken: 'renewed-access', accessExpiresAt: new Date(Date.now() + 900_000).toISOString() } }))
    }
    expect(route).toBe('/api/link/v1/account')
    return new Response(JSON.stringify({ success: true, data: { account: { id: tokens.accountId, username: tokens.username, avatarUrl: '/avatars/latest.png' } } }))
  })
  const changed = vi.fn(async () => undefined)
  const account = new DeviceAccount(origin, folder, seal, fetcher, changed)
  // Matches an existing 1.4 installation: model credentials and usage have no appearance.
  let current: Record<string, unknown> | null = { siteUrl: origin, baseUrl: origin + '/v1', apiKey: 'model-key', username: options.username ?? 'admin', usage: { balanceCents: '0' } }
  const write = vi.fn(async value => { current = value })
  const scope = { accountAppearance, deviceAccount: () => account, readDeviceCredentials: async () => current,
    deviceStateWrites: { run: (operation: () => Promise<unknown>) => operation() }, writeDeviceCredentialsUnlocked: write } as Record<string, any>
  vm.runInNewContext(code, scope)
  return { account, fetcher, file, tokens, write, changed, read: scope.readAccountProfile as (force?: boolean) => Promise<any>, current: () => current,
    setCurrent: (value: typeof current) => { current = value } }
}

it('loads the existing native photo into an old model account without making a usage request', async () => {
  const f = await fixture({ expired: true })
  expect(await f.read()).toMatchObject({ username: 'admin', avatarUrl: f.tokens.avatarUrl })
  expect(f.current()).toMatchObject({ avatarUrl: f.tokens.avatarUrl, apiKey: 'model-key' })
  expect(f.fetcher).not.toHaveBeenCalled()
  expect(JSON.stringify(await f.read(true))).not.toMatch(/Token|privateKey|signature/)
})
it('refreshes an expired native token with its own credential and updates the public account photo', async () => {
  const f = await fixture({ expired: true })
  expect(await f.read(true)).toMatchObject({ avatarUrl: origin + '/avatars/latest.png' })
  expect(f.fetcher).toHaveBeenCalledTimes(2)
  expect(f.current()).not.toHaveProperty('accessToken')
})
it('keeps another native account out of the current model account', async () => {
  const f = await fixture({ username: 'another-user' })
  expect(await f.read()).toMatchObject({ username: 'another-user', avatarUrl: null })
  expect(f.write).not.toHaveBeenCalled()
})
it('keeps the cached photo when account refresh is offline', async () => {
  const f = await fixture(); await f.read()
  f.fetcher.mockRejectedValue(new Error('offline'))
  expect(await f.read(true)).toMatchObject({ avatarUrl: f.tokens.avatarUrl, avatarFrameUrl: null })
})
it('requires an explicit login to create a missing native identity', async () => {
  const f = await fixture({ missing: true })
  expect(await f.read(true)).toMatchObject({ username: 'admin', avatarUrl: null })
  expect(f.fetcher).not.toHaveBeenCalled()
  await expect(fs.stat(f.file)).rejects.toMatchObject({ code: 'ENOENT' })
})
it('clears native tokens on local disconnect and retains the installation key', async () => {
  const f = await fixture(); await f.read()
  f.fetcher.mockResolvedValue(new Response(JSON.stringify({ success: true, data: {} })))
  await f.account.disconnect(); f.setCurrent(null)
  expect(await f.read()).toBeNull()
  const saved = JSON.parse(seal.decrypt(await fs.readFile(f.file)))
  expect(saved.privateKey).toBeTruthy(); expect(saved.tokens).toBeUndefined()
})
it('discards a native response when the model account changes during refresh', async () => {
  const f = await fixture()
  const fetch = f.fetcher.getMockImplementation()!
  f.fetcher.mockImplementation(async (...args) => { f.setCurrent({ ...f.current(), username: 'changed' }); return fetch(...args) })
  expect(await f.read(true)).toBeNull(); expect(f.write).not.toHaveBeenCalled()
})
it('reuses the same native account after model authorization without opening another login', async () => {
  const f = await fixture(), open = vi.fn(async () => undefined)
  await f.account.connect('电脑', open, 'admin')
  expect(open).not.toHaveBeenCalled(); expect(f.changed).toHaveBeenCalledOnce()
  expect(f.account.api.remoteControlAllowed).toBe(false)
})
it('completes a new native login after explicit model authorization without enabling remote control', async () => {
  const f = await fixture({ missing: true })
  let request: any
  f.fetcher.mockImplementation(async (input, init) => {
    const route = new URL(String(input)).pathname
    let data: unknown
    if (route.endsWith('/policy')) data = { enabled: true, nativeLogin: { enabled: true } }
    else if (route.endsWith('/login/requests')) {
      request = JSON.parse(String(init?.body))
      expect(request).toMatchObject({ platform: 'desktop', codeChallengeMethod: 'S256' })
      data = { flowId: 'native-flow', authorizationUri: origin + '/auth/link?flow=native-flow', expiresAt: new Date(Date.now() + 600_000).toISOString() }
    } else if (route.endsWith('/exchange')) data = f.tokens
    else throw new Error('Unexpected route: ' + route)
    return new Response(JSON.stringify({ success: true, data }))
  })
  const open = vi.fn(async () => undefined)
  try {
    await f.account.connect('电脑', open, 'admin')
    expect(open).toHaveBeenCalledWith(origin + '/auth/link?flow=native-flow')
    const callback = request.redirectUri + '?' + new URLSearchParams({ code: 'fixture-code-0123456789', flow: 'native-flow', state: request.state })
    expect((await fetch(callback)).status).toBe(200)
    expect(f.changed).toHaveBeenCalledOnce()
    expect(await f.read()).toMatchObject({ username: 'admin', avatarUrl: f.tokens.avatarUrl })
    expect(f.account.api.remoteControlAllowed).toBe(false)
  } finally { f.account.close() }
})
