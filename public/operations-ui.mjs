import {api,button,esc,openDialog} from './ui.mjs';

export async function operationsAction(b){
 if(b.dataset.action!=='operations-health')return false;
 const health=await api('operations');
 openDialog('Pilot service health.',`<p>Checked ${esc(new Date(health.checkedAt).toLocaleString())}. This checks the current database and photo storage; it is not an uptime guarantee.</p><dl class="health-grid"><dt>Booking database</dt><dd>${esc(health.database)}</dd><dt>Photo storage</dt><dd>${esc(health.photos)}</dd><dt>Background processor</dt><dd>${health.worker?esc(health.worker.status)+' · '+esc(health.worker.source):'No run recorded'}</dd><dt>External delivery</dt><dd>${esc(health.externalDelivery.replaceAll('_',' '))}</dd></dl><p>Visit your notification inbox for delivery outcomes. Background reminders need a running processor; the operations runbook explains activation and recovery.</p><h3>Recent request failures for your account</h3>${health.recentErrors.length?`<ul>${health.recentErrors.map(e=>`<li>${esc(e.route)} · ${e.status} · ${esc(new Date(e.created_at).toLocaleString())}<br><small>Reference ${esc(e.id)}</small></li>`).join('')}</ul>`:'<p>No recorded backend failures in the last 24 hours.</p>'}<p class="fine-print">Request references help investigate errors without logging property addresses, instructions, email addresses, or request bodies. Basic per-account limits protect bookings, uploads, and issue reporting.</p>`,button('Close','close','primary'),{kind:'operations-health'});
 return true;
}
