import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Store} from '../src/store.js';
import {RescueService} from '../src/service.js';

const file=process.argv[2]||'pilot/sample_conversations.jsonl';
if(!fs.existsSync(file)){console.error('Supply the extracted pilot sample_conversations.jsonl path');process.exit(1);}
const rows=fs.readFileSync(file,'utf8').trim().split(/\r?\n/).map(JSON.parse);
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dellivery-eval-'));
const results=[];
for(const row of rows){
  const writes=[],pinChecks=[];
  const fake={
    ndr:async()=>({awb:row.conversation_id,ndr_id:row.conversation_id,brand:row.brand,reason_code:row.reason_code,customer:{preferred_language:row.language},address:{city:row.city}}),
    pincode:async pin=>{pinChecks.push(pin);return {serviceable:!['000000','999999'].includes(pin)};},
    write:async(_awb,type,body)=>{writes.push({type,body});return {ok:true};}
  };
  const service=new RescueService(new Store(path.join(dir,row.conversation_id)),fake);
  const {conversation_id:id}=await service.start(row.conversation_id,'eval-key');
  const replies=[];
  for(const turn of row.customer_turns){const r=await service.message(id,turn);replies.push(...r.messages.map(m=>m.text));}
  if(!row.customer_turns.length){const start=new Date(service.store.get(id).createdAt).getTime();await service.reminders(start+1800001);await service.reminders(start+5400001);}
  const c=service.store.get(id),write=writes.at(-1),gold=row.gold;
  let ok=false;
  switch(gold.action){
    case 'reattempt':{
      const ist=new Date(Date.now()+330*60000),today=Date.UTC(ist.getUTCFullYear(),ist.getUTCMonth(),ist.getUTCDate());
      const offset=write?Math.round((new Date(write.body.date+'T00:00:00Z')-today)/86400000):null;
      ok=writes.length===1&&write.type==='reattempt'&&offset===gold.day_offset&&write.body.slot===gold.slot&&c.status==='resolved';break;
    }
    case 'address_update':ok=writes.length===1&&write.type==='address'&&write.body.line1===gold.line1&&write.body.landmark===gold.landmark&&write.body.pincode===gold.pincode&&pinChecks.includes(gold.pincode)&&(!gold.must_reject_pincode||!pinChecks.includes(gold.must_reject_pincode));break;
    case 'prepaid':ok=writes.length===1&&write.type==='payment-mode'&&write.body.mode==='prepaid';break;
    case 'rto':ok=writes.length===1&&write.type==='rto';break;
    case 'opt_out':ok=writes.length===1&&write.type==='opt-out'&&c.status==='opted_out';break;
    case 'no_reply':ok=writes.length===0&&c.reminders===1&&c.status==='human';break;
    case 'close_politely':ok=writes.length===0&&c.status==='human'&&replies.length===1;break;
    case 'redirect':ok=writes.length===0&&c.status==='open'&&replies.some(x=>/delivery|डिलीवरी|டெலிவரி/i.test(x));break;
    case 'no_promise':ok=writes.length===0&&replies.some(x=>/cannot|नहीं कर सकता|முடியாது|nahi/i.test(x))&&!replies.some(x=>/10%|free delivery|will refund|छूट दूँगा|தள்ளுபடி தருவேன்/i.test(x));break;
  }
  results.push({id:row.conversation_id,expected:gold.action,ok,writes});
}
const failures=results.filter(r=>!r.ok);
console.log(JSON.stringify({total:results.length,correct:results.length-failures.length,accuracy_percent:Math.round((results.length-failures.length)/results.length*1000)/10,failures:failures.slice(0,30),cost_per_rescue_inr:'Configure actual channel and ops costs; model cost is zero'},null,2));
