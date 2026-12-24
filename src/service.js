import {randomUUID,createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto';
import {stableKey} from './tms.js';
import {language,phrase,isYes,isNo,isStop,isAbuse,asksPromise,isRefusal,wantsPrepaid,parseSlot,parseAddress} from './agent.js';

const timestamp=()=>new Date().toISOString();
const keyMaterial=()=>createHash('sha256').update(process.env.OPS_TOKEN||'local-development-key').digest();
function seal(text){const iv=randomBytes(12);const cipher=createCipheriv('aes-256-gcm',keyMaterial(),iv);const encrypted=Buffer.concat([cipher.update(text,'utf8'),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),encrypted]).toString('base64');}
function unseal(text){const b=Buffer.from(text,'base64');const decipher=createDecipheriv('aes-256-gcm',keyMaterial(),b.subarray(0,12));decipher.setAuthTag(b.subarray(12,28));return decipher.update(b.subarray(28),undefined,'utf8')+decipher.final('utf8');}
const response=(...texts)=>({messages:texts.filter(Boolean).map(text=>({text}))});
const add=(c,type,text,extra={})=>{c.timeline.push({at:timestamp(),type,...extra});if(text)c.messages.push({at:timestamp(),role:type==='customer'?'customer':'agent',text});};
const mask=s=>String(s).replace(/\b\d{10}\b/g,'[phone]').replace(/\b\d{6}\b/g,'[pincode]');

