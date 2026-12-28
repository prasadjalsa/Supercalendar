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
          className="flex items-center justify-between gap-3 px-4 py-2 bg-amber-50 dark:bg-amber-900/30 border-b border-amber-200 dark:border-amber-700"
        >
          <p className="text-xs text-amber-900 dark:text-amber-200 flex-1">
            <span className="font-semibold">{r.card_name}</span> statement closes today — add transactions to track your bill
          </p>
          <button
            onClick={() => onDismiss(r.card_id, r.close_date)}
            className="text-xs font-medium text-amber-700 dark:text-amber-300 flex-shrink-0"
          >
            Dismiss
          </button>
        </div>
      ))}
    </>
  )
}
