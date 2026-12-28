import { NavLink } from 'react-router-dom'

const tabs = [
  { to: '/',             label: 'Calendar',  icon: CalIcon      },
  { to: '/tasks',        label: 'Tasks',     icon: TaskIcon     },
  { to: '/money',        label: 'Money',     icon: MoneyIcon    },
  { to: '/transactions', label: 'Txns',      icon: TxnIcon      },
  { to: '/reports',      label: 'Reports',   icon: ChartIcon    },
  { to: '/profile',      label: 'Profile',   icon: PersonIcon   },
]

export function BottomNav() {
  return (
    <nav className="fixed bottom-0 left-0 right-0 z-50 bg-white dark:bg-gray-900 border-t border-gray-200 dark:border-gray-700 flex"
         style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      {tabs.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          end={to === '/'}
          className={({ isActive }) =>
            `flex-1 flex flex-col items-center justify-center py-2 gap-0.5 text-[10px] font-medium transition-colors ${
              isActive ? 'text-indigo-600 dark:text-indigo-400' : 'text-gray-500 dark:text-gray-400'
            }`
          }
        >
          <Icon />
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  )
}

function CalIcon() {
  return (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <rect x="3" y="4" width="18" height="18" rx="2" strokeWidth="1.8"/>
      <path d="M16 2v4M8 2v4M3 10h18" strokeWidth="1.8" strokeLinecap="round"/>
    </svg>
  )
}

function TaskIcon() {
  return (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path d="M9 11l3 3L22 4" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" strokeWidth="1.8" strokeLinecap="round"/>
    </svg>
  )
}

function MoneyIcon() {
  return (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="9" strokeWidth="1.8"/>
      <path d="M12 7v1m0 8v1m-3-5h6m-6 0a2 2 0 100-4h1a2 2 0 110 4" strokeWidth="1.8" strokeLinecap="round"/>
    </svg>
  )
}

function TxnIcon() {
  return (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2" strokeWidth="1.8" strokeLinecap="round"/>
      <rect x="9" y="3" width="6" height="4" rx="1" strokeWidth="1.8"/>
      <path d="M9 12h6M9 16h4" strokeWidth="1.8" strokeLinecap="round"/>
    </svg>
  )
}

function ChartIcon() {
  return (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path d="M18 20V10M12 20V4M6 20v-6" strokeWidth="1.8" strokeLinecap="round"/>
    </svg>
  )
}

function PersonIcon() {
  return (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <circle cx="12" cy="8" r="4" strokeWidth="1.8"/>
      <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" strokeWidth="1.8" strokeLinecap="round"/>
    </svg>
  )
}
