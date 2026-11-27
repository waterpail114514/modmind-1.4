import { createServer, type Server } from 'node:http'
import { LinkApi } from './linkApi'

/** A short-lived loopback callback. Tokens and PKCE stay in the main process. */
export class LinkNativeLogin {
  private server?: Server
  private redirect?: string
  private timer?: ReturnType<typeof setTimeout>
  private starting?: Promise<void>
  constructor(private readonly api: LinkApi, private readonly changed: (error?: Error) => Promise<void>) {}

  start(name: string, open: (url: string) => Promise<void>, expectedUsername?: string): Promise<void> {
    return this.starting ??= this.begin(name, open, expectedUsername).finally(() => { this.starting = undefined })
  }

  private async begin(name: string, open: (url: string) => Promise<void>, expectedUsername?: string): Promise<void> {
    if (!this.server) {
      const server = createServer(async (request, response) => {
        response.setHeader('Cache-Control', 'no-store')
        response.setHeader('Content-Type', 'text/html; charset=utf-8')
        response.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'")
        const redirect = this.redirect
        if (!redirect || request.method !== 'GET' || request.headers.host !== new URL(redirect).host ||
            !request.url?.startsWith('/link/callback?')) { response.writeHead(404).end(); return }
        try {
          await this.api.exchangeNativeLogin(new URL(request.url, redirect).href)
          await this.changed()
          response.end('<!doctype html><meta charset="utf-8"><title>ModMind</title><p>已连接云服务，可以返回 ModMind。</p>')
          this.close()
        } catch (error) {
          response.writeHead(400).end('<!doctype html><meta charset="utf-8"><title>ModMind</title><p>授权尚未完成，请返回 ModMind 重试连接。</p>')
          await this.changed(error instanceof Error ? error : new Error('登录授权失败'))
        }
      })
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(0, '127.0.0.1', () => { server.off('error', reject); resolve() })
      })
      this.server = server
      this.redirect = `http://127.0.0.1:${(server.address() as { port: number }).port}/link/callback`
      this.timer = setTimeout(() => { this.close(); void this.changed(new Error('登录等待已到期，请重新连接云服务')) }, 600_000)
      this.timer.unref()
      server.unref()
    }
    try { await open(await this.api.startNativeLogin(name, this.redirect!, expectedUsername)) }
    catch (error) { this.close(); throw error }
  }

  close(): void {
    clearTimeout(this.timer)
    this.server?.close()
    this.server = undefined
    this.redirect = undefined
  }
}
