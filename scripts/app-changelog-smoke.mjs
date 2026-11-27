import { _electron as electron } from 'playwright'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'

// Run after npm run build. Uses the actual main/preload/renderer with isolated
// profiles and packaged-mode startup; no installer runs or real user data changes.
const root = path.resolve(import.meta.dirname, '..')
const buildRoot = path.resolve(process.env.MODMIND_CHANGELOG_BUILD || path.join(root, 'out'))
const work = path.join(root, 'test-results', 'app-changelog', String(Date.now()))
const resources = path.join(work, 'resources')
const version = process.env.MODMIND_CHANGELOG_VERSION || JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')).version
await mkdir(resources, { recursive: true })
await writeFile(path.join(resources, 'service-config.json'), '{}')
const errors = []
let app

async function launch(profileName, appVersion = version) {
  const profile = path.join(work, profileName)
  await mkdir(profile, { recursive: true })
  const bootstrap = path.join(work, profileName + '.cjs')
  await writeFile(bootstrap, `const { app, session } = require('electron');
app.setName('modmind-changelog-${Date.now()}');
app.setPath('userData', ${JSON.stringify(profile)});
app.setAppPath(${JSON.stringify(root)});
app.getVersion = () => ${JSON.stringify(appVersion)};
Object.defineProperty(app, 'isPackaged', { get: () => true });
Object.defineProperty(process, 'resourcesPath', { value: ${JSON.stringify(resources)} });
app.whenReady().then(() => session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_, done) => done({ cancel: true })));
require(${JSON.stringify(path.join(buildRoot, 'main/index.js'))});`)
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.ELECTRON_RENDERER_URL
  delete env.MODMIND_SITE_URL
  app = await electron.launch({ args: [bootstrap, `--user-data-dir=${profile}`], cwd: root, env })
  const page = await app.firstWindow()
  page.setDefaultTimeout(20000)
  page.on('pageerror', error => errors.push(error.message))
  await page.locator('.app-shell').waitFor()
  await page.locator('#app-loading').waitFor({ state: 'hidden' })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(window => window.webContents.setBackgroundThrottling(false)))
  return { page, profile }
}
async function stop() { if (app) { await app.close(); app = null } }

