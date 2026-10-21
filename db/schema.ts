import { sqliteTable, text, integer, index, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const companies = sqliteTable('companies', {
  id: text('id').primaryKey(), ownerId: text('owner_id').notNull().unique(),
  name: text('name').notNull(), market: text('market').notNull(), kind: text('kind').notNull(),
  rate: integer('rate').notNull(), description: text('description').notNull(),
  services: text('services').notNull(), published: integer('published').notNull().default(1), createdAt: text('created_at').notNull(),
});
export const team = sqliteTable('team', {
  id: text('id').primaryKey(), companyId: text('company_id').notNull().references(()=>companies.id),
  name: text('name').notNull(), role: text('role').notNull(), active: integer('active').notNull().default(1),
  services:text('services').notNull().default('["standard","deep","turnover"]'),
});
export const slots = sqliteTable('slots', {
  id: text('id').primaryKey(), companyId: text('company_id').notNull().references(()=>companies.id),
  teamId: text('team_id').notNull().references(()=>team.id), date: text('date').notNull(),
  start: integer('start').notNull(), end: integer('end').notNull(), active: integer('active').notNull().default(1),
},t=>[index('slots_company_date').on(t.companyId,t.date)]);
export const bookings = sqliteTable('bookings', {
  id: text('id').primaryKey(), customerId: text('customer_id').notNull(), companyId: text('company_id').notNull().references(()=>companies.id),
  slotId: text('slot_id').notNull().references(()=>slots.id), status: text('status').notNull(),
  snapshot: text('snapshot').notNull(), checklist: text('checklist').notNull(),
  cleaning: integer('cleaning').notNull(), extras: integer('extras').notNull(), fee: integer('fee').notNull(), total: integer('total').notNull(),
  minutes: integer('minutes').notNull(), requestKey: text('request_key').notNull().unique(), createdAt: text('created_at').notNull(), updatedAt: text('updated_at').notNull(),
},t=>[index('bookings_customer').on(t.customerId),index('bookings_company').on(t.companyId)]);
export const incidents = sqliteTable('incidents', {
  id: text('id').primaryKey(), bookingId: text('booking_id').notNull().references(()=>bookings.id),
  companyId: text('company_id').notNull().references(()=>companies.id), reason: text('reason').notNull(),
  status: text('status').notNull(), kind: text('kind').notNull().default('coverage'), createdAt: text('created_at').notNull(), resolvedAt: text('resolved_at'),
  supportState:text('support_state').notNull().default('open'),priority:text('priority').notNull().default('normal'),
  ownerId:text('owner_id'),ownerName:text('owner_name'),resolutionNote:text('resolution_note'),
  updatedAt:text('updated_at').notNull().default(''),version:integer('version').notNull().default(0),
});
export const serviceRequests=sqliteTable('service_requests',{
 id:text('id').primaryKey(),companyId:text('company_id').notNull().references(()=>companies.id),payload:text('payload').notNull(),
 status:text('status').notNull().default('open'),bookingId:text('booking_id').references(()=>bookings.id),version:integer('version').notNull().default(0),
 createdAt:text('created_at').notNull(),updatedAt:text('updated_at').notNull(),
},t=>[index('service_requests_company_status').on(t.companyId,t.status,t.createdAt)]);
export const events = sqliteTable('events', {
  id: text('id').primaryKey(), bookingId: text('booking_id').notNull().references(()=>bookings.id),
  actorId: text('actor_id').notNull(), actorName: text('actor_name').notNull(), kind: text('kind').notNull(),
  message: text('message').notNull(), createdAt: text('created_at').notNull(),
},t=>[index('events_booking').on(t.bookingId)]);
export const photos = sqliteTable('photos', {
  id: text('id').primaryKey(), bookingId: text('booking_id').notNull().references(()=>bookings.id),
  objectKey: text('object_key').notNull(), contentType: text('content_type').notNull(), createdAt: text('created_at').notNull(),
});
export const savedProviders = sqliteTable('saved_providers', {
  id: text('id').primaryKey(), userId: text('user_id').notNull(), providerId: text('provider_id').notNull(),
},t=>[uniqueIndex('saved_user_provider').on(t.userId,t.providerId)]);

export const properties = sqliteTable('properties', {
 id:text('id').primaryKey(), userId:text('user_id').notNull(), name:text('name').notNull(),
 market:text('market').notNull(), address:text('address').notNull(), beds:integer('beds').notNull(), baths:integer('baths').notNull(),
 kind:text('kind').notNull(), notes:text('notes').notNull().default(''), checkout:text('checkout').notNull().default('11:00'),
 checkin:text('checkin').notNull().default('18:00'), updatedAt:text('updated_at').notNull(),
},t=>[index('properties_user').on(t.userId)]);

export const incidentUpdates=sqliteTable('incident_updates',{
 id:text('id').primaryKey(),incidentId:text('incident_id').notNull().references(()=>incidents.id),bookingId:text('booking_id').notNull().references(()=>bookings.id),
 actorId:text('actor_id').notNull(),actorName:text('actor_name').notNull(),kind:text('kind').notNull(),message:text('message').notNull(),createdAt:text('created_at').notNull(),
},t=>[index('incident_updates_incident').on(t.incidentId,t.createdAt)]);
export const notificationPreferences=sqliteTable('notification_preferences',{
 userId:text('user_id').primaryKey(),email:text('email').notNull(),emailEnabled:integer('email_enabled').notNull().default(0),updatedAt:text('updated_at').notNull(),
});
export const notifications=sqliteTable('notifications',{
 id:text('id').primaryKey(),userId:text('user_id').notNull(),bookingId:text('booking_id').notNull().references(()=>bookings.id),eventId:text('event_id').references(()=>events.id),slotId:text('slot_id').references(()=>slots.id),
 sourceKey:text('source_key').notNull(),kind:text('kind').notNull(),title:text('title').notNull(),body:text('body').notNull(),createdAt:text('created_at').notNull(),readAt:text('read_at'),
},t=>[uniqueIndex('notifications_user_source').on(t.userId,t.sourceKey),index('notifications_user_created').on(t.userId,t.createdAt)]);
export const notificationDeliveries=sqliteTable('notification_deliveries',{
 id:text('id').primaryKey(),notificationId:text('notification_id').notNull().references(()=>notifications.id),channel:text('channel').notNull().default('email'),status:text('status').notNull().default('disabled'),
 attempts:integer('attempts').notNull().default(0),nextAttemptAt:text('next_attempt_at').notNull(),leaseToken:text('lease_token'),leaseUntil:text('lease_until'),lastError:text('last_error'),providerId:text('provider_id'),sentAt:text('sent_at'),updatedAt:text('updated_at').notNull(),
},t=>[uniqueIndex('notification_deliveries_channel').on(t.notificationId,t.channel),index('notification_deliveries_due').on(t.status,t.nextAttemptAt)]);
export const requestLimits=sqliteTable('request_limits',{
 key:text('key').primaryKey(),count:integer('count').notNull(),expiresAt:text('expires_at').notNull(),
},t=>[index('request_limits_expiry').on(t.expiresAt)]);
export const requestFailures=sqliteTable('request_failures',{
 id:text('id').primaryKey(),userId:text('user_id'),route:text('route').notNull(),method:text('method').notNull(),status:integer('status').notNull(),category:text('category').notNull(),createdAt:text('created_at').notNull(),
},t=>[index('request_failures_user_date').on(t.userId,t.createdAt)]);
export const workerJobs=sqliteTable('worker_jobs',{
 id:text('id').primaryKey(),source:text('source').notNull(),status:text('status').notNull(),startedAt:text('started_at').notNull(),finishedAt:text('finished_at'),leaseUntil:text('lease_until').notNull(),nextRunAt:text('next_run_at').notNull(),summary:text('summary'),
});
