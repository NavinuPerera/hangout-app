import { useId, useState } from 'react'

// Always calculate in integer cents to avoid floating-point rounding.
export function parsePaymentAmount(text) {
  const match = /^(\d{1,17})(?:\.(\d{1,2}))?$/.exec(text.trim())
  if (!match) return null
  return BigInt(match[1]) * 100n +
    BigInt((match[2] || '').padEnd(2, '0'))
}

function toDecimal(cents) {
  return `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`
}

export default function PartialPaymentForm({
  outstandingCents, disabled, onRecord, formatCents
}) {
  const inputId = useId()
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const cents = parsePaymentAmount(amount)
  const valid = cents !== null && cents > 0n &&
    cents <= outstandingCents && cents <= 9223372036854775807n
  const busy = disabled || submitting

  async function submitPayment(e) {
    e.preventDefault()
    if (!valid || busy) return

    setSubmitting(true)
    try {
      const success = await onRecord(cents)
      if (success) {
        setAmount('')
        setOpen(false)
      }
    } finally {
      setSubmitting(false)
    }
  }

  if (!open) {
    return (
      <div className="payment-event-action">
        <button
          type="button"
          className="secondary-button"
          disabled={busy}
          onClick={() => {
            setAmount(toDecimal(outstandingCents))
            setOpen(true)
          }}
        >
          Record payment
        </button>
      </div>
    )
  }

  return (
    <form onSubmit={submitPayment} className="form-group">
      <label htmlFor={inputId}>Amount already paid ($)</label>
      <input
        id={inputId}
        type="text"
        inputMode="decimal"
        value={amount}
        onChange={e => setAmount(e.target.value)}
        disabled={submitting}
        aria-invalid={!valid}
        autoComplete="off"
      />

      <small>Outstanding: {formatCents(outstandingCents)}</small>

      {valid ? (
        <small>
          Remaining after confirmation: {formatCents(outstandingCents - cents)}
        </small>
      ) : (
        <p role="alert">Enter a positive amount no greater than the outstanding balance, with up to two decimal places.</p>
      )}

      <div className="payment-event-action">
        <button
          className="secondary-button"
          type="button"
          disabled={submitting}
          onClick={() => setOpen(false)}
        >
          Cancel
        </button>
        <button className="primary-button" type="submit" disabled={!valid || busy}>
          {submitting ? 'Recording…' : 'Mark as paid'}
        </button>
      </div>
    </form>
  )
}
