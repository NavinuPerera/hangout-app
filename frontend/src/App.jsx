import { useEffect, useRef, useState } from 'react'
import './App.css'
import './ExpenseDashboard.css'

// ==========================================
// UI-ONLY HELPERS (display formatting + icons)
// None of these touch state, the API, or event data.
// ==========================================

const ICONS = {
  calendar: (
    <>
      <rect x="3" y="4" width="18" height="18" rx="3" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c0-3.5 3-6 6.5-6s6.5 2.5 6.5 6" />
      <path d="M16 4.5a3.5 3.5 0 010 7M18 14.5c2.2.6 3.5 2.6 3.5 5.5" />
    </>
  ),
  edit: (
    <>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" />
    </>
  ),
  trash: <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />,
  plus: <path d="M12 5v14M5 12h14" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  check: <path d="M5 12.5l4.5 4.5L19 7" />,
  wallet: (
    <>
      <path d="M3 7h16a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z" />
      <path d="M3 7l2-3h12M16 14h.01" />
    </>
  ),
  mail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 7l9 6 9-6" />
    </>
  ),
}

function Icon({ name, size = 18 }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICONS[name]}
    </svg>
  )
}

// Initial + a stable color per name
function Avatar({ name }) {
  let hash = 0
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) % 360
  return (
    <span className="avatar" style={{ '--hue': hash }} aria-hidden="true">
      {name.charAt(0).toUpperCase()}
    </span>
  )
}

// "2026-11-14" -> local Date (avoids the UTC off-by-one bug)
function parseEventDate(value) {
  if (!value) return null
  const [y, m, d] = String(value).slice(0, 10).split('-').map(Number)
  if (!y || !m || !d) return null
  return new Date(y, m - 1, d)
}

function formatTime(value) {
  if (!value) return ''
  const [h, m] = String(value).split(':').map(Number)
  if (Number.isNaN(h) || Number.isNaN(m)) return value
  const d = new Date()
  d.setHours(h, m, 0, 0)
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

function formatLongDate(date) {
  return date.toLocaleDateString([], {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  })
}

function whenLabel(date) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const diff = Math.round((date - today) / 86400000)
  if (diff === 0) return { text: 'Today', soon: true }
  if (diff === 1) return { text: 'Tomorrow', soon: true }
  if (diff > 1 && diff <= 7) return { text: `In ${diff} days`, soon: false }
  if (diff < 0) return { text: 'Past', soon: false }
  return null
}


function FriendsPanel() {
  const FRIENDS_API = 'http://localhost:8080/friends'

  const [friends, setFriends] = useState([])
  const [incoming, setIncoming] = useState([])
  const [outgoing, setOutgoing] = useState([])
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [loading, setLoading] = useState(true)
  const [searching, setSearching] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    loadFriendsData()
  }, [])

  async function api(path, options = {}) {
    const response = await fetch(`${FRIENDS_API}${path}`, {
      credentials: 'include',
      ...options,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
    })

    if (!response.ok) {
      let errorMessage = 'Something went wrong.'
      try {
        const body = await response.json()
        errorMessage = body.error || errorMessage
      } catch {
        // Keep the default message when the server has no JSON body.
      }
      throw new Error(errorMessage)
    }

    const contentType = response.headers.get('content-type') || ''
    return contentType.includes('application/json')
      ? response.json()
      : null
  }

  async function loadFriendsData() {
    setLoading(true)

    try {
      const [friendData, incomingData, outgoingData] = await Promise.all([
        api(''),
        api('/requests/incoming'),
        api('/requests/outgoing'),
      ])

      setFriends(friendData || [])
      setIncoming(incomingData || [])
      setOutgoing(outgoingData || [])
    } catch (error) {
      setMessage(error.message)
    } finally {
      setLoading(false)
    }
  }

  async function searchUsers(event) {
    event.preventDefault()

    const cleaned = query.trim()
    if (!cleaned) {
      setResults([])
      setMessage('Enter a name or email to search.')
      return
    }

    setSearching(true)
    setMessage('')

    try {
      const data = await api(`/search?query=${encodeURIComponent(cleaned)}`)
      setResults(data || [])

      if (!data || data.length === 0) {
        setMessage('No users found.')
      }
    } catch (error) {
      setMessage(error.message)
    } finally {
      setSearching(false)
    }
  }

  async function sendRequest(receiverId) {
    setMessage('')

    try {
      await api('/requests', {
        method: 'POST',
        body: JSON.stringify({ receiverId }),
      })

      setMessage('Friend request sent.')
      setResults((current) =>
        current.filter((user) => user.id !== receiverId)
      )
      await loadFriendsData()
    } catch (error) {
      setMessage(error.message)
    }
  }

  async function respondToRequest(requestId, action) {
    setMessage('')

    try {
      await api(`/requests/${requestId}/${action}`, {
        method: 'POST',
      })

      setMessage(
        action === 'accept'
          ? 'Friend request accepted.'
          : 'Friend request rejected.'
      )

      await loadFriendsData()
    } catch (error) {
      setMessage(error.message)
    }
  }

  const cardStyle = {
    background: 'var(--surface, #ffffff)',
    border: '1px solid var(--border, #e5e7eb)',
    borderRadius: '18px',
    padding: '20px',
  }

  const rowStyle = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '16px',
    padding: '14px 0',
    borderBottom: '1px solid var(--border, #e5e7eb)',
  }

  const userInfo = (user) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
      <Avatar name={user.name || user.email || '?'} />
      <div style={{ minWidth: 0 }}>
        <strong style={{ display: 'block' }}>{user.name || 'Hangout user'}</strong>
        <span style={{ opacity: 0.7, overflowWrap: 'anywhere' }}>{user.email}</span>
      </div>
    </div>
  )

  return (
    <main className="page" id="friends">
      <section className="hero-section">
        <div>
          <h1>Friends</h1>
          <p className="hero-description">
            Find people on Hangout, manage requests, and build your real friends list.
          </p>
        </div>
      </section>

      {message && (
        <div
          style={{
            ...cardStyle,
            marginBottom: '20px',
            padding: '14px 18px',
          }}
          role="status"
        >
          {message}
        </div>
      )}

      <section style={{ ...cardStyle, marginBottom: '24px' }}>
        <div className="section-heading">
          <div>
            <h2>Find friends</h2>
            <p style={{ marginTop: '6px', opacity: 0.7 }}>
              Search by name or email.
            </p>
          </div>
        </div>

        <form
          onSubmit={searchUsers}
          style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}
        >
          <input
            type="search"
            placeholder="Search name or email..."
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            style={{ flex: '1 1 260px' }}
          />
          <button className="primary-button" type="submit" disabled={searching}>
            {searching ? 'Searching...' : 'Search'}
          </button>
        </form>

        {results.length > 0 && (
          <div style={{ marginTop: '12px' }}>
            {results.map((user) => (
              <div style={rowStyle} key={user.id}>
                {userInfo(user)}
                <button
                  className="primary-button"
                  type="button"
                  onClick={() => sendRequest(user.id)}
                >
                  <Icon name="plus" size={16} />
                  Add friend
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section style={{ ...cardStyle, marginBottom: '24px' }}>
        <div className="section-heading">
          <h2>Incoming requests</h2>
          <span className="event-count">{incoming.length}</span>
        </div>

        {loading ? (
          <p>Loading requests...</p>
        ) : incoming.length === 0 ? (
          <p style={{ opacity: 0.7 }}>No incoming friend requests.</p>
        ) : (
          incoming.map((request) => (
            <div style={rowStyle} key={request.requestId}>
              {userInfo(request.user)}
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  className="primary-button"
                  type="button"
                  onClick={() => respondToRequest(request.requestId, 'accept')}
                >
                  <Icon name="check" size={16} />
                  Accept
                </button>
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => respondToRequest(request.requestId, 'reject')}
                >
                  Reject
                </button>
              </div>
            </div>
          ))
        )}
      </section>

      <section style={{ ...cardStyle, marginBottom: '24px' }}>
        <div className="section-heading">
          <h2>Pending requests</h2>
          <span className="event-count">{outgoing.length}</span>
        </div>

        {loading ? (
          <p>Loading requests...</p>
        ) : outgoing.length === 0 ? (
          <p style={{ opacity: 0.7 }}>No outgoing requests are pending.</p>
        ) : (
          outgoing.map((request) => (
            <div style={rowStyle} key={request.requestId}>
              {userInfo(request.user)}
              <span className="when-pill">Pending</span>
            </div>
          ))
        )}
      </section>

      <section style={cardStyle}>
        <div className="section-heading">
          <h2>Your friends</h2>
          <span className="event-count">
            {friends.length} {friends.length === 1 ? 'friend' : 'friends'}
          </span>
        </div>

        {loading ? (
          <p>Loading friends...</p>
        ) : friends.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon" aria-hidden="true">
              <Icon name="users" size={32} />
            </div>
            <h3>No friends yet</h3>
            <p>Search for another Hangout account and send a friend request.</p>
          </div>
        ) : (
          friends.map((friend) => (
            <div style={rowStyle} key={friend.id}>
              {userInfo(friend)}
              <span className="when-pill">Friends</span>
            </div>
          ))
        )}
      </section>
    </main>
  )
}

function InvitationsPanel() {
  const INVITATIONS_API = 'http://localhost:8080/invitations'

  const [invitations, setInvitations] = useState([])
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')

  useEffect(() => {
    loadInvitations()
  }, [])

  async function loadInvitations() {
    setLoading(true)

    try {
      const response = await fetch(INVITATIONS_API, {
        credentials: 'include'
      })

      if (!response.ok) {
        throw new Error('Failed to load invitations')
      }

      const data = await response.json()
      setInvitations(data || [])
    } catch (error) {
      setMessage(error.message)
    } finally {
      setLoading(false)
    }
  }

  async function respond(invitationId, action) {
    setMessage('')

    try {
      const response = await fetch(
        `${INVITATIONS_API}/${invitationId}/${action}`,
        {
          method: 'POST',
          credentials: 'include'
        }
      )

      if (!response.ok) {
        let errorMessage = 'Failed to update RSVP.'
        try {
          const body = await response.json()
          errorMessage = body.error || errorMessage
        } catch {
          // Keep default message.
        }
        throw new Error(errorMessage)
      }

      setMessage(action === 'accept' ? 'Invitation accepted.' : 'Invitation declined.')
      await loadInvitations()
    } catch (error) {
      setMessage(error.message)
    }
  }

  const cardStyle = {
    background: 'var(--surface, #ffffff)',
    border: '1px solid var(--border, #e5e7eb)',
    borderRadius: '18px',
    padding: '20px',
  }

  return (
    <main className="page" id="invitations">
      <section className="hero-section">
        <div>
          <h1>Invitations</h1>
          <p className="hero-description">
            Events your friends have invited you to.
          </p>
        </div>
      </section>

      {message && (
        <div style={{ ...cardStyle, marginBottom: '20px', padding: '14px 18px' }} role="status">
          {message}
        </div>
      )}

      {loading ? (
        <p>Loading invitations...</p>
      ) : invitations.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon" aria-hidden="true">
            <Icon name="mail" size={32} />
          </div>
          <h3>No invitations yet</h3>
          <p>When a friend invites you to an event, it will appear here.</p>
        </div>
      ) : (
        <div className="events-grid">
          {invitations.map((invitation) => {
            const event = invitation.event
            const date = parseEventDate(event?.date)
            const status = invitation.status || 'PENDING'

            return (
              <article className="event-card" key={invitation.invitationId}>
                <div className="event-card-top">
                  {date && (
                    <div className="date-badge" aria-hidden="true">
                      <span className="date-badge-month">
                        {date.toLocaleDateString([], { month: 'short' })}
                      </span>
                      <span className="date-badge-day">{date.getDate()}</span>
                    </div>
                  )}

                  <div className="event-card-main">
                    <h3>{event?.name || 'Event'}</h3>
                    <div className="event-meta">
                      <span className="meta-row">
                        <Icon name="calendar" size={16} />
                        {date ? formatLongDate(date) : event?.date}
                      </span>
                      <span className="meta-row">
                        <Icon name="clock" size={16} />
                        {formatTime(event?.time)}
                      </span>
                    </div>
                  </div>

                  <span className={status === 'ACCEPTED' ? 'when-pill is-soon' : 'when-pill'}>
                    {status}
                  </span>
                </div>

                <div className="invited-section">
                  <p className="invited-label">Invited by</p>
                  {invitation.sender ? (
                    <div className="friend-list">
                      <span className="friend-chip">
                        <Avatar name={invitation.sender.name || invitation.sender.email} />
                        {invitation.sender.name || invitation.sender.email}
                      </span>
                    </div>
                  ) : (
                    <p className="invited-empty">Hangout user</p>
                  )}
                </div>

                {status === 'PENDING' && (
                  <div className="event-actions">
                    <button
                      className="primary-button"
                      type="button"
                      onClick={() => respond(invitation.invitationId, 'accept')}
                    >
                      <Icon name="check" size={16} />
                      Accept
                    </button>

                    <button
                      className="secondary-button"
                      type="button"
                      onClick={() => respond(invitation.invitationId, 'decline')}
                    >
                      Decline
                    </button>
                  </div>
                )}
              </article>
            )
          })}
        </div>
      )}
    </main>
  )
}


