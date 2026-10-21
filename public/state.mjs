import {today} from './domain.mjs';
import {addDays} from './rules.mjs';

let market='nova';
try{market=localStorage.getItem('tidy-market')||market;}catch{}
if(!['nova','sf'].includes(market))market='nova';
const search={market,postalCode:market==='nova'?'22201':'94103',service:'standard',beds:2,baths:1,frequency:'once',addons:[],date:addDays(today(market),1),checkout:'11:00',checkin:'18:00',propertyId:''};
try{const saved=JSON.parse(sessionStorage.getItem('tidy-search')||'null');if(saved&&['nova','sf'].includes(saved.market)){Object.assign(search,saved);if(search.date<today(search.market))search.date=addDays(today(search.market),1);}}catch{}
export const state={
 data:null,view:['browse','bookings','business','properties'].includes(location.hash.slice(1))?location.hash.slice(1):'business',
 search,results:null,searching:false,searchError:'',filters:{type:'all',max:1200,saved:false,available:true,sort:'available'},
 audience:search.service==='turnover'?'rental':'home',bookingTab:'upcoming',workspaceTab:'today',scheduleDate:today(market),draft:null,detail:null,visitRole:'customer',modal:null,busy:false,
 render:()=>{},navigate:()=>{},reload:async()=>{},book:()=>{},
};
export function persistSearch(){
 try{sessionStorage.setItem('tidy-search',JSON.stringify(state.search));localStorage.setItem('tidy-market',state.search.market);}catch{}
}
