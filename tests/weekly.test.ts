import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { generate, type DigestDeps } from '../src/digest/send';

it('limits weekly finds and cancellations to recent WhatsApp sources even after a missed run', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE digests(id, status, period_to);
    INSERT INTO digests VALUES ('old','sent','2026-11-22');
    CREATE TABLE events(id,title,event_date,start_time,location,meeting_point,status,rsvp_required,rsvp_deadline,needs_review,created_at,updated_at);
    CREATE TABLE messages_seen(id,group_id,ts);
    CREATE TABLE event_sources(event_id,message_id);
    CREATE TABLE event_revisions(event_id,changed_at,field,old_value,new_value,message_id);
    CREATE TABLE listings(first_posted_at,last_seen_at,updated_at);
    INSERT INTO messages_seen VALUES (1,'club','2026-12-03'),(2,'club','2026-12-12');
    INSERT INTO events(id,title,event_date,status,created_at,updated_at) VALUES
      ('old','Old','2026-12-19','confirmed','2026-12-03','2026-12-12'),
      ('replay','Replay',NULL,'tentative','2026-12-12','2026-12-12'),
      ('new','New','2026-12-20','confirmed','2026-12-12','2026-12-12'),
      ('off','Off','2026-12-21','cancelled','2026-12-03','2026-12-12');
    INSERT INTO event_sources VALUES ('old',1),('replay',1),('new',2),('off',2);
    INSERT INTO event_revisions VALUES ('off','2026-12-12','status','confirmed','cancelled',2);
  `);
  const deps = {
    db: { prepare: (sql: string) => ({ bind: (...args: string[]) => ({
      first: () => db.prepare(sql).get(...args),
      all: () => ({ results: db.prepare(sql).all(...args) }),
    }) }) },
    r2: { put: async () => {} }, groups: [], runs: [], now: new Date('2026-12-13T09:00:00Z'),
  } as unknown as DigestDeps;
  const { model } = await generate(deps, '2026-12-13');
  expect(model.periodFrom).toBe('2026-12-06T09:00:00.000Z');
  expect(model.upcoming.map(e => e.eventId)).toEqual(['new']);
  expect(model.cancelled.map(e => e.eventId)).toEqual(['off']);
  expect((await generate(deps, '2026-12-13', true)).model.upcoming.length).toBe(3);
  db.close();
});
