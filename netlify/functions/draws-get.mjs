import { loadCard } from './_shared/eventCard.js'
import { authAndLoad, success, errorResponse } from './_shared/middleware/auth.js'
import { normalizeRequest } from './_shared/request.js'

export default async (event) => {
  event = await normalizeRequest(event)
  try {
    const params = event.queryStringParameters || {}
    const { eventId, weight = '', age = '', gender = '' } = params
    if (!eventId) return errorResponse({ message: 'eventId required', status: 400 })

    const query = { eventId }
    if (weight) query['category.weight'] = weight
    if (age) query['category.age'] = age
    if (gender) query['category.gender'] = gender

    const [, { bouts }] = await authAndLoad(event, () =>
      loadCard(eventId, { query, sort: { sortOrder: 1, round: 1, bracketPosition: 1 } })
    )

    // Group by round
    const byRound = {}
    for (const b of bouts) {
      if (!byRound[b.round]) byRound[b.round] = []
      byRound[b.round].push(b)
    }

    return success({ bouts, byRound })
  } catch (err) {
    return errorResponse(err)
  }
}
