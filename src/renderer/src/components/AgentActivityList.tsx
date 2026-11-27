import { useEffect, useRef, useState } from 'react'
import { Brain, ChevronDown, ChevronRight, CircleAlert, Clock3, FilePlus2, Hammer, Images, LoaderCircle, Pencil, ScanLine, Search, ShieldCheck, SquareTerminal, Wrench } from 'lucide-react'
import type { WorkbenchTimelineItem } from '../workbenchTimeline'
import ActivityElapsed from './ActivityElapsed'
import { AiNoticeDetails } from './AiNoticeDetails'
import './agent-activity.css'

// Old journals have titles but no structured activity. Classify only the action
// prefix, never arbitrary command output, and leave their recorded state intact.
function legacyActivityIcon(item: WorkbenchTimelineItem, title: string) {
  const action = title.trim().replace(/^(?:AI|Agent|Codex|智能开发引擎)\s*/iu, '')
  if (/^(?:(?:正在|已)?(?:运行|执行)命令|命令(?:已完成|执行失败|运行失败|失败)|运行了.*命令|running command|command (?:completed|failed))/iu.test(action)) return SquareTerminal
  if (/^(?:(?:正在|已)?(?:执行)?构建|Gradle\s*构建|正在运行\s*Gradle|running Gradle|build(?:ing)?\b)/iu.test(action)) return Hammer
  if (/^(?:已|正在)?创建(?:了)?(?:文件|代码)/u.test(action)) return FilePlus2
  if (/^(?:已应用代码修改|applied changes|(?:正在|已)?(?:编辑|修改|写入)(?:了|项目|代码|文件))/iu.test(action)) return Pencil
  if (/^(?:正在|已)?(?:搜索|检索)/u.test(action)) return Search
  if (/^(?:正在|已)?(?:检查操作权限|检查权限|权限检查|自动审批)/u.test(action)) return ShieldCheck
  if (/^(?:已查看\s*\d+\s*张(?:图像|图片)|(?:正在|已)?(?:查看|生成)(?:图像|图片))/u.test(action)) return Images
  if (/^(?:上下文已自动压缩|(?:正在|已)?压缩上下文)/u.test(action)) return ScanLine
  return item.kind === 'thinking' ? Brain : item.kind === 'tool' ? Wrench : Clock3
}

function activityIcon(item: WorkbenchTimelineItem, title = item.content.split('\n')[0]) {
  const activity = item.activity
  if (!activity) return legacyActivityIcon(item, title)
  if (activity.kind === 'command') return SquareTerminal
  if (activity.kind === 'file') return activity.files?.length && activity.files.every(file => file.operation === 'create') ? FilePlus2 : Pencil
  if (activity.kind === 'build') return Hammer
  if (activity.kind === 'search') return Search
  if (activity.kind === 'approval') return ShieldCheck
  return /(?:图像|图片)/u.test(activity.title) ? Images : Wrench
}

function activityTitle(item: WorkbenchTimelineItem, legacyTitle: string, Icon = activityIcon(item, legacyTitle)): string {
  const running = item.status === 'running'
  if (Icon === SquareTerminal) return running ? '正在运行' : '运行命令'
  if (Icon === Pencil || Icon === FilePlus2) return running ? '正在编辑文件' : Icon === FilePlus2 ? '创建文件' : '编辑文件'
  if (item.activity) return item.activity.title
  if (!running && Icon === Hammer) return '构建项目'
  if (item.status === 'error' || item.status === 'warning' || /^工具已返回/u.test(legacyTitle)) return '调用工具'
  return legacyTitle
}

function activityPercent(progress: NonNullable<WorkbenchTimelineItem['activity']>['progress']): number | null {
  if (!progress || !Number.isFinite(progress.total) || progress.total <= 0 || !Number.isFinite(progress.current)) return null
  return Math.max(0, Math.min(100, Math.round(progress.current / progress.total * 100)))
}

