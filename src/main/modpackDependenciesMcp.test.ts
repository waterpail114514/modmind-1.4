import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { expect, it } from 'vitest'
import { ModMindBridge, type ExternalAgentBridgeHandlers } from './externalAgents'
import { scanModpackDependencies, installModpackDependencies } from './modpackDependencies'
import { createModpackTemplate } from './modpackService'
import type { ProjectInfo } from '../shared/types'
import type { ModFile, ModProviderRegistry } from './modProviderService'
function rpc(child: ChildProcessWithoutNullStreams, id: number, method: string, params?: object): Promise<any> {
  return new Promise((resolve, reject) => {
    let buffer = ''
    const clean = (): void => { clearTimeout(timer); child.stdout.off('data', onData); child.off('close', onClose) }
    const timer = setTimeout(() => { clean(); reject(new Error('MCP response timed out')) }, 10_000)
    const onClose = (): void => { clean(); reject(new Error('MCP process exited')) }
    const onData = (chunk: Buffer): void => {
      buffer += chunk.toString()
      const newline = buffer.indexOf('\n')
      if (newline < 0) return
      clean()
      try { resolve(JSON.parse(buffer.slice(0, newline))) } catch (error) { reject(error) }
    }
    child.stdout.on('data', onData); child.once('close', onClose)
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
  })
}


it.each(['embedded', 'standalone'])('checks and fills installed JAR dependencies through %s MCP', async transport => {
 const root = await fs.mkdtemp(path.join(os.tmpdir(), 'modmind-deps-mcp-'))
 const project: ProjectInfo = { path: root, name: 'Pack', namespace: 'pack', kind: 'modpack', loader: 'fabric', minecraftVersion: '1.21.1', createdAt: '' }
 await createModpackTemplate(project)
 const original = Buffer.alloc(2048, 1), dependency = Buffer.alloc(2048, 2)
 await fs.writeFile(path.join(root, 'mods', 'renamed-root.jar'), original)
 const file = (id: string): ModFile => ({ provider: 'modrinth', projectId: id, versionId: 'v1', versionName: '1.0', filename: id + '.jar', side: 'both', primary: true, sources: [{ id: 'fixture', label: 'fixture', url: 'https://example.test/' + id + '.jar' }], dependencies: id === 'root' ? [{ provider: 'modrinth', projectId: 'api', kind: 'required' }] : [] })
 const registry = { identify: async () => [{ candidate: { provider: 'modrinth', projectId: 'root', slug: 'root', name: 'Root', summary: '', projectUrl: '', clientSide: 'both', serverSide: 'both', downloads: 1 }, file: file('root') }], versions: async (_provider: string, id: string) => [file(id)], install: async (_file: ModFile, target: string) => { await fs.writeFile(target, dependency); return { path: target, size: dependency.length, sha256: createHash('sha256').update(dependency).digest('hex') } } } as unknown as ModProviderRegistry
 let child: ChildProcessWithoutNullStreams | undefined, bridge: ModMindBridge | undefined, approved = true, id = 0
 const stop = async () => { if (child && child.exitCode === null) { const done = new Promise<void>(resolve => child!.once('close', () => resolve())); child.kill(); await done }; child = undefined; await bridge?.stop() }
 const start = async (readOnly: boolean) => {
  const handlers = { modpackPlan: () => scanModpackDependencies(registry, project), modpackApplyPlan: (input: Record<string, unknown>) => installModpackDependencies(registry, project, input), reviewAction: async () => ({ approved }) } as unknown as ExternalAgentBridgeHandlers
  bridge = new ModMindBridge(project, handlers, 'development', undefined, readOnly)
  const { mcpConfigPath } = await bridge.start(); await bridge.writeMcpConfig(mcpConfigPath)
  const config = JSON.parse(await fs.readFile(mcpConfigPath, 'utf8')).mcpServers.modmind, env = { ...process.env, ...config.env }
  if (transport === 'standalone') { env.MODMIND_BRIDGE_CONFIG = path.join(path.dirname(config.args[0]), 'bridge.json'); config.args = [path.resolve('modmind-mcp-open-source/src/mcp-server.mjs')] }
  child = spawn(config.command, config.args, { env, stdio: ['pipe','pipe','pipe'] })
 }
 const call = async (name: string, input: object) => (await rpc(child!, ++id, 'tools/call', { name, arguments: input })).result
 try {
  await start(false)
  const tools = (await rpc(child!, ++id, 'tools/list')).result.tools
  expect(tools.find((tool: any) => tool.name === 'modmind_modpack_plan').inputSchema.properties.scanInstalled.type).toBe('boolean')
  const report = JSON.parse((await call('modmind_modpack_plan', { required: [], scanInstalled: true })).content[0].text)
  expect(report).toMatchObject({ canInstall: true, missing: [{ fileName: 'api.jar' }] })
  approved = false
  expect((await call('modmind_modpack_apply_plan', { plan: { dependencyScanId: report.dependencyScanId } })).isError).toBe(true)
  await expect(fs.access(path.join(root, 'mods/api.jar'))).rejects.toThrow()
  approved = true
  const result = await call('modmind_modpack_apply_plan', { plan: { dependencyScanId: report.dependencyScanId } })
  expect(result.isError, JSON.stringify(result)).not.toBe(true)
  expect(JSON.parse(result.content[0].text)).toMatchObject({ installed: ['api.jar'], status: 'complete' })
  expect(await fs.readFile(path.join(root, 'mods/renamed-root.jar'))).toEqual(original)
  expect(await fs.readFile(path.join(root, 'mods/api.jar'))).toEqual(dependency)
  await stop(); await start(true)
  expect((await call('modmind_modpack_apply_plan', { plan: { dependencyScanId: report.dependencyScanId } })).isError).toBe(true)
 } finally { await stop(); await fs.rm(root, { recursive: true, force: true }) }
}, 30000)
