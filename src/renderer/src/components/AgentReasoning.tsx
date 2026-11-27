import { useEffect, useState } from 'react'
import { Brain, ChevronRight, LoaderCircle } from 'lucide-react'
import type { AgentReasoningContent } from '../../../shared/types'
import ActivityElapsed from './ActivityElapsed'
import { ReplyMarkdown } from './ReplyImages'
import './agent-reasoning.css'

export default function AgentReasoning({ reasoning, running, startedAt, expandWhileRunning = false }: {
  reasoning?: AgentReasoningContent; running: boolean; startedAt?: string; expandWhileRunning?: boolean
}): React.JSX.Element | null {
  const [expanded, setExpanded] = useState(running && expandWhileRunning)
  const summary = reasoning?.summary.filter(Boolean).join('\n\n') ?? ''
  const text = reasoning?.text.filter(Boolean).join('\n\n') ?? ''
  useEffect(() => { if (!running) setExpanded(false) }, [running])
  if (!running && !summary && !text) return null
  return <section className="agent-thinking agent-reasoning">
    <div className="agent-activity-header-row">
      <button type="button" className="agent-disclosure-header" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
        <span className="agent-disclosure-icon">{running ? <LoaderCircle className="spin" size={12} /> : <Brain size={14} />}</span><span>{running ? '正在思考' : '查看思考'}</span><ChevronRight className={expanded ? 'expanded' : ''} size={12} />
      </button>
      {running ? <ActivityElapsed startedAt={startedAt} /> : null}
    </div>
    {expanded && (summary || text) ? <div className="agent-disclosure-body">
      {summary ? <div className="agent-reasoning-content"><div className="agent-reasoning-label">思考概要</div><ReplyMarkdown content={summary} className="agent-markdown" /></div> : null}
      {text ? <details className="agent-reasoning-content" open={running && expandWhileRunning}><summary>思考过程</summary><ReplyMarkdown content={text} className="agent-markdown" /></details> : null}
    </div> : null}
  </section>
}