function ActivityRow({ item, normalize, onOpenFile }: { item: WorkbenchTimelineItem; normalize: (value: string) => string; onOpenFile?: (path: string) => void }) {
  const activity = item.activity
  const [expanded, setExpanded] = useState(false)
  const running = item.status === 'running'
  const percent = activityPercent(activity?.progress)
  const content = normalize(item.content)
  const [legacyTitle, ...legacyDetail] = content.split('\n')
  const Icon = activityIcon(item, legacyTitle)
  const title = activityTitle(item, legacyTitle, Icon)
  const outcome = activity?.status === 'cancelled' ? '已取消'
    : activity?.status === 'interrupted' ? '结果未确认'
      : activity?.status === 'failed' || item.status === 'error' ? '执行失败' : undefined
  const result = [outcome, activity?.exitCode === undefined ? undefined : `退出码 ${activity.exitCode}`].filter(Boolean).join(' · ')
  const output = activity?.output || (title !== legacyTitle && !activity ? content : legacyDetail.join('\n'))
  const details = [activity?.detail && !output.includes(activity.detail) ? activity.detail : undefined, output].filter(Boolean).join('\n')
  const hasDetails = Boolean(result || details || activity?.command || item.notice)
  const legacyCommand = !activity && Icon === SquareTerminal ? legacyTitle.match(/^[^：:]*[：:]\s*(.+)$/u)?.[1] : undefined
  const label = activity?.command || legacyCommand || (running ? activity?.detail : undefined)
  return <div className={`agent-activity-item${running ? ' is-running' : ''}`}>
    {activity?.kind !== 'file' || !activity.files?.length ? <button type="button" className="agent-activity-line" aria-expanded={hasDetails ? expanded : undefined} aria-label={`${title}${label ? ` ${label}` : ''}`} onClick={() => hasDetails && setExpanded(value => !value)} disabled={!hasDetails}>
      {running ? <LoaderCircle size={13} className="spin" /> : <Icon size={13} />}
      <span className="agent-activity-label">{title}</span>
      {label ? <span className="agent-activity-context" title={label}>{label}</span> : null}
      {percent !== null ? <span className="agent-activity-meta">{percent}%</span> : null}
      {running ? <ActivityElapsed startedAt={activity?.startedAt ?? item.time} /> : null}
      {hasDetails ? <ChevronRight size={12} className={`agent-activity-chevron${expanded ? ' expanded' : ''}`} aria-hidden="true" /> : null}
    </button> : null}
    {activity?.files?.map((file, index) => <div className="agent-activity-file" key={`${file.path}:${index}`}>
      {file.operation === 'create' ? <FilePlus2 size={13} /> : <Pencil size={13} />}
      <span>{running ? '正在编辑' : file.operation === 'create' ? '创建' : file.operation === 'delete' ? '删除' : '编辑'}</span>
      <button type="button" className="agent-activity-path" title={file.path} disabled={!onOpenFile || file.operation === 'delete' || /^(?:[\\/]|[a-z]:[\\/]|\.\.(?:[\\/]|$))/i.test(file.path)} onClick={() => onOpenFile?.(file.path)}>{file.path.replaceAll('\\', '/').split('/').at(-1)}</button>
      {file.added !== undefined ? <span className="agent-activity-added">+{file.added}</span> : null}
      {file.removed !== undefined ? <span className="agent-activity-removed">−{file.removed}</span> : null}
      {running ? <span className="agent-activity-pending" aria-label="修改中" /> : null}
      {hasDetails ? <button type="button" className="agent-activity-file-disclosure" aria-label={`查看 ${file.path.replaceAll('\\', '/').split('/').at(-1)} 的修改详情`} aria-expanded={expanded} onClick={() => setExpanded(value => !value)}><ChevronRight size={12} className={expanded ? 'expanded' : ''} /></button> : null}
    </div>)}
    {expanded && hasDetails ? <div className="agent-activity-detail">{activity?.command ? <code>{activity.command}</code> : null}{result ? <div>{result}</div> : null}{details ? <pre>{details}</pre> : null}<AiNoticeDetails notice={item.notice} /></div> : null}
  </div>
}

function summary(items: WorkbenchTimelineItem[]): { title: string; Icon: typeof Pencil } {
  const icons = new Set(items.map(item => activityIcon(item)))
  const ranCommands = icons.has(SquareTerminal)
  if (icons.has(Pencil) || icons.has(FilePlus2)) return {
    title: ranCommands ? '编辑了文件并运行了命令' : '编辑了文件',
    Icon: ranCommands || icons.has(Pencil) ? Pencil : FilePlus2
  }
  if (ranCommands) return { title: '运行了命令', Icon: SquareTerminal }
  return { title: '调用工具', Icon: Wrench }
}

type ActivityListProps = { items: WorkbenchTimelineItem[]; humanizeActivity?: (value: string) => string; onOpenFile?: (path: string) => void }

/** Quiet, bounded process history. Live rows update in place without expanding output. */
export default function AgentActivityList({ items, humanizeActivity = value => value, onOpenFile }: ActivityListProps) {
  const [expanded, setExpanded] = useState(false)
  const scroll = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const current = [...items].reverse().find(item => item.status === 'running')
  const running = Boolean(current)
  useEffect(() => {
    const element = scroll.current
    if (element && follow.current && running) element.scrollTop = element.scrollHeight
  }, [items, expanded, running])
  if (!items.length) return null
  const { title, Icon } = current
    ? { title: activityTitle(current, current.content.split('\n')[0]), Icon: LoaderCircle }
    : summary(items)
  const currentDetail = current?.activity?.detail || current?.activity?.command || current?.content.split('\n')[1] || '正在执行'
  const percent = activityPercent(current?.activity?.progress)
  return <section className="agent-activity-list" aria-label="执行过程">
    <div className="agent-activity-header-row">
      <button type="button" className="agent-activity-heading" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
        <Icon className={running ? 'spin' : undefined} size={13} />
        <span>{humanizeActivity(title)}</span>{expanded ? <ChevronDown className="agent-activity-chevron" size={12} aria-hidden="true" /> : <ChevronRight className="agent-activity-chevron" size={12} aria-hidden="true" />}
      </button>
      {current && !expanded ? <>
        {percent !== null ? <span className="agent-activity-meta">{percent}%</span> : null}
        <ActivityElapsed key={current.id} startedAt={current.activity?.startedAt ?? current.time} />
      </> : null}
    </div>
    {expanded ? <div className="agent-activity-scroll" ref={scroll} onScroll={() => { const e = scroll.current; if (e) follow.current = e.scrollHeight - e.scrollTop - e.clientHeight < 28 }}>
      {items.map(item => <ActivityRow key={item.id} item={item} normalize={humanizeActivity} onOpenFile={onOpenFile} />)}
    </div> : running ? <div className="agent-activity-collapsed" role="status">{currentDetail}</div> : null}
  </section>
}
