import { useState, useEffect } from 'react'
import { format, addMonths } from 'date-fns'
import { list_accounts, list_all_transactions } from '../lib/money'
import { statement_close_date } from '../lib/finance'
import type { CreditCard } from '../lib/types'

export interface BillingReminder {
  card_id:    string
  card_name:  string
  close_date: string
}

function dismissed_key(card_id: string, close: string): string {
  return `sc_bill_dismissed_${card_id}_${close}`
}

// Checks on mount whether today is a statement close date for any CC that has
// no expense transactions in that cycle. Returns reminders + a dismiss fn.
export function useBillingReminders(): {
  reminders: BillingReminder[]
  dismiss: (card_id: string, close_date: string) => void
} {
  const [reminders, set_reminders] = useState<BillingReminder[]>([])

  useEffect(() => {
    const today = format(new Date(), 'yyyy-MM-dd')

    async function check() {
      const [accounts, txns] = await Promise.all([
        list_accounts(),
        list_all_transactions(),
      ])
      const result: BillingReminder[] = []

      for (const acc of accounts) {
        if (acc.deletedAt || acc.type !== 'credit_card') continue
        const card      = acc as CreditCard
        const close     = statement_close_date(today, card.statementDay)

        // Only trigger on the actual close date
        if (close !== today) continue

        // Skip if the user already dismissed this cycle's reminder
        if (localStorage.getItem(dismissed_key(card.id, close))) continue

        // Check for expense transactions in this billing cycle
        const prev_close = addMonths(new Date(close), -1).toISOString().slice(0, 10)
        const has_txns   = txns.some(
          t => t.accountId === card.id && t.type === 'expense' &&
               t.date > prev_close && t.date <= close,
        )

        if (!has_txns) {
          result.push({ card_id: card.id, card_name: card.name, close_date: close })
        }
      }

      set_reminders(result)
    }

    void check()
  }, [])

  function dismiss(card_id: string, close_date: string) {
    localStorage.setItem(dismissed_key(card_id, close_date), '1')
    set_reminders(prev =>
      prev.filter(r => !(r.card_id === card_id && r.close_date === close_date)),
    )
  }

  return { reminders, dismiss }
}
