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
});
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
