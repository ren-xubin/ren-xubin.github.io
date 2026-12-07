import fs from 'node:fs';
import {repoFor,kindFor,verifyWitness} from './policy.mjs';
const data = JSON.parse(fs.readFileSync(process.argv[2]));
const proofs = data.proofs ?? [data];
if (!Array.isArray(proofs) || !proofs.length) throw Error('No observations');
const seen = new Set();
for (const proof of proofs) {
  const metric = verifyWitness(proof), repo = repoFor(proof);
  if (seen.has(repo)) throw Error('Duplicate project');
  seen.add(repo);
  console.log('HKUDS/' + repo, new Date(proof.claim.timestampS*1000).toISOString(), metric.total, kindFor(proof), 'in GitHub window');
}
