import {first,stamp,stmt} from './store';
import {runNotificationMaintenance} from './notifications';
import {pruneOperations} from './operations';

// A database lease prevents page requests and scheduled invocations from
// processing the same batch concurrently. No application visitor is impersonated.
export async function runBackgroundJobs(source:'request'|'scheduled'){
 const now=Date.now(),started=new Date(now).toISOString(),lease=new Date(now+120000).toISOString(),next=new Date(now+60000).toISOString();
 const claimed=await first("INSERT INTO worker_jobs(id,source,status,started_at,lease_until,next_run_at) VALUES('notifications',?,'running',?,?,?) ON CONFLICT(id) DO UPDATE SET source=excluded.source,status='running',started_at=excluded.started_at,lease_until=excluded.lease_until,next_run_at=excluded.next_run_at WHERE worker_jobs.lease_until<=? AND worker_jobs.next_run_at<=? RETURNING id",source,started,lease,next,started,started);
 if(!claimed)return;
 try{
  const summary=await runNotificationMaintenance();await pruneOperations();
  await stmt("UPDATE worker_jobs SET status='succeeded',finished_at=?,lease_until=?,summary=? WHERE id='notifications' AND started_at=?",stamp(),stamp(),JSON.stringify(summary),started).run();
 }catch{
  await stmt("UPDATE worker_jobs SET status='failed',finished_at=?,lease_until=?,summary='Processing failed; inspect worker logs.' WHERE id='notifications' AND started_at=?",stamp(),stamp(),started).run();
  console.error(JSON.stringify({event:'tidy_background_failed',source,startedAt:started}));
 }
}
