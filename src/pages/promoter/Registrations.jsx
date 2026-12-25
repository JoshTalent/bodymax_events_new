import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../../utils/api.js'
import { enqueue, useSaving } from '../../utils/actionQueue.js'
import { useQuery } from '../../utils/queryCache.js'
import { cn } from '../../utils/cn.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { useToast } from '../../context/ToastContext.jsx'
import { BoxerAvatar } from '../../components/BoxerAvatar.jsx'
import { Button } from '../../components/Button.jsx'
import { RadialProgress } from '../../components/Charts.jsx'
import { HeroBackdrop, Shimmer, SyncIndicator } from '../../components/Console.jsx'
import { Select, Textarea } from '../../components/Field.jsx'
import { Icon } from '../../components/Icons.jsx'
import { Empty, Spinner } from '../../components/Loading.jsx'
import { Modal } from '../../components/Modal.jsx'

const KEY = 'registrations'
const fetchRegistrations = () => api('/registrations').then((d) => d.registrations)
const PAGE = 40

const STATUS = {
  registered: ['Registered', 'blue'],
  pending_approval: ['Waiting for review', 'amber'],
  needs_correction: ['Needs correction', 'rose'],
  approved: ['Approved', 'green'],
  awaiting_weighin: ['Awaiting weigh-in', 'blue'],
  weighed: ['Weighed', 'blue'],
  eligible: ['Eligible', 'green'],
  completed: ['Completed', 'slate'],
  not_eligible: ['Not eligible', 'rose'],
  eliminated: ['Eliminated', 'slate'],
  withdrawn: ['Withdrawn', 'slate'],
}

const TONES = {
  amber: ['bg-amber-50 text-amber-800 ring-amber-200', 'bg-amber-500'],
  rose: ['bg-rose-50 text-rose-700 ring-rose-200', 'bg-rose-500'],
  green: ['bg-emerald-50 text-emerald-700 ring-emerald-200', 'bg-emerald-500'],
  blue: ['bg-blue-50 text-blue-700 ring-blue-200', 'bg-blue-500'],
  slate: ['bg-slate-100 text-slate-600 ring-slate-200', 'bg-slate-400'],
}

const GROUPS = [
  { id: 'all', label: 'All' },
  { id: 'waiting', label: 'To review' },
  { id: 'fix', label: 'Needs correction' },
  { id: 'accepted', label: 'Accepted' },
  { id: 'out', label: 'Out' },
]

const groupOf = (status) => {
  if (status === 'pending_approval') return 'waiting'
  if (status === 'needs_correction') return 'fix'
  return ['withdrawn', 'not_eligible', 'eliminated'].includes(status) ? 'out' : 'accepted'
}

const canReview = (r) => ['pending_approval', 'needs_correction'].includes(r.status)

const REVIEW = {
  approve: { status: 'approved', title: 'Approve this entry?', button: 'Approve', done: 'approved' },
  needs_correction: { status: 'needs_correction', title: 'Ask for a correction?', button: 'Request fix', done: 'marked for correction' },
  reject: { status: 'withdrawn', title: 'Reject this entry?', button: 'Reject entry', done: 'rejected' },
}

const NO_FILTERS = { event: 'all', weight: 'all', age: 'all', gender: 'all', bouts: 'all' }

const nameOf = (r) => r.boxerId?.fullName || 'Boxer'
const clubOf = (r) => r.clubName || r.clubId?.name || r.boxerId?.clubName || 'No club'
const boutsOf = (r) => r.numberOfBouts ?? 1
const genderOf = (r) => ({ M: 'Male', F: 'Female' })[r.category?.gender] || r.category?.gender || ''
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Not set')
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

// "Flyweight · 48–51 kg" -> the class name and its limits.
const classOf = (r) => {
  const [name, ...range] = String(r.category?.weight || '').split(/\s*·\s*/)
  return { name, range: range.join(' · ') }
}

