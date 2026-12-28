import { useEffect } from 'react'
import { useSettings } from './useSettings'

// Applies or removes the 'dark' class on <html> based on the user's theme setting.
// 'system' follows the OS preference and reacts to changes in real time.
export function useTheme() {
  const settings = useSettings()

  useEffect(() => {
    const root = document.documentElement

    if (settings.theme === 'dark') {
      root.classList.add('dark')
      return
    }

    if (settings.theme === 'light') {
      root.classList.remove('dark')
      return
    }

    // 'system': mirror the OS preference
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = (e: { matches: boolean }) => {
      if (e.matches) root.classList.add('dark')
      else           root.classList.remove('dark')
    }
    apply(mq)
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [settings.theme])
}
