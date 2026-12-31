import { useState } from 'react'

const MAX_CENTS = 999999999999n
const PERCENT_TOTAL = 10000n

// Convert decimal text into integer units
function toUnits(value) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(
    String(value ?? '').trim()
  )

  if (!match) return null

  const units =
    BigInt(match[1]) * 100n +
    BigInt((match[2] || '').padEnd(2, '0'))

  return units <= MAX_CENTS ? units : null
}

function decimalText(units) {
  return `${units / 100n}.${String(units % 100n).padStart(2, '0')}`
}

function money(cents) {
  return '$' + decimalText(BigInt(cents))
}

function failed(error) {
  return {
    error,
    shares: [],
    customValues: {}
  }
}

// ==========================================
// CALCULATE SPLIT PREVIEW
// ==========================================

export function calculateSplit(
  amount,
  participantIds,
  splitType,
  values = {}
) {
  const total = toUnits(amount)

  if (total === null || total <= 0n) {
    return failed(
      'Enter a positive amount with up to two decimal places.'
    )
  }

  const ids = [...new Set(participantIds)].sort()

  if (!ids.length || ids.length !== participantIds.length) {
    return failed(
      'Select at least one participant without duplicates.'
    )
  }

  // EQUAL SPLIT
  if (splitType === 'EQUAL') {
    const count = BigInt(ids.length)
    const base = total / count
    const remainder = total % count

    return {
      error: '',
      shares: ids.map((id, index) => ({
        id,
        cents: base + (
          BigInt(index) < remainder ? 1n : 0n
        )
      })),
      customValues: {}
    }
  }

  if (!['EXACT', 'PERCENTAGE'].includes(splitType)) {
    return failed('Unknown split method.')
  }

  const allocations = []
  const customValues = {}
  let assigned = 0n

  const expected =
    splitType === 'EXACT' ? total : PERCENT_TOTAL

  for (const id of ids) {
    const units = toUnits(values[id])

    if (units === null || units > expected) {
      return failed(
        'Enter a valid value for every participant (zero is allowed).'
      )
    }

    customValues[id] = decimalText(units)
    assigned += units

    allocations.push({ id, units })
  }

  if (assigned !== expected) {
    return failed(
      splitType === 'EXACT'
        ? 'Exact amounts must add up to the expense total.'
        : 'Percentages must add up to 100%.'
    )
  }

  // EXACT AMOUNT SPLIT
  if (splitType === 'EXACT') {
    return {
      error: '',
      shares: allocations.map(({ id, units }) => ({
        id,
        cents: units
      })),
      customValues
    }
  }

  // PERCENTAGE SPLIT
  const shares = allocations.map(({ id, units }) => {
    const numerator = total * units

    return {
      id,
      cents: numerator / PERCENT_TOTAL,
      remainder: numerator % PERCENT_TOTAL
    }
  })

  const remaining =
    total - shares.reduce(
      (sum, share) => sum + share.cents,
      0n
    )

  // Allocate leftover pennies using the largest remainder
  const order = [...shares].sort((a, b) => {
    if (a.remainder !== b.remainder) {
      return a.remainder > b.remainder ? -1 : 1
    }

    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })

  for (let i = 0; i < Number(remaining); i++) {
    order[i].cents += 1n
  }

  return {
    error: '',
    shares: shares.map(({ id, cents }) => ({
      id,
      cents
    })),
    customValues
  }
}

function splitLabel(type) {
  return type === 'EXACT'
    ? 'Exact amounts'
    : type === 'PERCENTAGE'
      ? 'Percentage split'
      : 'Equal split'
}

// ==========================================
// READ SAVED SHARES FROM BACKEND
// ==========================================