// Keep all expense arithmetic in integer cents.
function amountToCents(amount) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(amount ?? '').trim())
  if (!match) return null
  const cents = BigInt(match[1]) * 100n + BigInt((match[2] || '').padEnd(2, '0'))
  return cents <= 999999999999n ? Number(cents) : null
}

function formatCents(cents) {
  const value = BigInt(cents)
  const absolute = value < 0n ? -value : value
  return `$${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')}`
}

// Split cents deterministically, including leftover pennies.
function splitExpense(amount, ids) {
  const cents = amountToCents(amount)
  const participants = [...new Set(ids || [])].sort()
  if (cents === null || cents <= 0 || !participants.length) return []
  const base = Math.floor(cents / participants.length)
  const remainder = cents % participants.length
  return participants.map((id, index) => ({ id, cents: base + (index < remainder ? 1 : 0) }))
}

function isBalanceResponse(data, requireEvents = false) {
  const cents = value => typeof value === 'string' && /^-?\d+$/.test(value)
  const nonnegativeCents = value => typeof value === 'string' && /^\d+$/.test(value)

  const validBalances = !!data && nonnegativeCents(data.owedToYouCents) &&
    nonnegativeCents(data.youOweCents) && cents(data.netCents) &&
    Array.isArray(data.balances) &&
    data.balances.every(person =>
      typeof person.userId === 'string' && typeof person.name === 'string' &&
      cents(person.netCents) && Array.isArray(person.breakdown) &&
      person.breakdown.every(item =>
        typeof item.expenseId === 'string' && cents(item.signedCents) &&
        (!requireEvents || (typeof item.eventId === 'string' &&
          typeof item.eventName === 'string'))
      )
    )

  if (!validBalances || !requireEvents) return validBalances

  if (!Array.isArray(data.eventSummaries) || !data.eventSummaries.every(event =>
    typeof event.eventId === 'string' && typeof event.eventName === 'string' &&
    ['OUTSTANDING', 'PENDING_CONFIRMATION', 'CLOSED', 'NO_SHARED_DEBTS'].includes(event.status) &&
    nonnegativeCents(event.owedToYouCents) && nonnegativeCents(event.youOweCents) &&
    cents(event.netCents) && Number.isInteger(event.pendingPaymentCount) &&
    event.pendingPaymentCount >= 0 && Number.isInteger(event.recordCount) && event.recordCount >= 0 &&
    (event.status !== 'CLOSED' ||
      (BigInt(event.owedToYouCents) === 0n && BigInt(event.youOweCents) === 0n &&
        BigInt(event.netCents) === 0n && event.pendingPaymentCount === 0 && event.recordCount > 0))
  )) return false

  const eventIds = new Set(data.eventSummaries.map(event => event.eventId))
  return eventIds.size === data.eventSummaries.length &&
    data.balances.every(person => person.breakdown.every(item => eventIds.has(item.eventId)))
}

function signedBalance(cents) {
  const amount = BigInt(cents)
  return `${amount > 0n ? '+' : amount < 0n ? '−' : ''}${formatCents(amount)}`
}

function balanceTone(cents) {
  const amount = BigInt(cents)
  return amount > 0n ? 'positive' : amount < 0n ? 'negative' : 'neutral'
}

