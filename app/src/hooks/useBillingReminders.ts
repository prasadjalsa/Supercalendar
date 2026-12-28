import { useState, useEffect } from 'react'
import { format } from 'date-fns'
import { list_accounts } from '../lib/money'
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

// Fires on mount when today is a CC statement close date and the user hasn't
// entered the statement amount for this cycle yet (lastStatementCloseDate !== today).
export function useBillingReminders(): {
  reminders: BillingReminder[]
  dismiss: (card_id: string, close_date: string) => void
} {
  const [reminders, set_reminders] = useState<BillingReminder[]>([])

  useEffect(() => {
    const today = format(new Date(), 'yyyy-MM-dd')

    async function check() {
      const accounts = await list_accounts()
      const result: BillingReminder[] = []

      for (const acc of accounts) {
        if (acc.deletedAt || acc.type !== 'credit_card') continue
        const card  = acc as CreditCard
        const close = statement_close_date(today, card.statementDay)

        if (close !== today) continue
        if (localStorage.getItem(dismissed_key(card.id, close))) continue
        // Already entered this cycle's statement
        if (card.lastStatementCloseDate === today) continue

        result.push({ card_id: card.id, card_name: card.name, close_date: close })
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
