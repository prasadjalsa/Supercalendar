import type { BillingReminder } from '../hooks/useBillingReminders'

interface Props {
  reminders: BillingReminder[]
  onDismiss: (card_id: string, close_date: string) => void
}

export function BillingReminderBanner({ reminders, onDismiss }: Props) {
  if (reminders.length === 0) return null

  return (
    <>
      {reminders.map(r => (
        <div
          key={r.card_id}
          className="flex items-center justify-between gap-3 px-4 py-2 bg-amber-50 border-b border-amber-200"
        >
          <p className="text-xs text-amber-900 flex-1">
            <span className="font-semibold">{r.card_name}</span> statement closes today — add transactions to track your bill
          </p>
          <button
            onClick={() => onDismiss(r.card_id, r.close_date)}
            className="text-xs font-medium text-amber-700 flex-shrink-0"
          >
            Dismiss
          </button>
        </div>
      ))}
    </>
  )
}