// Keep the event totals exact, including the leftover pennies allocated
// by the backend. Group by ID, never by names (names may be repeated).
function groupBalanceEvents(items) {
  const events = new Map()
  for (const item of items) {
    if (!events.has(item.eventId)) {
      events.set(item.eventId, {
        id: item.eventId,
        name: item.eventName,
        net: 0n,
        expenses: []
      })
    }
    const event = events.get(item.eventId)
    event.net += BigInt(item.signedCents)
    event.expenses.push(item)
  }
  return [...events.values()].sort((a, b) =>
    a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}

// Payment activity doubles as an in-app notification feed. A logged-in
// viewer sees only records where they are payer or recipient.
function usePaymentActivity() {
  const [records, setRecords] = useState(null)
  const [error, setError] = useState('')
  const [refreshVersion, setRefreshVersion] = useState(0)

  useEffect(() => {
    let controller

    async function loadPayments() {
      controller?.abort()
      const request = new AbortController()
      controller = request

      try {
        const response = await fetch('http://localhost:8080/settlements', {
          credentials: 'include',
          signal: request.signal
        })
        if (!response.ok) {
          const body = await response.json().catch(() => ({}))
          throw new Error(body.error || `Couldn't load payment activity (${response.status}).`)
        }
        const data = await response.json()
        if (!Array.isArray(data) || !data.every(payment =>
          typeof payment.id === 'string' &&
          typeof payment.eventId === 'string' &&
          typeof payment.eventName === 'string' &&
          typeof payment.payerId === 'string' &&
          typeof payment.payerName === 'string' &&
          typeof payment.recipientId === 'string' &&
          typeof payment.recipientName === 'string' &&
          typeof payment.incoming === 'boolean' &&
          typeof payment.amountCents === 'string' && /^\d+$/.test(payment.amountCents) &&
          ['PENDING', 'CONFIRMED', 'DISPUTED', 'CANCELLED'].includes(payment.status)
        )) {
          throw new Error('Unexpected payment activity response.')
        }
        if (!request.signal.aborted) {
          setRecords(data)
          setError('')
        }
      } catch (err) {
        if (!request.signal.aborted) setError(err.message)
      }
    }

    loadPayments()
    const timer = window.setInterval(loadPayments, 15000)
    window.addEventListener('focus', loadPayments)
    return () => {
      controller?.abort()
      window.clearInterval(timer)
      window.removeEventListener('focus', loadPayments)
    }
  }, [refreshVersion])

  const pendingIncoming = (records || []).filter(
    payment => payment.incoming && payment.status === 'PENDING'
  ).length

  // Only re-fetch balances when payment IDs or their states actually change.
  const signature = (records || []).map(
    payment => `${payment.id}:${payment.status}`
  ).sort().join('|')

  return {
    records,
    error,
    pendingIncoming,
    signature,
    refresh: () => setRefreshVersion(version => version + 1)
  }
}

function paymentCounterparty(payment) {
  return payment.incoming ? payment.payerId : payment.recipientId
}

function pendingPaymentFor(records, eventId, personId) {
  return (records || []).find(payment =>
    payment.status === 'PENDING' &&
    payment.eventId === eventId &&
    paymentCounterparty(payment) === personId)
}

function breakdownLabel(item) {
  if (item.kind === 'PAYMENT') {
    return BigInt(item.signedCents) > 0n ? 'Confirmed payment you sent' : 'Confirmed payment you received'
  }
  return BigInt(item.signedCents) > 0n ? 'They owe you' : 'You owe them'
}

function PaymentActivity({ payments, busy, onAction }) {
  const rows = payments.records || []
  const pending = rows.filter(payment => payment.status === 'PENDING')
  const history = rows.filter(payment => payment.status !== 'PENDING')

  function renderPayment(payment) {
    const person = payment.incoming ? payment.payerName : payment.recipientName
    const statusText = {
      PENDING: payment.incoming ? 'Awaiting your confirmation' : 'Awaiting their confirmation',
      CONFIRMED: 'Confirmed',
      DISPUTED: 'Disputed',
      CANCELLED: 'Cancelled'
    }[payment.status]
    const date = payment.createdAt ? new Date(payment.createdAt) : null

    return (
      <article className="payment-record" key={payment.id}>
        <div className="payment-record-top">
          <div>
            <strong>{payment.incoming ? person + ' reported paying you' : 'You reported paying ' + person}</strong>
            <p>{payment.eventName}</p>
            {date && !Number.isNaN(date.getTime()) && <small>{date.toLocaleString()}</small>}
          </div>
          <strong className="payment-record-amount">{formatCents(payment.amountCents)}</strong>
        </div>
        <div className="payment-status-row">
          <span className={`payment-status payment-status--${payment.status.toLowerCase()}`}>
            {statusText}
          </span>
          {payment.status === 'PENDING' && payment.incoming && (
            <div className="payment-actions">
              <button className="primary-button" type="button" disabled={busy || !!payments.error}
                onClick={() => onAction(payment, 'confirm')}>
                Confirm receipt
              </button>
              <button className="secondary-button" type="button" disabled={busy || !!payments.error}
                onClick={() => onAction(payment, 'dispute')}>
                Dispute
              </button>
            </div>
          )}
          {payment.status === 'PENDING' && !payment.incoming && (
            <button className="secondary-button" type="button" disabled={busy || !!payments.error}
              onClick={() => onAction(payment, 'cancel')}>
              Cancel request
            </button>
          )}
        </div>
      </article>
    )
  }

  return (
    <section className="payment-activity" aria-label="Payment notifications and history">
      <div className="section-heading">
        <h2>Payment activity</h2>
        <span className="event-count">{payments.pendingIncoming} to confirm</span>
      </div>
      {payments.error && (
        <div role="alert" className="wallet-notice">
          <span>{payments.error}</span>
          <button className="secondary-button" type="button" onClick={payments.refresh}>Retry</button>
        </div>
      )}
      {!payments.records && !payments.error && <p role="status">Loading payment activity…</p>}
      {payments.records && (
        <>
          {pending.length ? (
            <div className="payment-list">{pending.map(renderPayment)}</div>
          ) : (
            <p className="wallet-note">No payments waiting for confirmation.</p>
          )}
          {history.length > 0 && (
            <details className="payment-history">
              <summary>Payment history ({history.length})</summary>
              <div className="payment-list">{history.map(renderPayment)}</div>
            </details>
          )}
        </>
      )}
    </section>
  )
}

// Status comes from the backend's per-person, per-event calculation.
// Never classify an event as closed using only the overall net balance.
function partitionFinancialEvents(balance) {
  const openEvents = balance.eventSummaries.filter(event =>
    event.status === 'OUTSTANDING' || event.status === 'PENDING_CONFIRMATION')
  const closedEvents = balance.eventSummaries.filter(event => event.status === 'CLOSED')
  const openIds = new Set(openEvents.map(event => event.eventId))
  const closedIds = new Set(closedEvents.map(event => event.eventId))
  const closedPeopleByEvent = new Map()
  const openPeople = []

  for (const person of balance.balances) {
    const openBreakdown = []
    const closedBreakdowns = new Map()

    for (const item of person.breakdown) {
      if (openIds.has(item.eventId)) {
        openBreakdown.push(item)
      } else if (closedIds.has(item.eventId)) {
        if (!closedBreakdowns.has(item.eventId)) closedBreakdowns.set(item.eventId, [])
        closedBreakdowns.get(item.eventId).push(item)
      }
    }

    if (openBreakdown.length) {
      // A closed event has zero balance with every person, so the
      // server-provided overall individual net remains unchanged.
      openPeople.push({ ...person, breakdown: openBreakdown })
    }
    for (const [eventId, breakdown] of closedBreakdowns) {
      if (!closedPeopleByEvent.has(eventId)) closedPeopleByEvent.set(eventId, [])
      closedPeopleByEvent.get(eventId).push({ userId: person.userId, name: person.name, breakdown })
    }
  }
  return { openEvents, openPeople, closedEvents, closedPeopleByEvent }
}

function ClosedEvents({ events, peopleByEvent, onViewEvent }) {
  return (
    <section className="wallet-closed" aria-label="Personally settled events">
      <div className="section-heading">
        <h2>Closed / settled</h2>
        <span className="event-count">{events.length} {events.length === 1 ? 'event' : 'events'}</span>
      </div>
      <p className="wallet-note closed-explanation">
        All your balances for these events are settled. Other participants might still have outstanding amounts.
      </p>

      {!events.length ? (
        <div className="empty-state">
          <div className="empty-icon" aria-hidden="true"><Icon name="check" size={32} /></div>
          <h3>No settled events yet</h3>
          <p>Once your balances are fully cleared, the event will appear here.</p>
        </div>
      ) : (
        <div className="wallet-people-list">
          {events.map(event => (
            <details className="wallet-person closed-event" key={event.eventId}>
              <summary className="wallet-person-summary">
                <span className="wallet-person-name">
                  <span className="closed-check" aria-hidden="true"><Icon name="check" size={20} /></span>
                  <span className="wallet-person-info">
                    <strong>{event.eventName}</strong>
                    <small>Settled for you</small>
                  </span>
                </span>
                <span className="wallet-amount wallet-amount--positive">{formatCents(event.netCents)}</span>
              </summary>
              <div className="wallet-person-detail">
                {(peopleByEvent.get(event.eventId) || []).map(person => (
                  <section className="wallet-event" key={person.userId}>
                    <div className="wallet-event-heading">
                      <h3>{person.name}</h3>
                      <strong className="wallet-amount wallet-amount--positive">$0.00</strong>
                    </div>
                    {person.breakdown.map(item => (
                      <div className="wallet-expense-row" key={item.expenseId}>
                        <div>
                          <span>{item.description || 'Expense'}</span>
                          <small>{breakdownLabel(item)}</small>
                        </div>
                        <strong>{signedBalance(item.signedCents)}</strong>
                      </div>
                    ))}
                  </section>
                ))}
                <div className="closed-event-actions">
                  <button className="secondary-button" type="button" onClick={() => onViewEvent(event.eventId, true)}>
                    View event <Icon name="calendar" size={16} />
                  </button>
                </div>
              </div>
            </details>
          ))}
        </div>
      )}
    </section>
  )
}

function ExpenseDashboard({ payments, onViewEvent }) {
  const [balance, setBalance] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refreshVersion, setRefreshVersion] = useState(0)
  const [paymentBusy, setPaymentBusy] = useState(false)
  const [paymentMessage, setPaymentMessage] = useState('')
  const [paymentActionError, setPaymentActionError] = useState('')

  // The dashboard mounts again each time the Expenses tab is opened.
  // Always reload it from the server; no stale cached totals from other events.
  useEffect(() => {
    const controller = new AbortController()
    let inFlight = false

    async function loadDashboard() {
      if (inFlight) return
      inFlight = true
      setLoading(true)
      setError('')

      try {
        const response = await fetch('http://localhost:8080/expenses/balances', {
          credentials: 'include',
          signal: controller.signal
        })

        if (!response.ok) {
          const body = await response.json().catch(() => ({}))
          throw new Error(body.error || `Unable to load balances (${response.status}).`)
        }

        const data = await response.json()
        if (!isBalanceResponse(data, true)) {
          throw new Error('Unexpected balance response. Make sure the backend is updated.')
        }

        if (!controller.signal.aborted) setBalance(data)
      } catch (err) {
        if (!controller.signal.aborted) setError(err.message)
      } finally {
        inFlight = false
        if (!controller.signal.aborted) setLoading(false)
      }
    }

    loadDashboard()
    // Check for newly added expenses as well as payment status changes.
    // A closed event may reopen even when nobody has made a new payment yet.
    const timer = window.setInterval(() => {
      if (!controller.signal.aborted) loadDashboard()
    }, 15000)
    return () => {
      window.clearInterval(timer)
      controller.abort()
    }
  }, [refreshVersion, payments.signature])

  async function sendPaymentRequest(url, body, message) {
    if (paymentBusy) return
    setPaymentBusy(true)
    setPaymentActionError('')
    setPaymentMessage('')
    try {
      const response = await fetch(url, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {})
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.error || 'Unable to update the payment.')
      setPaymentMessage(result.message || message)
    } catch (err) {
      setPaymentActionError(err.message)
    } finally {
      payments.refresh()
      setRefreshVersion(version => version + 1)
      setPaymentBusy(false)
    }
  }

  function recordPayment(person, event) {
    if (event.net >= 0n || pendingPaymentFor(payments.records, event.id, person.userId)) return
    const amount = -event.net
    if (!window.confirm(
      `Have you already paid ${person.name} ${formatCents(amount)} for "${event.name}" outside Hangout? This only records the payment; no money is transferred.`
    )) return

    sendPaymentRequest('http://localhost:8080/settlements', {
      eventId: event.id,
      recipientId: person.userId,
      amountCents: amount.toString()
    }, 'Payment recorded. Awaiting confirmation.')
  }

  function resolvePayment(payment, action) {
    const question = action === 'confirm'
      ? `Confirm that you actually received ${formatCents(payment.amountCents)} from ${payment.payerName}?`
      : action === 'dispute' ? 'Dispute this payment record? It will not change the balance.'
        : 'Cancel your pending payment record? It will not change the balance.'
    if (!window.confirm(question)) return
    sendPaymentRequest(
      `http://localhost:8080/settlements/${encodeURIComponent(payment.id)}/${action}`,
      null,
      'Payment updated.'
    )
  }

  const sections = balance ? partitionFinancialEvents(balance) : {
    openEvents: [], openPeople: [], closedEvents: [], closedPeopleByEvent: new Map()
  }

  return (
    <main className="page wallet-page" id="expenses">
      <section className="hero-section">
        <div>
          <h1>Your expenses</h1>
          <p className="hero-description">
            Track what you owe and what others owe you across all your events.
          </p>
        </div>
        <button
          type="button"
          className="secondary-button"
          disabled={loading}
          onClick={() => {
            payments.refresh()
            setRefreshVersion(version => version + 1)
          }}
        >
          {loading ? 'Loading…' : 'Refresh balances'}
        </button>
      </section>

      {paymentMessage && <p role="status" className="payment-message">{paymentMessage}</p>}
      {paymentActionError && <p role="alert" className="payment-message payment-message--error">{paymentActionError}</p>}

      <PaymentActivity payments={payments} busy={paymentBusy} onAction={resolvePayment} />

      {loading && !balance ? (
        <section className="wallet-notice" role="status">Calculating your balances…</section>
      ) : error ? (
        <section className="wallet-notice" role="alert">
          <strong>Couldn't load your balances.</strong>
          <p>{error}</p>
          <button
            type="button"
            className="secondary-button"
            onClick={() => setRefreshVersion(version => version + 1)}
          >
            Try again
          </button>
        </section>
      ) : balance && (
        <>
          <section className="wallet-summary" aria-label="Overall balances">
            <article className="wallet-metric wallet-metric--positive">
              <span>You are owed</span>
              <strong>{formatCents(balance.owedToYouCents)}</strong>
            </article>
            <article className="wallet-metric wallet-metric--negative">
              <span>You owe</span>
              <strong>{formatCents(balance.youOweCents)}</strong>
            </article>
            <article className="wallet-metric wallet-metric--net">
              <span>Net balance</span>
              <strong>{signedBalance(balance.netCents)}</strong>
              <small>{BigInt(balance.netCents) > 0n
                ? 'Overall, you are owed more'
                : BigInt(balance.netCents) < 0n
                  ? 'Overall, you owe more'
                  : 'Overall balances offset'}</small>
            </article>
          </section>

          <section className="wallet-people">
            <div className="section-heading">
              <h2>Outstanding balances</h2>
              <span className="event-count">
                {sections.openEvents.length} {sections.openEvents.length === 1 ? 'event' : 'events'}
              </span>
            </div>

            {sections.openPeople.length === 0 ? (
              <div className="empty-state">
                <div className="empty-icon" aria-hidden="true"><Icon name="wallet" size={30} /></div>
                <h3>No outstanding shared debts</h3>
                <p>New shared expenses and unpaid balances will appear here.</p>
              </div>
            ) : (
              <div className="wallet-people-list">
                {sections.openPeople.map(person => {
                  const net = BigInt(person.netCents)
                  const events = groupBalanceEvents(person.breakdown)

                  return (
                    <details className="wallet-person" key={person.userId}>
                      <summary className="wallet-person-summary">
                        <span className="wallet-person-name">
                          <Avatar name={person.name} />
                          <span className="wallet-person-info">
                            <strong>{person.name}</strong>
                            <small>{events.length} {events.length === 1 ? 'event' : 'events'} · {person.breakdown.length} {person.breakdown.length === 1 ? 'record' : 'records'}</small>
                          </span>
                        </span>
                        <span className={`wallet-amount wallet-amount--${balanceTone(net)}`}>
                          {net > 0n ? `Owes you ${formatCents(net)}`
                            : net < 0n ? `You owe ${formatCents(net)}` : 'Even'}
                        </span>
                      </summary>

                      <div className="wallet-person-detail">
                        {events.map(event => (
                          <section className="wallet-event" key={event.id} aria-label={event.name}>
                            <div className="wallet-event-heading">
                              <h3><Icon name="calendar" size={16} /> {event.name}</h3>
                              <strong className={`wallet-amount wallet-amount--${balanceTone(event.net)}`}>
                                {signedBalance(event.net)}
                              </strong>
                            </div>
                            {event.expenses.map(item => (
                              <div className="wallet-expense-row" key={item.expenseId}>
                                <div>
                                  <span>{item.description || 'Expense'}</span>
                                  <small>{breakdownLabel(item)}</small>
                                </div>
                                <strong>{signedBalance(item.signedCents)}</strong>
                              </div>
                            ))}
                            {pendingPaymentFor(payments.records, event.id, person.userId) ? (
                              <p className="payment-inline-status">A payment is awaiting confirmation.</p>
                            ) : event.net < 0n ? (
                              <div className="payment-event-action">
                                <button
                                  className="secondary-button"
                                  type="button"
                                  disabled={paymentBusy || loading || !payments.records || !!payments.error}
                                  onClick={() => recordPayment(person, event)}
                                >
                                  Mark {formatCents(event.net)} as paid
                                </button>
                              </div>
                            ) : null}
                            <div className="closed-event-actions">
                              <button className="secondary-button" type="button" onClick={() => onViewEvent(event.id)}>
                                View event <Icon name="calendar" size={16} />
                              </button>
                            </div>
                          </section>
                        ))}
                        <div className="wallet-person-total">
                          <strong>Net with {person.name}</strong>
                          <strong>{signedBalance(net)}</strong>
                        </div>
                      </div>
                    </details>
                  )
                })}
              </div>
            )}
          </section>
          <ClosedEvents
            events={sections.closedEvents}
            peopleByEvent={sections.closedPeopleByEvent}
            onViewEvent={onViewEvent}
          />

          <p className="wallet-note">
            Balances include confirmed payments. To record an external payment, expand a person and choose the specific event you paid for. Pending or disputed payments do not change the balance.
          </p>
        </>
      )}
    </main>
  )
}

