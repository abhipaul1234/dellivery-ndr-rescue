import fs from 'node:fs';
import path from 'node:path';

export class Store {
  constructor(dir=process.env.DATA_DIR||'./data'){
    this.dir=dir;fs.mkdirSync(dir,{recursive:true});this.file=path.join(dir,'state.json');
    this.state=fs.existsSync(this.file)?JSON.parse(fs.readFileSync(this.file,'utf8')):{conversations:{},byAwb:{},operations:{}};
    this.lock=Promise.resolve();
  }
  async change(fn){
    const run=this.lock.then(async()=>{const result=await fn(this.state);const temp=this.file+'.tmp';fs.writeFileSync(temp,JSON.stringify(this.state));fs.renameSync(temp,this.file);return result;});
    this.lock=run.catch(()=>{});return run;
  }
  get(id){return this.state.conversations[id];}
  list(){return Object.values(this.state.conversations);}
}