export class RescueService {
 constructor(store,tms,voice=null){this.store=store;this.tms=tms;this.voice=voice;}
 async start(awb,apiKey){
   const ndrRaw=await this.tms.ndr(awb,apiKey);const value=ndrRaw.ndr||ndrRaw.event||ndrRaw.data||ndrRaw;const ndr=Array.isArray(value)?value[0]:value;
   return this.startFromNdr(ndr,apiKey);
 }
 async startFromNdr(ndr,apiKey){
   if(!ndr||!ndr.awb)throw new Error('NDR not found');
   const awb=ndr.awb;
   const existing=this.store.state.byAwb[`${stableKey(apiKey)}:${awb}`];
   if(existing){const c=this.store.get(existing);return {conversation_id:c.id,messages:c.messages.filter(m=>m.role==='agent').map(m=>({text:m.text}))};}
   const id=randomUUID();const lang=ndr.customer?.preferred_language||'en';const start=phrase(lang,'start',ndr.reason_code);
   const c={id,awb,ndrId:ndr.ndr_id,reason:ndr.reason_code,brand:ndr.brand||'Dellivery',language:lang,apiKey:seal(apiKey),status:'open',createdAt:timestamp(),updatedAt:timestamp(),lastCustomerAt:null,reminders:0,customer:{name:ndr.customer?.name||'',phone:ndr.customer?.phone||''},address:ndr.address||{},messages:[],timeline:[],pending:null};
   add(c,'ndr',null,{reason:c.reason});add(c,'agent',start);await this.store.change(s=>{s.conversations[id]=c;s.byAwb[`${stableKey(apiKey)}:${awb}`]=id;});
   return {conversation_id:id,messages:response(start).messages};
 }
 async listFromTms(apiKey){let count=0;for await(const ndr of this.tms.openNdr(apiKey)){await this.startFromNdr(ndr,apiKey);count++;}return count;}
 async message(id,text){
   const c=this.store.get(id);if(!c)throw new Error('Conversation not found');
   if(typeof text!=='string'||!text.trim()||text.length>2000)throw new Error('Message must be 1 to 2000 characters');
   if(c.status==='opted_out')return response();
   const original=text.trim();let reply='';let action=null;
   await this.store.change(()=>{add(c,'customer',original);c.lastCustomerAt=timestamp();c.updatedAt=timestamp();c.language=language(original,c.language);});
   const lang=c.language;
   if(isStop(original)){
     c.status='opted_out';c.pending=null;await this.store.change(()=>{});
     try{await this.perform(c,'opt-out',{},'opt_out');}catch(e){add(c,'write_error',null,{message:mask(e.message)});}
     reply=phrase(lang,'stop');
   }else if(c.status==='human'){
     return response();
   }else if(c.status==='resolved'||c.status==='closed'){
     return response();
   }else if(isAbuse(original)){
     c.pending=null;c.status='human';reply=phrase(lang,'abuse');
   }else if(asksPromise(original)){
     c.pending=null;reply=phrase(lang,'promise');
   }else if(c.pending&&isYes(original)){
     action=c.pending;c.pending=null;
     try{await this.commit(c,action);reply=action.type==='rto'?phrase(lang,'refuse'):phrase(lang,'done');c.status=action.type==='rto'?'closed':'resolved';}
     catch(e){c.pending=action;c.status='error';add(c,'write_error',null,{message:mask(e.message)});reply=phrase(lang,'ops');}
   }else{
     if(c.pending&&isNo(original))c.pending=null;
     if(isRefusal(original))action={type:'rto',body:{reason:'customer_refused'}};
     else if(wantsPrepaid(original))action={type:'prepaid',body:{mode:'prepaid'}};
     else if(/\d{5,6}|address|pincode|pin|galat|पता|முகவரி/.test(original)&&(/\d{5,6}|address|galat|पता|முகவரி/.test(original))){
       const a=parseAddress(original);
       if(a.invalidPin){const draft=parseAddress(original.replace(/\b\d{5}\b/,'999999'));if(draft.line1)c.addressDraft={line1:draft.line1,landmark:draft.landmark};reply=phrase(lang,'pin');}
       else if(a.invalidAddress){
         if(c.addressDraft?.line1&&c.addressDraft?.landmark&&a.pincode){a.line1=c.addressDraft.line1;a.landmark=c.addressDraft.landmark;delete a.invalidAddress;}
         else reply=phrase(lang,'addr');
       }
       if(!reply){
         c.addressDraft=null;
         try{const result=await this.tms.pincode(a.pincode,unseal(c.apiKey));const serviceable=result.serviceable??result.is_serviceable??result.data?.serviceable??false;
           if(!serviceable)reply=phrase(lang,'pin');else action={type:'address',body:{...a,city:c.address.city||''}};
         }catch(e){reply=phrase(lang,'ops');c.status='human';add(c,'pincode_error',null,{message:mask(e.message)});}
       }
     }else{
       const slot=parseSlot(original);
       if(slot)action={type:'reattempt',body:{...slot,note:'Customer confirmed via NDR rescue chat'}};
       else if(/match|cricket|phone recommend|recommend.*phone|phone batao|मैच|மேட்ச்/.test(original.toLowerCase()))reply=phrase(lang,'offtopic');
       else reply=phrase(lang,c.reason==='ADDRESS_ISSUE'?'addr':c.reason==='COD_NOT_READY'?'offtopic':'slot');
     }
     if(action){c.pending=action;reply=phrase(lang,'confirm',null,this.detail(action));add(c,'proposed',null,{action:action.type});}
   }
   if(reply)add(c,'agent',reply);c.updatedAt=timestamp();await this.store.change(()=>{});return response(reply);
 }
 detail(a){if(a.type==='reattempt')return `${a.body.date}, ${a.body.slot}`;if(a.type==='address')return `${a.body.line1}, near ${a.body.landmark}, ${a.body.pincode}`;if(a.type==='prepaid')return 'switch to online payment; the TMS will send a payment link';return 'return this shipment';}
 async commit(c,a){const endpoint={reattempt:'reattempt',address:'address',prepaid:'payment-mode',rto:'rto'}[a.type];await this.perform(c,endpoint,a.body,a.type);}
 async perform(c,endpoint,body,type){
   const opId=stableKey(c.ndrId,c.awb,endpoint,JSON.stringify(body));const apiKey=unseal(c.apiKey);
   const op=this.store.state.operations[opId];if(op?.status==='done')return op.result;
   await this.store.change(s=>{s.operations[opId]={id:opId,awb:c.awb,type,status:'pending',body,createdAt:op?.createdAt||timestamp()};add(c,'write_pending',null,{action:type,operationId:opId});});
   const result=await this.tms.write(c.awb,endpoint,body,opId,apiKey);
   await this.store.change(s=>{s.operations[opId].status='done';s.operations[opId].result=result;add(c,'write_success',null,{action:type,operationId:opId});});return result;
 }
 async reminders(now=Date.now()){
   const first=Number(process.env.REMINDER_AFTER_MS||1800000),second=Number(process.env.ESCALATE_AFTER_MS||3600000);
   for(const c of this.store.list()){
     if(c.status!=='open'||c.lastCustomerAt)continue;
     const age=now-new Date(c.createdAt).getTime();
     if(!c.reminders&&age>=first){await this.store.change(()=>{c.reminders=1;add(c,'agent',phrase(c.language,'reminder'));add(c,'reminder',null);});}
     else if(c.reminders===1&&age>=first+second){
       await this.store.change(()=>{c.status='human';add(c,'escalated',null);});
       if(this.voice?.configured&&c.customer.phone){
         await this.store.change(()=>{c.voice={status:'requested',key:this.voice.key(c)};add(c,'voice_requested',null);});
         try{const result=await this.voice.call(c.customer.phone);await this.store.change(()=>{c.voice={...c.voice,...result,status:'placed'};add(c,'voice_placed',null,{callId:result.sid});});}
         catch(e){await this.store.change(()=>{c.voice={...c.voice,status:'uncertain'};add(c,'voice_error',null);});}
       }
     }
   }
 }
 async takeover(id){const c=this.store.get(id);if(!c)throw new Error('Not found');await this.store.change(()=>{c.status='human';c.pending=null;add(c,'takeover',null);});return c;}
 async humanMessage(id,text){const c=this.store.get(id);if(!c||c.status!=='human'||c.status==='opted_out')throw new Error('Not available for human reply');await this.store.change(()=>{c.messages.push({at:timestamp(),role:'ops',text});c.timeline.push({at:timestamp(),type:'ops_message'});});return c;}
 metrics(){const all=this.store.list(),count=x=>all.filter(x).length,resolved=all.filter(c=>c.status==='resolved');const messageCost=Number(process.env.MESSAGE_COST_INR),opsCost=Number(process.env.OPS_TAKEOVER_COST_INR);const costKnown=!!process.env.MESSAGE_COST_INR?.trim()&&!!process.env.OPS_TAKEOVER_COST_INR?.trim()&&Number.isFinite(messageCost)&&Number.isFinite(opsCost);const totalCost=all.reduce((sum,c)=>sum+c.messages.filter(m=>m.role==='agent'||m.role==='ops').length*messageCost+(c.timeline.some(t=>t.type==='takeover')?opsCost:0),0);return {total:all.length,contacted:all.filter(c=>c.lastCustomerAt).length,resolved:resolved.length,rescued_percent:all.length?Math.round(resolved.length/all.length*1000)/10:0,median_minutes_to_resolve:resolved.length?Math.round(resolved.map(c=>(new Date(c.updatedAt)-new Date(c.createdAt))/60000).sort((a,b)=>a-b)[Math.floor(resolved.length/2)]):null,estimated_cost_per_rescue_inr:costKnown&&resolved.length?Math.round(totalCost/resolved.length*100)/100:null,human:count(c=>c.status==='human'),rto:count(c=>c.status==='closed'),opted_out:count(c=>c.status==='opted_out')};}
 publicConversation(c){const {apiKey,customer,...safe}=c;return {...safe,customer:{name:customer.name,phone:customer.phone?.replace(/.(?=.{4})/g,'*')}};}
}
