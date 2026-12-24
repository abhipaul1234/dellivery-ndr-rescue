import {setTimeout as sleep} from 'node:timers/promises';
import {createHash} from 'node:crypto';
import {setDefaultResultOrder} from 'node:dns';

setDefaultResultOrder('ipv4first');

export class TmsError extends Error { constructor(message,status=0){super(message);this.status=status;} }
export const stableKey=(...parts)=>createHash('sha256').update(parts.join('|')).digest('hex');

export class TmsClient {
  constructor({baseUrl=process.env.TMS_BASE_URL||'https://d2fx6o52qv8n2b.cloudfront.net',apiKey=process.env.TMS_API_KEY,fetchImpl=fetch,minimumGapMs=2100}={}){
    this.baseUrl=(baseUrl||'').replace(/\/$/,''); this.apiKey=apiKey; this.fetch=fetchImpl;
    this.minimumGapMs=minimumGapMs; this.nextAt=0; this.queue=Promise.resolve();
  }
  async throttle(){
    const prior=this.queue; let release; this.queue=new Promise(r=>release=r);
    await prior; const wait=Math.max(0,this.nextAt-Date.now()); this.nextAt=Math.max(Date.now(),this.nextAt)+this.minimumGapMs;
    release(); if(wait) await sleep(wait);
  }
  async request(method,path,{body,key,apiKey=this.apiKey}={}){
    if(!apiKey) throw new TmsError('TMS API key required');
    let last;
    for(let attempt=0;attempt<5;attempt++){
      await this.throttle();
      try{
        const response=await this.fetch(this.baseUrl+path,{method,headers:{'Authorization':`Bearer ${apiKey}`,'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
        if(response.status===429||response.status>=500){
          last=new TmsError(`TMS ${response.status}`,response.status);
          let retry=Number(response.headers.get('retry-after'));
          await sleep(retry>0?Math.min(retry*1000,30000):Math.min(500*2**attempt+Math.random()*250,8000)); continue;
        }
        if(!response.ok) throw new TmsError(`TMS ${response.status}: ${(await response.text()).slice(0,300)}`,response.status);
        const raw=await response.text(); return raw?JSON.parse(raw):{};
      }catch(error){
        if(error instanceof TmsError && error.status>0 && error.status<500 && error.status!==429) throw error;
        last=error; if(attempt<4) await sleep(Math.min(500*2**attempt+Math.random()*250,8000));
      }
    }
    throw last;
  }
  ndr(awb,apiKey){return this.request('GET',`/v1/ndr?awb=${encodeURIComponent(awb)}`,{apiKey});}
  shipment(awb,apiKey){return this.request('GET',`/v1/shipments/${encodeURIComponent(awb)}`,{apiKey});}
  pincode(pin,apiKey){return this.request('GET',`/v1/pincodes/${encodeURIComponent(pin)}`,{apiKey});}
  async *openNdr(apiKey){
    for(let page=1;page;){
      const data=await this.request('GET',`/v1/ndr?status=open&page=${page}&per_page=50`,{apiKey});
      const rows=Array.isArray(data)?data:(data.ndrs||data.events||data.items||data.data||[]);
      for(const row of rows) yield row;
      page=data.next_page??null;
    }
  }
  write(awb,action,body,key,apiKey){return this.request('POST',`/v1/shipments/${encodeURIComponent(awb)}/${action}`,{body,key,apiKey});}
  async createTenant(name){
    const response=await this.fetch(this.baseUrl+'/v1/sandbox/tenants',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name}),signal:AbortSignal.timeout(12000)});
    if(!response.ok)throw new TmsError(`TMS tenant creation ${response.status}`,response.status);
    return response.json();
  }
}
