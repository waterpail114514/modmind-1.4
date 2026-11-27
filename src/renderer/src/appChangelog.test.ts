import { describe, expect, it } from 'vitest'
import { APP_CHANGELOG, appChangelogGuide, type AppChangelogHighlight, type AppChangelogRelease } from '../../shared/appChangelog'
import { appChangelogSettingsTargets, settingsSections } from './settingsDefinitions'

const highlight = (id: string, important = false): AppChangelogHighlight => ({ id, title: id, impact: '说明实际影响', icon: 'workbench', important })
const release = (version: string, highlights: AppChangelogHighlight[]): AppChangelogRelease => ({ version, highlights, summary: ['摘要'], sections: [{ title: '改进', items: ['完整记录'] }] })

describe('app changelog guide', () => {
  it('merges skipped versions, keeps every important change, and limits ordinary highlights', () => {
    const newest = release('2.0.0-preview.3', [highlight('models'), ...Array.from({ length: 5 }, (_, index) => highlight('new-' + index))])
    const skipped = release('2.0.0-preview.2', [highlight('automatic-install', true), highlight('models', true), highlight('older', true)])
    const old = release('2.0.0-preview.1', [highlight('seen', true)])
    const guide = appChangelogGuide({ currentVersion: newest.version, automatic: true, releases: [newest, skipped, old], updatedVersions: [newest.version, skipped.version] })
    expect(guide.releases).toEqual([newest, skipped])
    expect(guide.history).toEqual([old])
    expect(guide.highlights.map(item => item.id)).toEqual(['automatic-install', 'older', 'models', 'new-0', 'new-1', 'new-2'])
    expect(guide.highlights.find(item => item.id === 'models')?.important).toBe(false)
  })

  it('shows only the latest guide for a fresh install or legacy snapshot', () => {
    const releases = [release('2.0.0-preview.3', [highlight('new')]), release('2.0.0-preview.2', [highlight('old', true)])]
    expect(appChangelogGuide({ currentVersion: releases[0].version, automatic: false, releases }).highlights.map(item => item.id)).toEqual(['new'])
    expect(appChangelogGuide({ currentVersion: '1.0.0', automatic: false, releases: [] })).toEqual({ releases: [], history: [], highlights: [] })
  })

  it('ships valid structured notes with existing settings destinations and explicit defaults', () => {
    const sectionIds = new Set<string>(settingsSections.map(section => section.id))
    for (const entry of APP_CHANGELOG) {
      const highlights = entry.highlights ?? []
      expect(new Set(highlights.map(item => item.id)).size).toBe(highlights.length)
      for (const item of highlights) {
        expect(item.title.trim()).not.toBe('')
        expect(item.impact.trim()).not.toBe('')
        if (item.action) expect(sectionIds.has(appChangelogSettingsTargets[item.action.target].section)).toBe(true)
        if (item.setting) {
          expect(item.important).toBe(true)
          expect(item.defaultLabel?.trim()).toBeTruthy()
          expect(item.action?.target).toBe('longer-context')
        }
      }
    }
  })
})
