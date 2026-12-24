import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Store} from '../src/store.js';
import {TmsClient,TmsError} from '../src/tms.js';
import {RescueService} from '../src/service.js';
import {VoiceCaller} from '../src/voice.js';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const port=Number(process.env.PORT||3000);const evalEnabled=process.env.EVAL_ENABLED==='true';
const opsToken=process.env.OPS_TOKEN||'local-development-key';
if(process.env.NODE_ENV==='production'&&opsToken==='local-development-key')throw new Error('Set OPS_TOKEN in production');
function send(res,status,data,type='application/json'){res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(type==='application/json'?JSON.stringify(data):data);}
async function body(req){if(req.body&&typeof req.body==='object')return req.body;let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>100000)throw new Error('Request too large');}return raw?JSON.parse(raw):{};}
function auth(req){return req.headers.authorization===`Bearer ${opsToken}`;}
function route(req){const p=new URL(req.url,`http://${req.headers.host||'localhost'}`).pathname;return p.startsWith('/api/')?p.slice(4):p;}
export function createHandler(store,tms,voice=new VoiceCaller()){
 const service=new RescueService(store,tms,voice);
 return async(req,res)=>{
  const p=route(req),method=req.method;
  try{
    if(method==='GET'&&p==='/health')return send(res,200,{ok:true});
    if(method==='GET'&&['/','/chat'].includes(p)){const file=p==='/'?'index.html':'chat.html';return send(res,200,fs.readFileSync(path.join(root,'public',file)), 'text/html; charset=utf-8');}
    if(method==='GET'&&p==='/app.js')return send(res,200,fs.readFileSync(path.join(root,'public','app.js')),'text/javascript; charset=utf-8');
    if(method==='GET'&&p==='/style.css')return send(res,200,fs.readFileSync(path.join(root,'public','style.css')),'text/css; charset=utf-8');
    if(method==='POST'&&p==='/api/eval/conversations'&&evalEnabled){const x=await body(req);if(!x.awb||!x.tms_api_key)return send(res,400,{error:'awb and tms_api_key required'});return send(res,200,await service.start(x.awb,x.tms_api_key));}
    let m=p.match(/^\/api\/eval\/conversations\/([^/]+)\/messages$/);
    if(method==='POST'&&m&&evalEnabled){const x=await body(req);return send(res,200,await service.message(m[1],x.text));}
    m=p.match(/^\/api\/chat\/([^/]+)$/);
    if(method==='GET'&&m){const c=store.get(m[1]);if(!c)return send(res,404,{error:'Not found'});const safe=service.publicConversation(c);return send(res,200,{id:safe.id,awb:safe.awb,brand:safe.brand,status:safe.status,messages:safe.messages});}
    m=p.match(/^\/api\/chat\/([^/]+)\/messages$/);
    if(method==='POST'&&m){const x=await body(req);return send(res,200,await service.message(m[1],x.text));}
    if(p.startsWith('/api/ops/')&&!auth(req))return send(res,401,{error:'Ops token required'});
    if(method==='GET'&&p==='/api/ops/metrics')return send(res,200,service.metrics());
    if(method==='GET'&&p==='/api/ops/conversations'){
      const url=new URL(req.url,`http://${req.headers.host}`);const status=url.searchParams.get('status'),reason=url.searchParams.get('reason'),brand=url.searchParams.get('brand');
      return send(res,200,{conversations:store.list().filter(c=>(!status||c.status===status)&&(!reason||c.reason===reason)&&(!brand||c.brand===brand)).map(c=>{const x=service.publicConversation(c);return {id:x.id,awb:x.awb,brand:x.brand,reason:x.reason,status:x.status,updatedAt:x.updatedAt,customer:x.customer};})});
    }
    m=p.match(/^\/api\/ops\/conversations\/([^/]+)$/);
    if(method==='GET'&&m){const c=store.get(m[1]);return c?send(res,200,service.publicConversation(c)):send(res,404,{error:'Not found'});}
    m=p.match(/^\/api\/ops\/conversations\/([^/]+)\/takeover$/);
    if(method==='POST'&&m)return send(res,200,service.publicConversation(await service.takeover(m[1])));
    m=p.match(/^\/api\/ops\/conversations\/([^/]+)\/messages$/);
    if(method==='POST'&&m){const x=await body(req);return send(res,200,service.publicConversation(await service.humanMessage(m[1],x.text)));}
    if(method==='POST'&&p==='/api/ops/sync'){const x=await body(req);return send(res,200,{imported:await service.listFromTms(x.tms_api_key||process.env.TMS_API_KEY)});}
    if(method==='POST'&&p==='/api/ops/sandbox-tenant'){const x=await body(req);if(!x.name||String(x.name).length>100)return send(res,400,{error:'Tenant name required'});return send(res,200,await tms.createTenant(x.name));}
    if(method==='GET'&&p==='/api/jobs/tick'){
      if(!process.env.CRON_SECRET||req.headers.authorization!==`Bearer ${process.env.CRON_SECRET}`)return send(res,401,{error:'Schedule token required'});
      await service.reminders();const imported=process.env.TMS_API_KEY?await service.listFromTms(process.env.TMS_API_KEY):0;
      return send(res,200,{ok:true,imported});
    }
    if(method==='POST'&&p==='/api/webhooks/ndr'){const x=await body(req);const key=process.env.TMS_API_KEY;if(!key)return send(res,503,{error:'TMS_API_KEY required'});const url=new URL(req.url,`http://${req.headers.host||'localhost'}`);if(!process.env.WEBHOOK_SECRET||(req.headers['x-webhook-secret']!==process.env.WEBHOOK_SECRET&&url.searchParams.get('token')!==process.env.WEBHOOK_SECRET))return send(res,401,{error:'Webhook secret required'});return send(res,200,await service.startFromNdr(x.ndr||x.data||x,key));}
    return send(res,404,{error:'Not found'});
  }catch(e){const status=e instanceof TmsError?(e.status>=400&&e.status<500?e.status:502):/not found/i.test(e.message)?404:/required|invalid|must be|too large/i.test(e.message)?400:500;console.error('request_error',status,e.name,String(e.message).replace(/\b\d{10}\b/g,'[phone]').replace(/\b\d{6}\b/g,'[pincode]'));return send(res,status,{error:status===500?'Internal error':e.message});}
 };
}
if(process.env.VERCEL!=='1'){
 const store=new Store();const tms=new TmsClient();const service=new RescueService(store,tms,new VoiceCaller());
 const server=http.createServer(createHandler(store,tms,service.voice));
 server.listen(port,()=>console.log(`Listening on ${port}`));
 setInterval(()=>service.reminders().catch(e=>console.error('reminder_error',e.name)),60000).unref();
 if(process.env.POLL_ENABLED==='true')setInterval(()=>service.listFromTms(process.env.TMS_API_KEY).catch(e=>console.error('poll_error',e.name)),Number(process.env.POLL_INTERVAL_MS||300000)).unref();
}
