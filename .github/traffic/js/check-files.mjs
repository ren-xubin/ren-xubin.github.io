import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {verifyWitness} from './policy.mjs';
const [source,out]=process.argv.slice(2);
const available=[];
if(fs.existsSync(path.join(source,'witness'))){
 for(const file of fs.readdirSync(path.join(source,'witness'))){
  if(!/^\d+-\d+\.json$/.test(file)) throw Error('Invalid witness filename');
  const raw=fs.readFileSync(path.join(source,'witness',file));
  const proof=JSON.parse(raw);
  verifyWitness(proof);
  // Publish only the fields understood by the public verifier.
  const clean={schema:1,metric:{total:proof.metric.total,days:proof.metric.days},claim:{},signature:proof.signature};
  for(const k of ['provider','parameters','context','identifier','owner','timestampS','epoch'])clean.claim[k]=proof.claim[k];
  const bytes=Buffer.from(JSON.stringify(clean)+'\n');
  verifyWitness(clean);
  if(/Bearer |ghs_|github_pat_/i.test(bytes.toString()))throw Error('Private credential in public data');
  const rel='witness/'+file,dest=path.join(out,rel);
  fs.mkdirSync(path.dirname(dest),{recursive:true});
  if(fs.existsSync(dest)&&!fs.readFileSync(dest).equals(bytes))throw Error('Refusing to overwrite previous proof');
  fs.writeFileSync(dest,bytes);
  available.push({file:rel,sha256:createHash('sha256').update(bytes).digest('hex'),timestamp:clean.claim.timestampS});
 }
}
available.sort((a,b)=>a.timestamp-b.timestamp||a.file.localeCompare(b.file));
const index=path.join(out,'witness-index.json');
if(fs.existsSync(index)){
 const prev=JSON.parse(fs.readFileSync(index));
 if(prev.some(p=>!available.some(q=>p.file===q.file)))throw Error('Missing prior observation');
}
fs.writeFileSync(index,JSON.stringify(available)+'\n');
