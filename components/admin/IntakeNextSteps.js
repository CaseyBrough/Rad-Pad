import { useState, useEffect, useCallback } from 'react'
import { adminDb as supabase } from './adminDb'
import { useAdmin } from './AdminContext'
import { formatEastern, interviewUrl } from '../../lib/interview'
import { needsNudge, NUDGE_DAYS } from '../../lib/applicantTemplates'
import { InterviewComposer, FollowUpComposer } from './ApplicantEmail'

// Inside an application's slide-over panel:
//   Activity      every email sent to this applicant and whether they booked
//   Interview     write a message, offer interview times, preview, send
//   Follow-up     any other branded email to them (or a reminder to book)
// The applicant books on /interview; both sides then get a calendar invite.

const KIND = {
  email_received: 'Email: “We got your application”',
  email_next_steps: 'Email: next steps + interview times',
  email_follow_up: 'Email',
  booked: 'Booked an interview',
  zoom_meeting: 'Zoom meeting',
  email_booking_confirmation: 'Email: booking confirmation to them',
  email_booking_alert: 'Email: booking alert to the team',
}
const when = iso => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

export default function IntakeNextSteps({ row, adminKey, templates, onChanged }) {
  const { toast } = useAdmin()
  const [hist, setHist] = useState(null)
  const [open, setOpen] = useState('') // '' | 'interview' | 'follow_up'

  const loadHist = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_intake_history', { k: adminKey, row_id: row.id })
    if (!error) setHist(data || { events: [], interview: null })
    else setHist({ events: [], interview: null, error: error.message })
  }, [adminKey, row.id])

  useEffect(() => { loadHist() }, [loadHist])

  const iv = hist?.interview
  const booked = iv?.booked_at
  const lastEmail = (hist?.events || []).filter(e => e.ok && (e.kind === 'email_next_steps' || e.kind === 'email_follow_up')).map(e => e.at).pop()
  const nudge = iv && needsNudge({ ...iv, last_email: lastEmail })

  const sent = async () => { setOpen(''); await loadHist(); onChanged && onChanged() }

  const copyLink = async () => {
    try { await navigator.clipboard.writeText(interviewUrl(iv.token)); toast('Booking link copied') } catch { toast('Couldn’t copy', { type: 'error' }) }
  }

  return (
    <>
      <div className="adm-card" style={{ marginTop: 0, marginBottom: 14 }}>
        <div className="adm-label">Activity</div>
        {!hist ? <p>Loading…</p> : (
          <>
            {hist.events.length === 0 && <p style={{ color: 'var(--muted)' }}>No emails logged yet. Logging started Dec 3, 2026, so earlier confirmation emails don’t show here.</p>}
            {hist.events.map((e, i) => (
              <p key={i} style={{ marginBottom: 6, fontSize: 14 }}>
                <span style={{ color: e.ok ? 'var(--cyan)' : 'var(--pink)' }}>{e.ok ? '✓' : '✕'}</span>{' '}
                {KIND[e.kind] || e.kind}{e.detail ? `${e.kind === 'email_follow_up' ? ': ' : ' · '}${e.detail}` : ''}{!e.ok ? ' (didn’t send)' : ''}
                <span style={{ color: 'var(--muted)' }}> · {when(e.at)}</span>
              </p>
            ))}
            {iv && (
              <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                {booked ? (
                  <p style={{ fontSize: 14 }}><b style={{ color: 'var(--text)' }}>Interview:</b> {formatEastern(booked)} · {iv.duration_min} min{iv.zoom_url ? <> · <a href={iv.zoom_url} target="_blank" rel="noopener noreferrer">Zoom meeting</a></> : ' · no Zoom link yet, email them one'}</p>
                ) : (
                  <p style={{ fontSize: 14 }}><b style={{ color: 'var(--text)' }}>Waiting for them to book</b> · {iv.slots.length} time{iv.slots.length === 1 ? '' : 's'} offered{' '}
                    <button type="button" className="adm-btn sm" style={{ marginLeft: 6 }} onClick={copyLink}>Copy booking link</button></p>
                )}
                {nudge && (
                  <p style={{ fontSize: 14, color: '#FFB432', marginTop: 6 }}>No booking in {NUDGE_DAYS}+ days.{' '}
                    <button type="button" className="adm-btn sm" onClick={() => setOpen('reminder')}>Send a reminder</button></p>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {row.status !== 'approved' && !booked && (
        <div className="adm-card" style={{ marginTop: 0, marginBottom: 14 }}>
          <h2>Interview times</h2>
          {open !== 'interview' ? (
            <>
              <p>Email them a message with interview times. They pick one on a booking page, and you both get a calendar invite.</p>
              <button type="button" className="adm-btn cyan" style={{ marginTop: 12 }} onClick={() => setOpen('interview')}>{iv ? 'Send new times' : 'Write next steps email'}</button>
            </>
          ) : templates.saved === null ? <p>Loading…</p> : (
            <InterviewComposer rows={[row]} adminKey={adminKey} templates={templates} replacing={!!iv} onSent={sent} onClose={() => setOpen('')} />
          )}
        </div>
      )}

      <div className="adm-card" style={{ marginTop: 0, marginBottom: 14 }}>
        <h2>Send an email</h2>
        {open !== 'follow_up' && open !== 'reminder' ? (
          <>
            <p>A branded email about anything: a follow-up, a nudge to book, a decision. It’s logged above.</p>
            <button type="button" className="adm-btn cyan" style={{ marginTop: 12 }} onClick={() => setOpen('follow_up')}>Write an email</button>
          </>
        ) : templates.saved === null ? <p>Loading…</p> : (
          <FollowUpComposer key={open} rows={[row]} adminKey={adminKey} templates={templates} startWith={open}
            canBook={() => !!iv && !booked} onSent={sent} onClose={() => setOpen('')} />
        )}
      </div>
    </>
  )
}
