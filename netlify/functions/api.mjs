// One entry point for every endpoint: /.netlify/functions/api?fn=<name>&...
//
// Each Netlify function starts, and connects to the database, on its own. With
// one function per endpoint nearly every screen hit a sleeping one and waited
// seconds. Going through here, the first request wakes the server for all of
// them. The separate endpoints still work for links and tabs already open.
import { connectDB } from './_shared/db.js'
import { errorResponse } from './_shared/middleware/auth.js'
import authLogin from './auth-login.mjs'
import authMe from './auth-me.mjs'
import authUpdate from './auth-update.mjs'
import boutBoxer from './bout-boxer.mjs'
import bouts from './bouts.mjs'
import boxers from './boxers.mjs'
import clubs from './clubs.mjs'
import dashboard from './dashboard.mjs'
import drawsBoxerUpdate from './draws-boxer-update.mjs'
import drawsBoxer from './draws-boxer.mjs'
import drawsDelete from './draws-delete.mjs'
import drawsGet from './draws-get.mjs'
import drawsKnockout from './draws-knockout.mjs'
import drawsManual from './draws-manual.mjs'
import drawsPublic from './draws-public.mjs'
import eventClubs from './event-clubs.mjs'
import eventRegister from './event-register.mjs'
import eventWorkspace from './event-workspace.mjs'
import eventsCreate from './events-create.mjs'
import eventsUpdate from './events-update.mjs'
import events from './events.mjs'
import proRoster from './pro-roster.mjs'
import publicBouts from './public-bouts.mjs'
import publicBoxer from './public-boxer.mjs'
import publicEvents from './public-events.mjs'
import registrationsBulk from './registrations-bulk.mjs'
import registrationsEmail from './registrations-email.mjs'
import registrationsManage from './registrations-manage.mjs'
import registrationsPayment from './registrations-payment.mjs'
import registrationsSeen from './registrations-seen.mjs'
import registrations from './registrations.mjs'
import resultsRecord from './results-record.mjs'
import roleLinks from './role-links.mjs'
import rolePortal from './role-portal.mjs'
import shareResults from './share-results.mjs'
import usersCreate from './users-create.mjs'
import users from './users.mjs'
import weighinsRecord from './weighins-record.mjs'

const handlers = new Map([
  ['auth-login', authLogin],
  ['auth-me', authMe],
  ['auth-update', authUpdate],
  ['bout-boxer', boutBoxer],
  ['bouts', bouts],
  ['boxers', boxers],
  ['clubs', clubs],
  ['dashboard', dashboard],
  ['draws-boxer-update', drawsBoxerUpdate],
  ['draws-boxer', drawsBoxer],
  ['draws-delete', drawsDelete],
  ['draws-get', drawsGet],
  ['draws-knockout', drawsKnockout],
  ['draws-manual', drawsManual],
  ['draws-public', drawsPublic],
  ['event-clubs', eventClubs],
  ['event-register', eventRegister],
  ['event-workspace', eventWorkspace],
  ['events-create', eventsCreate],
  ['events-update', eventsUpdate],
  ['events', events],
  ['pro-roster', proRoster],
  ['public-bouts', publicBouts],
  ['public-boxer', publicBoxer],
  ['public-events', publicEvents],
  ['registrations-bulk', registrationsBulk],
  ['registrations-email', registrationsEmail],
  ['registrations-manage', registrationsManage],
  ['registrations-payment', registrationsPayment],
  ['registrations-seen', registrationsSeen],
  ['registrations', registrations],
  ['results-record', resultsRecord],
  ['role-links', roleLinks],
  ['role-portal', rolePortal],
  ['share-results', shareResults],
  ['users-create', usersCreate],
  ['users', users],
  ['weighins-record', weighinsRecord],
])

// Start connecting while the function is still loading.
connectDB().catch(() => {})

export default async (request, context) => {
  const handler = handlers.get(new URL(request.url).searchParams.get('fn'))
  if (!handler) return errorResponse({ message: 'Not found', status: 404 })
  return handler(request, context)
}
