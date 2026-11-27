import path from 'node:path'
import { LinkApi, LinkError, sha256, type LinkSeal } from './linkApi'
import { LinkNativeLogin } from './linkNativeLogin'
import type { AccountProfile } from '../shared/accountProfile'

/** The native identity is independent of the model key and of remote-control consent. */
export class DeviceAccount {
  readonly api: LinkApi
  private readonly login: LinkNativeLogin
  private shownCache = false

  constructor(site: string, userData: string, seal: LinkSeal, fetcher: typeof fetch, private readonly changed: () => Promise<void>) {
    const origin = new URL(site).origin
    this.api = new LinkApi(origin, path.join(userData, 'device-link-v1', sha256(origin).slice(0, 24), 'device.sealed'), seal, fetcher)
    this.login = new LinkNativeLogin(this.api, async error => { if (!error) await this.changed() })
  }

  async profile(force = false): Promise<AccountProfile | null> {
    await this.api.initialize()
    // Upgrades can already have a native identity while the model cache has no avatar.
    if (!force && !this.shownCache && this.api.profile?.avatarUrl) {
      this.shownCache = true
      return this.api.profile
    }
    this.shownCache = true
    return this.api.accountProfile(force)
  }

  async connect(name: string, open: (url: string) => Promise<void>, username: string): Promise<void> {
    await this.api.initialize()
    if (this.api.identity) {
      let profile: AccountProfile | null = null
      try { profile = await this.api.accountProfile(true) }
      catch (error) { if (this.api.identity) throw error }
      if (profile?.username === username) { await this.changed(); return }
      if (this.api.identity) await this.api.logout()
    }
    const policy = await this.api.policy()
    if (!policy.enabled || !policy.nativeLogin?.enabled || policy.newSessions === false) {
      throw new LinkError('LOGIN_DISABLED', '云服务当前暂停新设备登录')
    }
    await this.login.start(name, open, username)
  }

  async disconnect(): Promise<void> {
    this.close()
    await this.api.initialize()
    await this.api.logout()
  }

  close(): void { this.login.close() }
}