export function readSavedShares(expense) {
  const type = expense.splitType ?? 'EQUAL'
  const total = toUnits(expense.amount)

  const ids = [
    ...new Set(expense.participantUserIds || [])
  ].sort()

  if (
    !['EQUAL', 'EXACT', 'PERCENTAGE'].includes(type) ||
    total === null ||
    total <= 0n ||
    !ids.length
  ) {
    return failed('Invalid expense data.')
  }

  const stored = expense.shareCents

  // Compatibility with older equal-split expenses
  if (stored == null) {
    return type === 'EQUAL'
      ? calculateSplit(expense.amount, ids, 'EQUAL')
      : failed('Saved custom shares are missing. Refresh the event.')
  }

  if (
    typeof stored !== 'object' ||
    Array.isArray(stored) ||
    Object.keys(stored).length !== ids.length ||
    !ids.every(id => Object.hasOwn(stored, id))
  ) {
    return failed('Saved shares do not match the expense.')
  }

  const shares = []
  let sum = 0n

  for (const id of ids) {
    const value = stored[id]

    if (!Number.isSafeInteger(value) || value < 0) {
      return failed('Invalid saved share.')
    }

    const cents = BigInt(value)

    shares.push({ id, cents })
    sum += cents
  }

  if (sum !== total) {
    return failed('Saved shares do not match the total.')
  }

  return {
    error: '',
    shares
  }
}

// ==========================================
// DISPLAY SAVED EXPENSE BREAKDOWN
// ==========================================

export function StoredExpenseShares({
  expense,
  memberName
}) {
  const { shares, error } = readSavedShares(expense)

  return (
    <div>
      <small>{splitLabel(expense.splitType)}</small>

      {error ? (
        <p role="alert">{error}</p>
      ) : (
        shares.map(share => (
          <div
            key={share.id}
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              gap: '8px'
            }}
          >
            <span>{memberName(share.id)}</span>
            <span>{money(share.cents)}</span>
          </div>
        ))
      )}
    </div>
  )
}

// ==========================================
// ADD EXPENSE FORM
// ==========================================

