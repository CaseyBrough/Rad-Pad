import Link from 'next/link'
import { useSetup, markSetup } from '../lib/setup'

// "Get set up" card for Home and Welcome. Hides itself once every step is done,
// or when the member presses Hide.
export default function SetupChecklist({ standalone = false }) {
  const s = useSetup()
  if (s.loading || (s.hidden && !standalone)) return null
  const total = s.steps.length
  if (s.doneCount === total && !standalone) return null
  const first = String(s.name || '').trim().split(/\s+/)[0]

  return (
    <section className={`setup-card${standalone ? ' standalone' : ''}`} aria-label="Get set up">
      <div className="setup-head">
        <div>
          <div className="setup-label">Get set up · {s.doneCount} of {total} done</div>
          <div className="setup-title">{s.doneCount === total ? 'You’re all set.' : first ? `${first}, let’s get you plugged in.` : 'Let’s get you plugged in.'}</div>
        </div>
        {!standalone && <button type="button" className="setup-hide" onClick={() => markSetup('hidden')}>Hide</button>}
      </div>
      <div className="setup-bar" aria-hidden="true"><span style={{ width: `${(s.doneCount / total) * 100}%` }} /></div>
      <ol className="setup-steps">
        {s.steps.map(step => (
          <li key={step.id} className={step.done ? 'done' : ''}>
            <span className="setup-tick" aria-hidden="true">{step.done ? '✓' : ''}</span>
            <span className="setup-text">
              <b>{step.label}</b>
              {!step.done && <small>{step.hint}</small>}
            </span>
            {!step.done && (step.external
              ? <button type="button" className="setup-go" onClick={() => { markSetup(step.id); window.open(step.external, '_blank', 'noopener') }}>{step.cta}</button>
              : <Link className="setup-go" href={step.href}>{step.cta}</Link>)}
          </li>
        ))}
      </ol>
    </section>
  )
}
