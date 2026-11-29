import fs from 'node:fs';
import {verifyWitness} from './policy.mjs';
const proof=JSON.parse(fs.readFileSync(process.argv[2]));
const metric=verifyWitness(proof);
console.log('nanobot',new Date(proof.claim.timestampS*1000).toISOString(),metric.total,'clones',metric.days.length,'UTC dates');