const csvEscape = (v) => {
  const s = v == null ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function thankYouMessage(r) {
  const boxer = r.boxerId?.fullName || 'your boxer'
  const event = r.eventId?.name || 'our event'
  const date = r.eventId?.eventDate
    ? new Date(r.eventId.eventDate).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
    : ''
  const gender = r.category?.gender === 'M' ? 'Male' : r.category?.gender === 'F' ? 'Female' : ''
  const cat = []
  if (r.category?.weight) cat.push(`Weight: ${r.category.weight}`)
  if (r.category?.age) cat.push(`Age: ${r.category.age}`)
  if (gender) cat.push(`Gender: ${gender}`)
  return [
    `Hello ${r.clubName || 'the club'},`,
    `Thank you for registering ${boxer} for ${event}${date ? ` on ${date}` : ''}.`,
    'Here are the details of the boxer added:',
    `• Name: ${boxer}`,
    ...cat.map((c) => `• ${c}`),
    `• Bouts: ${r.numberOfBouts ?? 1}`,
    'We will review and confirm the entry. Best regards, Bodymax Events Team',
  ].join('\n')
}

function waNumber(digits = '') {
  let d = digits.replace(/[^0-9]/g, '')
  if (d.startsWith('250')) return d
  if (d.startsWith('0')) return '250' + d.slice(1)
  if (d.startsWith('7')) return '250' + d
  return d
}

function waUrl(r) {
  const number = waNumber(r.whatsapp)
  if (!number) return null
  return `https://wa.me/${number}?text=${encodeURIComponent(thankYouMessage(r))}`
}

function WhatsAppIcon({ className }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12.04 2a9.9 9.9 0 00-8.5 14.94L2 22l5.2-1.5a9.9 9.9 0 004.84 1.24h.01A9.9 9.9 0 1012.04 2zm5.8 14.06c-.25.7-1.44 1.34-2 1.4-.52.06-1.16.09-1.87-.12-1.87-.6-3.81-2.95-4.34-3.52-.53-.57-1.77-2.05-1.77-3.91 0-1.86.97-2.78 1.32-3.16.35-.37.76-.46 1.01-.46.25 0 .51 0 .73.01.23.01.56-.09.85.65.32.83 1.09 2.87 1.13 3.08.05.21.08.45-.04.71-.11.26-.17.42-.33.65-.17.22-.36.5-.5.67-.17.17-.35.35-.15.7.2.34.88 1.45 1.9 2.35 1.3 1.16 1.78 1.37 2.05 1.45.25.08.4.07.55-.04.16-.12.63-.74.8-1 .17-.25.34-.21.57-.13.25.08 1.53.72 1.79.85.26.13.43.2.5.3.06.1.06.6-.19 1.29z" />
    </svg>
  )
}

function StatusPill({ status }) {
  const [label, tone] = STATUS[status] || [status, 'slate']
  const [pill, dot] = TONES[tone]
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ring-inset', pill)}>
      <span className={cn('h-1.5 w-1.5 rounded-full', dot)} />
      {label}
    </span>
  )
}

function WeightClass({ r }) {
  const { name, range } = classOf(r)
  if (!name) return <span className="text-xs font-semibold text-amber-700">No class set</span>
  return (
    <span className="block min-w-0">
      <span className="block text-xs font-bold text-slate-800">{name}</span>
      {range && <span className="block text-xs font-semibold text-slate-500 tabular-nums">{range}</span>}
    </span>
  )
}

const detailsOf = (r) => [r.category?.age, genderOf(r), plural(boutsOf(r), 'bout')].filter(Boolean).join(' · ')

function RowActions({ r, isPromoter, onReview, onOpen, className }) {
  const review = isPromoter && canReview(r)
  return (
    <div className={cn('flex items-center gap-1.5', className)}>
      {review && <Button size="sm" onClick={() => onReview(r, 'approve')}>Approve</Button>}
      {review && r.status !== 'needs_correction' && (
        <Button size="sm" variant="secondary" onClick={() => onReview(r, 'needs_correction')}>Request fix</Button>
      )}
      <Button size="sm" variant="secondary" onClick={() => onOpen(r)} aria-label={`Details of ${nameOf(r)}`}>Details</Button>
    </div>
  )
}

