import { useState } from 'react'
import {
  format, startOfMonth, endOfMonth, eachDayOfInterval,
  startOfWeek, endOfWeek, isSameMonth, isToday, addMonths, subMonths,
} from 'date-fns'
import { NotificationPrompt } from '../components/NotificationPrompt'

export function CalendarPage() {
  const [current, setCurrent] = useState(new Date())
  const monthStart = startOfMonth(current)
  const monthEnd = endOfMonth(current)
  const gridStart = startOfWeek(monthStart, { weekStartsOn: 1 })
  const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 1 })
  const days = eachDayOfInterval({ start: gridStart, end: gridEnd })

  return (
    <div className="flex flex-col h-full">
      <NotificationPrompt />

      {/* Month header */}
      <div className="flex items-center justify-between px-4 py-3">
        <button
          onClick={() => setCurrent(subMonths(current, 1))}
          className="p-2 rounded-full hover:bg-gray-100 active:bg-gray-200"
          aria-label="Previous month"
        >
          <svg className="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path d="M15 18l-6-6 6-6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </button>
        <h1 className="text-lg font-semibold text-gray-900">
          {format(current, 'MMMM yyyy')}
        </h1>
        <button
          onClick={() => setCurrent(addMonths(current, 1))}
          className="p-2 rounded-full hover:bg-gray-100 active:bg-gray-200"
          aria-label="Next month"
        >
          <svg className="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path d="M9 18l6-6-6-6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </button>
      </div>

      {/* Day-of-week headers */}
      <div className="grid grid-cols-7 px-4">
        {['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d => (
          <div key={d} className="text-center text-xs font-medium text-gray-400 py-1">{d}</div>
        ))}
      </div>

      {/* Date grid */}
      <div className="grid grid-cols-7 px-4 flex-1">
        {days.map(day => {
          const outside = !isSameMonth(day, current)
          const today = isToday(day)
          return (
            <button
              key={day.toISOString()}
              className={`aspect-square flex flex-col items-center justify-start pt-1.5 rounded-xl text-sm
                ${outside ? 'opacity-30' : ''}
                ${today ? 'bg-indigo-600 text-white font-semibold' : 'text-gray-800 hover:bg-gray-100'}
              `}
            >
              {format(day, 'd')}
            </button>
          )
        })}
      </div>

      <p className="text-center text-xs text-gray-400 pb-4 pt-2">
        Events and financial dates appear here in Phase 2 and 3.
      </p>
    </div>
  )
}
