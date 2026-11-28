import { useEffect, useState } from 'react'
import { supabase } from './supabase'

// Feature switches Casey flips in the admin (site_settings). Off by default.
let cache = null
export function loadFlags() {
  if (!cache) cache = supabase.rpc('feature_flags').then(({ data }) => data || {}, () => ({}))
  return cache
}
export function useFlags() {
  const [flags, setFlags] = useState(null) // null while loading
  useEffect(() => { let live = true; loadFlags().then(f => live && setFlags(f)); return () => { live = false } }, [])
  return flags
}