export default function ExpenseForm({
  event,
  members,
  onSave,
  onClose,
  Avatar,
  Icon
}) {
  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState('')

  const [payerId, setPayerId] = useState(
    members[0]?.id || ''
  )

  const [participantIds, setParticipantIds] = useState(
    members.map(m => m.id)
  )

  const [splitType, setSplitType] = useState('EQUAL')
  const [values, setValues] = useState({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const preview = calculateSplit(
    amount,
    participantIds,
    splitType,
    values
  )

  const selectedMembers = members.filter(
    m => participantIds.includes(m.id)
  )

  const memberName = id =>
    members.find(m => m.id === id)?.name ||
    'Hangout user'

  function toggleParticipant(id) {
    setParticipantIds(current =>
      current.includes(id)
        ? current.filter(userId => userId !== id)
        : [...current, id]
    )

    setError('')
  }

  function changeSplitType(type) {
    setSplitType(type)
    setValues({})
    setError('')
  }

  // SUBMIT EXPENSE
  async function submit(e) {
    e.preventDefault()

    if (saving) return

    if (
      !description.trim() ||
      description.trim().length > 255
    ) {
      setError(
        'Enter an expense description (1–255 characters).'
      )
      return
    }

    if (
      !members.some(m => m.id === payerId) ||
      !participantIds.every(
        id => members.some(m => m.id === id)
      )
    ) {
      setError('Choose a valid payer and participants.')
      return
    }

    if (preview.error) {
      setError(preview.error)
      return
    }

    setSaving(true)
    setError('')

    try {
      await onSave(event.id, {
        description: description.trim(),
        amount: amount.trim(),
        paidByUserId: payerId,
        participantUserIds: participantIds,
        splitType,
        customValues: preview.customValues
      })

      onClose()

    } catch (err) {
      setError(err.message || 'Failed to add expense.')
      setSaving(false)
    }
  }

  return (
    <div className="overlay">
      <section
        className="form-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="expense-form-title"
      >
        <button
          type="button"
          className="form-close"
          onClick={onClose}
          aria-label="Close"
          disabled={saving}
        >
          <Icon name="close" />
        </button>

        <div className="form-header">
          <h2 id="expense-form-title">Add expense</h2>
          <p>Add a shared expense for {event.name}.</p>
        </div>

        <form onSubmit={submit} noValidate>

          {/* DESCRIPTION */}
          <div className="form-group">
            <label htmlFor="expense-description">
              Description
            </label>

            <input
              id="expense-description"
              type="text"
              autoFocus
              maxLength={255}
              placeholder="Dinner, tickets, Uber..."
              value={description}
              disabled={saving}
              onChange={e => setDescription(e.target.value)}
            />
          </div>

          {/* AMOUNT */}
          <div className="form-group">
            <label htmlFor="expense-amount">
              Amount
            </label>

            <input
              id="expense-amount"
              type="text"
              inputMode="decimal"
              placeholder="0.00"
              maxLength={18}
              value={amount}
              disabled={saving}
              onChange={e => setAmount(e.target.value)}
            />
          </div>

          {/* PAYER */}
          <div className="form-group">
            <label htmlFor="expense-payer">
              Paid by
            </label>

            <select
              id="expense-payer"
              value={payerId}
              disabled={saving}
              onChange={e => setPayerId(e.target.value)}
            >
              {members.map(member => (
                <option
                  key={member.id}
                  value={member.id}
                >
                  {member.name}
                </option>
              ))}
            </select>
          </div>

          {/* PARTICIPANTS */}
          <div className="form-group">

            <p
              className="form-label"
              id="expense-participants-label"
            >
              Split between
            </p>

            <div
              className="friend-options"
              role="group"
              aria-labelledby="expense-participants-label"
            >
              {members.map(member => (
                <label
                  className="friend-option"
                  key={member.id}
                >
                  <input
                    type="checkbox"
                    checked={participantIds.includes(member.id)}
                    disabled={saving}
                    onChange={() => toggleParticipant(member.id)}
                  />

                  <Avatar name={member.name} />

                  <span>{member.name}</span>

                  <span className="check">
                    <Icon name="check" size={16} />
                  </span>
                </label>
              ))}
            </div>

          </div>

          {/* NEW: SPLIT METHOD */}
          <div className="form-group">

            <label htmlFor="expense-split-type">
              Split method
            </label>

            <select
              id="expense-split-type"
              value={splitType}
              disabled={saving}
              onChange={e => changeSplitType(e.target.value)}
            >
              <option value="EQUAL">
                Equal split
              </option>

              <option value="EXACT">
                Exact amounts
              </option>

              <option value="PERCENTAGE">
                Percentages
              </option>
            </select>

          </div>

          {/* NEW: CUSTOM SPLIT VALUES */}
          {splitType !== 'EQUAL' && (
            <div className="form-group">

              <p className="form-label">
                {splitType === 'EXACT'
                  ? 'Enter each share ($)'
                  : 'Enter each share (%)'}
              </p>

              {selectedMembers.map(member => (
                <div
                  key={member.id}
                  style={{
                    display: 'grid',
                    gridTemplateColumns:
                      '1fr minmax(100px, 130px)',
                    alignItems: 'center',
                    gap: '12px',
                    marginBottom: '8px'
                  }}
                >
                  <label htmlFor={`share-${member.id}`}>
                    {member.name}
                  </label>

                  <input
                    id={`share-${member.id}`}
                    type="text"
                    inputMode="decimal"
                    placeholder="0.00"
                    maxLength={18}
                    disabled={saving}
                    value={values[member.id] ?? ''}
                    onChange={e =>
                      setValues(current => ({
                        ...current,
                        [member.id]: e.target.value
                      }))
                    }
                  />
                </div>
              ))}

            </div>
          )}

          {/* LIVE PREVIEW */}
          <div
            aria-live="polite"
            style={{
              padding: '14px 16px',
              border: '1px solid var(--border, #e5e7eb)',
              borderRadius: '14px',
              marginBottom: '16px'
            }}
          >
            <strong>Split preview</strong>

            {preview.error ? (
              <p>{preview.error}</p>
            ) : (
              <>
                {preview.shares.map(share => (
                  <div
                    key={share.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: '8px',
                      marginTop: '6px'
                    }}
                  >
                    <span>{memberName(share.id)}</span>
                    <strong>{money(share.cents)}</strong>
                  </div>
                ))}

                <hr />

                <strong>
                  Total: {money(toUnits(amount))}
                </strong>
              </>
            )}
          </div>

          {error && <p role="alert">{error}</p>}

          <div className="form-actions">
            <button
              className="primary-button"
              type="submit"
              disabled={saving}
            >
              {saving ? 'Adding...' : 'Add expense'}
            </button>

            <button
              className="secondary-button"
              type="button"
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </button>
          </div>

        </form>
      </section>
    </div>
  )
}