function EventBalances({ eventId, expenses, onRefreshExpenses, paymentSignature }) {
  const [balance, setBalance] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refreshVersion, setRefreshVersion] = useState(0)

  // Adding or deleting an expense updates the expenses array and therefore
  // reloads the authoritative balance. Abort requests when leaving an event.
  useEffect(() => {
    const controller = new AbortController()

    async function loadBalances() {
      setLoading(true)
      setError('')
      setBalance(null)

      try {
        const response = await fetch(
          `http://localhost:8080/expenses/event/${encodeURIComponent(eventId)}/balances`,
          { credentials: 'include', signal: controller.signal }
        )

        if (!response.ok) {
          const body = await response.json().catch(() => ({}))
          throw new Error(body.error || `Failed to load balances (${response.status}).`)
        }

        const data = await response.json()
        // Validate the response before formatting any amount.
        if (!isBalanceResponse(data)) {
          throw new Error('Unexpected balance response.')
        }

        if (!controller.signal.aborted) setBalance(data)
      } catch (err) {
        if (!controller.signal.aborted) setError(err.message)
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }

    loadBalances()
    return () => controller.abort()
  }, [eventId, expenses, refreshVersion, paymentSignature])

  const rowStyle = { display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }

  return (
    <section className="invited-section" style={{ marginTop: '16px' }} aria-label="Your event balances">
      <div style={{ ...rowStyle, alignItems: 'center', marginBottom: '10px' }}>
        <p className="invited-label" style={{ margin: 0 }}>Your balances</p>
        {!loading && !error && balance?.eventSummaries?.[0]?.status === 'CLOSED' && (
          <span className="event-settled-label"><Icon name="check" size={14} /> Settled for you</span>
        )}
        <button
          className="secondary-button"
          type="button"
          disabled={loading}
          onClick={() => {
            onRefreshExpenses()
            setRefreshVersion(version => version + 1)
          }}
        >
          Refresh
        </button>
      </div>

      {loading ? (
        <p role="status" className="invited-empty">Calculating balances...</p>
      ) : error ? (
        <p role="alert">{error}</p>
      ) : balance && (
        <>
          <div style={{ border: '1px solid var(--border, #e5e7eb)', borderRadius: '12px', padding: '12px', display: 'grid', gap: '8px' }}>
            <div style={rowStyle}>
              <span>You are owed</span>
              <strong>{formatCents(balance.owedToYouCents)}</strong>
            </div>
            <div style={rowStyle}>
              <span>You owe</span>
              <strong>{formatCents(balance.youOweCents)}</strong>
            </div>
            <div style={{ ...rowStyle, paddingTop: '8px', borderTop: '1px solid var(--border, #e5e7eb)' }}>
              <strong>Net balance</strong>
              <strong>
                {BigInt(balance.netCents) > 0n ? '+' : BigInt(balance.netCents) < 0n ? '−' : ''}
                {formatCents(balance.netCents)}
              </strong>
            </div>
          </div>

          {balance.balances.length === 0 ? (
            <p className="invited-empty" style={{ marginTop: '12px' }}>No shared debts involving you yet.</p>
          ) : (
            <div style={{ display: 'grid', gap: '8px', marginTop: '12px' }}>
              {balance.balances.map(person => {
                const net = BigInt(person.netCents)
                return (
                  <details key={person.userId} style={{ border: '1px solid var(--border, #e5e7eb)', borderRadius: '12px', padding: '12px' }}>
                    <summary style={{ cursor: 'pointer', overflowWrap: 'anywhere' }}>
                      <strong>
                        {net > 0n
                          ? `${person.name} owes you ${formatCents(net)}`
                          : net < 0n
                            ? `You owe ${person.name} ${formatCents(net)}`
                            : `You and ${person.name}: even`}
                      </strong>
                    </summary>
                    <div style={{ display: 'grid', gap: '10px', marginTop: '12px' }}>
                      {person.breakdown.map(item => (
                        <div key={item.expenseId} style={{ ...rowStyle, borderTop: '1px solid var(--border, #e5e7eb)', paddingTop: '8px' }}>
                          <span style={{ overflowWrap: 'anywhere' }}>
                            {item.description}
                            <small style={{ display: 'block' }}>
                              {breakdownLabel(item)}
                            </small>
                          </span>
                          <strong>{BigInt(item.signedCents) > 0n ? '+' : '−'}{formatCents(item.signedCents)}</strong>
                        </div>
                      ))}
                      <div style={rowStyle}>
                        <strong>Net</strong>
                        <strong>{net > 0n ? '+' : net < 0n ? '−' : ''}{formatCents(net)}</strong>
                      </div>
                    </div>
                  </details>
                )
              })}
            </div>
          )}
        </>
      )}
    </section>
  )
}


