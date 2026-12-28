import { useState } from 'react'
import Decimal from 'decimal.js'
import { newRecord } from '../lib/db'
import { save_card_emi, save_transaction } from '../lib/money'
import { card_emi_installment, statement_close_date } from '../lib/finance'
import { useSettings } from '../hooks/useSettings'
import type { CardEMI, CreditCard, Transaction } from '../lib/types'

interface CardEMIFormProps {
  transaction: Transaction
  card: CreditCard
  initial?: CardEMI | null
  onSave: () => void
  onClose: () => void
  onDelete?: () => Promise<void>
}

export function CardEMIForm({ transaction, card, initial, onSave, onClose, onDelete }: CardEMIFormProps) {
  const is_edit = !!initial
  const settings = useSettings()

  const start_close = statement_close_date(transaction.date, card.statementDay)

  const [principal,      set_principal]      = useState(initial?.principal ?? transaction.amount)
  const [interest_rate,  set_interest_rate]  = useState(initial?.interestRate ?? '')
  const [rate_type,      set_rate_type]      = useState<'flat' | 'reducing'>(initial?.rateType ?? 'flat')
  const [processing_fee, set_processing_fee] = useState(initial?.processingFee ?? '0')
  const [gst,            set_gst]            = useState(initial?.gst ?? '0')
  const [tenure,         set_tenure]         = useState(String(initial?.tenureMonths ?? ''))

  const [error,          set_error]          = useState('')
  const [saving,         set_saving]         = useState(false)
  const [deleting,       set_deleting]       = useState(false)
  const [confirm_delete, set_confirm_delete] = useState(false)

  // Build a draft CardEMI to show the live installment preview
  const preview_emi: CardEMI | null = (() => {
    const p = parseFloat(principal)
    const r = parseFloat(interest_rate)
    const n = parseInt(tenure)
    if (!p || !r || !n) return null
    return {
      id: '', createdAt: '', updatedAt: '', deletedAt: null, schemaVersion: 1,
      cardId: card.id,
      sourceTransactionId: transaction.id,
      principal: String(p),
      interestRate: String(r),
      rateType: rate_type,
      processingFee: processing_fee || '0',
      gst: gst || '0',
      tenureMonths: n,
      startStatementCloseDate: start_close,
      installmentAmount: '0',
      status: 'active',
    }
  })()

  const installment_preview = preview_emi
    ? card_emi_installment(preview_emi).toDecimalPlaces(2).toString()
    : null

  async function handle_save() {
    const p = parseFloat(principal)
    if (!p || p <= 0) { set_error('Enter a valid principal.'); return }
    if (!parseFloat(interest_rate)) { set_error('Enter a valid monthly interest rate.'); return }
    const n = parseInt(tenure)
    if (!n || n <= 0) { set_error('Enter a valid tenure in months.'); return }
    set_error('')
    set_saving(true)
    try {
      const draft: CardEMI = {
        id: '', createdAt: '', updatedAt: '', deletedAt: null, schemaVersion: 1,
        cardId: card.id,
        sourceTransactionId: transaction.id,
        principal: String(p),
        interestRate: interest_rate,
        rateType: rate_type,
        processingFee: processing_fee || '0',
        gst: gst || '0',
        tenureMonths: n,
        startStatementCloseDate: start_close,
        installmentAmount: '0',
        status: 'active',
      }
      const installment_amount = card_emi_installment(draft).toDecimalPlaces(2).toString()

      const fields: Omit<CardEMI, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'schemaVersion'> = {
        cardId:                   card.id,
        sourceTransactionId:      transaction.id,
        principal:                String(p),
        interestRate:             interest_rate,
        rateType:                 rate_type,
        processingFee:            processing_fee || '0',
        gst:                      gst || '0',
        tenureMonths:             n,
        startStatementCloseDate:  start_close,
        installmentAmount:        installment_amount,
        status:                   'active',
      }
      const record: CardEMI = initial
        ? { ...initial, ...fields, updatedAt: new Date().toISOString() }
        : newRecord<CardEMI>(fields)

      await save_card_emi(record)

      // Link the original transaction to this CardEMI
      if (!transaction.emiId) {
        await save_transaction({ ...transaction, emiId: record.id, updatedAt: new Date().toISOString() })
      }

      onSave()
    } catch (e) {
      set_error(e instanceof Error ? e.message : 'Failed to save.')
      set_saving(false)
    }
  }

  async function handle_delete() {
    if (!confirm_delete) { set_confirm_delete(true); return }
    set_deleting(true)
    try {
      await onDelete!()
    } finally {
      set_deleting(false)
    }
  }

  // Format the start close date for display
  const close_display = new Date(start_close + 'T12:00:00').toLocaleDateString('en-IN', {
    day: 'numeric', month: 'short', year: 'numeric',
  })

  const total_cost = preview_emi && installment_preview
    ? new Decimal(installment_preview).mul(parseInt(tenure) || 0).toDecimalPlaces(2).toString()
    : null

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-white dark:bg-gray-900">
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 dark:border-gray-700">
        <button onClick={onClose} className="text-sm text-gray-500 dark:text-gray-400 font-medium">Cancel</button>
        <h2 className="text-base font-semibold text-gray-900 dark:text-white">
          {is_edit ? 'Edit EMI' : 'Convert to EMI'}
        </h2>
        <button
          onClick={handle_save}
          disabled={saving}
          className="text-sm text-indigo-600 font-semibold disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="p-4 space-y-5">

          {/* Source transaction info */}
          <div className="bg-indigo-50 rounded-xl px-4 py-3">
            <p className="text-xs text-indigo-600 font-medium mb-0.5">Original purchase</p>
            <p className="text-sm font-semibold text-indigo-900">
              {transaction.category ?? transaction.note ?? 'Expense'} · {settings.currencySymbol}{parseFloat(transaction.amount).toLocaleString('en-IN')}
            </p>
            <p className="text-xs text-indigo-600 mt-0.5">
              Statement closes {close_display}
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">EMI principal ({settings.currencySymbol})</label>
            <input
              type="text"
              inputMode="decimal"
              value={principal}
              onChange={e => set_principal(e.target.value)}
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">Interest rate type</label>
            <div className="flex gap-2">
              {(['flat', 'reducing'] as const).map(rt => (
                <button
                  key={rt}
                  onClick={() => set_rate_type(rt)}
                  className={`flex-1 py-2 rounded-xl text-sm font-medium transition-colors ${
                    rate_type === rt ? 'bg-indigo-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
                  }`}
                >
                  {rt === 'flat' ? 'Flat rate' : 'Reducing balance'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Monthly interest rate (%)</label>
            <input
              type="text"
              inputMode="decimal"
              value={interest_rate}
              onChange={e => set_interest_rate(e.target.value)}
              placeholder="e.g. 1.5"
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Tenure (months)</label>
            <input
              type="number"
              value={tenure}
              onChange={e => set_tenure(e.target.value)}
              min="1"
              placeholder="e.g. 12"
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Processing fee ({settings.currencySymbol})</label>
              <input
                type="text"
                inputMode="decimal"
                value={processing_fee}
                onChange={e => set_processing_fee(e.target.value)}
                placeholder="0"
                className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">GST on fee ({settings.currencySymbol})</label>
              <input
                type="text"
                inputMode="decimal"
                value={gst}
                onChange={e => set_gst(e.target.value)}
                placeholder="0"
                className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {/* Live preview */}
          {installment_preview && (
            <div className="bg-green-50 dark:bg-green-900/30 rounded-xl px-4 py-3 space-y-1">
              <div className="flex justify-between">
                <span className="text-sm text-gray-600 dark:text-gray-300">Monthly installment</span>
                <span className="text-sm font-semibold text-green-800 dark:text-green-200">{`${settings.currencySymbol}${parseFloat(installment_preview).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`}</span>
              </div>
              {total_cost && (
                <div className="flex justify-between">
                  <span className="text-xs text-gray-400 dark:text-gray-500">Total cost ({tenure} months)</span>
                  <span className="text-xs text-gray-500 dark:text-gray-400">{`${settings.currencySymbol}${parseFloat(total_cost).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`}</span>
                </div>
              )}
            </div>
          )}

          {error && <p className="text-sm text-red-500">{error}</p>}

          {is_edit && onDelete && (
            <button
              onClick={handle_delete}
              disabled={deleting}
              className="w-full py-2.5 text-sm font-medium text-red-600 border border-red-200 rounded-xl disabled:opacity-50"
            >
              {deleting ? 'Deleting…' : confirm_delete ? 'Tap again to confirm delete' : 'Delete EMI conversion'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
