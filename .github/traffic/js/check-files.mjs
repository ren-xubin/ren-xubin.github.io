import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {repoFor,kindFor,verifyWitness} from './policy.mjs';

const [source, out] = process.argv.slice(2);
function publish(folder,kind) {
  const indexFile = path.join(out, folder+'-index.json');
  const previous = new Map((fs.existsSync(indexFile) ? JSON.parse(fs.readFileSync(indexFile)) : []).map(p => [p.file, p]));
  const observations = [];
  const latest = new Map();
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');

  function ingest(file, expectedRepo) {
    const input = path.join(source, file);
    const raw = fs.readFileSync(input);
    const proof = JSON.parse(raw);
    const repo = repoFor(proof);
    if (kindFor(proof) !== kind || expectedRepo !== repo) throw Error('Proof belongs to another repository');
    const clean = {schema: proof.schema};
    if (proof.schema >= 2) clean.repository = repo;
    if (proof.schema === 3) clean.kind = kind;
    clean.metric = {total:proof.metric.total, days:proof.metric.days};
    clean.claim = {};
    for (const key of ['provider','parameters','context','identifier','owner','timestampS','epoch']) clean.claim[key] = proof.claim[key];
    clean.signature = proof.signature;
    const bytes = Buffer.from(JSON.stringify(clean) + '\n');
    if (/Bearer |gh[psour]_|github_pat_|-----BEGIN .*PRIVATE KEY/i.test(bytes.toString())) throw Error('Credential-like data in proof');
    const sha256 = hash(bytes);
    const dest = path.join(out, file);
    const old = previous.get(file);
    if (old && old.sha256 !== sha256) throw Error('Historical witness changed');
    if (!old || !old.repo) verifyWitness(clean);
    if (fs.existsSync(dest)) {
      if (!fs.readFileSync(dest).equals(bytes)) throw Error('Cannot overwrite a published observation');
    } else {
      fs.mkdirSync(path.dirname(dest), {recursive:true});
      fs.writeFileSync(dest, bytes);
    }
    previous.delete(file);
    observations.push({file, repo, sha256, timestamp:clean.claim.timestampS});
    if (!latest.has(repo) || latest.get(repo).claim.timestampS < clean.claim.timestampS) latest.set(repo, clean);
  }

  const witnessDir = path.join(source,folder);
  for (const entry of fs.readdirSync(witnessDir, {withFileTypes:true})) {
    if (kind === 'clones' && entry.isFile() && /^\d+-\d+\.json$/.test(entry.name)) {
      ingest(folder + '/' + entry.name, 'nanobot');
    } else if (entry.isDirectory() && /^\d+-\d+$/.test(entry.name)) {
      for (const item of fs.readdirSync(path.join(witnessDir, entry.name), {withFileTypes:true})) {
        if (!item.isFile() || !/^[A-Za-z0-9._-]{1,100}\.json$/.test(item.name)) throw Error('Unexpected witness entry');
        ingest(folder + '/' + entry.name + '/' + item.name, item.name.slice(0, -5));
      }
    } else throw Error('Unexpected witness path');
  }
  if (previous.size) throw Error('Missing previously published observation');
  observations.sort((a,b) => a.timestamp-b.timestamp || a.file.localeCompare(b.file));
  fs.writeFileSync(indexFile, JSON.stringify(observations) + '\n');
  const proofs = Array.from(latest.entries()).sort(([a],[b]) => a.localeCompare(b,'en')).map(([,p]) => p);
  fs.writeFileSync(path.join(out,folder+'-latest.json'), JSON.stringify({schema:1, proofs}) + '\n');
  console.log('Published observations for', proofs.length, 'distinct repositories.');
}
publish('witness','clones');
if (fs.existsSync(path.join(source,'witness-views')) || fs.existsSync(path.join(out,'witness-views-index.json'))) publish('witness-views','views');