// Date filtering is based on local calendar dates, not UTC timestamps.
function eventDateKey(date) {
  if (!date || Number.isNaN(date.getTime())) return ''
  return [String(date.getFullYear()).padStart(4, '0'),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')].join('-')
}

function organizeEvents(events, summaries, sortMode, dateFilter, today = new Date()) {
  const todayKey = eventDateKey(today)
  const closedIds = new Set((summaries || [])
    .filter(summary => summary.status === 'CLOSED')
    .map(summary => summary.eventId))

  const filtered = events.filter(event => {
    if (dateFilter === 'all') return true
    const day = eventDateKey(parseEventDate(event.date))
    if (!day) return false
    if (dateFilter === 'today') return day === todayKey
    if (dateFilter === 'upcoming') return day >= todayKey
    if (dateFilter === 'past') return day < todayKey
    return true
  })

  const byName = (a, b) =>
    String(a.name || '').localeCompare(String(b.name || ''), undefined, {
      sensitivity: 'base', numeric: true
    })
  const byDate = (a, b, descending) => {
    const aDay = eventDateKey(parseEventDate(a.date))
    const bDay = eventDateKey(parseEventDate(b.date))
    // Missing dates always sort last.
    if (!aDay || !bDay) return aDay ? -1 : bDay ? 1 : 0
    const compare = `${aDay}T${a.time || ''}`.localeCompare(`${bDay}T${b.time || ''}`)
    return descending ? -compare : compare
  }

  filtered.sort((a, b) => {
    let order
    if (sortMode === 'name-asc' || sortMode === 'name-desc') {
      order = byName(a, b) * (sortMode === 'name-desc' ? -1 : 1) || byDate(a, b, false)
    } else {
      order = byDate(a, b, sortMode === 'date-desc') || byName(a, b)
    }
    return order || String(a.id).localeCompare(String(b.id))
  })

  return {
    active: filtered.filter(event => !closedIds.has(event.id)),
    settled: filtered.filter(event => closedIds.has(event.id))
  }
}

function EventListControls({
  sortMode, setSortMode, statusFilter, onStatusChange, dateFilter, setDateFilter
}) {
  return (
    <div className="event-list-controls" role="group" aria-label="Event filters and sorting">
      <label className="event-list-control">
        <span>Show</span>
        <select value={statusFilter} onChange={event => onStatusChange(event.target.value)}>
          <option value="all">All events</option>
          <option value="active">Active only</option>
          <option value="settled">Settled only</option>
        </select>
      </label>
      <label className="event-list-control">
        <span>Date</span>
        <select value={dateFilter} onChange={event => setDateFilter(event.target.value)}>
          <option value="all">Any date</option>
          <option value="today">Today</option>
          <option value="upcoming">Today and upcoming</option>
          <option value="past">Past dates</option>
        </select>
      </label>
      <label className="event-list-control">
        <span>Sort by</span>
        <select value={sortMode} onChange={event => setSortMode(event.target.value)}>
          <option value="date-asc">Date: earliest first</option>
          <option value="date-desc">Date: latest first</option>
          <option value="name-asc">Name: A–Z</option>
          <option value="name-desc">Name: Z–A</option>
        </select>
      </label>
    </div>
  )
}

// Reuse the same personal financial status that powers the Expenses dashboard.
function useEventFinancialStatus(activeView, events, acceptedInvitations, eventExpenses, paymentSignature, userId) {
  const [summaries, setSummaries] = useState(null)
  const [statusError, setStatusError] = useState('')
  const [refreshVersion, setRefreshVersion] = useState(0)

  useEffect(() => {
    if (activeView !== 'events') return
    const controller = new AbortController()
    let inFlight = false

    async function refreshStatus() {
      if (inFlight || controller.signal.aborted) return
      inFlight = true
      try {
        const response = await fetch('http://localhost:8080/expenses/balances', {
          credentials: 'include',
          signal: controller.signal
        })
        if (!response.ok) {
          const body = await response.json().catch(() => ({}))
          throw new Error(body.error || `Unable to check event settlement status (${response.status}).`)
        }
        const data = await response.json()
        if (!isBalanceResponse(data, true)) {
          throw new Error('Unexpected settlement status response. Install Phase 6.5 backend first.')
        }
        if (!controller.signal.aborted) {
          setSummaries(data.eventSummaries)
          setStatusError('')
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          // Unknown status must never hide an event as "settled."
          setSummaries(null)
          setStatusError(error.message)
        }
      } finally {
        inFlight = false
      }
    }

    refreshStatus()
    const timer = window.setInterval(refreshStatus, 15000)
    window.addEventListener('focus', refreshStatus)
    return () => {
      controller.abort()
      window.clearInterval(timer)
      window.removeEventListener('focus', refreshStatus)
    }
  }, [activeView, events, acceptedInvitations, eventExpenses, paymentSignature, userId, refreshVersion])

  return { summaries, statusError, refresh: () => setRefreshVersion(version => version + 1) }
}

function App() {
  const payments = usePaymentActivity()

  // Spring Boot API
  const API_URL = 'http://localhost:8080/events'

  const [showForm, setShowForm] = useState(false)
  const [activeView, setActiveView] = useState('events')
  const [eventToReveal, setEventToReveal] = useState(null)
  const [showSettledEvents, setShowSettledEvents] = useState(false)
  const [eventSortMode, setEventSortMode] = useState('date-asc')
  const [eventStatusFilter, setEventStatusFilter] = useState('all')
  const [eventDateFilter, setEventDateFilter] = useState('all')

  const [eventName, setEventName] = useState('')
  const [eventDate, setEventDate] = useState('')
  const [eventTime, setEventTime] = useState('')

  const [events, setEvents] = useState([])
  const [acceptedInvitations, setAcceptedInvitations] = useState([])
  const [eventRsvps, setEventRsvps] = useState({})
  const [eventExpenses, setEventExpenses] = useState({})
  const [expenseLoadError, setExpenseLoadError] = useState({})
  const [expenseEvent, setExpenseEvent] = useState(null)
  const [expenseDescription, setExpenseDescription] = useState('')
  const [expenseAmount, setExpenseAmount] = useState('')
  const [expensePaidByUserId, setExpensePaidByUserId] = useState('')
  const [expenseParticipantIds, setExpenseParticipantIds] = useState([])
  const [expenseSaving, setExpenseSaving] = useState(false)
  const [expenseError, setExpenseError] = useState('')
  const [currentUserId, setCurrentUserId] = useState(null)
  const [deletingExpenseId, setDeletingExpenseId] = useState(null)
  const [expenseActionError, setExpenseActionError] = useState({})

  const financialStatus = useEventFinancialStatus(
    activeView, events, acceptedInvitations, eventExpenses, payments.signature, currentUserId
  )
  const previousFinancialSummaries = useRef(null)

  // If a new expense reopens a settled event (including from another browser),
  // refresh the expense list alongside the returned card.
  useEffect(() => {
    if (!financialStatus.summaries) return
    const previous = new Map((previousFinancialSummaries.current || []).map(summary => [summary.eventId, summary.status]))
    previousFinancialSummaries.current = financialStatus.summaries
    for (const summary of financialStatus.summaries) {
      if (previous.get(summary.eventId) === 'CLOSED' && summary.status !== 'CLOSED') {
        fetchEventExpenses(summary.eventId)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [financialStatus.summaries])

  useEffect(() => {
    fetch('http://localhost:8080/auth/me', { credentials: 'include' })
      .then(response => response.ok ? response.json() : null)
      .then(data => setCurrentUserId(data?.id || data?.user?.id || null))
      .catch(error => console.error('Unable to load current user:', error))
  }, [])

  // Real accepted friends loaded from the Friends API
  const [friends, setFriends] = useState([])
  const [friendsLoading, setFriendsLoading] = useState(true)

  const [selectedFriends, setSelectedFriends] = useState([])
  const [selectedFriendIds, setSelectedFriendIds] = useState([])

  // null = creating a new event
  // an ID = editing an existing event
  const [editingEventId, setEditingEventId] = useState(null)


  // ==========================================
  // LOAD EVENTS FROM SPRING BOOT
  // ==========================================

  useEffect(() => {
    fetchEvents()
    fetchAcceptedInvitations()
    fetchFriends()
  }, [])


  async function fetchFriends() {

    setFriendsLoading(true)

    try {

      const response = await fetch('http://localhost:8080/friends', {
        credentials: 'include'
      })

      if (!response.ok) {
        throw new Error('Failed to load friends')
      }

      const data = await response.json()

      setFriends(data)

    } catch (error) {

      console.error('Error loading friends:', error)
      setFriends([])

    } finally {

      setFriendsLoading(false)

    }
  }


  async function fetchEvents() {

    try {

      const response = await fetch(API_URL, {
        credentials: 'include'  
      })

      if (!response.ok) {
        throw new Error('Failed to load events')
      }

      const data = await response.json()

      setEvents(data)
      return Array.isArray(data) ? data : []

    } catch (error) {

      console.error('Error loading events:', error)
      return []

    }
  }


  async function fetchAcceptedInvitations() {

    try {

      const response = await fetch('http://localhost:8080/invitations', {
        credentials: 'include'
      })

      if (!response.ok) {
        throw new Error('Failed to load invitations')
      }

      const data = await response.json()

      const accepted = (data || []).filter(
        invitation => invitation.status === 'ACCEPTED'
      )
      setAcceptedInvitations(accepted)
      return accepted

    } catch (error) {

      console.error('Error loading accepted invitations:', error)
      setAcceptedInvitations([])
      return []

    }
  }


  async function fetchEventRsvps(eventId) {

    try {

      const response = await fetch(
        `http://localhost:8080/invitations/events/${eventId}`,
        {
          credentials: 'include'
        }
      )

      if (!response.ok) {
        throw new Error('Failed to load RSVP list')
      }

      const data = await response.json()

      setEventRsvps((current) => ({
        ...current,
        [eventId]: data || []
      }))

    } catch (error) {

      console.error(`Error loading RSVPs for event ${eventId}:`, error)

    }
  }


  async function fetchEventExpenses(eventId) {
    setExpenseLoadError(current => ({ ...current, [eventId]: '' }))

    try {

      const response = await fetch(
        `http://localhost:8080/expenses/event/${eventId}`,
        {
          credentials: 'include'
        }
      )

      if (!response.ok) {
        throw new Error('Failed to load expenses')
      }

      const data = await response.json()

      setEventExpenses((current) => ({
        ...current,
        [eventId]: data || []
      }))

    } catch (error) {

      console.error(`Error loading expenses for event ${eventId}:`, error)
      setExpenseLoadError(current => ({ ...current, [eventId]: error.message }))

    }
  }


  const hostedEvents = events.map((event) => ({
    ...event,
    participation: 'HOSTING'
  }))

  const goingEvents = acceptedInvitations
    .filter((invitation) => invitation.event)
    .map((invitation) => ({
      ...invitation.event,
      participation: 'GOING',
      host: invitation.sender
    }))

  const yourEvents = [...hostedEvents, ...goingEvents]
    .filter(
      (event, index, allEvents) =>
        index === allEvents.findIndex(
          (candidate) => candidate.id === event.id
        )
    )


  const eventGroups = organizeEvents(
    yourEvents, financialStatus.summaries, eventSortMode, eventDateFilter
  )
  const showActiveGroup = eventStatusFilter !== 'settled'
  const showSettledGroup = eventStatusFilter !== 'active'

  function changeEventStatusFilter(value) {
    setEventStatusFilter(value)
    if (value === 'settled') setShowSettledEvents(true)
  }

  async function openFinancialEvent(eventId, knownSettled = false) {
    if (!yourEvents.some(event => event.id === eventId)) {
      const [hosted, accepted] = await Promise.all([fetchEvents(), fetchAcceptedInvitations()])
      const exists = hosted.some(event => event.id === eventId) ||
        accepted.some(invitation => invitation.event?.id === eventId)
      if (!exists) {
        window.alert('This event is no longer available in your Events list. Refresh and try again.')
        return
      }
    }

    // A dashboard link must reveal the event even if an earlier filter hid it.
    setEventStatusFilter('all')
    setEventDateFilter('all')
    if (knownSettled) setShowSettledEvents(true)
    fetchEventExpenses(eventId)
    fetchEventRsvps(eventId)
    setEventToReveal(eventId)
    setActiveView('events')
  }

  useEffect(() => {
    if (activeView !== 'events' || !eventToReveal) return

    const isSettled = financialStatus.summaries?.some(
      summary => summary.eventId === eventToReveal && summary.status === 'CLOSED'
    )
    if (isSettled && !showSettledEvents) {
      setShowSettledEvents(true)
      return
    }

    const card = document.getElementById(`hangout-event-${eventToReveal}`)
    if (card) {
      card.focus({ preventScroll: true })
      card.scrollIntoView({ block: 'start', behavior: 'auto' })
    } else {
      window.alert('The event could not be opened. Refresh the Events list and try again.')
    }
    setEventToReveal(null)
  }, [activeView, eventToReveal, showSettledEvents, financialStatus.summaries])

  // ==========================================
  // UI ONLY: modal behavior (Esc closes, page doesn't scroll behind it)
  // Calls your existing clearForm(). No data logic.
  // ==========================================

  useEffect(() => {
    if (!showForm) return

    function onKeyDown(e) {
      if (e.key === 'Escape') clearForm()
    }

    window.addEventListener('keydown', onKeyDown)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showForm])


  useEffect(() => {

    yourEvents.forEach((event) => {
      if (!eventRsvps[event.id]) {
        fetchEventRsvps(event.id)
      }

      if (!eventExpenses[event.id]) {
        fetchEventExpenses(event.id)
      }
    })

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, acceptedInvitations])


  // ==========================================
  // FRIEND SELECTION
  // ==========================================

  function toggleFriend(friend) {

    const friendName = friend.name || friend.email

    if (selectedFriendIds.includes(friend.id)) {

      setSelectedFriendIds(
        selectedFriendIds.filter(
          (id) => id !== friend.id
        )
      )

      setSelectedFriends(
        selectedFriends.filter(
          (name) => name !== friendName
        )
      )

    } else {

      setSelectedFriendIds([
        ...selectedFriendIds,
        friend.id
      ])

      setSelectedFriends([
        ...selectedFriends,
        friendName
      ])

    }
  }


  // ==========================================
  // VALIDATION
  // ==========================================

  function eventCheck() {

    if (eventName.trim() === '') {

      alert('Please enter an event name.')
      return false

    }

    if (eventDate === '') {

      alert('Please choose a date.')
      return false

    }

    if (eventTime === '') {

      alert('Please choose a time.')
      return false

    }

    if (selectedFriends.length === 0) {

      alert('Please invite at least one friend.')
      return false

    }

    return true
  }


  async function createInvitations(eventId) {

    const requests = selectedFriendIds.map((receiverId) =>
      fetch(`http://localhost:8080/invitations/events/${eventId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        credentials: 'include',
        body: JSON.stringify({ receiverId })
      })
    )

    const responses = await Promise.all(requests)

    const failed = responses.find((response) => !response.ok)

    if (failed) {
      let errorMessage = 'Event was created, but one or more invitations failed.'

      try {
        const body = await failed.json()
        errorMessage = body.error || errorMessage
      } catch {
        // Keep default message.
      }

      throw new Error(errorMessage)
    }
  }


  // ==========================================
  // CREATE EVENT
  // ==========================================

  async function createEvent() {

    if (!eventCheck()) {
      return
    }

    const newEvent = {
      name: eventName,
      date: eventDate,
      time: eventTime,
      friends: selectedFriends
    }

    try {

      const response = await fetch(API_URL, {

      method: 'POST',

      headers: {
        'Content-Type': 'application/json'
      },

      credentials: 'include',

      body: JSON.stringify(newEvent)

    })

      if (!response.ok) {
        throw new Error('Failed to create event')
      }

      const createdEvent = await response.json()

      await createInvitations(createdEvent.id)

      setEvents([
        ...events,
        createdEvent
      ])

      clearForm()

    } catch (error) {

      console.error('Error creating event:', error)

    }
  }


  // ==========================================
  // DELETE EVENT
  // ==========================================

  async function deleteEvent(idToDelete) {

    try {

      const response = await fetch(
      `${API_URL}/${idToDelete}`,
      {
        method: 'DELETE',
        credentials: 'include'
      }
    )

      if (!response.ok) {
        const body = await response.json().catch(() => ({}))
        throw new Error(body.error || 'Failed to delete event')
      }

      setEvents(
        events.filter(
          (event) =>
            event.id !== idToDelete
        )
      )

    } catch (error) {

      console.error('Error deleting event:', error)
      window.alert(error.message)

    }
  }


  // ==========================================
  // START EDITING EVENT
  // ==========================================

  function startEditEvent(event) {

    setEventName(event.name)

    setEventDate(event.date)

    setEventTime(event.time)

    setSelectedFriends(
      event.friends || []
    )

    setSelectedFriendIds(
      friends
        .filter((friend) =>
          (event.friends || []).includes(friend.name || friend.email)
        )
        .map((friend) => friend.id)
    )

    setEditingEventId(event.id)

    setShowForm(true)
  }


  // ==========================================
  // SAVE EDIT
  // ==========================================

  async function saveEdit() {

    if (!eventCheck()) {
      return
    }

    const updatedEvent = {
      name: eventName,
      date: eventDate,
      time: eventTime,
      friends: selectedFriends
    }

    try {

      const response = await fetch(
      `${API_URL}/${editingEventId}`,
      {

        method: 'PUT',

        headers: {
          'Content-Type': 'application/json'
        },

        credentials: 'include',

        body: JSON.stringify(updatedEvent)

      }
    )

      if (!response.ok) {
        throw new Error('Failed to update event')
      }

      const savedEvent = await response.json()

      setEvents(

        events.map((event) =>

          event.id === editingEventId
            ? savedEvent
            : event

        )

      )

      clearForm()

    } catch (error) {

      console.error('Error updating event:', error)

    }
  }


  // ==========================================
  // CLEAR FORM
  // ==========================================

  function clearForm() {

    setEventName('')

    setEventDate('')

    setEventTime('')

    setSelectedFriends([])
    setSelectedFriendIds([])

    setEditingEventId(null)

    setShowForm(false)
  }


  // ==========================================
  // OPEN CREATE FORM
  // ==========================================

  function openCreateForm() {

    setEventName('')

    setEventDate('')

    setEventTime('')

    setSelectedFriends([])
    setSelectedFriendIds([])

    setEditingEventId(null)

    setShowForm(true)
  }


  // ==========================================
  // ADD EXPENSE
  // ==========================================

  function getExpenseMembers(event) {
    const members = []

    if (event.participation === 'HOSTING') {
      members.push({ id: event.ownerId, name: 'You' })
    } else if (event.host?.id) {
      members.push({
        id: event.host.id,
        name: event.host.name || event.host.email || 'Host'
      })
    }

    ;(eventRsvps[event.id] || [])
      .filter((rsvp) => rsvp.status === 'ACCEPTED' && rsvp.user?.id)
      .forEach((rsvp) => {
        if (!members.some((member) => member.id === rsvp.user.id)) {
          members.push({
            id: rsvp.user.id,
            name: rsvp.user.name || rsvp.user.email || 'Hangout user'
          })
        }
      })

    return members
  }

  function expenseMemberName(event, id) {
    if (id === currentUserId) return 'You'
    const member = getExpenseMembers(event).find(member => member.id === id)
    const guest = (eventRsvps[event.id] || []).find(rsvp => rsvp.user?.id === id)?.user
    return member?.name || guest?.name || guest?.email || 'Former or unknown member'
  }

  async function deleteExpense(eventId, expense) {
    if (deletingExpenseId || !window.confirm(`Delete "${expense.description}"?`)) return
    setDeletingExpenseId(expense.id)
    setExpenseActionError(current => ({ ...current, [eventId]: '' }))
    try {
      const response = await fetch(`http://localhost:8080/expenses/${expense.id}`, {
        method: 'DELETE', credentials: 'include'
      })
      if (!response.ok) {
        const body = await response.json().catch(() => ({}))
        throw new Error(body.error || 'Failed to delete expense.')
      }
      setEventExpenses(current => ({ ...current, [eventId]: (current[eventId] || []).filter(item => item.id !== expense.id) }))
      await fetchEventExpenses(eventId)
    } catch (error) {
      setExpenseActionError(current => ({ ...current, [eventId]: error.message }))
    } finally {
      setDeletingExpenseId(null)
    }
  }

  function openExpenseForm(event) {
    const members = getExpenseMembers(event)
    setExpenseEvent(event)
    setExpenseDescription('')
    setExpenseAmount('')
    setExpensePaidByUserId(members[0]?.id || '')
    setExpenseParticipantIds(members.map((member) => member.id))
    setExpenseError('')
  }

  function closeExpenseForm() {
    if (expenseSaving) return
    setExpenseEvent(null)
    setExpenseDescription('')
    setExpenseAmount('')
    setExpensePaidByUserId('')
    setExpenseParticipantIds([])
    setExpenseError('')
  }

  function toggleExpenseParticipant(userId) {
    setExpenseParticipantIds((current) =>
      current.includes(userId)
        ? current.filter((id) => id !== userId)
        : [...current, userId]
    )
  }

  async function createExpense() {
    if (!expenseEvent) return

    const description = expenseDescription.trim()
    const amount = amountToCents(expenseAmount)

    if (!description || description.length > 255) {
      setExpenseError('Enter an expense description (1–255 characters).')
      return
    }

    if (amount === null || amount <= 0) {
      setExpenseError('Enter a positive amount with at most two decimal places.')
      return
    }

    if (!expensePaidByUserId) {
      setExpenseError('Choose who paid.')
      return
    }

    if (expenseParticipantIds.length === 0) {
      setExpenseError('Choose at least one person to split the expense with.')
      return
    }

    setExpenseSaving(true)
    setExpenseError('')

    try {
      const response = await fetch(
        `http://localhost:8080/expenses/event/${expenseEvent.id}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            description,
            amount: expenseAmount.trim(),
            paidByUserId: expensePaidByUserId,
            participantUserIds: expenseParticipantIds
          })
        }
      )

      if (!response.ok) {
        let message = 'Failed to add expense.'
        try {
          const body = await response.json()
          message = body.error || message
        } catch {
          // Keep default message.
        }
        throw new Error(message)
      }

      const savedExpense = await response.json()
      setEventExpenses(current => ({
        ...current,
        [expenseEvent.id]: [
          savedExpense,
          ...(current[expenseEvent.id] || []).filter(item => item.id !== savedExpense.id)
        ]
      }))
      await fetchEventExpenses(expenseEvent.id)
      setExpenseEvent(null)
      setExpenseDescription('')
      setExpenseAmount('')
      setExpensePaidByUserId('')
      setExpenseParticipantIds([])
      setExpenseError('')
    } catch (error) {
      console.error('Error creating expense:', error)
      setExpenseError(error.message)
    } finally {
      setExpenseSaving(false)
    }
  }

  function renderEventCard(event, isSettled = false) {
    const date = parseEventDate(event.date)
    const when = date ? whenLabel(date) : null

    return (

    <article
      className={isSettled ? "event-card settled-event-card" : "event-card"}
      key={event.id}
      id={`hangout-event-${event.id}`}
      tabIndex={-1}
    >

      <div className="event-card-top">

        {date && (
          <div className="date-badge" aria-hidden="true">
            <span className="date-badge-month">
              {date.toLocaleDateString([], { month: 'short' })}
            </span>
            <span className="date-badge-day">
              {date.getDate()}
            </span>
          </div>
        )}

        <div className="event-card-main">

          <h3>{event.name}</h3>

          <div className="event-meta">

            <span className="meta-row">
              <Icon name="calendar" size={16} />
              {date ? formatLongDate(date) : event.date}
            </span>

            <span className="meta-row">
              <Icon name="clock" size={16} />
              {formatTime(event.time)}
            </span>

          </div>

        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <span className={event.participation === 'HOSTING' ? 'when-pill is-soon' : 'when-pill'}>
            {event.participation === 'HOSTING' ? 'Hosting' : 'Going'}
          </span>

          {isSettled && (
            <span className="event-settled-label">
              <Icon name="check" size={14} /> Settled for you
            </span>
          )}

          {when && (
            <span
              className={
                when.soon
                  ? 'when-pill is-soon'
                  : 'when-pill'
              }
            >
              {when.text}
            </span>
          )}
        </div>

      </div>


      <div className="invited-section">

        <p className="invited-label">
          Who's coming
        </p>

        <div className="friend-list">

          <span className="friend-chip">
            <Avatar
              name={
                event.participation === 'HOSTING'
                  ? 'You'
                  : event.host?.name || event.host?.email || 'Host'
              }
            />
            {event.participation === 'HOSTING'
              ? 'You — Host'
              : `${event.host?.name || event.host?.email || 'Host'} — Host`}
          </span>

          {(eventRsvps[event.id] || []).map((rsvp) => {

            const guestName =
              rsvp.user?.name ||
              rsvp.user?.email ||
              'Hangout user'

            const statusLabel =
              rsvp.status === 'ACCEPTED'
                ? 'Going'
                : rsvp.status === 'DECLINED'
                  ? 'Declined'
                  : 'Pending'

            return (
              <span
                className="friend-chip"
                key={rsvp.invitationId}
              >
                <Avatar name={guestName} />
                {guestName} — {statusLabel}
              </span>
            )
          })}

        </div>

      </div>

      <div
        className="invited-section"
        style={{ marginTop: '16px' }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            marginBottom: '10px'
          }}
        >
          <p className="invited-label" style={{ margin: 0 }}>
            Expenses
          </p>

          <strong>
            {eventExpenses[event.id] ? formatCents((eventExpenses[event.id] || []).reduce(
              (total, expense) => total + BigInt(amountToCents(expense.amount) ?? 0),
              0n
            )) : '—'}
          </strong>
        </div>

        {expenseLoadError[event.id] && (
          <p role="alert">{expenseLoadError[event.id]}. Refresh to try again.</p>
        )}
        {!eventExpenses[event.id] ? (
          !expenseLoadError[event.id] && <p role="status" className="invited-empty">Loading expenses...</p>
        ) : eventExpenses[event.id].length === 0 ? (
          <p className="invited-empty">
            No expenses added yet.
          </p>
        ) : (
          <div style={{ display: 'grid', gap: '8px' }}>
            {(eventExpenses[event.id] || []).map((expense) => (
              <div key={expense.id} style={{ border: '1px solid var(--border, #e5e7eb)', borderRadius: '12px', padding: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                  <strong>{expense.description}</strong>
                  <strong>{formatCents(amountToCents(expense.amount) ?? 0)}</strong>
                </div>
                <p style={{ margin: '6px 0' }}>Paid by {expenseMemberName(event, expense.paidByUserId)}</p>
                {splitExpense(expense.amount, expense.participantUserIds).map(share => (
                  <div key={share.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                    <span>{expenseMemberName(event, share.id)}</span>
                    <span>{formatCents(share.cents)}</span>
                  </div>
                ))}
                {(event.participation === 'HOSTING' || (currentUserId && currentUserId === expense.createdByUserId)) && (
                  <button className="danger-button" type="button" style={{ marginTop: '8px' }} disabled={!!deletingExpenseId} onClick={() => deleteExpense(event.id, expense)}>
                    <Icon name="trash" size={16} /> {deletingExpenseId === expense.id ? 'Deleting...' : 'Delete expense'}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {expenseActionError[event.id] && <p role="alert">{expenseActionError[event.id]}</p>}
        <button
          className="secondary-button"
          type="button"
          disabled={!eventRsvps[event.id]}
          onClick={() => openExpenseForm(event)}
          style={{ marginTop: '12px' }}
        >
          <Icon name="plus" size={16} />
          Add Expense
        </button>
      </div>

      {event.participation === 'HOSTING' && (
        <div className="event-actions">

          <button
            className="secondary-button"
            onClick={() =>
              startEditEvent(event)
            }
            aria-label={`Edit ${event.name}`}
          >
            <Icon name="edit" size={16} />
            Edit
          </button>

          <button
            className="danger-button"
            onClick={() =>
              deleteEvent(event.id)
            }
            aria-label={`Delete ${event.name}`}
          >
            <Icon name="trash" size={16} />
            Delete
          </button>

        </div>
      )}

      <EventBalances
        eventId={event.id}
        expenses={eventExpenses[event.id]}
        onRefreshExpenses={() => fetchEventExpenses(event.id)}
        paymentSignature={payments.signature}
      />

    </article>

    )
  }

  const expenseMembers = expenseEvent ? getExpenseMembers(expenseEvent) : []
  const expenseShares = splitExpense(expenseAmount, expenseParticipantIds)

  // ==========================================
  // USER INTERFACE
  // ==========================================

  return (
    <div className="app">

      {/* NAVIGATION (desktop / tablet) */}
      <nav className="navbar" aria-label="Main">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">H</div>
          <p className="brand-name">Hangout</p>
        </div>

        <div className="nav-links">
          <button
            type="button"
            className="nav-link"
            onClick={() => setActiveView('events')}
            aria-current={activeView === 'events' ? 'page' : undefined}
          >
            <Icon name="calendar" />
            Events
          </button>
          <button
            type="button"
            className="nav-link"
            onClick={() => setActiveView('friends')}
            aria-current={activeView === 'friends' ? 'page' : undefined}
          >
            <Icon name="users" />
            Friends
          </button>
          <button
            type="button"
            className="nav-link"
            onClick={() => setActiveView('invitations')}
            aria-current={activeView === 'invitations' ? 'page' : undefined}
          >
            <Icon name="mail" />
            Invitations
          </button>
          <button
            type="button"
            className="nav-link payment-nav"
            onClick={() => setActiveView('expenses')}
            aria-current={activeView === 'expenses' ? 'page' : undefined}
          >
            <Icon name="wallet" />
            Expenses
            {payments.pendingIncoming > 0 && <span className="payment-badge" aria-label={`${payments.pendingIncoming} incoming payments to confirm`}>{payments.pendingIncoming > 99 ? '99+' : payments.pendingIncoming}</span>}
          </button>
        </div>

        <div className="nav-actions">
          <div className="profile-placeholder" aria-label="Your profile">N</div>
        </div>
      </nav>


      {activeView === 'events' ? (
      <main className="page" id="events">

        {/* HERO */}
        <section className="hero-section">

          <div>
            <h1>Make plans happen.</h1>

            <p className="hero-description">
              Create events, invite your friends, and keep everyone
              on the same page.
            </p>
          </div>

          {!showForm && (
            <button
              className="primary-button"
              onClick={openCreateForm}
            >
              <Icon name="plus" />
              Create event
            </button>
          )}

        </section>


        {/* CREATE / EDIT FORM (modal on desktop, bottom sheet on mobile) */}
        {showForm && (

          <div className="overlay">

            <section
              className="form-card"
              role="dialog"
              aria-modal="true"
              aria-labelledby="form-title"
            >

              <button
                type="button"
                className="form-close"
                onClick={clearForm}
                aria-label="Close"
              >
                <Icon name="close" />
              </button>

              <div className="form-header">
                <h2 id="form-title">
                  {editingEventId === null
                    ? 'Create an event'
                    : 'Edit event'}
                </h2>

                <p>
                  {editingEventId === null
                    ? 'Add the details and choose who you want to invite.'
                    : 'Update the details for this event.'}
                </p>
              </div>


              <div className="form-group">
                <label htmlFor="event-name">
                  Event name
                </label>

                <input
                  id="event-name"
                  type="text"
                  autoFocus
                  placeholder="Dinner, movie night, basketball..."
                  value={eventName}
                  onChange={(e) =>
                    setEventName(e.target.value)
                  }
                />
              </div>


              <div className="date-time-grid">

                <div className="form-group">
                  <label htmlFor="event-date">
                    Date
                  </label>

                  <input
                    id="event-date"
                    type="date"
                    value={eventDate}
                    onChange={(e) =>
                      setEventDate(e.target.value)
                    }
                  />
                </div>


                <div className="form-group">
                  <label htmlFor="event-time">
                    Time
                  </label>

                  <input
                    id="event-time"
                    type="time"
                    value={eventTime}
                    onChange={(e) =>
                      setEventTime(e.target.value)
                    }
                  />
                </div>

              </div>


              <div className="form-group">

                <p className="form-label" id="invite-label">
                  Invite friends
                </p>

                <div
                  className="friend-options"
                  role="group"
                  aria-labelledby="invite-label"
                >

                  {friendsLoading ? (

                    <p className="invited-empty">
                      Loading friends...
                    </p>

                  ) : friends.length === 0 ? (

                    <p className="invited-empty">
                      No friends yet. Add and accept a friend from the Friends page first.
                    </p>

                  ) : (

                    friends.map((friend) => {

                      const friendName = friend.name || friend.email

                      return (
                        <label
                          className="friend-option"
                          key={friend.id}
                        >

                          <input
                            type="checkbox"
                            checked={
                              selectedFriendIds.includes(friend.id)
                            }
                            onChange={() =>
                              toggleFriend(friend)
                            }
                          />

                          <Avatar name={friendName} />

                          <span>{friendName}</span>

                          <span className="check">
                            <Icon name="check" size={16} />
                          </span>

                        </label>
                      )
                    })

                  )}

                </div>

              </div>


              <div className="form-actions">

                {editingEventId === null ? (

                  <button
                    className="primary-button"
                    onClick={createEvent}
                  >
                    Create event
                  </button>

                ) : (

                  <button
                    className="primary-button"
                    onClick={saveEdit}
                  >
                    Save changes
                  </button>

                )}

                <button
                  className="secondary-button"
                  onClick={clearForm}
                >
                  Cancel
                </button>

              </div>

            </section>

          </div>

        )}


        {/* EVENTS */}
        <section aria-labelledby="events-title">
          <div className="section-heading">
            <h2 id="events-title">Your events</h2>
            <span className="event-count">
              {yourEvents.length} {yourEvents.length === 1 ? 'event' : 'events'}
            </span>
          </div>

          <EventListControls
            sortMode={eventSortMode}
            setSortMode={setEventSortMode}
            statusFilter={eventStatusFilter}
            onStatusChange={changeEventStatusFilter}
            dateFilter={eventDateFilter}
            setDateFilter={setEventDateFilter}
          />

          {financialStatus.statusError ? (
            <div className="event-status-notice" role="alert">
              <span>Couldn't verify settlement status. Events with unknown status remain active. {financialStatus.statusError}</span>
              <button type="button" className="secondary-button" onClick={financialStatus.refresh}>Retry</button>
            </div>
          ) : !financialStatus.summaries ? (
            <p className="event-status-notice" role="status">Checking settlement status…</p>
          ) : null}

          {yourEvents.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon" aria-hidden="true"><Icon name="calendar" size={32} /></div>
              <h3>No events yet</h3>
              <p>Create your first event and start making plans.</p>
              {!showForm && (
                <button className="primary-button" onClick={openCreateForm}>
                  <Icon name="plus" /> Create your first event
                </button>
              )}
            </div>
          ) : (
            <>
              {showActiveGroup && (
                <section className="event-list-group" aria-labelledby="active-events-title">
                  <div className="section-heading">
                    <h3 id="active-events-title">Active events</h3>
                    <span className="event-count">{eventGroups.active.length}</span>
                  </div>
                  {eventGroups.active.length ? (
                    <div className="events-grid">
                      {eventGroups.active.map(event => renderEventCard(event))}
                    </div>
                  ) : (
                    <p className="event-list-empty">No active events match your filters.</p>
                  )}
                </section>
              )}

              {showSettledGroup && (
                <section className="settled-events-section" aria-labelledby="settled-events-title">
                  <div className="section-heading">
                    <h3 id="settled-events-title">Settled events</h3>
                    <span className="event-count">{eventGroups.settled.length}</span>
                  </div>
                  {eventGroups.settled.length ? (
                    <>
                      <button
                        className="settled-events-toggle"
                        type="button"
                        aria-expanded={showSettledEvents}
                        aria-controls="settled-event-content"
                        onClick={() => setShowSettledEvents(open => !open)}
                      >
                        <span className="settled-events-toggle-label">
                          <span className="settled-events-icon"><Icon name="check" size={20} /></span>
                          <span>
                            <strong>{showSettledEvents ? 'Hide' : 'Show'} {eventGroups.settled.length} settled {eventGroups.settled.length === 1 ? 'event' : 'events'}</strong>
                            <small>Settled for you</small>
                          </span>
                        </span>
                        <span className="settled-events-chevron" aria-hidden="true" />
                      </button>
                      <div id="settled-event-content" className="settled-event-content" hidden={!showSettledEvents}>
                        {showSettledEvents && (
                          <div className="events-grid">
                            {eventGroups.settled.map(event => renderEventCard(event, true))}
                          </div>
                        )}
                      </div>
                    </>
                  ) : (
                    <p className="event-list-empty">
                      {financialStatus.summaries ? 'No settled events match your filters.' : 'Settlement status is not available yet.'}
                    </p>
                  )}
                </section>
              )}
            </>
          )}
        </section>

      </main>
      ) : activeView === 'friends' ? (
        <FriendsPanel />
      ) : activeView === 'expenses' ? (
        <ExpenseDashboard payments={payments} onViewEvent={openFinancialEvent} />
      ) : (
        <InvitationsPanel />
      )}


      {expenseEvent && (
        <div className="overlay">
          <section className="form-card" role="dialog" aria-modal="true" aria-labelledby="expense-form-title">
            <button type="button" className="form-close" onClick={closeExpenseForm} aria-label="Close" disabled={expenseSaving}>
              <Icon name="close" />
            </button>

            <div className="form-header">
              <h2 id="expense-form-title">Add expense</h2>
              <p>Add a shared expense for {expenseEvent.name}.</p>
            </div>

            <div className="form-group">
              <label htmlFor="expense-description">Description</label>
              <input
                id="expense-description"
                type="text"
                autoFocus
                placeholder="Dinner, tickets, Uber..."
                maxLength={255}
                value={expenseDescription}
                onChange={(e) => setExpenseDescription(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label htmlFor="expense-amount">Amount</label>
              <input
                id="expense-amount"
                type="number"
                min="0.01"
                step="0.01"
                inputMode="decimal"
                placeholder="0.00"
                value={expenseAmount}
                onChange={(e) => setExpenseAmount(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label htmlFor="expense-payer">Paid by</label>
              <select
                id="expense-payer"
                value={expensePaidByUserId}
                onChange={(e) => setExpensePaidByUserId(e.target.value)}
              >
                {expenseMembers.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <p className="form-label" id="expense-participants-label">Split between</p>
              <div className="friend-options" role="group" aria-labelledby="expense-participants-label">
                {expenseMembers.map((member) => (
                  <label className="friend-option" key={member.id}>
                    <input
                      type="checkbox"
                      checked={expenseParticipantIds.includes(member.id)}
                      onChange={() => toggleExpenseParticipant(member.id)}
                    />
                    <Avatar name={member.name} />
                    <span>{member.name}</span>
                    <span className="check"><Icon name="check" size={16} /></span>
                  </label>
                ))}
              </div>
            </div>

            <div style={{ padding: '14px 16px', border: '1px solid var(--border, #e5e7eb)', borderRadius: '14px', marginBottom: '16px' }}>
              <span style={{ opacity: 0.7 }}>Equal split</span>
              {expenseShares.length ? expenseShares.map(share => (
                <div key={share.id} style={{ display: 'flex', justifyContent: 'space-between', marginTop: '4px' }}>
                  <span>{expenseMemberName(expenseEvent, share.id)}</span>
                  <strong>{formatCents(share.cents)}</strong>
                </div>
              )) : <p>Enter an amount and select participants.</p>}
            </div>

            {expenseError && <p role="alert" style={{ marginBottom: '16px' }}>{expenseError}</p>}

            <div className="form-actions">
              <button className="primary-button" type="button" onClick={createExpense} disabled={expenseSaving}>
                {expenseSaving ? 'Adding...' : 'Add expense'}
              </button>
              <button className="secondary-button" type="button" onClick={closeExpenseForm} disabled={expenseSaving}>
                Cancel
              </button>
            </div>
          </section>
        </div>
      )}


      {/* MOBILE TAB BAR */}
      <nav className="tabbar" aria-label="Main">
        <button
          type="button"
          className="tab"
          onClick={() => setActiveView('events')}
          aria-current={activeView === 'events' ? 'page' : undefined}
        >
          <Icon name="calendar" size={22} />
          Events
        </button>

        <button
          type="button"
          className="tab"
          onClick={() => setActiveView('friends')}
          aria-current={activeView === 'friends' ? 'page' : undefined}
        >
          <Icon name="users" size={22} />
          Friends
        </button>

        <button
          type="button"
          className="tab"
          onClick={() => setActiveView('invitations')}
          aria-current={activeView === 'invitations' ? 'page' : undefined}
        >
          <Icon name="mail" size={22} />
          Invites
        </button>

        <button
          type="button"
          className="tab tab-create"
          onClick={() => {
            setActiveView('events')
            openCreateForm()
          }}
          aria-label="Create event"
        >
          <Icon name="plus" size={26} />
        </button>

        <button
          type="button"
          className="tab payment-nav"
          onClick={() => setActiveView('expenses')}
          aria-current={activeView === 'expenses' ? 'page' : undefined}
        >
          <Icon name="wallet" size={22} />
          Expenses
          {payments.pendingIncoming > 0 && <span className="payment-badge" aria-label={`${payments.pendingIncoming} incoming payments to confirm`}>{payments.pendingIncoming > 99 ? '99+' : payments.pendingIncoming}</span>}
        </button>
      </nav>

    </div>
  )
}


export default App
