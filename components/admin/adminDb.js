import { supabase } from '../../lib/supabase'

// The admin panel's database client. Tables are no longer readable or writable
// with the public key alone: every admin read and write goes through two
// passphrase-checked database functions (admin_rows / admin_write). This file
// mimics the small part of the Supabase query builder the admin uses, so the
// sections keep their familiar `supabase.from(t).select()…` code.
//
// Tables are small (largest ~110 rows), so reads fetch the whole table once and
// filter / sort / count here.

const KEY = 'radpad:adminKey' // remembered on this device
const SESSION_KEY = 'radpad:intakeKey' // what New Applications / Call Bookings read

export function getAdminKey() {
  try { return window.localStorage.getItem(KEY) || window.sessionStorage.getItem(SESSION_KEY) || '' } catch { return '' }
}

export function setAdminKey(k) {
  try {
    if (k) { window.localStorage.setItem(KEY, k); window.sessionStorage.setItem(SESSION_KEY, k) }
    else { window.localStorage.removeItem(KEY); window.sessionStorage.removeItem(SESSION_KEY) }
  } catch { /* storage blocked: the passphrase is asked for again next time */ }
  cache.clear()
}

let lockedListener = null
export function onAdminLocked(fn) { lockedListener = fn }

function noteError(error) {
  if (String(error?.message || '').includes('bad-key')) { setAdminKey(''); lockedListener?.() }
  return error
}

// Concurrent loads of one table (counts, lists) share a single request.
const cache = new Map()
function tableRows(table) {
  const hit = cache.get(table)
  if (hit && Date.now() - hit.at < 1500) return hit.promise
  const promise = supabase.rpc('admin_rows', { k: getAdminKey(), p_table: table }).then(({ data, error }) => {
    if (error) { cache.delete(table); throw error }
    return Array.isArray(data) ? data : []
  })
  cache.set(table, { at: Date.now(), promise })
  return promise
}

const isDateLike = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) && !Number.isNaN(Date.parse(v))

function cmp(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (isDateLike(a) && isDateLike(b)) return Date.parse(a) - Date.parse(b)
  return String(a).localeCompare(String(b))
}

const same = (a, b) => a === b || (a != null && b != null && typeof a !== 'boolean' && typeof b !== 'boolean' && String(a) === String(b))

class Query {
  constructor(table) {
    this.table = table
    this.mode = 'select'
    this.cols = null
    this.filters = []
    this.orders = []
    this.max = null
    this.countMode = false
    this.headOnly = false
    this.one = false
    this.payload = null
  }

  select(cols = '*', opts = {}) {
    if (this.mode === 'select') {
      this.cols = cols === '*' ? null : String(cols).split(',').map(s => s.trim()).filter(Boolean)
      this.countMode = !!opts.count
      this.headOnly = !!opts.head
    }
    return this
  }

  eq(col, v) { this.filters.push(r => same(r[col], v)); this.idFilter = this.idFilter || (col === 'id' || col === 'key' ? v : undefined); return this }
  neq(col, v) { this.filters.push(r => !same(r[col], v)); return this }
  gte(col, v) { this.filters.push(r => r[col] != null && cmp(r[col], v) >= 0); return this }
  lte(col, v) { this.filters.push(r => r[col] != null && cmp(r[col], v) <= 0); return this }
  in(col, vs) { this.filters.push(r => vs.some(v => same(r[col], v))); return this }
  ilike(col, pattern) {
    const re = new RegExp(`^${String(pattern).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.')}$`, 'i')
    this.filters.push(r => re.test(String(r[col] ?? '')))
    return this
  }
  order(col, { ascending = true } = {}) { this.orders.push({ col, ascending }); return this }
  limit(n) { this.max = n; return this }
  maybeSingle() { this.one = true; return this }
  single() { this.one = true; return this }

  insert(rows) { this.mode = 'insert'; this.payload = Array.isArray(rows) ? rows : [rows]; return this }
  upsert(rows) { this.mode = 'upsert'; this.payload = Array.isArray(rows) ? rows : [rows]; return this }
  update(values) { this.mode = 'update'; this.payload = values; return this }
  delete() { this.mode = 'delete'; return this }

  async run() {
    try {
      if (this.mode === 'select') {
        let list = (await tableRows(this.table)).filter(r => this.filters.every(f => f(r)))
        if (this.orders.length) {
          list = [...list].sort((a, b) => {
            for (const { col, ascending } of this.orders) {
              const x = a[col], y = b[col]
              if (x == null && y == null) continue
              // Postgres default: nulls last ascending, first descending.
              if (x == null) return ascending ? 1 : -1
              if (y == null) return ascending ? -1 : 1
              const c = cmp(x, y)
              if (c) return ascending ? c : -c
            }
            return 0
          })
        }
        const count = list.length
        if (this.max != null) list = list.slice(0, this.max)
        if (this.cols) list = list.map(r => Object.fromEntries(this.cols.map(c => [c, r[c]])))
        if (this.headOnly) return { data: null, count, error: null }
        if (this.one) return { data: list[0] ?? null, count: this.countMode ? count : null, error: null }
        return { data: list, count: this.countMode ? count : null, error: null }
      }

      const args = { k: getAdminKey(), p_table: this.table, p_op: this.mode }
      if (this.mode === 'update' || this.mode === 'delete') {
        if (this.idFilter === undefined) throw new Error('admin writes need .eq("id", …)')
        args.p_id = String(this.idFilter)
      }
      if (this.mode === 'update') args.p_data = { ...this.payload }
      if (this.mode === 'insert' || this.mode === 'upsert') args.p_data = this.payload
      const { data, error } = await supabase.rpc('admin_write', args)
      cache.delete(this.table)
      if (error) return { data: null, error: noteError(error) }
      return { data, error: null }
    } catch (error) {
      return { data: null, count: null, error: noteError(error) }
    }
  }

  then(resolve, reject) { return this.run().then(resolve, reject) }
}

export const adminDb = {
  from: table => new Query(table),
  rpc: (...args) => supabase.rpc(...args),
}
