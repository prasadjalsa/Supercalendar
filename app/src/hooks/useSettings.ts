import { useState, useEffect } from 'react'
import { getSettings, DEFAULT_SETTINGS } from '../lib/settings'
import type { AppSettings } from '../lib/types'

export function useSettings(): AppSettings {
  const [settings, set_settings] = useState<AppSettings>(DEFAULT_SETTINGS)
  useEffect(() => { void getSettings().then(set_settings) }, [])
  return settings
}
