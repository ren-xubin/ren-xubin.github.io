import {id,verifyMessage} from 'ethers';
export const signer='0x244897572368eadf65bfbc5aec98d8e5443a9072';
export const kinds=['clones','views'];
export function endpointFor(repo,kind='clones'){
  if(typeof repo!=='string'||!/^([A-Za-z0-9._-]{1,100})$/.test(repo)||repo==='.'||repo==='..') throw Error('Invalid HKUDS repository');
  if(!kinds.includes(kind)) throw Error('Invalid traffic kind');
  return 'https://api.github.com/repos/HKUDS/'+repo+'/traffic/'+kind+'?per=day';
}
export function repoFor(proof){
  if(proof.schema===1 && proof.repository===undefined)return 'nanobot';
  if(proof.schema!==2&&proof.schema!==3)throw Error('Unknown proof schema');
  endpointFor(proof.repository,kindFor(proof));
  return proof.repository;
}
// Schema 1 and 2 proofs are clone counts; schema 3 names its traffic kind.
export function kindFor(proof){
  if(proof.schema!==3)return 'clones';
  if(!kinds.includes(proof.kind))throw Error('Unknown traffic kind');
  return proof.kind;
}
export function paramsFor(metric,repo,kind='clones') {
  if (!Number.isSafeInteger(metric.total)||metric.total<0||!Array.isArray(metric.days)||metric.days.length>16) throw Error('Invalid window');
  let sum=0;
  const fragments=[],seen=new Set();
  for (const entry of metric.days){
    if(!Array.isArray(entry)||entry.length!==2)throw Error('Invalid daily entry');
    const [day,count]=entry;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)||seen.has(day)||!Number.isSafeInteger(count)||count<0) throw Error('Invalid daily count');
    sum+=count;seen.add(day);
    fragments.push('\\{\\s*"timestamp"\\s*:\\s*"'+day+'T00:00:00Z"\\s*,\\s*"count"\\s*:\\s*'+count+'\\s*,\\s*"uniques"\\s*:\\s*[0-9]+\\s*\\}');
  }
  if(sum!==metric.total) throw Error('Window total differs from daily sum');
  const pattern='\\{\\s*"count"\\s*:\\s*'+sum+'\\s*,\\s*"uniques"\\s*:\\s*[0-9]+\\s*,\\s*"'+kind+'"\\s*:\\s*\\[\\s*'+fragments.join('\\s*,\\s*')+'\\s*\\]\\s*\\}';
  return {url:endpointFor(repo,kind),method:'GET',headers:{Accept:'application/json','User-Agent':'HKUDS-public-traffic-verification'},responseMatches:[{type:'regex',value:pattern}]};
}
function canon(v){return v&&typeof v==='object'?Array.isArray(v)?v.map(canon):Object.fromEntries(Object.keys(v).sort().map(k=>[k,canon(v[k])])):v}
export function verifyWitness(proof){
  const {claim,signature,metric}=proof;
  if(claim.provider!=='http'||JSON.stringify(canon(JSON.parse(claim.parameters)))!==JSON.stringify(canon(paramsFor(metric,repoFor(proof),kindFor(proof)))))throw Error('Wrong request or signed response conditions');
  const context=claim.context?JSON.stringify(canon(JSON.parse(claim.context))):'';
  if (!/^0x[a-fA-F0-9]{40}$/.test(claim.owner)||!/^0x[a-fA-F0-9]{130}$/.test(signature)||!/^\{"providerHash":"0x[a-f0-9]{64}"\}$/.test(context))throw Error('Invalid public signature metadata');
  const identifier=id([claim.provider,claim.parameters,context].join('\n')).toLowerCase();
  if(claim.identifier!==identifier||!Number.isSafeInteger(claim.timestampS)||!Number.isSafeInteger(claim.epoch))throw Error('Invalid signed identity');
  const message=[identifier,claim.owner.toLowerCase(),claim.timestampS,claim.epoch].join('\n');
  if(verifyMessage(message,signature).toLowerCase()!==signer)throw Error('Untrusted witness signature');
  return metric;
}