function ClubHeading({ club, entries }) {
  const waiting = entries.filter((r) => r.status === 'pending_approval').length
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <h2 className="break-words text-sm font-black text-slate-900">{club}</h2>
      <span className="text-xs font-semibold text-slate-500">{plural(entries.length, 'entry', 'entries')}</span>
      {waiting > 0 && <span className="text-xs font-bold text-amber-700">{waiting} to review</span>}
    </div>
  )
}

function EntryCards({ items, showClub, ...actions }) {
  return (
    <ul className="grid gap-px bg-slate-100 md:grid-cols-2 xl:hidden">
      {items.map((r) => (
        <li key={r._id} className="flex flex-col bg-white p-4 last:md:odd:col-span-2">
          <div className="flex items-start gap-3">
            <BoxerAvatar name={nameOf(r)} photo={r.boxerId?.photoUrl} />
            <div className="min-w-0 flex-1">
              <p className="break-words text-sm font-bold text-slate-900">{nameOf(r)}</p>
              {showClub && <p className="break-words text-xs text-slate-500">{clubOf(r)}</p>}
              <div className="mt-1.5"><StatusPill status={r.status} /></div>
            </div>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3">
            <div className="min-w-0">
              <dt className="mb-0.5 text-[11px] font-semibold text-slate-500">Weight class</dt>
              <dd><WeightClass r={r} /></dd>
            </div>
            <div className="min-w-0">
              <dt className="mb-0.5 text-[11px] font-semibold text-slate-500">Event</dt>
              <dd className="break-words text-xs font-bold text-slate-800">{r.eventId?.name || 'No event'}</dd>
            </div>
            <div className="col-span-2 flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-slate-600">
              <span>{detailsOf(r)}</span>
              <span>Entered {fmtDate(r.createdAt)}</span>
            </div>
          </dl>
          {r.promoterFeedback && <p className="mt-2 break-words text-xs text-slate-600"><strong>Note:</strong> {r.promoterFeedback}</p>}
          <RowActions r={r} {...actions} className="mt-auto pt-3 [&>button]:flex-1" />
        </li>
      ))}
    </ul>
  )
}

