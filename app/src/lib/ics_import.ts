// Parser for iCalendar (.ics) files — birthday / anniversary import only.
// Runs entirely on-device; no network call, no dependency beyond stdlib.

export interface IcsImportEvent {
  uid: string
  title: string
  date: string         // YYYY-MM-DD  — base date (uses birth year when known)
  start_year: number | null
  type: 'birthday' | 'anniversary' | 'other'
  notes: string
}

// iCal folds long lines by inserting CRLF + 1 whitespace char. Unfold first.
function unfold(content: string): string {
  return content.replace(/\r?\n[ \t]/g, '')
}

// Parse the value portion of a DTSTART line (handles DATE and DATE-TIME).
// Returns { month_day: 'MM-DD', year: number|null }
function parse_dtstart(line: string): { month_day: string; year: number | null } | null {
  const colon = line.lastIndexOf(':')
  if (colon < 0) return null
  const val   = line.slice(colon + 1).trim()
  const m     = val.match(/^(\d{4})(\d{2})(\d{2})/)
  if (!m) return null

  const year = parseInt(m[1])
  const mm   = m[2]
  const dd   = m[3]

  // Placeholder years used by various calendar apps
  const current_year   = new Date().getFullYear()
  const is_placeholder = year < 1900 || year > current_year

  return { month_day: `${mm}-${dd}`, year: is_placeholder ? null : year }
}

function detect_type(
  summary: string,
  categories: string,
  props: Record<string, string>,
): 'birthday' | 'anniversary' | 'other' {
  const s = summary.toLowerCase()
  const c = categories.toLowerCase()

  if (
    s.includes('birthday') ||
    c.includes('birthday') ||
    'X-GOOGLE-BIRTHDAY-CONTACT' in props ||
    props['X-MS-OWA-CATEGORY']?.toLowerCase().includes('birthday')
  ) return 'birthday'

  if (s.includes('anniversary') || c.includes('anniversary')) return 'anniversary'

  return 'other'
}

// Unescape iCal TEXT values (backslash sequences).
function unescape_ical(s: string): string {
  return s.replace(/\\n/g, '\n').replace(/\\N/g, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\')
}

export function parse_ics(content: string): IcsImportEvent[] {
  const lines   = unfold(content).split(/\r?\n/)
  const results: IcsImportEvent[] = []
  let   props: Record<string, string> | null = null

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      props = {}
      continue
    }
    if (line === 'END:VEVENT') {
      if (props) {
        const summary    = unescape_ical(props['SUMMARY'] ?? '').trim()
        const dtstart    = props['DTSTART'] ?? ''
        const rrule      = (props['RRULE'] ?? '').toLowerCase()
        const categories = props['CATEGORIES'] ?? ''
        const description = unescape_ical(props['DESCRIPTION'] ?? '').trim()
        const uid        = props['UID'] ?? `ics_${Math.random().toString(36).slice(2)}`

        const parsed = parse_dtstart(dtstart)
        const type   = detect_type(summary, categories, props)

        // Only import yearly events and explicitly typed birthday/anniversary
        const is_yearly = rrule.includes('freq=yearly') || type !== 'other'

        if (parsed && summary && is_yearly) {
          const year_prefix = parsed.year ?? new Date().getFullYear()
          results.push({
            uid,
            title:      summary,
            date:       `${year_prefix}-${parsed.month_day}`,
            start_year: parsed.year,
            type,
            notes:      description,
          })
        }
      }
      props = null
      continue
    }

    if (props === null) continue

    // Property: NAME;PARAMS:value  — colon is part of value too so split at first
    const colon = line.indexOf(':')
    if (colon < 0) continue
    const key_part = line.slice(0, colon)
    const value    = line.slice(colon + 1)
    const base_key = key_part.split(';')[0].toUpperCase()

    // For DTSTART keep the full original line so parse_dtstart can inspect params
    props[base_key === 'DTSTART' ? 'DTSTART' : base_key] = base_key === 'DTSTART' ? line : value
  }

  return results
}
