import { connectDB } from './_shared/db.js'
import Event from './_shared/models/Event.js'
import { requireAuth, success, errorResponse } from './_shared/middleware/auth.js'
import { normalizeRequest } from './_shared/request.js'
import { getTransport, getFrom, getReplyTo } from './_shared/mailer.js'

const DOCUMENTS = {
  results: { subject: 'Official Results', noun: 'results', file: 'results' },
  report: { subject: 'Event Report', noun: 'event report', file: 'event-report' },
  weighin: { subject: 'Official Weigh-in', noun: 'weigh-in report', file: 'weigh-in' },
}

export default async (event) => {
  event = await normalizeRequest(event)
  try {
    const user = await requireAuth(event)
    if (!['promoter', 'official'].includes(user.role)) {
      throw Object.assign(new Error('You do not have permission'), { status: 403 })
    }
    if (event.httpMethod !== 'POST') {
      return errorResponse({ message: 'Method not allowed', status: 405 })
    }

    const body = JSON.parse(event.body || '{}')
    const { email, eventId, fileName, pdfBase64, message } = body
    const doc = Object.hasOwn(DOCUMENTS, body.kind) ? DOCUMENTS[body.kind] : DOCUMENTS.results

    // One address, or several separated by commas, semicolons or spaces.
    const targets = [...new Set(String(email || '').toLowerCase().split(/[\s,;]+/).filter(Boolean))]
    if (!targets.length) return errorResponse({ message: 'A valid recipient email is required', status: 400 })
    const bad = targets.find((t) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t))
    if (bad) return errorResponse({ message: `"${bad}" is not a valid email address`, status: 400 })
    if (targets.length > 20) return errorResponse({ message: 'Send to at most 20 addresses at a time', status: 400 })
    if (!pdfBase64) {
      return errorResponse({ message: 'PDF content is missing', status: 400 })
    }

    await connectDB()
    const ev = eventId ? await Event.findById(eventId).select('name').lean() : null
    const eventName = ev?.name || 'Event'
    const safeName = (eventName).replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'event'
    const attachmentName = fileName || `${doc.file}-${safeName}.pdf`

    const clean = String(pdfBase64).replace(/^data:application\/pdf;[^,]*base64,/, '')

    const compactMessage = String(message || '')
      .trim()
      .slice(0, 2000)

    const text = [
      `Hello,`,
      '',
      compactMessage || `Please find attached the official ${eventName} ${doc.noun}.`,
      '',
      'Regards,',
      `${user.name || 'Bodymax'} · Bodymax Events`,
    ].join('\n')

    const transporter = getTransport()
    const from = getFrom()
    const replyTo = getReplyTo()

    try {
      await transporter.sendMail({
        from,
        // Several recipients do not see each other's addresses.
        ...(targets.length === 1
          ? { to: [targets[0], replyTo].filter(Boolean) }
          : { to: replyTo || from, bcc: targets }),
        replyTo,
        subject: `${doc.subject} — ${eventName}`,
        text,
        attachments: [
          {
            filename: attachmentName,
            content: Buffer.from(clean, 'base64'),
            contentType: 'application/pdf',
          },
        ],
      })
    } catch (err) {
      return errorResponse({
        message: `Email failed to send: ${err.message}`,
        status: 502,
      })
    }

    return success({ ok: true, to: targets.join(', '), fileName: attachmentName })
  } catch (err) {
    return errorResponse(err)
  }
}