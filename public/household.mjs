import {SERVICE_NAMES,number,text,fail} from './domain.mjs';

// Operator-authored scope, not an AI-generated promise or a skill verification.
export function requestInput(value){
 if(!Object.hasOwn(SERVICE_NAMES,value.service)||value.service==='turnover')fail('Choose a household service.');
 const durationMinutes=number(value.durationMinutes,60,480,'reserved minutes');
 if(durationMinutes%30)fail('Reserve visits in 30-minute increments.');
 if(!['once','weekly','biweekly'].includes(value.frequency))fail('Choose a supported frequency.');
 if(!Array.isArray(value.tasks)||!value.tasks.length||value.tasks.length>12)fail('Add between 1 and 12 agreed tasks.');
 const tasks=value.tasks.map(task=>text(task,'task',160));
 if(new Set(tasks).size!==tasks.length)fail('Remove duplicate tasks.');
 const email=text(value.email,'contact email',150);
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail('Enter a valid contact email.');
 return {name:text(value.name,'household name',80),email,address:text(value.address,'address',180),service:value.service,durationMinutes,frequency:value.frequency,date:value.date,tasks,notes:typeof value.notes==='string'?value.notes.trim().slice(0,1200):''};
}

export function serviceSkills(value){
 if(!Array.isArray(value)||!value.length||value.some(s=>!Object.hasOwn(SERVICE_NAMES,s)))fail('Choose at least one valid service capability.');
 return [...new Set(value)];
}