function EntryTable({ items, showClub, ...actions }) {
  return (
    <div className="hidden overflow-x-auto xl:block">
      <table className="w-full table-fixed text-left text-sm">
        <thead>
          <tr className="border-b border-slate-100 bg-slate-50/70 text-xs text-slate-500">
            <th className="w-[24%] px-4 py-3 font-bold">Boxer</th>
            <th className="px-3 py-3 font-bold">Event</th>
            <th className="px-3 py-3 font-bold">Weight class</th>
            <th className="w-[172px] px-3 py-3 font-bold">Status</th>
            <th className="w-[290px] px-4 py-3 text-right font-bold">Action</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {items.map((r) => (
            <tr key={r._id} className="transition hover:bg-slate-50/70">
              <td className="px-4 py-3">
                <div className="flex items-center gap-3">
                  <BoxerAvatar name={nameOf(r)} photo={r.boxerId?.photoUrl} className="h-10 w-10" />
                  <span className="min-w-0">
                    <span className="block break-words font-bold text-slate-900">{nameOf(r)}</span>
                    {showClub && <span className="block break-words text-xs text-slate-500">{clubOf(r)}</span>}
                  </span>
                </div>
              </td>
              <td className="px-3 py-3">
                <span className="block break-words text-xs font-bold text-slate-800">{r.eventId?.name || 'No event'}</span>
                <span className="block text-xs text-slate-500">Entered {fmtDate(r.createdAt)}</span>
              </td>
              <td className="px-3 py-3">
                <WeightClass r={r} />
                <span className="block text-xs text-slate-500">{detailsOf(r)}</span>
              </td>
              <td className="px-3 py-3">
                <StatusPill status={r.status} />
                {r.promoterFeedback && <span className="mt-1 line-clamp-2 break-words text-xs text-slate-500">{r.promoterFeedback}</span>}
              </td>
              <td className="px-4 py-3"><RowActions r={r} {...actions} className="justify-end" /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function DetailsModal({ r, isPromoter, onClose, onReview, onDelete, onEmail, emailing }) {
  if (!r) return null
  const { name, range } = classOf(r)
  const kg = r.weighIn?.officialWeightKg
  const facts = [
    ['Event', r.eventId?.name || 'No event'],
    ['Event date', fmtDate(r.eventId?.eventDate)],
    ['Weight class', [name, range].filter(Boolean).join(', ') || 'Not set'],
    ['Recorded weight', kg ? `${kg} kg` : 'Not weighed yet'],
    ['Age group', r.category?.age || 'Not set'],
    ['Gender', genderOf(r) || 'Not set'],
    ['Bouts', String(boutsOf(r))],
    ['Entered on', fmtDate(r.createdAt)],
  ]
  const contact = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-bold transition disabled:opacity-60'
  return (
    <Modal
      open
      onClose={onClose}
      title="Entry details"
      footer={isPromoter && canReview(r) ? (
        <>
          <Button variant="secondary" className="!text-rose-700" onClick={() => onReview(r, 'reject')}>Reject</Button>
          <Button variant="secondary" onClick={() => onReview(r, 'needs_correction')}>Request fix</Button>
          <Button onClick={() => onReview(r, 'approve')}>Approve</Button>
        </>
      ) : null}
    >
      <div className="flex items-start gap-3">
        <BoxerAvatar name={nameOf(r)} photo={r.boxerId?.photoUrl} className="h-14 w-14" />
        <div className="min-w-0 flex-1">
          <p className="break-words text-lg font-black leading-tight text-slate-900">{nameOf(r)}</p>
          <p className="break-words text-sm text-slate-600">{clubOf(r)}</p>
          <div className="mt-2"><StatusPill status={r.status} /></div>
        </div>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl bg-slate-50 p-4">
        {facts.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs font-semibold text-slate-500">{label}</dt>
            <dd className="break-words text-sm font-bold text-slate-900">{value}</dd>
          </div>
        ))}
      </dl>
      {r.promoterFeedback && (
        <p className="mt-3 break-words rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><strong>Note:</strong> {r.promoterFeedback}</p>
      )}
      <h4 className="mt-5 text-sm font-bold text-slate-900">Contact the club</h4>
      {r.whatsapp || r.email ? (
        <>
          <p className="mt-0.5 break-words text-sm text-slate-600">
            {r.whatsapp && <a className="font-semibold hover:underline" href={`tel:+${waNumber(r.whatsapp)}`}>+{waNumber(r.whatsapp)}</a>}
            {r.whatsapp && r.email && ' · '}
            {r.email && <a className="font-semibold hover:underline" href={`mailto:${r.email}`}>{r.email}</a>}
          </p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {waUrl(r) && (
              <a href={waUrl(r)} target="_blank" rel="noreferrer" className={cn(contact, 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100')}>
                <WhatsAppIcon className="h-4 w-4" />
                WhatsApp
              </a>
            )}
            {r.email && (
              <button type="button" onClick={() => onEmail(r)} disabled={emailing} className={cn(contact, 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50')}>
                {emailing ? <Spinner className="h-4 w-4" /> : <Icon name="mail" className="h-4 w-4" />}
                Send thank-you email
              </button>
            )}
          </div>
        </>
      ) : (
        <p className="mt-0.5 text-sm text-slate-500">No phone number or email was given.</p>
      )}
      {isPromoter && r.boxerId && (
        <button type="button" onClick={() => onDelete(r.boxerId)} className="mt-5 inline-flex min-h-11 items-center text-sm font-bold text-rose-700 hover:underline">
          Delete this boxer permanently
        </button>
      )}
    </Modal>
  )
}

export default function Registrations() {
  const { user } = useAuth()
  const { toast } = useToast()
  const { data, error, refreshing, updatedAt, refresh, mutate } = useQuery(KEY, fetchRegistrations)
  const saving = useSaving(KEY)
  const [group, setGroup] = useState('all')
  const [filters, setFilters] = useState(NO_FILTERS)
  const [moreFilters, setMoreFilters] = useState(false)
  const [search, setSearch] = useState('')
  const [byClub, setByClub] = useState(false)
  const [limit, setLimit] = useState(PAGE)
  const [openId, setOpenId] = useState(null)
  const [review, setReview] = useState(null) // { reg, action }
  const [note, setNote] = useState('')
  const [deleteBoxer, setDeleteBoxer] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [emailing, setEmailing] = useState(null)
  const listRef = useRef(null)
  const query = useDeferredValue(search.trim().toLowerCase())

  const isPromoter = user?.role === 'promoter'
  const regs = useMemo(() => data || [], [data])

  useEffect(() => {
    api('/registrations/seen', { method: 'POST' })
      .then(() => window.dispatchEvent(new Event('registrations-seen')))
      .catch(() => {})
  }, [])

  // A new filter starts from the top of the list again.
  useEffect(() => setLimit(PAGE), [group, filters, query, byClub])

  const options = useMemo(() => {
    const unique = (pick) => [...new Set(regs.map(pick).filter((v) => v !== '' && v != null))]
    const kg = (label) => Number(label.match(/\d+(\.\d+)?/)?.[0] ?? 999)
    return {
      events: [...new Map(regs.filter((r) => r.eventId).map((r) => [r.eventId._id, r.eventId.name || 'Event']))].sort((a, b) => a[1].localeCompare(b[1])),
      weights: unique((r) => r.category?.weight).sort((a, b) => kg(a) - kg(b) || a.localeCompare(b)),
      ages: unique((r) => r.category?.age).sort((a, b) => a.localeCompare(b)),
      genders: unique(genderOf),
      bouts: unique(boutsOf).sort((a, b) => a - b),
    }
  }, [regs])

  // Everything except the status buttons, so their counts match the list.
  const matching = useMemo(() => regs.filter((r) =>
    (filters.event === 'all' || r.eventId?._id === filters.event) &&
    (filters.weight === 'all' || r.category?.weight === filters.weight) &&
    (filters.age === 'all' || r.category?.age === filters.age) &&
    (filters.gender === 'all' || genderOf(r) === filters.gender) &&
    (filters.bouts === 'all' || boutsOf(r) === Number(filters.bouts)) &&
    (!query || [nameOf(r), clubOf(r), r.eventId?.name || ''].some((t) => t.toLowerCase().includes(query)))
  ), [regs, filters, query])

  const counts = useMemo(() => {
    const out = { all: matching.length, waiting: 0, fix: 0, accepted: 0, out: 0 }
    for (const r of matching) out[groupOf(r.status)] += 1
    return out
  }, [matching])

  const listed = useMemo(() => {
    const list = group === 'all' ? matching : matching.filter((r) => groupOf(r.status) === group)
    return byClub ? [...list].sort((a, b) => clubOf(a).localeCompare(clubOf(b)) || nameOf(a).localeCompare(nameOf(b))) : list
  }, [matching, group, byClub])

  const shown = listed.slice(0, limit)
  const clubGroups = useMemo(() => {
    if (!byClub) return []
    const map = new Map()
    listed.forEach((r, i) => {
      const g = map.get(clubOf(r)) || { club: clubOf(r), entries: [], shown: [] }
      g.entries.push(r)
      if (i < limit) g.shown.push(r)
      map.set(g.club, g)
    })
    return [...map.values()].filter((g) => g.shown.length)
  }, [listed, byClub, limit])

  const totals = useMemo(() => {
    const waiting = regs.filter((r) => r.status === 'pending_approval').length
    return {
      waiting,
      accepted: regs.filter((r) => groupOf(r.status) === 'accepted').length,
      clubs: new Set(regs.map(clubOf)).size,
      pct: regs.length ? ((regs.length - waiting) / regs.length) * 100 : 0,
    }
  }, [regs])

  const setFilter = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value }))
  const extraCount = ['weight', 'age', 'gender', 'bouts'].filter((k) => filters[k] !== 'all').length
  const filtered = extraCount > 0 || filters.event !== 'all' || !!search.trim() || group !== 'all'
  const clearAll = () => {
    setFilters(NO_FILTERS)
    setSearch('')
    setGroup('all')
  }

  const showWaiting = () => {
    clearAll()
    setGroup('waiting')
    listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const startReview = (reg, action) => {
    setOpenId(null)
    setNote('')
    setReview({ reg, action })
  }

  // Shown at once and saved in the background; loaded again if saving fails.
  const confirmReview = () => {
    const { reg, action } = review
    const feedback = note.trim()
    const { status, done } = REVIEW[action]
    const promoterFeedback = feedback || (action === 'approve' ? '' : reg.promoterFeedback)
    mutate((list) => list?.map((r) => (r._id === reg._id ? { ...r, status, promoterFeedback } : r)))
    setReview(null)
    enqueue(KEY, fetchRegistrations, {
      run: () => api(`/registrations/manage?id=${reg._id}`, { method: 'POST', body: { action, feedback } }),
      reload: true,
    })
      .then(() => toast(`${nameOf(reg)} ${done}`))
      .catch((err) => toast(err.message, 'error'))
  }

  const confirmDelete = async () => {
    setDeleting(true)
    try {
      await api(`/boxers?id=${deleteBoxer._id}`, { method: 'DELETE' })
      mutate((list) => list?.filter((r) => r.boxerId?._id !== deleteBoxer._id))
      toast(`${deleteBoxer.fullName} deleted`)
      setDeleteBoxer(null)
      refresh().catch(() => {})
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setDeleting(false)
    }
  }

  const sendEmail = async (r) => {
    setEmailing(r._id)
    try {
      await api('/registrations/email', { method: 'POST', body: { id: r._id } })
      toast(`Email sent to ${r.email}`)
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setEmailing(null)
    }
  }

  const exportCsv = () => {
    const headers = ['Boxer', 'Club', 'Event', 'Event date', 'Weight class', 'Age group', 'Gender', 'Bouts', 'Status', 'WhatsApp', 'Email', 'Entered on', 'Note']
    const rows = listed.map((r) => [
      nameOf(r), clubOf(r), r.eventId?.name, fmtDate(r.eventId?.eventDate), r.category?.weight, r.category?.age, genderOf(r),
      boutsOf(r), STATUS[r.status]?.[0] || r.status, r.whatsapp, r.email, fmtDate(r.createdAt), r.promoterFeedback,
    ])
    const csv = [headers, ...rows].map((row) => row.map(csvEscape).join(',')).join('\n')
    // The leading mark makes Excel read accents and dashes correctly.
    const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `registrations-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
    toast(`${plural(rows.length, 'entry', 'entries')} exported`)
  }

  if (!data) {
    if (error) {
      return (
        <div className="rounded-2xl border border-slate-200/80 bg-white">
          <Empty title="Could not load the registrations" message={error.message} action={<Button onClick={() => refresh().catch(() => {})}>Try again</Button>} />
        </div>
      )
    }
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading registrations">
        <Shimmer className="h-64 !rounded-2xl" />
        <Shimmer className="h-32 !rounded-2xl" />
        {[0, 1, 2].map((i) => <Shimmer key={i} className="h-28 !rounded-2xl" />)}
      </div>
    )
  }

  const rowProps = { isPromoter, onReview: startReview, onOpen: (r) => setOpenId(r._id) }
  const selectClass = 'h-11 sm:h-10'

  return (
    <div className="space-y-4">
      <section className="relative overflow-hidden rounded-2xl bg-slate-950 text-white shadow-lg">
        <HeroBackdrop />
        <div className="relative p-5 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-5">
            <div className="flex min-w-0 items-center gap-4 sm:gap-5">
              <RadialProgress value={totals.pct} size={84} stroke={8} color="#34d399" dark className="shrink-0" />
              <div className="min-w-0">
                <h1 className="text-2xl font-black leading-tight tracking-tight sm:text-3xl">Registrations</h1>
                <p className="mt-1 text-sm font-bold text-slate-200">
                  {!regs.length ? 'No entries yet' : totals.waiting ? `${plural(totals.waiting, 'entry', 'entries')} waiting for review` : 'Every entry has been reviewed'}
                </p>
                <div className="mt-2">
                  {saving ? (
                    <span role="status" className="inline-flex h-8 items-center gap-2 text-xs font-bold text-sky-300">
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-400" />Saving
                    </span>
                  ) : (
                    <SyncIndicator refreshing={refreshing} updatedAt={updatedAt} onRefresh={() => refresh().catch(() => {})} />
                  )}
                </div>
              </div>
            </div>
            {isPromoter && (
              <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
                <Button variant="secondary" onClick={exportCsv} disabled={!listed.length}>
                  <Icon name="download" className="h-4 w-4" />
                  Export CSV
                </Button>
                <Button onClick={showWaiting} disabled={!totals.waiting}>Review entries</Button>
              </div>
            )}
          </div>
          <dl className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-white/10 ring-1 ring-white/10 sm:grid-cols-4">
            {[
              ['Entries', regs.length, 'text-white'],
              ['To review', totals.waiting, totals.waiting ? 'text-amber-300' : 'text-white'],
              ['Accepted', totals.accepted, 'text-emerald-300'],
              ['Clubs', totals.clubs, 'text-white'],
            ].map(([label, value, tone]) => (
              <div key={label} className="bg-slate-950/70 px-4 py-3">
                <dt className="text-xs font-semibold text-slate-400">{label}</dt>
                <dd className={cn('mt-0.5 text-2xl font-black tabular-nums', tone)}>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {regs.length === 0 ? (
        <div className="rounded-2xl border border-slate-200/80 bg-white">
          <Empty title="No registrations yet" message="Share an event's registration link with clubs to get boxers signed up." />
        </div>
      ) : (
        <section ref={listRef} className="scroll-mt-20 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="space-y-3 border-b border-slate-100 p-4">
            <div className="flex flex-col gap-2 sm:flex-row">
              <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3 focus-within:border-brand-400 focus-within:bg-white focus-within:ring-4 focus-within:ring-brand-500/10">
                <Icon name="search" className="h-4 w-4 shrink-0 text-slate-400" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search boxer, club or event"
                  aria-label="Search boxer, club or event"
                  className="h-11 min-w-0 flex-1 bg-transparent text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none sm:h-10"
                />
              </label>
              <div className="flex gap-2">
                <div className="min-w-0 flex-1 sm:w-56 sm:flex-none">
                  <Select value={filters.event} onChange={setFilter('event')} aria-label="Event" className={selectClass}>
                    <option value="all">All events</option>
                    {options.events.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                  </Select>
                </div>
                <Button variant="secondary" aria-expanded={moreFilters} onClick={() => setMoreFilters((v) => !v)} className="shrink-0">
                  Filters{extraCount > 0 && ` (${extraCount})`}
                </Button>
              </div>
            </div>
            {moreFilters && (
              <div className="animate-fade grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 lg:grid-cols-4">
                <Select id="f-weight" label="Weight class" value={filters.weight} onChange={setFilter('weight')} className={selectClass}>
                  <option value="all">All classes</option>
                  {options.weights.map((w) => <option key={w} value={w}>{w}</option>)}
                </Select>
                <Select id="f-age" label="Age group" value={filters.age} onChange={setFilter('age')} className={selectClass}>
                  <option value="all">All ages</option>
                  {options.ages.map((a) => <option key={a} value={a}>{a}</option>)}
                </Select>
                <Select id="f-gender" label="Gender" value={filters.gender} onChange={setFilter('gender')} className={selectClass}>
                  <option value="all">All</option>
                  {options.genders.map((g) => <option key={g} value={g}>{g}</option>)}
                </Select>
                <Select id="f-bouts" label="Bouts" value={filters.bouts} onChange={setFilter('bouts')} className={selectClass}>
                  <option value="all">Any number</option>
                  {options.bouts.map((b) => <option key={b} value={b}>{plural(b, 'bout')}</option>)}
                </Select>
              </div>
            )}
            <div className="flex flex-wrap gap-1.5">
              {GROUPS.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={group === g.id}
                  onClick={() => setGroup(g.id)}
                  className={cn(
                    'inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-bold transition lg:h-8',
                    group === g.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  )}
                >
                  {g.label}
                  <span className={cn('tabular-nums', group === g.id ? 'text-slate-300' : 'text-slate-500')}>{counts[g.id]}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-500" role="status">
                {plural(listed.length, 'entry', 'entries')}
                {filtered && <button type="button" onClick={clearAll} className="ml-2 min-h-10 font-bold text-brand-700 hover:underline lg:min-h-0">Clear filters</button>}
              </p>
              <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-xs font-bold text-slate-700 lg:min-h-0">
                <input type="checkbox" checked={byClub} onChange={(e) => setByClub(e.target.checked)} className="h-4 w-4 accent-brand-600" />
                Group by club
              </label>
            </div>
          </div>

          {listed.length === 0 ? (
            <Empty title="No entries match" message="Try another name or clear the filters." action={<Button variant="secondary" onClick={clearAll}>Clear filters</Button>} />
          ) : byClub ? (
            clubGroups.map((g) => (
              <div key={g.club} className="border-b border-slate-100 last:border-0">
                <div className="bg-slate-50 px-4 py-3"><ClubHeading club={g.club} entries={g.entries} /></div>
                <EntryCards items={g.shown} {...rowProps} />
                <EntryTable items={g.shown} {...rowProps} />
              </div>
            ))
          ) : (
            <>
              <EntryCards items={shown} showClub {...rowProps} />
              <EntryTable items={shown} showClub {...rowProps} />
            </>
          )}
          {listed.length > limit && (
            <div className="border-t border-slate-100 p-4 text-center">
              <Button variant="secondary" onClick={() => setLimit((n) => n + PAGE)}>
                Show {Math.min(PAGE, listed.length - limit)} more
              </Button>
            </div>
          )}
        </section>
      )}

      <DetailsModal
        r={regs.find((r) => r._id === openId)}
        isPromoter={isPromoter}
        onClose={() => setOpenId(null)}
        onReview={startReview}
        onDelete={(boxer) => { setOpenId(null); setDeleteBoxer(boxer) }}
        onEmail={sendEmail}
        emailing={emailing === openId}
      />

      <Modal
        open={!!review}
        onClose={() => setReview(null)}
        title={REVIEW[review?.action]?.title}
        footer={
          <>
            <Button variant="secondary" onClick={() => setReview(null)}>Cancel</Button>
            <Button variant={review?.action === 'reject' ? 'danger' : 'primary'} onClick={confirmReview}>{REVIEW[review?.action]?.button}</Button>
          </>
        }
      >
        {review && (
          <>
            <p className="break-words font-bold text-slate-900">{nameOf(review.reg)}</p>
            <p className="mb-4 break-words text-sm text-slate-600">{clubOf(review.reg)} · {review.reg.eventId?.name || 'No event'}</p>
            <Textarea id="review-note" label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="e.g. The weight class does not match the age group." />
          </>
        )}
      </Modal>

      <Modal
        open={!!deleteBoxer}
        onClose={() => setDeleteBoxer(null)}
        title="Delete this boxer permanently?"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteBoxer(null)}>Cancel</Button>
            <Button onClick={confirmDelete} disabled={deleting} variant="danger">{deleting ? 'Deleting…' : 'Delete permanently'}</Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          <strong className="text-slate-900">{deleteBoxer?.fullName}</strong> will be removed from every event, including entries, draws, weigh-ins and recorded results. This cannot be undone.
        </p>
      </Modal>
    </div>
  )
}
