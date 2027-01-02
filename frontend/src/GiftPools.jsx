import { useEffect, useRef, useState } from 'react'
import './GiftPools.css'

const API = 'http://localhost:8080'
const LIMIT = 999999999999n

export function giftAmountToCents(text) {
  const match = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(String(text).trim())
  if (!match) return null
  const cents = BigInt(match[1]) * 100n + BigInt((match[2] || '').padEnd(2, '0'))
  return cents > 0n && cents <= LIMIT ? cents.toString() : null
}

function money(value) {
  const cents = BigInt(value)
  return `$${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`
}

export function giftProgress(confirmed, target) {
  const collected = BigInt(confirmed)
  const goal = BigInt(target)
  return goal > 0n ? Number((collected >= goal ? goal : collected) * 10000n / goal) / 100 : 0
}

async function request(path, body) {
  const response = await fetch(API + path, {
    credentials: 'include',
    ...(body !== undefined ? {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    } : {})
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.error || `Request failed (${response.status}).`)
  return data
}

function CreateGiftForm({ friends, busy, onCreate, onCancel }) {
  const [title, setTitle] = useState('')
  const [recipientId, setRecipientId] = useState('')
  const [target, setTarget] = useState('')
  const [memberIds, setMemberIds] = useState([])
  const targetCents = giftAmountToCents(target)
  const eligible = friends.filter(friend => friend.id !== recipientId)
  const selected = memberIds.filter(id => eligible.some(friend => friend.id === id))
  const valid = title.trim() && recipientId && targetCents && selected.length > 0

  function chooseRecipient(id) {
    setRecipientId(id)
    setMemberIds(ids => ids.filter(member => member !== id))
  }

  function submit(event) {
    event.preventDefault()
    if (valid && !busy) onCreate({
      title: title.trim(), recipientId, targetCents, contributorIds: selected
    })
  }

  return (
    <form className="gift-card gift-form" onSubmit={submit}>
      <h2>New gift pool</h2>
      <label>
        Gift title
        <input required maxLength={120} value={title}
          onChange={e => setTitle(e.target.value)} placeholder="Birthday surprise" />
      </label>
      <label>
        Recipient
        <select required value={recipientId} onChange={e => chooseRecipient(e.target.value)}>
          <option value="">Choose a friend</option>
          {friends.map(friend => <option key={friend.id} value={friend.id}>{friend.name}</option>)}
        </select>
      </label>
      <label>
        Target amount (CAD)
        <input required type="text" inputMode="decimal" placeholder="150.00" value={target}
          onChange={e => setTarget(e.target.value)} aria-invalid={target !== '' && !targetCents} />
      </label>
      <fieldset>
        <legend>Choose contributors</legend>
        <p className="gift-muted">You're included automatically. The recipient won't see this pool.</p>
        {eligible.map(friend => (
          <label className="gift-checkbox" key={friend.id}>
            <input type="checkbox" checked={selected.includes(friend.id)}
              onChange={e => setMemberIds(ids => e.target.checked
                ? [...ids, friend.id] : ids.filter(id => id !== friend.id))} />
            {friend.name}
          </label>
        ))}
      </fieldset>
      <div className="gift-actions">
        <button type="button" className="secondary-button" disabled={busy} onClick={onCancel}>Cancel</button>
        <button type="submit" className="primary-button" disabled={!valid || busy}>
          {busy ? 'Saving…' : 'Create gift pool'}
        </button>
      </div>
    </form>
  )
}

function ContributionForm({ pool, busy, onRecord }) {
  const [amount, setAmount] = useState('')
  // Keep the same ID when retrying a submission with the same amount.
  const attempt = useRef(null)
  const cents = giftAmountToCents(amount)

  async function submit(event) {
    event.preventDefault()
    if (!cents || busy) return
    if (attempt.current?.amountCents !== cents) {
      attempt.current = { requestId: crypto.randomUUID(), amountCents: cents }
    }
    const ok = await onRecord(pool.id, attempt.current)
    if (ok) {
      setAmount('')
      attempt.current = null
    }
  }

  return (
    <form className="gift-contribute" onSubmit={submit}>
      <label>
        Amount contributed (CAD)
        <input type="text" inputMode="decimal" required value={amount}
          onChange={e => setAmount(e.target.value)} placeholder="25.00"
          aria-invalid={amount !== '' && !cents} />
      </label>
      <button type="submit" className="primary-button" disabled={busy || !cents}>Record contribution</button>
    </form>
  )
}

const STATUS = {
  PENDING: 'Awaiting confirmation',
  CONFIRMED: 'Confirmed',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled'
}

function PoolCard({ pool, currentUserId, busy, onRecord, onResolve, onClose }) {
  const owner = pool.creatorId === currentUserId
  const pending = pool.contributions.filter(c => c.status === 'PENDING')
  const myPending = pending.some(c => c.contributorId === currentUserId)
  const target = BigInt(pool.targetCents)
  const confirmed = BigInt(pool.confirmedCents)
  const remaining = confirmed < target ? target - confirmed : 0n
  const progress = giftProgress(pool.confirmedCents, pool.targetCents)

  return (
    <article className="gift-card">
      <header className="gift-heading">
        <div>
          <h2>{pool.title}</h2>
          <p className="gift-muted">For {pool.recipientName} · Organized by {owner ? 'you' : pool.creatorName}</p>
        </div>
        <span className={`gift-status ${pool.closed ? 'gift-closed' : ''}`}>
          {pool.closed ? 'Closed' : confirmed >= target ? 'Goal reached' : 'Open'}
        </span>
      </header>

      <div className="gift-total"><strong>{money(confirmed)}</strong> <span>of {money(target)}</span></div>
      <progress className="gift-progress" value={progress} max={100}
        aria-label="Confirmed contributions toward goal" />
      <div className="gift-summary">
        <span>{remaining > 0n ? money(remaining) + ' to goal' : 'Goal reached'}</span>
        <span>{money(pool.pendingCents)} pending</span>
      </div>

      <details className="gift-members">
        <summary>{pool.members.length} contributors</summary>
        <ul>{pool.members.map(member => (
          <li key={member.id}>{member.id === currentUserId ? 'You' : member.name}{member.id === pool.creatorId ? ' (organizer)' : ''}</li>
        ))}</ul>
      </details>

      {!pool.closed && currentUserId && (myPending ? (
        <p className="gift-muted">Your contribution is awaiting confirmation.</p>
      ) : (
        <ContributionForm pool={pool} busy={busy} onRecord={onRecord} />
      ))}

      <h3>Contribution history</h3>
      {!pool.contributions.length && <p className="gift-muted">No recorded contributions yet.</p>}
      {pool.contributions.map(contribution => (
        <div className="gift-record" key={contribution.id}>
          <div>
            <strong>{contribution.contributorId === currentUserId ? 'You' : contribution.contributorName}</strong>
            <span className="gift-muted">{STATUS[contribution.status] || contribution.status}</span>
            <time className="gift-muted" dateTime={contribution.createdAt}>
              {new Date(contribution.createdAt).toLocaleDateString()}
            </time>
          </div>
          <strong>{money(contribution.amountCents)}</strong>
          {contribution.status === 'PENDING' && !pool.closed && (
            <div className="gift-actions gift-record-actions">
              {owner && <>
                <button className="primary-button" type="button" disabled={busy}
                  onClick={() => onResolve(pool, contribution, 'confirm')}>Confirm</button>
                <button className="secondary-button" type="button" disabled={busy}
                  onClick={() => onResolve(pool, contribution, 'reject')}>Reject</button>
              </>}
              {contribution.contributorId === currentUserId && (
                <button className="secondary-button" type="button" disabled={busy}
                  onClick={() => onResolve(pool, contribution, 'cancel')}>Cancel</button>
              )}
            </div>
          )}
        </div>
      ))}
      {owner && (
        <div className="gift-actions">
          <button type="button" className="secondary-button"
            disabled={busy || (!pool.closed && pending.length > 0)}
            onClick={() => onClose(pool)}>
            {pool.closed ? 'Reopen gift pool' : 'Close gift pool'}
          </button>
        </div>
      )}
    </article>
  )
}

export default function GiftPools({ currentUserId }) {
  const [pools, setPools] = useState([])
  const [friends, setFriends] = useState([])
  const [showForm, setShowForm] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [showClosed, setShowClosed] = useState(false)
  const inFlight = useRef(false)

  async function load() {
    if (inFlight.current) return
    setLoading(true)
    setError('')
    try {
      const [poolData, friendData] = await Promise.all([
        request('/gift-pools'), request('/friends')
      ])
      setPools(poolData || [])
      setFriends(friendData || [])
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  async function action(path, body, successMessage) {
    if (inFlight.current) return false
    inFlight.current = true
    setBusy(true)
    setMessage('')
    setError('')
    try {
      const updated = await request(path, body)
      setPools(previous => [updated, ...previous.filter(pool => pool.id !== updated.id)])
      setMessage(successMessage)
      return true
    } catch (err) {
      setError(err.message)
      return false
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  async function create(body) {
    if (await action('/gift-pools', body, 'Gift pool created.')) setShowForm(false)
  }

  async function record(poolId, body) {
    if (!window.confirm('Have you already sent or set aside this contribution outside Hangout? This records it only; no money is transferred.')) return false
    return action(`/gift-pools/${encodeURIComponent(poolId)}/contributions`, body, 'Contribution recorded. Awaiting confirmation.')
  }

  function resolve(pool, contribution, resolution) {
    const prompt = resolution === 'confirm'
      ? `Confirm that ${money(contribution.amountCents)} was actually received or set aside?`
      : `${resolution === 'reject' ? 'Reject' : 'Cancel'} this pending contribution?`
    if (!window.confirm(prompt)) return
    return action(`/gift-pools/${encodeURIComponent(pool.id)}/contributions/${encodeURIComponent(contribution.id)}/${resolution}`,
      {}, 'Contribution updated.')
  }

  function close(pool) {
    const prompt = pool.closed ? 'Reopen this gift pool?' :
      'Close this gift pool and stop new contributions? Its contribution history will be retained.'
    if (!window.confirm(prompt)) return
    return action(`/gift-pools/${encodeURIComponent(pool.id)}/${pool.closed ? 'reopen' : 'close'}`, {}, pool.closed ? 'Pool reopened.' : 'Pool closed.')
  }

  const open = pools.filter(pool => !pool.closed)
  const closed = pools.filter(pool => pool.closed)
  const card = pool => <PoolCard key={pool.id} pool={pool} currentUserId={currentUserId}
    busy={busy || loading} onRecord={record} onResolve={resolve} onClose={close} />

  return (
    <main className="page gift-page" id="gift-pools">
      <section className="hero-section">
        <div>
          <h1>Gift pools</h1>
          <p className="hero-description">Plan a surprise and track contributions from your friends.</p>
        </div>
        <div className="gift-actions">
          <button type="button" className="secondary-button" onClick={load} disabled={busy || loading}>Refresh</button>
          <button type="button" className="primary-button" disabled={busy || loading || friends.length < 2}
            onClick={() => setShowForm(true)}>Create gift pool</button>
        </div>
      </section>
      <p className="gift-muted">Contributions are records of money given outside Hangout, not deposits held by Hangout.</p>
      {error && <p className="gift-error" role="alert">{error}</p>}
      {message && <p className="gift-success" role="status">{message}</p>}
      {loading && <p role="status">Loading gift pools…</p>}
      {!loading && friends.length < 2 && !error && <p className="gift-muted">Add at least two accepted friends to create a pool.</p>}
      {showForm && <CreateGiftForm friends={friends} busy={busy || loading} onCreate={create} onCancel={() => setShowForm(false)} />}
      <section className="gift-list">
        <h2>Active pools</h2>
        {!loading && !open.length && <p className="gift-muted">No active gift pools.</p>}
        {open.map(card)}
      </section>
      {closed.length > 0 && (
        <section className="gift-list">
          <button type="button" className="secondary-button"
            aria-expanded={showClosed} onClick={() => setShowClosed(value => !value)}>
            {showClosed ? 'Hide' : 'Show'} closed gift pools ({closed.length})
          </button>
          {showClosed && closed.map(card)}
        </section>
      )}
    </main>
  )
}
