const empty=()=>({conversations:{},byAwb:{},operations:{},rateNextAt:0});
export class PgStore {
  constructor(client,state){this.client=client;this.state=state;this.changed=false;this.lock=Promise.resolve();}
  static async open(){
    const connectionString=process.env.POSTGRES_URL||process.env.DATABASE_URL;
    if(!connectionString)throw new Error('POSTGRES_URL is required');
    const {Client}=await import('pg');const client=new Client({connectionString});await client.connect();
    try{
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(723145923)');
      await client.query('CREATE TABLE IF NOT EXISTS dellivery_state (id integer PRIMARY KEY, body jsonb NOT NULL)');
      await client.query('INSERT INTO dellivery_state(id,body) VALUES (1,$1::jsonb) ON CONFLICT (id) DO NOTHING',[JSON.stringify(empty())]);
      const {rows}=await client.query('SELECT body FROM dellivery_state WHERE id=1 FOR UPDATE');
      return new PgStore(client,rows[0].body);
    }catch(e){await client.query('ROLLBACK').catch(()=>{});await client.end();throw e;}
  }
  async finish(commit=true){
    try{if(commit){if(this.changed)await this.client.query('UPDATE dellivery_state SET body=$1::jsonb WHERE id=1',[JSON.stringify(this.state)]);await this.client.query('COMMIT');}else await this.client.query('ROLLBACK');}
    finally{await this.client.end();}
  }
  async change(fn){const run=this.lock.then(async()=>{const result=await fn(this.state);this.changed=true;return result;});this.lock=run.catch(()=>{});return run;}
  get(id){return this.state.conversations[id];}
  list(){return Object.values(this.state.conversations);}
}
