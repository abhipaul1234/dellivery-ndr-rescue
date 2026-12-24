import {stableKey} from './tms.js';

export class VoiceCaller {
  constructor({accountSid=process.env.TWILIO_ACCOUNT_SID,authToken=process.env.TWILIO_AUTH_TOKEN,from=process.env.TWILIO_FROM_NUMBER,audioUrl=process.env.VOICE_AUDIO_URL,fetchImpl=fetch}={}){
    this.accountSid=accountSid;this.authToken=authToken;this.from=from;this.audioUrl=audioUrl;this.fetch=fetchImpl;
  }
  get configured(){return Boolean(this.accountSid&&this.authToken&&this.from&&this.audioUrl&&/^https:\/\//.test(this.audioUrl));}
  async call(phone){
    if(!this.configured)throw new Error('Voice calling is not configured');
    const to=/^\+/.test(phone)?phone:`+91${phone}`;
    if(!/^\+[1-9]\d{7,14}$/.test(to))throw new Error('Invalid destination number');
    const params=new URLSearchParams({To:to,From:this.from,Twiml:`<Response><Play>${this.audioUrl.replaceAll('&','&amp;')}</Play></Response>`});
    const response=await this.fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(this.accountSid)}/Calls.json`,{method:'POST',headers:{Authorization:'Basic '+Buffer.from(`${this.accountSid}:${this.authToken}`).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'},body:params});
    if(!response.ok)throw new Error(`Voice provider returned ${response.status}`);
    const result=await response.json();return {sid:result.sid,status:result.status};
  }
  key(c){return stableKey(c.ndrId,c.awb,'voice-reminder');}
}
