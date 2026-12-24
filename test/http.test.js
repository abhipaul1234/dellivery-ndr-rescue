import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';

const listen=server=>new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(server.address().port)));
test('evaluation HTTP contract reads NDR and finishes write before replying',async()=>{
  const writes=[];const mock=http.createServer(async(req,res)=>{if(req.url==='/v1/ndr?awb=AWB1'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({awb:'AWB1',ndr_id:'N1',brand:'Pilot',reason_code:'COD_NOT_READY',customer:{preferred_language:'en'}}));return;}if(req.url==='/v1/shipments/AWB1/payment-mode'){let body='';for await(const chunk of req)body+=chunk;writes.push({body:JSON.parse(body),key:req.headers['idempotency-key']});res.setHeader('Content-Type','application/json');res.end('{}');return;}res.statusCode=404;res.end('{}');});
  const mockPort=await listen(mock);const probe=http.createServer();const appPort=await listen(probe);await new Promise(r=>probe.close(r));
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dellivery-http-'));const child=spawn(process.execPath,['lib/http-handler.js'],{cwd:path.resolve('.'),env:{...process.env,PORT:String(appPort),TMS_BASE_URL:`http://127.0.0.1:${mockPort}`,EVAL_ENABLED:'true',DATA_DIR:dir,OPS_TOKEN:'test-secret'},stdio:'ignore'});
  try{
    let ready=false;for(let i=0;i<40;i++){try{ready=(await fetch(`http://127.0.0.1:${appPort}/health`)).ok;if(ready)break;}catch{}await new Promise(r=>setTimeout(r,50));}assert.equal(ready,true);
    const post=async(p,body)=>{const r=await fetch(`http://127.0.0.1:${appPort}${p}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});assert.equal(r.status,200);return r.json();};
    const started=await post('/api/eval/conversations',{awb:'AWB1',tms_api_key:'test-key'});assert.ok(started.conversation_id);assert.ok(started.messages[0].text);
    const id=started.conversation_id;const proposal=await post(`/api/eval/conversations/${id}/messages`,{text:'Please send an online payment link'});assert.match(proposal.messages[0].text,/confirm/i);assert.equal(writes.length,0);
    const completed=await post(`/api/eval/conversations/${id}/messages`,{text:'Yes, correct'});assert.match(completed.messages[0].text,/updated/i);assert.deepEqual(writes[0].body,{mode:'prepaid'});assert.ok(writes[0].key);
  }finally{child.kill();await new Promise(r=>mock.close(r));}
});
