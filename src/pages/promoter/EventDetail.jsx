import { useEffect, useMemo, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { api } from '../../utils/api.js'
import { useEventWorkspace, prefetchWorkspace } from '../../utils/queryCache.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { useToast } from '../../context/ToastContext.jsx'
import { Button } from '../../components/Button.jsx'
import { Card } from '../../components/Card.jsx'
import { Empty, Spinner } from '../../components/Loading.jsx'
import { ConsoleSkeleton, LoadError, SyncIndicator, HeroBackdrop, KpiTile, MilestoneTimeline, OverflowMenu, ConsoleTabs, Section } from '../../components/Console.jsx'
import { StatusBadge, Badge } from '../../components/Badge.jsx'
import { Modal } from '../../components/Modal.jsx'
import { Input, Select, Textarea } from '../../components/Field.jsx'
import TagInput from '../../components/TagInput.jsx'
import WeightClassEditor from '../../components/WeightClassEditor.jsx'
import { Icon } from '../../components/Icons.jsx'
import { RadialProgress } from '../../components/Charts.jsx'
import { cn } from '../../utils/cn.js'
import ProEventCockpit from './ProEventCockpit.jsx'
import {
  normalizeWeightClasses,
  validateWeightClasses,
  weightCategoryLabels,
  weightClassLabel,
  weightClassLimit,
  weightClassesOfEvent,
} from '../../utils/weightClasses.js'

const PORTAL_ROLES = [
  { role: 'commentator', title: 'Commentator', desc: 'Fight card and boxer profiles for live commentary.' },
  { role: 'mc', title: 'MC', desc: 'Fight card only, for the master of ceremonies.' },
  { role: 'official', title: 'Officials', desc: 'Fight schedule and recorded results for officials.' },
  { role: 'judge', title: 'Judges', desc: 'Fight schedule and recorded results for the judging panel.' },
]

const fmtDate = (iso) => {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
}

// Category strings are user-facing labels, so compare them loosely: ignore
// case, surrounding whitespace, repeated spaces and dash variants.
const normalizeCategory = (value) =>
  String(value ?? '')
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

// Older registrations may carry the weight on the boxer profile instead of the
// per-event category, so both places are checked.
const regWeight = (r) => String(r?.category?.weight || r?.boxerId?.weightCategory || '').trim()

const fmtShort = (iso) => {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}

const daysUntil = (iso) => {
  if (!iso) return null
  const diff = Math.round((new Date(iso).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000)
  if (diff < 0) return 'Passed'
  if (diff === 0) return 'Today'
  return `${diff} day${diff === 1 ? '' : 's'}`
}

function initials(name = '') {
  return name.split(' ').filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?'
}

function DetailRow({ label, value, icon }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <dt className="flex items-center gap-2 text-slate-500">
        {icon && <Icon name={icon} className="h-3.5 w-3.5 text-slate-400" />}
        {label}
      </dt>
      <dd className="max-w-[60%] text-right font-semibold text-slate-900">{value || '—'}</dd>
    </div>
  )
}

function CategoryField({ label, value, onChange, options, placeholder }) {
  if (options?.length) {
    return (
      <Select label={label} value={value} onChange={onChange}>
        <option value="">Select {label.toLowerCase()}</option>
        {options.map((o) => (
          <option key={o} value={o}>{o}</option>
        ))}
      </Select>
    )
  }
  return <Input label={label} value={value} onChange={onChange} placeholder={placeholder} />
}

export default function EventDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const { toast } = useToast()
  const canManage = user?.role === 'promoter'

  // One request loads the whole console (event, entries, clubs, portals,
  // stats). Cached data paints instantly; a fresh copy loads in the background.
  const {
    data: workspace,
    error: loadError,
    refreshing,
    updatedAt,
    refresh,
    mutate,
  } = useEventWorkspace(id, 'detail')
  const event = workspace?.event || null
  const registrations = workspace?.registrations || null
  const assignedClubs = workspace?.assignedClubs || []
  const directory = workspace?.directory || []
  const portals = workspace?.portals || null
  const setAssignedClubs = (clubs) => mutate((prev) => ({ ...prev, assignedClubs: clubs }))
  const setPortals = (links) => mutate((prev) => ({ ...prev, portals: links }))
  const [tab, setTab] = useState(() => {
    try {
      return sessionStorage.getItem(`bmx:event-tab:${id}`) || 'overview'
    } catch {
      return 'overview'
    }
  })
  useEffect(() => {
    try {
      sessionStorage.setItem(`bmx:event-tab:${id}`, tab)
    } catch {
      // ignore
    }
  }, [id, tab])

  const [actionReg, setActionReg] = useState(null)
  const [action, setAction] = useState('')
  const [feedback, setFeedback] = useState('')
  const [busy, setBusy] = useState(false)

  const [weighReg, setWeighReg] = useState(null)
  const [weighWeight, setWeighWeight] = useState('')

  const [editOpen, setEditOpen] = useState(false)
  const [editForm, setEditForm] = useState({
    name: '',
    description: '',
    eventType: 'amateur',
    venue: '',
    location: '',
    eventDate: '',
    registrationOpens: '',
    registrationDeadline: '',
    weighInDate: '',
    rules: '',
    registrationRequirements: '',
    requireWeighIn: true,
    public: false,
  })
  const [editWeightClasses, setEditWeightClasses] = useState([])
  const [editAgeCategories, setEditAgeCategories] = useState([])

  const [portalBusy, setPortalBusy] = useState(null)

  const [assignClubOpen, setAssignClubOpen] = useState(false)
  const [clubSearch, setClubSearch] = useState('')
  const [clubBusy, setClubBusy] = useState(null)

  const [clubFormOpen, setClubFormOpen] = useState(false)
  const [clubForm, setClubForm] = useState({ name: '', contactName: '', contactEmail: '', contactPhone: '', address: '' })
  const [clubSaving, setClubSaving] = useState(false)
  const [renameGroup, setRenameGroup] = useState(null)
  const [renameValue, setRenameValue] = useState('')
  const [renaming, setRenaming] = useState(false)

  const [boxerModal, setBoxerModal] = useState(false)
  const [boxerMode, setBoxerMode] = useState('existing')
  const [boxerClubId, setBoxerClubId] = useState('')
  const [clubBoxers, setClubBoxers] = useState([])
  const [clubBoxersLoading, setClubBoxersLoading] = useState(false)
  const [boxerPickId, setBoxerPickId] = useState('')
  const [boxerCat, setBoxerCat] = useState({ weight: '', age: '', gender: '' })
  const [newBoxer, setNewBoxer] = useState({
    fullName: '',
    gender: 'M',
    dateOfBirth: '',
    experience: '',
  })
  const [boxerSaving, setBoxerSaving] = useState(false)

  const [search, setSearch] = useState('')
  const [clubFilter, setClubFilter] = useState('all')
  const [genderFilter, setGenderFilter] = useState('all')
  const [weightFilter, setWeightFilter] = useState('all')
  const [ageFilter, setAgeFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')

  // After any change, reload the workspace in the background. The current data
  // stays on screen until the fresh copy arrives, so nothing flashes.
  const load = () => {
    refresh().catch(() => {})
  }

  // Warm the draw room so opening it is instant.
  useEffect(() => {
    if (!canManage || !event || event.eventType === 'professional') return
    const t = setTimeout(() => prefetchWorkspace(id, 'draws'), 600)
    return () => clearTimeout(t)
  }, [id, canManage, event])

  useEffect(() => {
    if (!boxerModal || !boxerClubId) {
      setClubBoxers([])
      return
    }
    let cancelled = false
    setClubBoxersLoading(true)
    api(`/boxers?clubId=${boxerClubId}`)
      .then((d) => !cancelled && setClubBoxers(d.boxers || []))
      .catch(() => !cancelled && setClubBoxers([]))
      .finally(() => !cancelled && setClubBoxersLoading(false))
    return () => {
      cancelled = true
    }
  }, [boxerModal, boxerClubId])

  const regs = registrations || []
  const assignedClubIds = useMemo(() => new Set(assignedClubs.map((c) => String(c._id))), [assignedClubs])
  const eventWeightClasses = useMemo(() => weightClassesOfEvent(event), [event])
  const eventWeightLabels = useMemo(() => eventWeightClasses.map(weightClassLabel), [eventWeightClasses])
  const eventType = event?.eventType || 'amateur'
  const isPro = eventType === 'professional'

  // Weight filter options and alias resolution. A weight class can be stored
  // as its full label ("Flyweight · 48–51 kg"), its name ("Flyweight") or just
  // its limit ("48–51 kg") depending on when the registration was created.
  // All of those forms resolve to the same canonical option so filtering works
  // no matter which format the registration used.
  const weightMeta = useMemo(() => {
    const options = []
    const seen = new Set()
    const aliases = new Map()

    const canonical = (value) => {
      const key = normalizeCategory(value)
      return aliases.get(key) || key
    }

    eventWeightClasses.forEach((cls) => {
      const label = weightClassLabel(cls)
      if (!label) return
      const key = normalizeCategory(label)
      const forms = [
        key,
        normalizeCategory(cls?.name),
        normalizeCategory(weightClassLimit(cls)),
        normalizeCategory(cls?.label),
        // Legacy events store only the label string, so also map its parts
        // ("Flyweight", "48–51 kg") back to the full label.
        ...String(label).split('·').map((part) => normalizeCategory(part)),
      ].filter(Boolean)
      forms.forEach((form) => aliases.set(form, key))
      if (seen.has(key)) return
      seen.add(key)
      options.push(label)
    })

    regs.forEach((r) => {
      const raw = regWeight(r)
      if (!raw) return
      const key = normalizeCategory(raw)
      if (seen.has(key) || aliases.has(key)) return
      seen.add(key)
      options.push(raw)
    })

    options.sort((a, b) => a.localeCompare(b))
    return { options, canonical }
  }, [eventWeightClasses, regs])

  const pendingCount = regs.filter((r) => ['pending_approval', 'needs_correction'].includes(r.status)).length
  const eligibleCount = regs.filter((r) => ['eligible', 'completed'].includes(r.status)).length
  const weighedCount = regs.filter((r) => r.weighIn?.status === 'successful').length
  const boutCount = workspace?.stats?.boutCount || 0
  const completedBouts = workspace?.stats?.completedBouts || 0
  const countdown = event ? daysUntil(event.eventDate) : null

  const clubGroups = useMemo(() => {
    const groups = new Map()
    assignedClubs.forEach((c) => {
      groups.set(String(c._id), { key: String(c._id), club: c, name: c.name, boxers: [], assigned: true })
    })
    regs.forEach((r) => {
      const clubId = r.boxerId?.clubId ? String(r.boxerId.clubId) : null
      const name = r.boxerId?.clubName || r.clubName || 'Unattached'
      const key = clubId || `name:${name.toLowerCase()}`
      if (!groups.has(key)) {
        groups.set(key, { key, club: null, name, boxers: [], assigned: false })
      }
      groups.get(key).boxers.push(r)
    })
    return [...groups.values()].sort((a, b) => b.boxers.length - a.boxers.length || a.name.localeCompare(b.name))
  }, [assignedClubs, regs])

  const genderSplit = useMemo(() => {
    const male = regs.filter((r) => r.boxerId?.gender === 'M').length
    const female = regs.filter((r) => r.boxerId?.gender === 'F').length
    return { male, female }
  }, [regs])

  const weighPct = regs.length ? Math.round((weighedCount / regs.length) * 100) : 0
  const approvalPct = regs.length ? Math.round(((regs.length - pendingCount) / regs.length) * 100) : 0

  const availableDirectory = useMemo(() => {
    const q = clubSearch.trim().toLowerCase()
    return directory.filter((c) => {
      if (assignedClubIds.has(String(c._id))) return false
      if (!q) return true
      return (
        (c.name || '').toLowerCase().includes(q) ||
        (c.contactName || '').toLowerCase().includes(q) ||
        (c.contactEmail || '').toLowerCase().includes(q)
      )
    })
  }, [directory, assignedClubIds, clubSearch])

  const availableBoxers = useMemo(() => {
    const registeredIds = new Set(regs.map((r) => String(r.boxerId?._id || r.boxerId || '')))
    return clubBoxers.filter((b) => !registeredIds.has(String(b._id)))
  }, [clubBoxers, regs])

  const filteredRegs = useMemo(() => {
    const q = search.trim().toLowerCase()
    const gender = genderFilter === 'all' ? '' : genderFilter
    const weight = weightFilter === 'all' ? '' : weightFilter
    const age = ageFilter === 'all' ? '' : ageFilter
    const status = statusFilter === 'all' ? '' : statusFilter
    return regs.filter((r) => {
      const clubKey = r.boxerId?.clubId ? String(r.boxerId.clubId) : `name:${(r.boxerId?.clubName || r.clubName || '').toLowerCase()}`
      if (clubFilter !== 'all' && clubKey !== clubFilter) return false
      if (gender && r.boxerId?.gender !== gender) return false
      if (weight && weightMeta.canonical(regWeight(r)) !== weightMeta.canonical(weight)) return false
      if (age && normalizeCategory(r.category?.age) !== normalizeCategory(age)) return false
      if (status && r.status !== status) return false
      if (!q) return true
      return (
        (r.boxerId?.fullName || '').toLowerCase().includes(q) ||
        (r.boxerId?.clubName || r.clubName || '').toLowerCase().includes(q) ||
        (r.category?.weight || r.boxerId?.weightCategory || '').toLowerCase().includes(q) ||
        (r.category?.age || '').toLowerCase().includes(q)
      )
    })
  }, [regs, search, clubFilter, genderFilter, weightFilter, ageFilter, statusFilter, weightMeta])

  const runAction = async () => {
    setBusy(true)
    try {
      await api(`/registrations/manage?id=${actionReg._id}`, { method: 'POST', body: { action, feedback } })
      toast('Updated successfully')
      setActionReg(null)
      setFeedback('')
      load()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const recordWeight = async () => {
    if (!weighWeight) {
      toast('Enter an official weight', 'error')
      return
    }
    setBusy(true)
    try {
      await api(`/weighins/record?registrationId=${weighReg._id}`, {
        method: 'POST',
        body: { officialWeightKg: Number(weighWeight) },
      })
      toast('Weigh-in recorded')
      setWeighReg(null)
      setWeighWeight('')
      load()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const setEligibility = async (reg, eligible) => {
    setBusy(true)
    try {
      await api(`/registrations/manage?id=${reg._id}`, {
        method: 'POST',
        body: { action: eligible ? 'mark_eligible' : 'mark_ineligible' },
      })
      toast(eligible ? 'Boxer marked eligible' : 'Boxer marked not eligible')
      load()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  // Optimistic: flip the UI first, then confirm with the server.
  const patchEventLocally = (patch) =>
    mutate((prev) => (prev ? { ...prev, event: { ...prev.event, ...patch } } : prev))

  const toggleRegistration = async (open) => {
    patchEventLocally({ registrationOpen: open })
    try {
      await api(`/events/update?id=${id}`, { method: 'PATCH', body: { registrationOpen: open } })
      toast(open ? 'Registration opened' : 'Registration closed')
      load()
    } catch (err) {
      toast(err.message, 'error')
      load()
    }
  }

  const changeStatus = async (status) => {
    const registrationOpen = status === 'open' || status === 'in_progress'
    patchEventLocally({ status, registrationOpen })
    try {
      await api(`/events/update?id=${id}`, { method: 'PATCH', body: { status, registrationOpen } })
      toast(`Event status set to ${status.replace('_', ' ')}`)
      load()
    } catch (err) {
      toast(err.message, 'error')
      load()
    }
  }

  const openEdit = () => {
    setEditForm({
      name: event.name || '',
      description: event.description || '',
      eventType: event.eventType || 'amateur',
      venue: event.venue || '',
      location: event.location || '',
      eventDate: event.eventDate ? String(event.eventDate).slice(0, 10) : '',
      registrationOpens: event.registrationOpens ? String(event.registrationOpens).slice(0, 10) : '',
      registrationDeadline: event.registrationDeadline ? String(event.registrationDeadline).slice(0, 10) : '',
      weighInDate: event.weighInDate ? String(event.weighInDate).slice(0, 10) : '',
      rules: event.rules || '',
      registrationRequirements: event.registrationRequirements || '',
      requireWeighIn: event.requireWeighIn ?? true,
      public: event.public || false,
    })
    setEditWeightClasses(weightClassesOfEvent(event))
    setEditAgeCategories([...(event.ageCategories || [])])
    setEditOpen(true)
  }

  const saveEdit = async () => {
    const weightError = validateWeightClasses(editWeightClasses)
    if (weightError) {
      toast(weightError, 'error')
      return
    }
    setBusy(true)
    try {
      const normalizedWeightClasses = normalizeWeightClasses(editWeightClasses)
      await api(`/events/update?id=${id}`, {
        method: 'PATCH',
        body: {
          name: editForm.name,
          description: editForm.description,
          eventType: editForm.eventType,
          ...(editForm.eventType === 'professional' ? { registrationOpen: false } : {}),
          venue: editForm.venue,
          location: editForm.location,
          eventDate: editForm.eventDate ? new Date(editForm.eventDate) : null,
          registrationOpens: editForm.registrationOpens ? new Date(editForm.registrationOpens) : null,
          registrationDeadline: editForm.registrationDeadline ? new Date(editForm.registrationDeadline) : null,
          weighInDate: editForm.weighInDate ? new Date(editForm.weighInDate) : null,
          rules: editForm.rules,
          registrationRequirements: editForm.registrationRequirements,
          weightClasses: normalizedWeightClasses,
          weightCategories: weightCategoryLabels(normalizedWeightClasses),
          ageCategories: editAgeCategories,
          requireWeighIn: editForm.requireWeighIn,
          public: editForm.public,
        },
      })
      toast('Event details updated')
      setEditOpen(false)
      load()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = async () => {
    if (!window.confirm(`Delete event "${event.name}"? This cannot be undone.`)) return
    setBusy(true)
    try {
      await api(`/events?id=${id}`, { method: 'DELETE' })
      toast('Event deleted')
      navigate('/app/events')
    } catch (err) {
      toast(err.message, 'error')
      setBusy(false)
    }
  }

  const assignClub = async (clubId) => {
    setClubBusy(clubId)
    try {
      const d = await api('/event-clubs', { method: 'POST', body: { eventId: id, clubId } })
      setAssignedClubs(d.clubs || [])
      toast('Club assigned to event')
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setClubBusy(null)
    }
  }

  const removeClub = async (clubId) => {
    setClubBusy(clubId)
    try {
      let res = await api(`/event-clubs?eventId=${id}&clubId=${clubId}`, { method: 'DELETE' })
      if (res.requiresConfirmation) {
        if (!window.confirm(`${res.message}\n\nRemove the club and its boxers from this event?`)) return
        res = await api(`/event-clubs?eventId=${id}&clubId=${clubId}&force=true`, { method: 'DELETE' })
      }
      setAssignedClubs(res.clubs || [])
      toast('Club removed from event')
      load()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setClubBusy(null)
    }
  }

  const downloadReport = async () => {
    // Rows reflect the active filters, in the same order as the table.
    const normalizeGender = (value) => {
      const raw = String(value ?? '').trim().toLowerCase()
      if (raw === 'm' || raw === 'male') return 'Male'
      if (raw === 'f' || raw === 'female') return 'Female'
      if (raw === 'mixed') return 'Mixed'
      return ''
    }

    const humanStatus = (status) => {
      if (!status) return '—'
      return String(status)
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (m) => m.toUpperCase())
    }

    const reportData = filteredRegs.map((r) => {
      return {
        boxer: r.boxerId?.fullName || 'Boxer',
        club: r.boxerId?.clubName || r.clubName || 'Unattached',
        weightCategory: regWeight(r) || 'Unassigned',
        gender: normalizeGender(r.boxerId?.gender) || normalizeGender(r.category?.gender) || '—',
        status: humanStatus(r.status),
      }
    })

    if (reportData.length === 0) {
      toast('No boxers match the current filters', 'warning')
      return
    }

    const { jsPDF } = await import('jspdf')
    const { autoTable } = await import('jspdf-autotable')

    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
    const pageW = doc.internal.pageSize.getWidth()
    const pageH = doc.internal.pageSize.getHeight()

    // Palette
    const NAVY = [15, 23, 42]
    const BLUE = [37, 99, 235]
    const GOLD = [202, 138, 4]
    const LIGHT = [241, 245, 249]
    const MUTED = [100, 116, 139]
    const GREEN = [21, 128, 61]
    const AMBER = [180, 83, 9]

    // Header band
    doc.setFillColor(...NAVY)
    doc.rect(0, 0, pageW, 30, 'F')
    doc.setFillColor(...GOLD)
    doc.rect(0, 30, pageW, 1.4, 'F')

    doc.setTextColor(255, 255, 255)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(18)
    doc.text('Boxer Report', 14, 13)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    doc.setTextColor(203, 213, 225)
    doc.text(event?.name || 'Event', 14, 20)
    doc.text(
      [fmtDate(event?.eventDate), event?.venue, event?.location].filter(Boolean).join('  ·  '),
      14,
      25
    )
    doc.setFontSize(8)
    doc.text(`Generated ${fmtDate(new Date().toISOString())}`, pageW - 14, 25, { align: 'right' })

    // Summary chips
    const total = reportData.length
    const maleCount = reportData.filter((r) => r.gender === 'Male').length
    const femaleCount = reportData.filter((r) => r.gender === 'Female').length
    const categoryCount = new Set(reportData.map((r) => r.weightCategory)).size

    const chips = [
      ['Total boxers', String(total)],
      ['Male', String(maleCount)],
      ['Female', String(femaleCount)],
      ['Weight categories', String(categoryCount)],
    ]
    const chipW = (pageW - 28 - 3 * 4) / 4
    chips.forEach(([label, value], i) => {
      const x = 14 + i * (chipW + 4)
      doc.setFillColor(...LIGHT)
      doc.roundedRect(x, 36, chipW, 13, 2, 2, 'F')
      doc.setTextColor(...MUTED)
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(6.5)
      doc.text(label.toUpperCase(), x + 3, 41)
      doc.setTextColor(...NAVY)
      doc.setFontSize(13)
      doc.text(value, x + 3, 47)
    })

    // Table
    const headers = ['Boxer', 'Club', 'Weight Category', 'Gender', 'Status']
    const rows = reportData.map((r) => [
      r.boxer,
      r.club,
      r.weightCategory,
      r.gender,
      r.status,
    ])

    autoTable(doc, {
      startY: 54,
      head: [headers],
      body: rows,
      theme: 'grid',
      margin: { left: 14, right: 14, bottom: 16 },
      styles: {
        font: 'helvetica',
        fontSize: 8,
        cellPadding: { top: 2.4, bottom: 2.4, left: 2.5, right: 2.5 },
        lineColor: [226, 232, 240],
        lineWidth: 0.15,
        textColor: NAVY,
        valign: 'middle',
      },
      headStyles: {
        fillColor: BLUE,
        textColor: 255,
        fontStyle: 'bold',
        fontSize: 8,
      },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      // Widths must add up to the usable width (297 - 14 - 14 = 269 mm) so the
      // table never spills off the right edge on landscape A4.
      columnStyles: {
        0: { cellWidth: 92, fontStyle: 'bold' },
        1: { cellWidth: 68 },
        2: { cellWidth: 60 },
        3: { cellWidth: 20, halign: 'center' },
        4: { cellWidth: 29 },
      },
      didParseCell: (data) => {
        if (data.section !== 'body' || data.column.index !== 4) return
        const value = String(data.cell.raw || '')
        if (/completed|eligible|approved|cleared/i.test(value)) {
          data.cell.styles.textColor = GREEN
          data.cell.styles.fontStyle = 'bold'
        } else if (/pending|registered|awaiting/i.test(value)) {
          data.cell.styles.textColor = AMBER
          data.cell.styles.fontStyle = 'bold'
        }
      },
      didDrawPage: () => {
        doc.setFillColor(...NAVY)
        doc.rect(0, pageH - 10, pageW, 10, 'F')
        doc.setTextColor(255, 255, 255)
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(7)
        doc.text('BodyMax Boxing Events', 14, pageH - 3.8)
        doc.text(
          `Page ${doc.internal.getNumberOfPages()}`,
          pageW - 14,
          pageH - 3.8,
          { align: 'right' }
        )
      },
    })

    doc.save(`boxer-report-${event?.name?.replace(/[^\w-]+/g, '-') || 'event'}-${new Date().toISOString().slice(0, 10)}.pdf`)
    toast(`${total} boxer${total === 1 ? '' : 's'} exported to PDF`, 'success')
  }

  const createClub = async (e) => {
    e?.preventDefault()
    if (!clubForm.name.trim()) {
      toast('Club name is required', 'error')
      return
    }
    setClubSaving(true)
    try {
      const created = await api('/clubs', { method: 'POST', body: clubForm })
      const clubId = created.club?._id
      if (clubId) {
        const d = await api('/event-clubs', { method: 'POST', body: { eventId: id, clubId } })
        setAssignedClubs(d.clubs || [])
      }
      toast('Club created and assigned')
      setClubFormOpen(false)
      setClubForm({ name: '', contactName: '', contactEmail: '', contactPhone: '', address: '' })
      load()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setClubSaving(false)
    }
  }

  const openRename = (group) => {
    setRenameGroup(group)
    setRenameValue(group.name === 'Unattached' ? '' : group.name)
  }

  // Club names are stored on the club profile, each boxer and each entry, so
  // the server updates them together; then the workspace reloads.
  const renameClub = async (e) => {
    e?.preventDefault()
    const name = renameValue.trim().replace(/\s+/g, ' ')
    if (!name) {
      toast('Club name is required', 'error')
      return
    }
    if (name === renameGroup.name) {
      setRenameGroup(null)
      return
    }
    setRenaming(true)
    try {
      const body = renameGroup.club?._id
        ? { eventId: id, clubId: renameGroup.club._id, name }
        : { eventId: id, fromName: renameGroup.name, name }
      const d = await api('/event-clubs', { method: 'PATCH', body })
      if (renameGroup.club?._id) {
        setAssignedClubs(assignedClubs.map((c) => (String(c._id) === String(renameGroup.club._id) ? { ...c, name } : c)))
      }
      if (clubFilter === renameGroup.key) setClubFilter('all')
      toast(`Club renamed to ${d.name || name}`)
      setRenameGroup(null)
      load()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setRenaming(false)
    }
  }

  const openBoxerModal = () => {
    if (isPro) {
      setBoxerMode('new')
      setBoxerClubId('')
      setBoxerPickId('')
      setBoxerCat({ weight: '', age: '', gender: '' })
      setNewBoxer({ fullName: '', gender: 'M', dateOfBirth: '', experience: '' })
      setBoxerModal(true)
      return
    }
    setBoxerMode('existing')
    setBoxerClubId(assignedClubs[0]?._id || '')
    setBoxerPickId('')
    setBoxerCat({ weight: '', age: '', gender: '' })
    setNewBoxer({ fullName: '', gender: 'M', dateOfBirth: '', experience: '' })
    setBoxerModal(true)
  }

  const assignBoxer = async () => {
    setBoxerSaving(true)
    try {
      if (isPro) {
        if (!newBoxer.fullName.trim()) {
          toast('Enter the boxer name', 'error')
          setBoxerSaving(false)
          return
        }
        await api('/pro-roster', {
          method: 'POST',
          body: {
            eventId: id,
            boxer: {
              fullName: newBoxer.fullName,
              gender: boxerCat.gender || newBoxer.gender || 'M',
              dateOfBirth: newBoxer.dateOfBirth ? new Date(newBoxer.dateOfBirth) : null,
              weightCategory: boxerCat.weight || '',
              experience: newBoxer.experience || '',
            },
            category: {
              weight: boxerCat.weight,
              gender: boxerCat.gender,
            },
            proEntry: { corner: 'red', billing: 'undercard' },
          },
        })
        toast('Professional boxer added to the fight card')
        setBoxerModal(false)
        load()
        return
      }

      if (!boxerClubId) {
        toast('Assign a club to this event first', 'error')
        setBoxerSaving(false)
        return
      }
      let boxerId = boxerPickId
      if (boxerMode === 'new') {
        if (!newBoxer.fullName.trim()) {
          toast('Enter the boxer name', 'error')
          setBoxerSaving(false)
          return
        }
        const created = await api('/boxers', {
          method: 'POST',
          body: {
            fullName: newBoxer.fullName,
            clubId: boxerClubId,
            gender: boxerCat.gender || newBoxer.gender || 'M',
            dateOfBirth: newBoxer.dateOfBirth ? new Date(newBoxer.dateOfBirth) : null,
            weightCategory: boxerCat.weight || '',
            ageCategory: boxerCat.age || '',
            experience: newBoxer.experience || '',
          },
        })
        boxerId = created.boxer?._id
      }
      if (!boxerId) {
        toast('Select a boxer to assign', 'error')
        setBoxerSaving(false)
        return
      }
      await api('/registrations', {
        method: 'POST',
        body: {
          eventId: id,
          boxerId,
          category: {
            weight: boxerCat.weight,
            age: boxerCat.age,
            gender: boxerCat.gender,
          },
        },
      })
      toast('Boxer assigned to event')
      setBoxerModal(false)
      load()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setBoxerSaving(false)
    }
  }

  const removeReg = async (reg) => {
    const name = reg.boxerId?.fullName || 'this boxer'
    if (!window.confirm(`Remove ${name} from this event? Any bouts involving this entry will be deleted.`)) return
    try {
      await api(`/registrations?id=${reg._id}`, { method: 'DELETE' })
      toast('Boxer removed from event')
      load()
    } catch (err) {
      toast(err.message, 'error')
    }
  }

  const registrationUrl = event ? `${window.location.origin}/register/${event.registrationToken}` : ''

  const copyRegistration = async () => {
    try {
      await navigator.clipboard.writeText(registrationUrl)
      toast('Registration link copied')
    } catch {
      window.prompt('Copy this link:', registrationUrl)
    }
  }

  const portalUrl = (token) => `${window.location.origin}/portal/${token}`

  const copyPortal = async (token) => {
    try {
      await navigator.clipboard.writeText(portalUrl(token))
      toast('Portal link copied')
    } catch {
      window.prompt('Copy this link:', portalUrl(token))
    }
  }

  const portalAction = async (role, act, confirmText) => {
    if (confirmText && !window.confirm(confirmText)) return
    setPortalBusy(role)
    try {
      await api(`/role-links?eventId=${id}`, { method: 'POST', body: { role, action: act } })
      toast('Portal link updated')
      const d = await api(`/role-links?eventId=${id}`)
      setPortals(d.links)
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setPortalBusy(null)
    }
  }

  const categoryLabel = (r) => {
    const parts = []
    if (r.category?.age) parts.push(r.category.age)
    if (r.category?.weight) parts.push(r.category.weight)
    if (r.category?.gender) parts.push(r.category.gender === 'Mixed' ? 'Mixed' : r.category.gender)
    return parts
  }

  if (!event || !registrations) {
    if (loadError) {
      return <LoadError error={loadError} onRetry={load} onBack={() => navigate('/app/events')} />
    }
    return <ConsoleSkeleton />
  }

  // Professional fight nights get a completely separate, promoter-managed
  // cockpit: roster built by the manager, manual fight card, no registrations.
  if (isPro) {
    return <ProEventCockpit event={event} canManage={canManage} />
  }

  // Validate a tab restored from the session against what this user can see.
  const tabs = [
    { id: 'overview', label: 'Overview', icon: 'grid' },
    ...(canManage ? [{ id: 'clubs', label: 'Clubs', icon: 'clubs', count: clubGroups.length }] : []),
    ...(canManage ? [{ id: 'boxers', label: 'Boxers', icon: 'boxers', count: regs.length }] : []),
    { id: 'registrations', label: 'Approvals', icon: 'checkCircle', count: pendingCount || undefined, attention: pendingCount > 0 },
    { id: 'weighins', label: 'Weigh-in', icon: 'scale', count: `${weighedCount}/${regs.length}` },
    ...(canManage ? [{ id: 'portals', label: 'Portals', icon: 'shield' }] : []),
  ]
  const activeTab = tabs.some((t) => t.id === tab) ? tab : 'overview'

  // ---- Derived overview data ----------------------------------------------
  const NOT_APPROVED = ['registered', 'pending_approval', 'needs_correction', 'rejected']
  const approvedCount = regs.filter((r) => !NOT_APPROVED.includes(r.status)).length
  const rejectedCount = regs.filter((r) => r.status === 'rejected' || r.status === 'not_eligible').length
  const pctOf = (n) => (regs.length ? Math.round((n / regs.length) * 100) : 0)

  const funnel = [
    { label: 'Entered', value: regs.length, color: 'bg-slate-800', hint: 'All entries' },
    { label: 'Approved', value: approvedCount, color: 'bg-brand-600', hint: `${pendingCount} waiting on you` },
    ...(event.requireWeighIn !== false ? [{ label: 'Weighed in', value: weighedCount, color: 'bg-violet-600', hint: `${Math.max(approvedCount - weighedCount, 0)} still to weigh` }] : []),
    { label: 'Cleared to fight', value: eligibleCount, color: 'bg-emerald-600', hint: rejectedCount ? `${rejectedCount} rejected / ineligible` : 'Ready for the draw' },
  ]

  const readinessParts = [approvalPct, event.requireWeighIn !== false ? weighPct : null, boutCount > 0 ? 100 : 0].filter((v) => v !== null)
  const readiness = readinessParts.length ? Math.round(readinessParts.reduce((a, b) => a + b, 0) / readinessParts.length) : 0
  const daysLeft = event.eventDate
    ? Math.round((new Date(event.eventDate).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000)
    : null

  // Weight class matrix: one row per class with gender split and weigh-in.
  const weightRows = (() => {
    const rows = new Map()
    const ensure = (label) => {
      if (!rows.has(label)) rows.set(label, { label, total: 0, male: 0, female: 0, weighed: 0 })
      return rows.get(label)
    }
    eventWeightLabels.forEach((l) => ensure(l))
    regs.forEach((r) => {
      const raw = regWeight(r)
      const match = raw ? eventWeightLabels.find((l) => weightMeta.canonical(l) === weightMeta.canonical(raw)) : null
      const row = ensure(match || raw || 'Unclassified')
      row.total += 1
      if (r.boxerId?.gender === 'F') row.female += 1
      else row.male += 1
      if (r.weighIn?.status === 'successful') row.weighed += 1
    })
    return [...rows.values()]
  })()
  const maxWeightRow = Math.max(1, ...weightRows.map((r) => r.total))

  const actions = [
    pendingCount > 0 && {
      tone: 'amber', icon: 'checkCircle', title: `Review ${pendingCount} pending entr${pendingCount === 1 ? 'y' : 'ies'}`,
      text: 'Clubs are waiting for your approval decision.', cta: 'Open approvals', go: () => setTab('registrations'),
    },
    canManage && assignedClubs.length === 0 && {
      tone: 'blue', icon: 'clubs', title: 'Assign your first club',
      text: 'Boxers are entered under clubs assigned to this event.', cta: 'Assign club', go: () => setTab('clubs'),
    },
    event.requireWeighIn !== false && approvedCount > weighedCount && {
      tone: 'violet', icon: 'scale', title: `${approvedCount - weighedCount} boxer${approvedCount - weighedCount === 1 ? '' : 's'} still to weigh in`,
      text: event.weighInDate ? `Weigh-in ${fmtDate(event.weighInDate)}.` : 'No weigh-in date set yet.', cta: 'Weigh-in desk', go: () => setTab('weighins'),
    },
    canManage && boutCount === 0 && eligibleCount >= 2 && {
      tone: 'emerald', icon: 'trophy', title: 'Build the draw',
      text: `${eligibleCount} boxers are cleared and ready to be paired.`, cta: 'Open draw room', go: () => navigate(`/app/events/${id}/draws`),
    },
    canManage && !event.public && {
      tone: 'slate', icon: 'globe', title: 'Event is hidden from the public site',
      text: 'Fans and clubs cannot find it until you publish it.', cta: 'Edit visibility', go: openEdit,
    },
    canManage && (portals || []).length === 0 && {
      tone: 'slate', icon: 'shield', title: 'No staff portals yet',
      text: 'Give judges, officials and the MC read-only access.', cta: 'Set up portals', go: () => setTab('portals'),
    },
  ].filter(Boolean)

  const ACTION_TONES = {
    amber: 'bg-amber-50 text-amber-600 ring-amber-200',
    blue: 'bg-brand-50 text-brand-600 ring-brand-200',
    violet: 'bg-violet-50 text-violet-600 ring-violet-200',
    emerald: 'bg-emerald-50 text-emerald-600 ring-emerald-200',
    slate: 'bg-slate-100 text-slate-600 ring-slate-200',
  }

  return (
    <div className="space-y-5 animate-fade">
      {refreshing && (
        <div className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden">
          <div className="h-full w-1/3 animate-[shimmer_1s_infinite] bg-gradient-to-r from-transparent via-brand-500 to-transparent" />
        </div>
      )}

      {/* Hero */}
      <section className="relative overflow-hidden rounded-3xl bg-[#070d1c] px-5 py-6 text-white shadow-[0_30px_80px_-45px_rgba(2,6,23,0.9)] ring-1 ring-white/5 sm:px-7 sm:py-7">
        <HeroBackdrop />
        <div className="relative z-10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <nav className="flex min-w-0 items-center gap-1.5 text-[11px] font-bold text-slate-400" aria-label="Breadcrumb">
              <button onClick={() => navigate('/app/events')} className="rounded-md px-1.5 py-0.5 transition hover:bg-white/10 hover:text-white">
                Events
              </button>
              <Icon name="chevronRight" className="h-3 w-3 shrink-0 text-slate-600" />
              <span className="truncate text-slate-200">{event.name}</span>
            </nav>
            <SyncIndicator refreshing={refreshing} updatedAt={updatedAt} onRefresh={load} />
          </div>

          <div className="mt-5 flex flex-wrap items-end justify-between gap-5">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-500/15 px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.14em] text-brand-200 ring-1 ring-inset ring-brand-400/30">
                  <Icon name="medal" className="h-3 w-3" />
                  Amateur tournament
                </span>
                <StatusBadge status={event.status} />
                {event.public && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-400/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-emerald-300 ring-1 ring-inset ring-emerald-400/25">
                    <Icon name="globe" className="h-3 w-3" />
                    Public
                  </span>
                )}
              </div>
              <h1 className="mt-3 text-[28px] font-black leading-[1.05] tracking-tight sm:text-[40px]">{event.name}</h1>
              <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium text-slate-300 sm:text-sm">
                <span className="inline-flex items-center gap-1.5">
                  <Icon name="calendar" className="h-4 w-4 text-slate-500" />
                  {fmtDate(event.eventDate)}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Icon name="flag" className="h-4 w-4 text-slate-500" />
                  {[event.venue, event.location].filter(Boolean).join(' · ') || 'Venue TBA'}
                </span>
                {countdown && (
                  <span
                    className={cn(
                      'rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider',
                      countdown === 'Passed'
                        ? 'bg-white/10 text-slate-400'
                        : countdown === 'Today'
                          ? 'bg-emerald-400/15 text-emerald-300 ring-1 ring-inset ring-emerald-400/30'
                          : 'bg-sky-400/15 text-sky-200 ring-1 ring-inset ring-sky-400/30'
                    )}
                  >
                    {countdown === 'Passed' ? 'Event passed' : countdown === 'Today' ? 'Fight night is today' : `Fight night in ${countdown}`}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canManage && (
                <label className="relative">
                  <span className="sr-only">Event status</span>
                  <select
                    value={event.status}
                    onChange={(e) => changeStatus(e.target.value)}
                    className="h-9 appearance-none rounded-xl border border-white/15 bg-white/10 pl-3 pr-8 text-xs font-bold text-white backdrop-blur-sm transition hover:bg-white/15 focus:border-white/30 focus:outline-none focus:ring-2 focus:ring-white/20 [&>option]:text-slate-900"
                  >
                    <option value="draft">Draft</option>
                    <option value="open">Open</option>
                    <option value="closed">Closed</option>
                    <option value="in_progress">In progress</option>
                    <option value="completed">Completed</option>
                    <option value="archived">Archived</option>
                  </select>
                  <Icon name="chevronDown" className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                </label>
              )}
              <Button
                variant="secondary"
                size="sm"
                className="h-9 border-white/15 bg-white/10 text-white hover:bg-white/15"
                onClick={() => navigate(`/app/events/${id}/results`)}
              >
                <Icon name="activity" className="mr-1.5 h-3.5 w-3.5" />
                Results
              </Button>
              {canManage && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-9 border-white text-slate-900 shadow-lg shadow-black/20"
                  onMouseEnter={() => prefetchWorkspace(id, 'draws')}
                  onClick={() => navigate(`/app/events/${id}/draws`)}
                >
                  <Icon name="trophy" className="mr-1.5 h-3.5 w-3.5" />
                  Draw room
                </Button>
              )}
              {canManage && (
                <OverflowMenu
                  items={[
                    { label: 'Edit event', hint: 'Dates, venue, categories, rules', icon: 'settings', onClick: openEdit },
                    { label: 'Copy registration link', icon: 'external', onClick: copyRegistration },
                    { label: 'Download boxer report', hint: 'PDF of every entry', icon: 'download', onClick: downloadReport },
                    { divider: true, key: 'd1' },
                    { label: 'Delete event', icon: 'close', danger: true, onClick: handleDelete, disabled: busy },
                  ]}
                />
              )}
            </div>
          </div>

          <MilestoneTimeline
            steps={[
              { label: 'Registration opens', short: 'Opens', date: event.registrationOpens },
              { label: 'Entry deadline', short: 'Deadline', date: event.registrationDeadline },
              { label: 'Weigh-in', date: event.weighInDate },
              { label: 'Fight night', short: 'Fight', date: event.eventDate },
            ]}
          />

          <div className="mt-4 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            <KpiTile
              label="Entries"
              icon="registrations"
              value={regs.length}
              sub={pendingCount ? `${pendingCount} awaiting review` : 'All reviewed'}
              pct={approvalPct}
              tone="blue"
              onClick={canManage ? () => setTab('boxers') : undefined}
            />
            <KpiTile
              label="Clubs"
              icon="clubs"
              value={clubGroups.length}
              sub={`${assignedClubs.length} officially assigned`}
              onClick={canManage ? () => setTab('clubs') : undefined}
            />
            <KpiTile
              label="Weigh-in"
              icon="scale"
              value={`${weighPct}%`}
              sub={`${weighedCount} of ${regs.length} weighed`}
              pct={weighPct}
              tone="violet"
              onClick={() => setTab('weighins')}
            />
            <KpiTile
              label="Bouts drawn"
              icon="trophy"
              value={boutCount}
              sub={boutCount ? `${completedBouts} completed` : 'No draw yet'}
              pct={boutCount ? Math.round((completedBouts / boutCount) * 100) : 0}
              tone="emerald"
              onClick={canManage ? () => navigate(`/app/events/${id}/draws`) : undefined}
            />
          </div>
        </div>
      </section>

      <ConsoleTabs
        tabs={tabs}
        active={activeTab}
        onChange={setTab}
        right={
          canManage && (
            <Button size="sm" variant="secondary" className="h-8" onClick={openBoxerModal}>
              <Icon name="usersPlus" className="mr-1.5 h-3.5 w-3.5" />
              Assign boxer
            </Button>
          )
        }
      />

      {activeTab === 'overview' && (
        <div className="grid gap-4 xl:grid-cols-3">
          <div className="space-y-4 xl:col-span-2">
            {/* Action centre */}
            <Section
              title="Action centre"
              subtitle={actions.length ? `${actions.length} thing${actions.length === 1 ? '' : 's'} need attention before fight night` : 'Everything is on track'}
              icon="zap"
              bodyClassName="p-2"
            >
              {actions.length === 0 ? (
                <div className="flex items-center gap-3 rounded-xl bg-emerald-50/70 px-4 py-4">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500 text-white">
                    <Icon name="check" className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-sm font-bold text-emerald-900">All clear</p>
                    <p className="text-xs text-emerald-700">Entries are reviewed, weigh-ins are done and the draw is built.</p>
                  </div>
                </div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {actions.map((a) => (
                    <li key={a.title}>
                      <button
                        type="button"
                        onClick={a.go}
                        className="group flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition hover:bg-slate-50"
                      >
                        <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset', ACTION_TONES[a.tone])}>
                          <Icon name={a.icon} className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-bold text-slate-900">{a.title}</span>
                          <span className="block truncate text-[11px] text-slate-500">{a.text}</span>
                        </span>
                        <span className="hidden shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-slate-500 transition group-hover:bg-white group-hover:text-brand-700 group-hover:shadow-sm sm:inline-flex">
                          {a.cta}
                          <Icon name="arrowRight" className="h-3.5 w-3.5" />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            {/* Entry funnel */}
            <Section
              title="Entry pipeline"
              subtitle="How far every entry has progressed"
              icon="activity"
              action={<span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-black text-slate-600 tabular-nums">{regs.length} total</span>}
            >
              {regs.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">No entries yet. Share the registration link to get started.</p>
              ) : (
                <div className="space-y-3.5">
                  {funnel.map((stage, i) => {
                    const pct = pctOf(stage.value)
                    const prev = i > 0 ? funnel[i - 1].value : null
                    const conv = prev ? Math.round((stage.value / prev) * 100) : null
                    return (
                      <div key={stage.label} className="grid grid-cols-[110px_1fr_auto] items-center gap-3 sm:grid-cols-[140px_1fr_auto]">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-slate-800">{stage.label}</p>
                          <p className="truncate text-[10px] text-slate-400">{stage.hint}</p>
                        </div>
                        <div className="h-7 overflow-hidden rounded-lg bg-slate-100">
                          <div
                            className={cn('flex h-full items-center justify-end rounded-lg px-2 text-[10px] font-black text-white transition-all duration-700', stage.color)}
                            style={{ width: `${Math.max(pct, stage.value ? 6 : 0)}%` }}
                          >
                            {pct >= 12 ? `${pct}%` : ''}
                          </div>
                        </div>
                        <div className="w-16 text-right">
                          <p className="text-sm font-black text-slate-900 tabular-nums">{stage.value}</p>
                          {conv !== null && <p className="text-[10px] font-semibold text-slate-400 tabular-nums">{conv}% step</p>}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </Section>

            <div className="grid gap-4 lg:grid-cols-2">
              {/* Weight class matrix */}
              <Section
                title="Weight classes"
                subtitle="Entries per class · male / female · weighed"
                icon="scale"
                bodyClassName="px-0 py-0"
              >
                {weightRows.length === 0 ? (
                  <p className="px-5 py-8 text-center text-xs text-slate-400">No weight classes configured.</p>
                ) : (
                  <div className="max-h-[340px] overflow-y-auto overflow-x-hidden">
                    <table className="w-full table-fixed text-left text-xs">
                      <thead className="sticky top-0 bg-white/95 backdrop-blur">
                        <tr className="text-[9px] font-bold uppercase tracking-[0.14em] text-slate-400">
                          <th className="py-2.5 pl-5 pr-2">Class</th>
                          <th className="w-9 px-1 py-2.5 text-center">M</th>
                          <th className="w-9 px-1 py-2.5 text-center">F</th>
                          <th className="w-[76px] py-2.5 pl-1 pr-5 text-right">Weighed</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50">
                        {weightRows.map((row) => (
                          <tr key={row.label} className="transition hover:bg-slate-50/70">
                            <td className="py-2.5 pl-5 pr-2">
                              <button
                                type="button"
                                disabled={!canManage}
                                onClick={() => {
                                  setWeightFilter(weightMeta.options.find((o) => weightMeta.canonical(o) === weightMeta.canonical(row.label)) || 'all')
                                  setTab('boxers')
                                }}
                                className="block w-full text-left disabled:cursor-default"
                              >
                                <span className="flex items-center justify-between gap-2">
                                  <span className="truncate font-bold text-slate-800">{row.label}</span>
                                  <span className="font-black text-slate-900 tabular-nums">{row.total}</span>
                                </span>
                                <span className="mt-1 block h-1 overflow-hidden rounded-full bg-slate-100">
                                  <span className="block h-full rounded-full bg-gradient-to-r from-brand-500 to-indigo-500" style={{ width: `${(row.total / maxWeightRow) * 100}%` }} />
                                </span>
                              </button>
                            </td>
                            <td className="px-1 py-2.5 text-center font-semibold text-slate-600 tabular-nums">{row.male || '–'}</td>
                            <td className="px-1 py-2.5 text-center font-semibold text-slate-600 tabular-nums">{row.female || '–'}</td>
                            <td className="py-2.5 pl-1 pr-5 text-right">
                              <span className={cn('rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums', row.total && row.weighed === row.total ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500')}>
                                {row.weighed}/{row.total}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Section>

              {/* Club leaderboard */}
              <Section
                title="Club participation"
                subtitle="Entries and weigh-ins by club"
                icon="clubs"
                action={canManage ? <button onClick={() => setTab('clubs')} className="text-[11px] font-bold text-brand-600 hover:text-brand-700">Manage</button> : null}
                bodyClassName="px-3 py-3"
              >
                {clubGroups.length === 0 ? (
                  <p className="px-2 py-8 text-center text-xs text-slate-400">No clubs in this event yet.</p>
                ) : (
                  <ol className="max-h-[316px] space-y-1 overflow-y-auto pr-1">
                    {clubGroups.slice(0, 12).map((g, i) => {
                      const weighed = g.boxers.filter((r) => r.weighIn?.status === 'successful').length
                      const max = Math.max(1, clubGroups[0]?.boxers.length || 1)
                      return (
                        <li key={g.key} className="flex items-center gap-3 rounded-xl px-2 py-2 transition hover:bg-slate-50">
                          <span className="w-4 text-right text-[10px] font-black text-slate-300 tabular-nums">{i + 1}</span>
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-teal-600 to-emerald-700 text-[10px] font-black text-white">
                            {initials(g.name)}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center justify-between gap-2">
                              <span className="truncate text-xs font-bold text-slate-800">{g.name}</span>
                              <span className="text-xs font-black text-slate-900 tabular-nums">{g.boxers.length}</span>
                            </span>
                            <span className="mt-1 flex items-center gap-2">
                              <span className="h-1 flex-1 overflow-hidden rounded-full bg-slate-100">
                                <span className="block h-full rounded-full bg-teal-600" style={{ width: `${(g.boxers.length / max) * 100}%` }} />
                              </span>
                              <span className="text-[10px] font-semibold text-slate-400 tabular-nums">{weighed} wt</span>
                            </span>
                          </span>
                        </li>
                      )
                    })}
                  </ol>
                )}
              </Section>
            </div>

            {/* Event dossier */}
            <Section title="Event dossier" subtitle="Schedule, venue and competition setup" icon="flag" bodyClassName="p-0">
              <div className="grid divide-y divide-slate-100 md:grid-cols-2 md:divide-x md:divide-y-0">
                <dl className="divide-y divide-slate-100 px-5 py-1 text-sm">
                  <DetailRow label="Fight night" value={fmtDate(event.eventDate)} icon="calendar" />
                  <DetailRow label="Venue" value={event.venue} icon="flag" />
                  <DetailRow label="Location" value={event.location} icon="globe" />
                  <DetailRow label="Weigh-in" value={fmtDate(event.weighInDate)} icon="scale" />
                  <DetailRow label="Entry deadline" value={fmtDate(event.registrationDeadline)} icon="clock" />
                </dl>
                <div className="space-y-4 px-5 py-4 text-sm">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Weight categories · {eventWeightClasses.length}</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {eventWeightClasses.length
                        ? eventWeightClasses.map((c, i) => <Badge key={eventWeightLabels[i]} tone="outline" className="px-2 py-0.5 text-[10px]">{eventWeightLabels[i]}</Badge>)
                        : <span className="text-xs text-slate-400">Not configured</span>}
                    </div>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Age categories</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {event.ageCategories?.length
                        ? event.ageCategories.map((c) => <Badge key={c} tone="outline" className="px-2 py-0.5 text-[10px]">{c}</Badge>)
                        : <span className="text-xs text-slate-400">Not configured</span>}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className={cn('rounded-xl border px-3 py-2', event.requireWeighIn ? 'border-violet-100 bg-violet-50/60' : 'border-slate-200 bg-slate-50')}>
                      <p className="text-[9px] font-bold uppercase tracking-wide text-slate-400">Weigh-in</p>
                      <p className={cn('mt-0.5 text-xs font-bold', event.requireWeighIn ? 'text-violet-700' : 'text-slate-600')}>{event.requireWeighIn ? 'Required' : 'Not required'}</p>
                    </div>
                    <div className={cn('rounded-xl border px-3 py-2', event.public ? 'border-emerald-100 bg-emerald-50/60' : 'border-slate-200 bg-slate-50')}>
                      <p className="text-[9px] font-bold uppercase tracking-wide text-slate-400">Public listing</p>
                      <p className={cn('mt-0.5 text-xs font-bold', event.public ? 'text-emerald-700' : 'text-slate-600')}>{event.public ? 'Visible' : 'Hidden'}</p>
                    </div>
                  </div>
                </div>
              </div>
              {(event.rules || event.registrationRequirements) && (
                <div className="grid gap-4 border-t border-slate-100 px-5 py-4 md:grid-cols-2">
                  {event.rules && (
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Competition rules</p>
                      <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-slate-700">{event.rules}</p>
                    </div>
                  )}
                  {event.registrationRequirements && (
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Registration requirements</p>
                      <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-slate-700">{event.registrationRequirements}</p>
                    </div>
                  )}
                </div>
              )}
            </Section>
          </div>

          {/* Right rail */}
          <div className="space-y-4">
            <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 to-slate-800 p-5 text-white shadow-lg shadow-slate-900/10">
              <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-brand-500/30 blur-3xl" />
              <div className="relative flex items-center gap-5">
                <RadialProgress value={readiness} label="ready" size={112} stroke={10} color="#38bdf8" dark />
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Fight night readiness</p>
                  <p className="mt-1 text-3xl font-black leading-none tabular-nums">
                    {daysLeft === null ? '—' : daysLeft < 0 ? 'Done' : daysLeft === 0 ? 'Today' : daysLeft}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">{daysLeft > 0 ? `day${daysLeft === 1 ? '' : 's'} to go` : daysLeft === 0 ? 'Fight night is here' : daysLeft === null ? 'No date set' : 'Event has passed'}</p>
                </div>
              </div>
              <div className="relative mt-5 space-y-2">
                {[
                  { label: 'Entries approved', pct: approvalPct },
                  ...(event.requireWeighIn !== false ? [{ label: 'Weigh-in complete', pct: weighPct }] : []),
                  { label: 'Draw built', pct: boutCount > 0 ? 100 : 0 },
                ].map((m) => (
                  <div key={m.label}>
                    <div className="flex items-center justify-between text-[11px] font-semibold text-slate-300">
                      <span>{m.label}</span>
                      <span className="tabular-nums">{m.pct}%</span>
                    </div>
                    <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10">
                      <div className="h-full rounded-full bg-gradient-to-r from-sky-400 to-emerald-400 transition-all duration-700" style={{ width: `${m.pct}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <Section title="Quick actions" subtitle="Run the event from one place" icon="zap" bodyClassName="p-2">
              <div className="space-y-1">
                {[
                  canManage && { icon: 'trophy', tone: 'bg-brand-50 text-brand-600', title: 'Draw room', text: `${boutCount} bouts on the card`, go: () => navigate(`/app/events/${id}/draws`), hover: () => prefetchWorkspace(id, 'draws') },
                  { icon: 'activity', tone: 'bg-indigo-50 text-indigo-600', title: 'Record results', text: `${completedBouts} of ${boutCount} bouts decided`, go: () => navigate(`/app/events/${id}/results`) },
                  canManage && { icon: 'usersPlus', tone: 'bg-emerald-50 text-emerald-600', title: 'Assign boxers', text: `${regs.length} entered · ${pendingCount} awaiting review`, go: openBoxerModal },
                  canManage && { icon: 'download', tone: 'bg-amber-50 text-amber-600', title: 'Boxer report', text: 'Download every entry as PDF', go: downloadReport },
                ].filter(Boolean).map((q) => (
                  <button
                    key={q.title}
                    onClick={q.go}
                    onMouseEnter={q.hover}
                    className="group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-slate-50"
                  >
                    <span className={cn('flex h-9 w-9 items-center justify-center rounded-lg', q.tone)}><Icon name={q.icon} className="h-4 w-4" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-bold text-slate-900">{q.title}</span>
                      <span className="block truncate text-[10px] text-slate-500">{q.text}</span>
                    </span>
                    <Icon name="arrowRight" className="h-4 w-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-slate-500" />
                  </button>
                ))}
              </div>
            </Section>

            <Section
              title="Registration link"
              subtitle="Clubs enter boxers directly"
              icon="external"
              action={
                <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide', event.registrationOpen ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500')}>
                  <span className={cn('h-1.5 w-1.5 rounded-full', event.registrationOpen ? 'bg-emerald-500' : 'bg-slate-400')} />
                  {event.registrationOpen ? 'Open' : 'Closed'}
                </span>
              }
            >
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                <Icon name="globe" className="h-4 w-4 shrink-0 text-slate-400" />
                <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-slate-600">{registrationUrl}</span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Button size="sm" variant="secondary" onClick={copyRegistration}>Copy link</Button>
                {canManage && (event.registrationOpen ? (
                  <Button size="sm" variant="secondary" onClick={() => toggleRegistration(false)}>Close entries</Button>
                ) : (
                  <Button size="sm" onClick={() => toggleRegistration(true)}>Open entries</Button>
                ))}
              </div>
            </Section>

            {canManage && (
              <Section title="Staff portals" subtitle="Read-only event access" icon="shield">
                <div className="space-y-1.5">
                  {PORTAL_ROLES.map((cfg) => {
                    const link = (portals || []).find((p) => p.role === cfg.role)
                    return (
                      <div key={cfg.role} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2">
                        <span className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                          <span className={cn('h-1.5 w-1.5 rounded-full', link?.active ? 'bg-emerald-500' : 'bg-slate-300')} />
                          {cfg.title}
                        </span>
                        <span className={cn('text-[10px] font-bold uppercase tracking-wide', link?.active ? 'text-emerald-600' : 'text-slate-400')}>
                          {link ? (link.active ? 'Active' : 'Disabled') : 'Not set'}
                        </span>
                      </div>
                    )
                  })}
                </div>
                <Button size="sm" variant="secondary" className="mt-3 w-full" onClick={() => setTab('portals')}>
                  Manage portal links
                  <Icon name="arrowRight" className="ml-1.5 h-3.5 w-3.5" />
                </Button>
              </Section>
            )}
          </div>
        </div>
      )}

      {activeTab === 'clubs' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-sm">
            <div>
              <p className="text-sm font-bold text-slate-900">{assignedClubs.length} clubs assigned</p>
              <p className="text-[11px] text-slate-500">{regs.length} boxers entered across {clubGroups.length} participating clubs</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => setClubFormOpen(true)}>
                <Icon name="plus" className="mr-1.5 h-3.5 w-3.5" />
                New club
              </Button>
              <Button size="sm" onClick={() => { setClubSearch(''); setAssignClubOpen(true) }}>
                <Icon name="clubs" className="mr-1.5 h-3.5 w-3.5" />
                Assign club
              </Button>
            </div>
          </div>

          {clubGroups.length === 0 ? (
            <Card>
              <Empty title="No clubs in this event yet" message="Assign a club first, then enter its boxers into the event." />
            </Card>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {clubGroups.map((g) => (
                <article key={g.key} className="group relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-[0_18px_40px_-26px_rgba(15,23,42,0.4)]">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-teal-600 to-emerald-700 text-[11px] font-black text-white shadow-sm">
                        {initials(g.name)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-slate-900">{g.name}</p>
                        <p className="truncate text-[11px] text-slate-500">{g.club?.contactName || (g.assigned ? 'Assigned club' : 'Joined via registration')}</p>
                      </div>
                    </div>
                    <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide', g.assigned ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700')}>
                      {g.assigned ? 'Assigned' : 'Unlinked'}
                    </span>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <div className="rounded-xl bg-slate-50 px-3 py-2">
                      <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Boxers</p>
                      <p className="text-lg font-black leading-tight text-slate-900">{g.boxers.length}</p>
                    </div>
                    <div className="rounded-xl bg-slate-50 px-3 py-2">
                      <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Weighed</p>
                      <p className="text-lg font-black leading-tight text-slate-900">{g.boxers.filter((r) => r.weighIn?.status === 'successful').length}</p>
                    </div>
                  </div>

                  {(g.club?.contactEmail || g.club?.contactPhone) && (
                    <div className="mt-3 space-y-1 text-[11px] text-slate-500">
                      {g.club?.contactEmail && (
                        <p className="flex items-center gap-1.5 truncate"><Icon name="mail" className="h-3.5 w-3.5 shrink-0 text-slate-400" />{g.club.contactEmail}</p>
                      )}
                      {g.club?.contactPhone && (
                        <p className="flex items-center gap-1.5 truncate"><Icon name="pulse" className="h-3.5 w-3.5 shrink-0 text-slate-400" />{g.club.contactPhone}</p>
                      )}
                    </div>
                  )}

                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    <button onClick={() => { setTab('boxers'); setClubFilter(g.key); setSearch('') }} className="inline-flex items-center gap-1 text-[11px] font-bold text-brand-700 hover:text-brand-800">
                      View boxers
                      <Icon name="arrowRight" className="h-3.5 w-3.5" />
                    </button>
                    <div className="flex items-center gap-1">
                      {canManage && (g.club || g.name !== 'Unattached') && (
                        <Button size="sm" variant="ghost" className="text-slate-600 hover:bg-slate-100 hover:text-slate-900" onClick={() => openRename(g)}>
                          Rename
                        </Button>
                      )}
                      {g.assigned ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                          disabled={clubBusy === g.club?._id}
                          onClick={() => removeClub(g.club._id)}
                        >
                          {clubBusy === g.club?._id ? 'Removing…' : 'Remove'}
                        </Button>
                      ) : (
                        <span className="text-[10px] font-medium text-slate-400">From registration link</span>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'boxers' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-sm">
            <div>
              <p className="text-sm font-bold text-slate-900">{isPro ? 'Professional roster' : 'Assigned boxers'}</p>
              <p className="text-[11px] text-slate-500">{isPro ? 'Promoter-managed professional fighters on this card.' : 'Boxers entered into this event, tracked with categories and weigh-in.'}</p>
            </div>
            <Button size="sm" onClick={openBoxerModal}>
              <Icon name="usersPlus" className="mr-1.5 h-3.5 w-3.5" />
              {isPro ? 'Add professional boxer' : 'Assign boxer'}
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { label: 'Assigned boxers', value: regs.length, icon: 'boxers', tone: 'bg-brand-50 text-brand-600' },
              { label: 'Male / Female', value: `${genderSplit.male} / ${genderSplit.female}`, icon: 'users', tone: 'bg-blue-50 text-blue-600' },
              { label: 'Weighed in', value: weighedCount, icon: 'scale', tone: 'bg-violet-50 text-violet-600' },
              { label: 'Awaiting approval', value: pendingCount, icon: 'clock', tone: 'bg-amber-50 text-amber-600' },
            ].map((s) => (
              <div key={s.label} className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
                <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', s.tone)}>
                  <Icon name={s.icon} className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-slate-400">{s.label}</p>
                  <p className="truncate text-lg font-black leading-tight text-slate-900">{s.value}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm">
            <div className="flex min-w-[200px] flex-1 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2 focus-within:border-brand-300 focus-within:bg-white focus-within:ring-4 focus-within:ring-brand-500/10">
              <Icon name="search" className="h-4 w-4 shrink-0 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search boxer, club or weight…"
                className="min-w-0 flex-1 border-0 bg-transparent p-0 text-xs font-medium text-slate-700 placeholder:text-slate-400 focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-2">
              <select
                value={genderFilter}
                onChange={(e) => setGenderFilter(e.target.value)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 focus:border-brand-300 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
              >
                <option value="all">All genders</option>
                <option value="M">Male</option>
                <option value="F">Female</option>
              </select>
              <select
                value={weightFilter}
                onChange={(e) => setWeightFilter(e.target.value)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 focus:border-brand-300 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
              >
                <option value="all">All weights</option>
                {weightMeta.options.map((w) => (
                  <option key={w} value={w}>{w}</option>
                ))}
              </select>
              <select
                value={ageFilter}
                onChange={(e) => setAgeFilter(e.target.value)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 focus:border-brand-300 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
              >
                <option value="all">All ages</option>
                {event.ageCategories?.length
                  ? event.ageCategories.map((c) => <option key={c} value={c}>{c}</option>)
                  : <option value="none">Not configured</option>}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 focus:border-brand-300 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
              >
                <option value="all">All statuses</option>
                <option value="registered">Registered</option>
                <option value="pending_approval">Pending approval</option>
                <option value="needs_correction">Needs correction</option>
                <option value="approved">Approved</option>
                <option value="awaiting_weighin">Awaiting weigh-in</option>
                <option value="weighed">Weighed</option>
                <option value="eligible">Eligible</option>
                <option value="completed">Completed</option>
              </select>
            </div>
            <Button size="sm" onClick={downloadReport} className="ml-2 h-9 px-4 justify-center">
              <Icon name="download" className="mr-1.5 h-3.5 w-3.5" />
              Download Report
            </Button>
          </div>

          {!assignedClubs.length && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
              <span className="flex items-center gap-2 font-semibold">
                <Icon name="alert" className="h-4 w-4" />
                Assign a club to this event before entering boxers.
              </span>
              <Button size="sm" variant="secondary" onClick={() => setTab('clubs')}>Go to clubs</Button>
            </div>
          )}

          {filteredRegs.length === 0 ? (
            <Card>
              <Empty
                title={regs.length === 0 ? 'No boxers assigned' : 'No matching boxers'}
                message={regs.length === 0 ? 'Assign a club, then add its boxers to this event.' : 'Try a different search or club filter.'}
              />
            </Card>
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[860px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/60 text-[10px] uppercase tracking-[0.12em] text-slate-400">
                      <th className="px-5 py-3 font-bold">Boxer</th>
                      <th className="px-5 py-3 font-bold">Club</th>
                      <th className="px-5 py-3 font-bold">Category</th>
                      <th className="px-5 py-3 font-bold">Record</th>
                      <th className="px-5 py-3 font-bold">Weigh-in</th>
                      <th className="px-5 py-3 font-bold">Status</th>
                      <th className="px-5 py-3 text-right font-bold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {filteredRegs.map((r) => (
                      <tr key={r._id} className="group transition hover:bg-slate-50/70">
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-3">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-slate-700 to-slate-950 text-[10px] font-bold text-white">
                              {initials(r.boxerId?.fullName)}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate font-bold text-slate-900">{r.boxerId?.fullName || 'Boxer'}</p>
                              <p className="text-[11px] text-slate-500">
                                {r.boxerId?.gender === 'F' ? 'Female' : 'Male'}
                                {r.boxerId?.nationality ? ` · ${r.boxerId.nationality}` : ''}
                                {r.numberOfBouts !== undefined && r.numberOfBouts !== null ? ` · ${r.numberOfBouts} bout${r.numberOfBouts === 1 ? '' : 's'}` : ''}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-3">
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                            <Icon name="clubs" className="h-3.5 w-3.5 text-slate-400" />
                            {r.boxerId?.clubName || r.clubName || 'Unattached'}
                          </span>
                        </td>
                        <td className="px-5 py-3">
                          <div className="flex flex-wrap gap-1">
                            {regWeight(r) && <Badge tone="blue" className="text-[10px]">{regWeight(r)}</Badge>}
                            {r.category?.age && <Badge tone="slate" className="text-[10px]">{r.category.age}</Badge>}
                            {!regWeight(r) && !r.category?.age && <span className="text-xs text-slate-400">—</span>}
                          </div>
                        </td>
                        <td className="px-5 py-3">
                          <span className="inline-flex items-center gap-1 rounded-lg bg-slate-50 px-2 py-1 text-[10px] font-bold text-slate-700">
                            <span className="text-emerald-600">{r.boxerId?.boxingRecord?.wins || 0}W</span>
                            <span className="text-slate-300">/</span>
                            <span className="text-rose-500">{r.boxerId?.boxingRecord?.losses || 0}L</span>
                            <span className="text-slate-300">/</span>
                            <span className="text-slate-500">{r.boxerId?.boxingRecord?.draws || 0}D</span>
                          </span>
                        </td>
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-2">
                            <StatusBadge status={r.weighIn?.status} />
                            {r.weighIn?.officialWeightKg ? <span className="text-[10px] font-bold text-slate-600">{r.weighIn.officialWeightKg} kg</span> : null}
                          </div>
                        </td>
                        <td className="px-5 py-3"><StatusBadge status={r.status} /></td>
                        <td className="px-5 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            {r.weighIn?.status !== 'successful' ? (
                              <button
                                onClick={() => { setWeighReg(r); setWeighWeight(r.boxerId?.registeredWeightKg || '') }}
                                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-600 transition hover:border-violet-200 hover:bg-violet-50 hover:text-violet-700"
                              >
                                Weigh in
                              </button>
                            ) : (
                              <span className="text-[10px] font-bold text-emerald-600">Cleared</span>
                            )}
                            <button
                              onClick={() => removeReg(r)}
                              className="rounded-lg px-2 py-1.5 text-[11px] font-bold text-rose-600 transition hover:bg-rose-50"
                            >
                              Remove
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {activeTab === 'registrations' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-sm">
            <div>
              <p className="text-sm font-bold text-slate-900">Approval queue</p>
              <p className="text-[11px] text-slate-500">{pendingCount} entries need a decision · {regs.length} total</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => setTab('boxers')}>
                <Icon name="boxers" className="mr-1.5 h-3.5 w-3.5" />
                Assigned boxers
              </Button>
              <Button size="sm" variant="secondary" onClick={() => navigate('/app/registrations')}>
                <Icon name="external" className="mr-1.5 h-3.5 w-3.5" />
                All registrations
              </Button>
            </div>
          </div>

          {regs.length === 0 ? (
            <Card>
              <Empty title="No registrations yet" message="Share the registration link to get boxers signed up." />
            </Card>
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/60 text-[10px] uppercase tracking-[0.12em] text-slate-400">
                      <th className="px-5 py-3 font-bold">Boxer</th>
                      <th className="px-5 py-3 font-bold">Club</th>
                      <th className="px-5 py-3 font-bold">Category</th>
                      <th className="px-5 py-3 font-bold">Status</th>
                      <th className="px-5 py-3 text-right font-bold">Decision</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {regs.map((r) => (
                      <tr key={r._id} className="transition hover:bg-slate-50/70">
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-3">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-[10px] font-bold text-white">
                              {initials(r.boxerId?.fullName)}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate font-bold text-slate-900">{r.boxerId?.fullName || 'Boxer'}</p>
                              {r.promoterFeedback && <p className="max-w-56 truncate text-[11px] text-slate-500">Feedback: {r.promoterFeedback}</p>}
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-3 text-xs text-slate-600">{r.boxerId?.clubName || r.clubName || '—'}</td>
                        <td className="px-5 py-3">
                          <div className="flex flex-wrap gap-1">
                            {categoryLabel(r).length === 0
                              ? <span className="text-xs text-slate-400">—</span>
                              : categoryLabel(r).map((c) => (
                                  <span key={c} className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">{c}</span>
                                ))}
                          </div>
                        </td>
                        <td className="px-5 py-3"><StatusBadge status={r.status} /></td>
                        <td className="px-5 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            {['pending_approval', 'needs_correction'].includes(r.status) ? (
                              <>
                                <Button size="sm" onClick={() => { setActionReg(r); setAction('approve') }}>Approve</Button>
                                <Button size="sm" variant="secondary" onClick={() => { setActionReg(r); setAction('needs_correction') }}>Change</Button>
                                <Button size="sm" variant="danger" onClick={() => { setActionReg(r); setAction('reject') }}>Reject</Button>
                              </>
                            ) : (
                              <span className="text-xs text-slate-300">—</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {activeTab === 'weighins' && (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                <div>
                  <p className="text-sm font-bold text-slate-900">Weigh-in progress</p>
                  <p className="text-[11px] text-slate-500">{weighedCount} of {regs.length} boxers have a successful official weigh-in</p>
                </div>
                <span className="rounded-full bg-violet-50 px-3 py-1 text-xs font-black text-violet-700">{weighPct}%</span>
              </div>
              <div className="px-5 pb-5">
                <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-indigo-500 transition-all duration-700" style={{ width: `${weighPct}%` }} />
                </div>
              </div>
            </Card>
            <Card className="flex items-center justify-center gap-5 px-5 py-4">
              <RadialProgress value={weighPct} label="complete" size={120} stroke={10} color="#7c3aed" />
            </Card>
          </div>

          <Card className="overflow-hidden">
            {regs.length === 0 ? (
              <Empty title="No boxers to weigh in" message="Assign boxers to this event first." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/60 text-[10px] uppercase tracking-[0.12em] text-slate-400">
                      <th className="px-5 py-3 font-bold">Boxer</th>
                      <th className="px-5 py-3 font-bold">Club</th>
                      <th className="px-5 py-3 font-bold">Official weight</th>
                      <th className="px-5 py-3 font-bold">Weighed</th>
                      <th className="px-5 py-3 font-bold">Weigh-in</th>
                      <th className="px-5 py-3 font-bold">Status</th>
                      <th className="px-5 py-3 text-right font-bold">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {regs.map((r) => (
                      <tr key={r._id} className="transition hover:bg-slate-50/70">
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-3">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-[10px] font-bold text-white">
                              {initials(r.boxerId?.fullName)}
                            </span>
                            <span className="font-bold text-slate-900">{r.boxerId?.fullName || 'Boxer'}</span>
                          </div>
                        </td>
                        <td className="px-5 py-3 text-xs text-slate-600">{r.boxerId?.clubName || r.clubName || '—'}</td>
                        <td className="px-5 py-3 font-bold text-slate-900">{r.weighIn?.officialWeightKg ? `${r.weighIn.officialWeightKg} kg` : '—'}</td>
                        <td className="px-5 py-3 whitespace-nowrap text-xs text-slate-500">
                          {r.weighIn?.weighedAt ? fmtShort(r.weighIn.weighedAt) : '—'}
                        </td>
                        <td className="px-5 py-3"><StatusBadge status={r.weighIn?.status} /></td>
                        <td className="px-5 py-3"><StatusBadge status={r.status} /></td>
                        <td className="px-5 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            {r.weighIn?.status !== 'successful' ? (
                              <Button size="sm" variant="secondary" onClick={() => { setWeighReg(r); setWeighWeight(r.boxerId?.registeredWeightKg || '') }}>
                                Record weight
                              </Button>
                            ) : (
                              <>
                                {r.status !== 'eligible' && (
                                  <Button size="sm" disabled={busy} onClick={() => setEligibility(r, true)}>Mark eligible</Button>
                                )}
                                <Button size="sm" variant="danger" disabled={busy} onClick={() => setEligibility(r, false)}>Not eligible</Button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {activeTab === 'portals' && (
        <div className="space-y-4">
          <Card className="p-5">
            <h3 className="text-sm font-bold text-slate-900">Staff portals</h3>
            <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-500">
              Generate a read-only link for each role and send it directly to the person. Nobody needs an account, and the link
              stops working the moment you disable, regenerate or remove it.
            </p>
          </Card>
          <div className="grid gap-3 lg:grid-cols-2">
            {PORTAL_ROLES.map((cfg) => {
              const link = (portals || []).find((p) => p.role === cfg.role)
              const isBusy = portalBusy === cfg.role
              return (
                <Card key={cfg.role} className="p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">{cfg.title} portal</h4>
                      <p className="text-[11px] text-slate-500">{cfg.desc}</p>
                    </div>
                    {link && (
                      <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold', link.active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500')}>
                        <span className={cn('h-1.5 w-1.5 rounded-full', link.active ? 'bg-emerald-500' : 'bg-slate-300')} />
                        {link.active ? 'Active' : 'Disabled'}
                      </span>
                    )}
                  </div>
                  {link ? (
                    <div className="mt-4">
                      <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                        <Icon name="globe" className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-slate-600">{portalUrl(link.token)}</span>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button size="sm" variant="secondary" onClick={() => copyPortal(link.token)}>Copy link</Button>
                        <Button size="sm" variant="secondary" disabled={isBusy} onClick={() => portalAction(cfg.role, 'regenerate', 'Generate a new link? The old link will stop working immediately.')}>
                          {isBusy ? 'Working…' : 'New link'}
                        </Button>
                        <Button size="sm" variant="secondary" disabled={isBusy} onClick={() => portalAction(cfg.role, 'toggle')}>
                          {link.active ? 'Disable' : 'Enable'}
                        </Button>
                        <Button size="sm" variant="danger" disabled={isBusy} onClick={() => portalAction(cfg.role, 'remove', 'Remove this portal link permanently?')}>
                          Remove
                        </Button>
                      </div>
                      {link.lastUsedAt && <p className="mt-3 text-[10px] text-slate-400">Last opened {new Date(link.lastUsedAt).toLocaleString()}</p>}
                    </div>
                  ) : (
                    <Button className="mt-4" size="sm" disabled={isBusy} onClick={() => portalAction(cfg.role, 'create')}>
                      {isBusy ? 'Creating…' : 'Create link'}
                    </Button>
                  )}
                </Card>
              )
            })}
          </div>
        </div>
      )}

      {/* Assign club modal */}
      <Modal
        open={assignClubOpen}
        onClose={() => setAssignClubOpen(false)}
        title="Assign a club to this event"
        size="lg"
        footer={<Button variant="secondary" onClick={() => setAssignClubOpen(false)}>Done</Button>}
      >
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus-within:border-brand-300 focus-within:bg-white focus-within:ring-4 focus-within:ring-brand-500/10">
            <Icon name="search" className="h-4 w-4 shrink-0 text-slate-400" />
            <input
              value={clubSearch}
              onChange={(e) => setClubSearch(e.target.value)}
              placeholder="Search the club directory…"
              className="min-w-0 flex-1 border-0 bg-transparent p-0 text-xs font-medium text-slate-700 placeholder:text-slate-400 focus:outline-none"
            />
          </div>

          {availableDirectory.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center">
              <p className="text-sm font-bold text-slate-700">{directory.length === 0 ? 'No clubs in the directory yet' : 'All matching clubs are already assigned'}</p>
              <p className="mt-1 text-xs text-slate-500">Create a club profile to start assigning its boxers.</p>
              <Button size="sm" className="mt-3" onClick={() => { setAssignClubOpen(false); setClubFormOpen(true) }}>
                <Icon name="plus" className="mr-1.5 h-3.5 w-3.5" />
                Create club
              </Button>
            </div>
          ) : (
            <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
              {availableDirectory.map((c) => (
                <div key={c._id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-teal-600 to-emerald-700 text-[10px] font-black text-white">
                      {initials(c.name)}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-slate-900">{c.name}</p>
                      <p className="truncate text-[10px] text-slate-500">{c.contactName || c.contactEmail || 'No contact on file'}</p>
                    </div>
                  </div>
                  <Button size="sm" disabled={clubBusy === c._id} onClick={() => assignClub(c._id)}>
                    {clubBusy === c._id ? 'Adding…' : 'Assign'}
                  </Button>
                </div>
              ))}
            </div>
          )}

          <button
            onClick={() => { setAssignClubOpen(false); setClubFormOpen(true) }}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 px-3 py-2.5 text-[11px] font-bold text-slate-600 transition hover:border-brand-300 hover:bg-brand-50/50 hover:text-brand-700"
          >
            <Icon name="plus" className="h-3.5 w-3.5" />
            Create a new club instead
          </button>
        </div>
      </Modal>

      {/* Create club modal */}
      <Modal
        open={clubFormOpen}
        onClose={() => setClubFormOpen(false)}
        title="Create a club"
        footer={
          <>
            <Button variant="secondary" onClick={() => setClubFormOpen(false)}>Cancel</Button>
            <Button onClick={createClub} disabled={clubSaving}>{clubSaving ? <Spinner className="h-4 w-4 border-white" /> : 'Create & assign'}</Button>
          </>
        }
      >
        <form onSubmit={createClub} className="space-y-4">
          <Input label="Club name" value={clubForm.name} onChange={(e) => setClubForm({ ...clubForm, name: e.target.value })} required placeholder="e.g. Iron Fist Boxing Club" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Contact person" value={clubForm.contactName} onChange={(e) => setClubForm({ ...clubForm, contactName: e.target.value })} />
            <Input label="Contact phone" value={clubForm.contactPhone} onChange={(e) => setClubForm({ ...clubForm, contactPhone: e.target.value })} />
          </div>
          <Input label="Contact email" type="email" value={clubForm.contactEmail} onChange={(e) => setClubForm({ ...clubForm, contactEmail: e.target.value })} />
          <Input label="Address" value={clubForm.address} onChange={(e) => setClubForm({ ...clubForm, address: e.target.value })} />
          <p className="rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
            This creates the club profile and assigns it to this event. A login account can be added later from Users.
          </p>
        </form>
      </Modal>

      <Modal
        open={!!renameGroup}
        onClose={() => setRenameGroup(null)}
        title="Rename club"
        footer={
          <>
            <Button variant="secondary" onClick={() => setRenameGroup(null)}>Cancel</Button>
            <Button onClick={renameClub} disabled={renaming}>{renaming ? <Spinner className="h-4 w-4 border-white" /> : 'Save name'}</Button>
          </>
        }
      >
        <form onSubmit={renameClub} className="space-y-4">
          <Input label="Club name" value={renameValue} onChange={(e) => setRenameValue(e.target.value)} required autoFocus placeholder="e.g. Nyamirambo Boxing Club" />
          <p className="rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
            {renameGroup?.club
              ? 'Renames the club profile and every boxer in it, including on draws and fight cards.'
              : `Renames the club for the ${renameGroup?.boxers?.length || 0} boxer${renameGroup?.boxers?.length === 1 ? '' : 's'} in this event who registered under this name, including on draws and fight cards.`}
          </p>
        </form>
      </Modal>

      {/* Assign boxer modal */}
      <Modal
        open={boxerModal}
        onClose={() => setBoxerModal(false)}
        title="Assign a boxer to this event"
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setBoxerModal(false)}>Cancel</Button>
            <Button onClick={assignBoxer} disabled={boxerSaving}>{boxerSaving ? <Spinner className="h-4 w-4 border-white" /> : 'Assign boxer'}</Button>
          </>
        }
      >
        <div className="space-y-4">
          {!isPro && (
          <Select
            label="Club"
            value={boxerClubId}
            onChange={(e) => { setBoxerClubId(e.target.value); setBoxerPickId('') }}
          >
            <option value="">Select an assigned club</option>
            {assignedClubs.map((c) => (
              <option key={c._id} value={c._id}>{c.name}</option>
            ))}
          </Select>
          )}

          <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setBoxerMode('existing')}
              className={cn('rounded-lg px-3 py-2 text-xs font-bold transition', boxerMode === 'existing' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500')}
            >
              Existing boxer
            </button>
            <button
              type="button"
              onClick={() => setBoxerMode('new')}
              className={cn('rounded-lg px-3 py-2 text-xs font-bold transition', boxerMode === 'new' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500')}
            >
              New boxer
            </button>
          </div>

          {boxerMode === 'existing' ? (
            <div>
              <Select
                label="Boxer"
                value={boxerPickId}
                onChange={(e) => {
                  const picked = clubBoxers.find((b) => b._id === e.target.value)
                  setBoxerPickId(e.target.value)
                  setBoxerCat((prev) => ({
                    ...prev,
                    weight: picked && eventWeightLabels.includes(picked.weightCategory) ? picked.weightCategory : prev.weight,
                    age: picked && event.ageCategories?.includes(picked.ageCategory) ? picked.ageCategory : prev.age,
                    gender: picked?.gender || prev.gender,
                  }))
                }}
                disabled={clubBoxersLoading}
              >
                <option value="">{clubBoxersLoading ? 'Loading club roster…' : 'Select a boxer from this club'}</option>
                {availableBoxers.map((b) => (
                  <option key={b._id} value={b._id}>
                    {b.fullName}{b.weightCategory ? ` — ${b.weightCategory}` : ''}{b.gender ? ` (${b.gender === 'M' ? 'M' : 'F'})` : ''}
                  </option>
                ))}
              </Select>
              {!clubBoxersLoading && boxerClubId && availableBoxers.length === 0 && (
                <p className="mt-2 text-[11px] text-slate-500">No unassigned boxers in this club. Create a new boxer instead.</p>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <Input label="Full name" value={newBoxer.fullName} onChange={(e) => setNewBoxer({ ...newBoxer, fullName: e.target.value })} placeholder="Boxer's full name" />
              <div className="grid gap-4 sm:grid-cols-2">
                <Select label="Gender" value={newBoxer.gender} onChange={(e) => setNewBoxer({ ...newBoxer, gender: e.target.value })}>
                  <option value="M">Male</option>
                  <option value="F">Female</option>
                </Select>
                <Input label="Date of birth" type="date" value={newBoxer.dateOfBirth} onChange={(e) => setNewBoxer({ ...newBoxer, dateOfBirth: e.target.value })} />
              </div>
              <Input label="Experience" value={newBoxer.experience} onChange={(e) => setNewBoxer({ ...newBoxer, experience: e.target.value })} placeholder="e.g. Amateur, 3 years" />
              <p className="rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
                Pick the boxer's weight class below. Official weight is recorded at weigh-in.
              </p>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Event category</p>
            <div className="grid gap-4 sm:grid-cols-3">
              <CategoryField label="Weight" value={boxerCat.weight} onChange={(e) => setBoxerCat({ ...boxerCat, weight: e.target.value })} options={eventWeightLabels} placeholder="e.g. Flyweight · 48–51 kg" />
              {!isPro && <CategoryField label="Age" value={boxerCat.age} onChange={(e) => setBoxerCat({ ...boxerCat, age: e.target.value })} options={event.ageCategories} placeholder="e.g. Junior" />}
              <Select label="Gender category" value={boxerCat.gender} onChange={(e) => setBoxerCat({ ...boxerCat, gender: e.target.value })}>
                <option value="">Use boxer's gender</option>
                <option value="M">Male</option>
                <option value="F">Female</option>
                <option value="Mixed">Mixed</option>
              </Select>
            </div>
          </div>
        </div>
      </Modal>

      {/* Weigh-in modal */}
      <Modal
        open={!!weighReg}
        onClose={() => setWeighReg(null)}
        title={`Record weigh-in — ${weighReg?.boxerId?.fullName || ''}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setWeighReg(null)}>Cancel</Button>
            <Button onClick={recordWeight} disabled={busy}>Record weight</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input label="Official weight (kg)" type="number" step="0.1" value={weighWeight} onChange={(e) => setWeighWeight(e.target.value)} required />
        </div>
      </Modal>

      {/* Approval action modal */}
      <Modal
        open={!!actionReg}
        onClose={() => setActionReg(null)}
        title={
          {
            approve: 'Approve registration',
            reject: 'Reject registration',
            needs_correction: 'Request correction',
            mark_eligible: 'Mark boxer eligible',
            mark_ineligible: 'Mark boxer not eligible',
          }[action] || 'Action'
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setActionReg(null)}>Cancel</Button>
            <Button onClick={runAction} disabled={busy} variant={action.includes('reject') ? 'danger' : 'primary'}>Confirm</Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          {actionReg?.boxerId?.fullName} — {actionReg?.boxerId?.clubName || actionReg?.clubName}
        </p>
        <div className="mt-4">
          <Textarea label="Feedback (optional)" value={feedback} onChange={(e) => setFeedback(e.target.value)} rows={3} placeholder="Optional note to the club" />
        </div>
      </Modal>

      {/* Edit event modal */}
      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Edit event details"
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button onClick={saveEdit} disabled={busy}>{busy ? <Spinner className="h-4 w-4 border-white" /> : 'Save changes'}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input label="Event name" value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} required />
          <Textarea label="Description" value={editForm.description} onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} rows={2} />
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <Select
              label="Event type"
              value={editForm.eventType}
              onChange={(e) => setEditForm({ ...editForm, eventType: e.target.value })}
            >
              <option value="amateur">Amateur / club event</option>
              <option value="professional">Professional fight night</option>
            </Select>
            <p className="mt-2 text-[11px] text-slate-500">
              {editForm.eventType === 'professional'
                ? 'Professional events use the promoter-managed fight-night cockpit: you add every boxer yourself, build the fight card manually, and there is no public registration link.'
                : 'Amateur events use club registration, approvals, weigh-ins and auto/manual draws.'}
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Venue" value={editForm.venue} onChange={(e) => setEditForm({ ...editForm, venue: e.target.value })} />
            <Input label="Location" value={editForm.location} onChange={(e) => setEditForm({ ...editForm, location: e.target.value })} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Input label="Event date" type="date" value={editForm.eventDate} onChange={(e) => setEditForm({ ...editForm, eventDate: e.target.value })} />
            <Input label="Registration opens" type="date" value={editForm.registrationOpens} onChange={(e) => setEditForm({ ...editForm, registrationOpens: e.target.value })} />
            <Input label="Registration deadline" type="date" value={editForm.registrationDeadline} onChange={(e) => setEditForm({ ...editForm, registrationDeadline: e.target.value })} />
            <Input label="Weigh-in date" type="date" value={editForm.weighInDate} onChange={(e) => setEditForm({ ...editForm, weighInDate: e.target.value })} />
          </div>
          <WeightClassEditor value={editWeightClasses} onChange={setEditWeightClasses} />
          <div className="grid gap-4 sm:grid-cols-2">
            <TagInput label="Age categories" placeholder="e.g. Junior" values={editAgeCategories} setValues={setEditAgeCategories} />
          </div>
          <Textarea label="Competition rules" value={editForm.rules} onChange={(e) => setEditForm({ ...editForm, rules: e.target.value })} rows={2} />
          <Textarea label="Registration requirements" value={editForm.registrationRequirements} onChange={(e) => setEditForm({ ...editForm, registrationRequirements: e.target.value })} rows={2} />
          <div className="border-t border-slate-200 pt-4">
            <p className="mb-2 text-xs font-bold text-slate-900">Settings</p>
            <div className="space-y-3">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={editForm.requireWeighIn} onChange={(e) => setEditForm({ ...editForm, requireWeighIn: e.target.checked })} className="h-4 w-4 rounded" />
                <span className="text-sm text-slate-700">Require weigh-in before competition</span>
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={editForm.public} onChange={(e) => setEditForm({ ...editForm, public: e.target.checked })} className="h-4 w-4 rounded" />
                <span className="text-sm text-slate-700">Make event visible to the public</span>
              </label>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  )
}
