import {createHandler} from '../lib/http-handler.js';
import {PgStore} from '../src/pg-store.js';
import {TmsClient} from '../src/tms.js';
import {VoiceCaller} from '../src/voice.js';
import {setTimeout as sleep} from 'node:timers/promises';

export default async function handler(req,res){
  let store;
  try{
    store=await PgStore.open();
    const tms=new TmsClient();
    tms.throttle=async()=>{
      const now=Date.now(),next=store.state.rateNextAt||0;
      const wait=Math.max(0,next-now);
      store.state.rateNextAt=Math.max(now,next)+2100;store.changed=true;
      if(wait)await sleep(wait);
    };
    const buffered={status:200,headers:{},data:'',writeHead(status,headers){this.status=status;this.headers=headers;},end(data){this.data=data||'';}};
    await createHandler(store,tms,new VoiceCaller())(req,buffered);
    await store.finish();
    res.writeHead(buffered.status,buffered.headers);res.end(buffered.data);
  }catch(e){if(store)await store.finish(false).catch(()=>{});console.error('database_error',e.name);if(!res.headersSent){res.writeHead(503,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Database unavailable'}));}}
}
