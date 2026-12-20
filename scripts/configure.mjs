import { readFileSync, writeFileSync, existsSync, renameSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const file=join(homedir(),'.gemini','config','config.json');
const action=process.argv[2], id='appshot-ctrl', service=id+'/capture';
if(!['enable','disable','remove','check'].includes(action))throw Error('unknown operation');
const before=existsSync(file)?readFileSync(file,'utf8'):'{}';
const c=JSON.parse(before.replace(/^\uFEFF/,''));
c.plugins??={};c.sidecars??={};
if(action==='check') {
  console.log(JSON.stringify({plugin:c.plugins[id]?.enabled??false,sidecar:c.sidecars[service]?.enabled??false}));
  process.exit();
}
if(action==='remove'){
  delete c.plugins[id];delete c.sidecars[service];
}else{
  const enabled=action==='enable';
  c.plugins[id]={...c.plugins[id],enabled};
  c.sidecars[service]={...c.sidecars[service],enabled};
}
const after=JSON.stringify(c,null,2)+'\n';
const tmp=file+'.appshot-'+randomUUID()+'.tmp';
try {
  writeFileSync(tmp,after,{encoding:'utf8',flag:'wx',mode:0o600});
  if(existsSync(file)&&readFileSync(file,'utf8')!==before)throw Error('Settings changed during installation. Retry.');
  renameSync(tmp,file);
}finally{if(existsSync(tmp))unlinkSync(tmp)}
