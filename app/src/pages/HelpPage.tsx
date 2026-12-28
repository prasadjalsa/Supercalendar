import { useNavigate } from 'react-router-dom'

export function HelpPage() {
  const navigate = useNavigate()

  return (
    <div className="flex flex-col h-full">
      <div className="px-4 pt-4 pb-2 flex items-center gap-3">
        <button
          onClick={() => navigate('/profile')}
          className="text-indigo-600 text-sm font-medium"
        >
          ← Back
        </button>
        <h1 className="text-xl font-semibold text-gray-900 dark:text-white">Help</h1>
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-24 space-y-6 pt-2">

        <HelpSection title="Getting started">
          <HelpItem q="Where do I begin?">
            Go to <strong>Finance profile</strong> (Profile → Finance) and add your accounts first. Then add loans, bills, insurance, or subscriptions. Financial events automatically appear as dots on the calendar.
          </HelpItem>
          <HelpItem q="Does my data leave my device?">
            Only if you're signed in. Even then, everything is encrypted on your device before it's sent to the cloud — your password never leaves the device.
          </HelpItem>
        </HelpSection>

        <HelpSection title="Calendar">
          <HelpItem q="What do the coloured dots mean?">
            Each dot on a date represents a financial event — loan EMI, bill due, FD maturity, insurance renewal, SIP, salary, etc. Tap a date to see the full breakdown.
          </HelpItem>
          <HelpItem q="How do I add a birthday or anniversary?">
            Tap any date on the calendar and use the <strong>+ Event</strong> button. Choose Birthday or Anniversary as the type — it repeats yearly automatically.
          </HelpItem>
          <HelpItem q="Can I add notes to a day?">
            Yes. Tap a date and scroll to the Notes section. Tap the note area to edit, then Save.
          </HelpItem>
          <HelpItem q="How do I import birthdays from my contacts (.ics)?">
            Go to Profile → Data → Import calendar (.ics). Export your contacts from your phone as a .vcf or .ics and import here — the app picks out birthdays and anniversaries automatically.
          </HelpItem>
        </HelpSection>

        <HelpSection title="Tasks">
          <HelpItem q="How do recurring tasks work?">
            When you add a task, you set a repeat schedule (daily, weekdays, weekly, monthly, etc.). The task appears in the Today section only on days it's due.
          </HelpItem>
          <HelpItem q="What is the streak counter?">
            The 🔥 number shows how many consecutive due dates you've logged the task as done or skipped without a gap.
          </HelpItem>
          <HelpItem q="What happens if I miss a task?">
            If a task is due today and still undone, you'll get a reminder the next morning (at your preferred reminder time) saying it's pending. If it was also undone yesterday, the body says "Pending for N days."
          </HelpItem>
        </HelpSection>

        <HelpSection title="Finance profile">
          <HelpItem q="What's the difference between a Loan and a Bill?">
            A <strong>Loan</strong> has a principal, interest rate, and amortisation schedule — the app calculates remaining balance and months left. A <strong>Bill</strong> is a fixed recurring payment (electricity, rent) with a due day each month.
          </HelpItem>
          <HelpItem q="What does 'Log EMI' do?">
            It records a transaction from your linked account for that EMI amount. It doesn't change the loan balance — that's calculated from the amortisation schedule.
          </HelpItem>
          <HelpItem q="What does 'Mark paid' do on a bill?">
            It marks the current month as paid and optionally logs a transaction. The calendar dot turns green.
          </HelpItem>
          <HelpItem q="What does 'Renew' do on insurance or subscriptions?">
            It advances the next due date by one billing cycle. Use this after you've paid the premium manually.
          </HelpItem>
          <HelpItem q="What is 'Log' on an RD?">
            Recurring Deposits have monthly installments tracked one by one. Tapping Log marks the next scheduled installment as paid and records the transaction.
          </HelpItem>
        </HelpSection>

        <HelpSection title="Notifications">
          <HelpItem q="When are financial reminders sent?">
            At your <strong>preferred reminder time</strong> (default 9 AM), on the days you configure per item. For example, a bill with "notify 3 days before" fires 3 days before the due date at 9 AM.
          </HelpItem>
          <HelpItem q="Where do I change the reminder time?">
            Profile → Settings → Preferred reminder time.
          </HelpItem>
          <HelpItem q="Why aren't I getting notifications?">
            Make sure notification permission is granted in your browser/OS settings. On iOS, the app must be installed as a PWA (Add to Home Screen) for push notifications to work.
          </HelpItem>
          <HelpItem q="How do I set how many days before a due date to get reminded?">
            Open the edit form for any loan, bill, insurance, etc. and set the "Notify N days before" field.
          </HelpItem>
        </HelpSection>

        <HelpSection title="Sync &amp; security">
          <HelpItem q="How is my data protected?">
            All data is encrypted with AES-256-GCM on your device before syncing. The encryption key is derived from your password using Argon2id and never sent to the server. Even if the cloud is compromised, your data is unreadable.
          </HelpItem>
          <HelpItem q="Does it work offline?">
            Yes. All reads and writes go to a local database (IndexedDB) first. Changes sync to the cloud when you're online. The sync indicator in the top-right shows the current state.
          </HelpItem>
          <HelpItem q="What is 'Push all local data to cloud'?">
            Forces all locally stored records to be re-queued and synced to Firestore. Useful if sync fell behind or you're setting up a new device.
          </HelpItem>
          <HelpItem q="Can I share data with family members?">
            Yes — go to Profile → Members and generate an invite link. The invited person signs up using the link and joins your shared data space. All members see the same encrypted data.
          </HelpItem>
          <HelpItem q="What happens if I forget my password?">
            Use Profile → Settings → Recovery key to restore access. You must have saved your recovery key when you first signed up — there is no server-side password reset because the server never knows your key.
          </HelpItem>
        </HelpSection>

      </div>
    </div>
  )
}

function HelpSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h2 className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-2">
        {title}
      </h2>
      <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-700 shadow-sm divide-y divide-gray-50 dark:divide-gray-700">
        {children}
      </div>
    </div>
  )
}

function HelpItem({ q, children }: { q: string; children: React.ReactNode }) {
  return (
    <div className="px-4 py-3">
      <p className="text-sm font-medium text-gray-800 dark:text-gray-100 mb-1">{q}</p>
      <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed">{children}</p>
    </div>
  )
}