try {
  let { page } = await launch('fresh')
  assert.equal(await page.getByRole('dialog', { name: '更新日志', exact: true }).count(), 0)
  assert.equal((await page.evaluate(() => window.modmind.app.getChangelog())).automatic, false)
  // Open the real settings route through its existing application menu event.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('app:openSettings'))
  await page.getByRole('button', { name: '关于', exact: true }).click()
  const open = page.getByRole('button', { name: '更新日志', exact: true })
  await open.click()
  const dialog = page.getByRole('dialog', { name: '更新日志', exact: true })
  await dialog.waitFor()
  await dialog.getByText(`ModMind ${version}`, { exact: true }).waitFor()
  if (version === '1.4.14') {
    await dialog.getByRole('button', { name: '查看完整更新', exact: true }).click()
    await dialog.getByText('新建项目或首次生成工程时，根据项目名自动为默认命名空间生成英文标识；保留手动命名，AI 不可用时使用原值。', { exact: true }).waitFor()
    await dialog.getByText('修复删除项目后在原位置重建时继承旧项目知识的问题，并清理新建项目路径上的遗留知识。', { exact: true }).waitFor()
  }
  if (version === '1.4.28') assert.equal(await dialog.locator('.app-changelog-highlight').count(), 3)
  await dialog.getByRole('button', { name: '查看历史版本', exact: true }).click()
  await dialog.getByText('1.4.12', { exact: true }).waitFor()
  await dialog.getByRole('button', { name: '收起历史版本', exact: true }).click()
  for (const dark of [false, true]) {
    await page.evaluate(darkMode => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'modmind-appearance:v1', newValue: JSON.stringify({ themePreset: 'modmind', darkMode }) }))
    }, dark)
    for (const width of [1160, 1080]) {
      const height = width === 1080 ? 680 : 760
      await page.setViewportSize({ width, height })
      assert.equal(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth), true)
      const box = await dialog.boundingBox()
      assert.ok(box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= height)
      await page.screenshot({ path: path.join(work, `${dark ? 'dark' : 'light'}-${width}.png`) })
    }
  }
  await dialog.getByRole('button', { name: '关闭', exact: true }).focus()
  for (let index = 0; index < 8; index++) {
    await page.keyboard.press('Tab')
    assert.equal(await dialog.evaluate(element => element.contains(document.activeElement)), true)
  }
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  assert.equal(await open.evaluate(element => document.activeElement === element), true)
  await open.click()
  await dialog.getByRole('button', { name: '关闭更新日志', exact: true }).click()
  await stop()

  const upgradeProfile = path.join(work, 'upgrade')
  await mkdir(upgradeProfile, { recursive: true })
  await writeFile(path.join(upgradeProfile, 'app-changelog-state.json'), JSON.stringify({ schemaVersion: 1, highestVersion: '1.4.12', pendingVersion: null }))
  ;({ page } = await launch('upgrade'))
  const automatic = page.getByRole('dialog', { name: '更新日志', exact: true })
  await automatic.waitFor()
  await automatic.getByText(`ModMind ${version}`, { exact: true }).waitFor()
  assert.equal(await page.locator('#root').evaluate(element => element.inert), true)
  assert.equal((await page.evaluate(() => window.modmind.app.getChangelog())).automatic, false)
  await automatic.getByRole('button', { name: '继续工作', exact: true }).click()
  assert.equal(await page.locator('#root').evaluate(element => element.inert), false)
  await stop()
  ;({ page } = await launch('upgrade'))
  assert.equal(await page.getByRole('dialog', { name: '更新日志', exact: true }).count(), 0)
  assert.equal((await page.evaluate(() => window.modmind.app.getChangelog())).automatic, false)
  await stop()

  await writeFile(path.join(resources, 'modmind-install-versions.txt'), `${version}\r\n1.4.12\r\n`)
  ;({ page } = await launch('legacy-installer'))
  await page.getByRole('dialog', { name: '更新日志', exact: true }).waitFor()
  await stop()
  await writeFile(path.join(resources, 'modmind-install-versions.txt'), '')
  const contextProfile = path.join(work, 'settings-guide')
  await mkdir(contextProfile, { recursive: true })
  await writeFile(path.join(contextProfile, 'app-changelog-state.json'), JSON.stringify({ schemaVersion: 1, highestVersion: '1.4.16', pendingVersion: null }))
  ;({ page } = await launch('settings-guide', '1.4.27'))
  const guide = page.getByRole('dialog', { name: '更新日志', exact: true })
  await guide.getByText('按需开启更长上下文', { exact: true }).waitFor()
  const originalBackend = (await page.evaluate(() => window.modmind.settings.getAgent())).codingBackend
  for (const [enabled, status] of [[true, '当前：已开启'], [false, '当前：已关闭']]) {
    await guide.getByRole('button', { name: '查看上下文设置', exact: true }).click()
    const toggle = page.locator('#allow-longer-context')
    await toggle.waitFor({ state: 'visible' })
    assert.equal(await toggle.evaluate(element => document.activeElement === element), true)
    if ((await toggle.getAttribute('aria-checked')) !== String(enabled)) await toggle.click()
    await page.getByRole('status').filter({ hasText: '偏好已保存' }).waitFor()
    assert.equal((await page.evaluate(() => window.modmind.settings.getAgent())).allowLongerContext, enabled)
    assert.equal((await page.evaluate(() => window.modmind.settings.getAgent())).codingBackend, originalBackend)
    await page.getByRole('button', { name: '返回更新日志', exact: true }).click()
    await guide.getByText(status, { exact: true }).waitFor()
  }
  await guide.getByRole('button', { name: '查看完整更新', exact: true }).click()
  await guide.getByRole('button', { name: '管理自定义连接', exact: true }).click()
  await page.locator('#settings-ai').waitFor({ state: 'visible' })
  assert.equal(await page.getByRole('button', { name: '自定义 API', exact: true }).getAttribute('aria-pressed'), 'true')
  assert.equal((await page.evaluate(() => window.modmind.settings.getAgent())).codingBackend, originalBackend)
  await page.getByRole('button', { name: '返回更新日志', exact: true }).click()
  assert.equal(await guide.getByRole('button', { name: '收起完整更新', exact: true }).getAttribute('aria-expanded'), 'true')
  await guide.getByRole('button', { name: '收起完整更新', exact: true }).click()
  await page.screenshot({ path: path.join(work, 'settings-guide.png') })
  const settingsNotes = await page.evaluate(() => window.modmind.app.getChangelog())
  await stop()
  const skippedProfile = path.join(work, 'skipped')
  await mkdir(skippedProfile, { recursive: true })
  await writeFile(path.join(skippedProfile, 'app-changelog-state.json'), JSON.stringify({ schemaVersion: 1, highestVersion: '1.4.26', pendingVersion: null }))
  ;({ page } = await launch('skipped', '1.4.29'))
  const skipped = page.getByRole('dialog', { name: '更新日志', exact: true })
  await skipped.getByText('付费额度异常消耗时自动暂停', { exact: true }).waitFor()
  await skipped.getByText('导入 Mod 后一键补齐前置', { exact: true }).waitFor()
  assert.deepEqual((await page.evaluate(() => window.modmind.app.getChangelog())).updatedVersions, ['1.4.29', '1.4.28', '1.4.27'])
  await skipped.getByRole('button', { name: '查看完整更新', exact: true }).click()
  await skipped.getByRole('heading', { name: '1.4.29', exact: true }).waitFor()
  await skipped.getByRole('heading', { name: '1.4.28', exact: true }).waitFor()
  await skipped.getByRole('button', { name: '收起完整更新', exact: true }).click()
  await page.screenshot({ path: path.join(work, 'skipped-important.png') })
  await stop()

  ;({ page } = await launch('read-retry'))
  await app.evaluate(({ ipcMain }) => {
    let fail = true
    ipcMain.removeHandler('app:getChangelog')
    ipcMain.handle('app:getChangelog', () => {
      if (fail) { fail = false; throw new Error('模拟读取失败') }
      return { currentVersion: '9.9.9', automatic: false, releases: [] }
    })
  })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('app:openSettings'))
  await page.getByRole('button', { name: '关于', exact: true }).click()
  await page.getByRole('button', { name: '更新日志', exact: true }).click()
  await page.getByText('更新日志暂时无法读取，请重试。', { exact: true }).waitFor()
  await page.getByRole('button', { name: '更新日志', exact: true }).click()
  await page.getByText('此版本尚未收录更新日志。', { exact: true }).waitFor()
  await page.getByRole('dialog', { name: '更新日志', exact: true }).getByRole('button', { name: '关闭', exact: true }).click()
  await app.evaluate(({ ipcMain }, notes) => {
    ipcMain.removeHandler('app:getChangelog')
    ipcMain.handle('app:getChangelog', () => ({ ...notes, automatic: false }))
    ipcMain.removeHandler('settings:getAgent')
    ipcMain.handle('settings:getAgent', () => { throw new Error('模拟设置读取失败') })
  }, settingsNotes)
  await page.reload()
  await page.locator('#app-loading').waitFor({ state: 'hidden' })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('app:openSettings'))
  await page.getByRole('button', { name: '关于', exact: true }).click()
  await page.getByRole('button', { name: '更新日志', exact: true }).click()
  if (version === '1.4.28') await page.getByText('当前状态暂不可用', { exact: true }).waitFor()
  await stop()
  assert.deepEqual(errors, [])
  const cases = ['fresh install offline', 'manual history', 'themes and 1080×680 window', 'focus and dismissal', 'upgrade once', 'restart', 'legacy installer migration', 'skipped-version important changes', 'read failure and retry', 'empty notes']
  if (version === '1.4.28') cases.push('actual context setting save and both states', 'settings navigation and return', 'custom API and context destinations without changing engine', 'expanded details preserved', 'settings read failure without assumed state')
  await writeFile(path.join(work, 'report.json'), JSON.stringify({ result: 'PASS', work, cases }, null, 2))
  console.log(JSON.stringify({ result: 'PASS', work, cases }))
} finally { await stop() }
