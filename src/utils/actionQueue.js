import { useSyncExternalStore } from 'react'
import { fetchQuery, holdQuery, isOutOfDate } from './queryCache.js'

// Saves changes in the background, one after another, while the page already
// shows them. Used with a cached query: the page patches the cache first, then
// queues the request here. If a request fails, the query is loaded again once
// the queue is empty so the screen matches the server.

const queues = new Map() // query key -> queue
const listeners = new Set()
const emit = () => listeners.forEach((fn) => fn())

if (typeof window !== 'undefined') {
  // Closing the tab mid-save would lose the change, so let the browser ask.
  window.addEventListener('beforeunload', (e) => {
    if ([...queues.values()].some((q) => q.running)) e.preventDefault()
  })
}

function queueFor(key) {
  if (!queues.has(key)) queues.set(key, { jobs: [], running: null })
  return queues.get(key)
}

async function drain(key, queue, fetcher) {
  const release = holdQuery(key)
  let reload = false
  while (queue.jobs.length) {
    const job = queue.jobs.shift()
    try {
      const result = await job.run()
      if (job.reload) reload = true
      job.resolve(result)
    } catch (err) {
      reload = true
      job.reject(err)
    }
  }
  release()
  queue.running = null
  emit()
  if (reload || isOutOfDate(key)) fetchQuery(key, fetcher).catch(() => {})
}

// `merge`: a waiting job with the same name at the end of the queue is replaced
// (five quick reorders need only the last order saved).
// `reload`: also load the query again afterwards, even on success.
export function enqueue(key, fetcher, { run, merge = '', reload = false }) {
  const queue = queueFor(key)
  const last = queue.jobs[queue.jobs.length - 1]
  if (merge && last?.merge === merge) {
    last.run = run
    return last.promise
  }
  const job = { run, merge, reload }
  job.promise = new Promise((resolve, reject) => {
    job.resolve = resolve
    job.reject = reject
  })
  queue.jobs.push(job)
  if (!queue.running) {
    // Started a moment later so the page paints the change first.
    queue.running = Promise.resolve().then(() => drain(key, queue, fetcher))
    emit()
  }
  return job.promise
}

export const settled = (key) => queues.get(key)?.running || Promise.resolve()

export function useSaving(key) {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => !!queues.get(key)?.running
  )
}
