const TrafficEvidence = (() => {
  const dataRoot = 'https://raw.githubusercontent.com/ren-xubin/ren-xubin.github.io/traffic-proof-data/';
  const byId = id => document.getElementById(id);
  const sha256 = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
  let edition, currentBytes, currentData, witness, witnessBytes, verifiedDigest = false;
  async function downloadBytes(relative,key){
    const response=await fetch(dataRoot+relative+'?v='+encodeURIComponent(key),{referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw Error('HTTP '+response.status);
    return response.arrayBuffer();
  }
  const readJson=bytes=>JSON.parse(new TextDecoder().decode(bytes));
  async function checked(relative,digest){
    const bytes=await downloadBytes(relative,digest);
    if(await sha256(bytes)!==digest)throw Error('File digest mismatch');
    return bytes;
  }
  function audit(data){
    if(data.org!=='HKUDS'||data.metric!=='github.repository.clones'||data.schema!==1||!Array.isArray(data.projects)||!data.projects.length)throw Error('Unexpected snapshot');
    for(const p of data.projects){
      if(!/^[A-Za-z0-9_.-]+$/.test(p.name)||p.series.length!==data.dates.length)throw Error('Invalid repository');
      const known=p.series.filter(n=>n!==null);
      if(!known.every(n=>Number.isSafeInteger(n)&&n>=0))throw Error('Invalid count');
      const sum=known.reduce((a,b)=>a+b,0);
      const total=known.length?sum:p.window===0?0:null;
      if(total!==p.total)throw Error('Cumulative count mismatch');
      if(p.windowDays===null){if(p.window!==null)throw Error('Missing window');}
      else if(Object.entries(p.windowDays).some(([date,n])=>!Number.isSafeInteger(n)||n<0||p.series[data.dates.indexOf(date)]!==n)||
          Object.values(p.windowDays).reduce((a,b)=>a+b,0)!==p.window)throw Error('Window count mismatch');
    }
  }
  const cacheKey=()=>Math.floor(Date.now()/60000);
  function save(bytes,file){
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
    const link=document.createElement('a');link.href=url;link.download=file;link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function load(fallback){
    try{
      const index=readJson(await downloadBytes('index.json',cacheKey()));
      const latest=index.editions.at(-1);
      if(!latest||!/^editions\/\d{4}-\d{2}-\d{2}\/\d+-\d+\/snapshot\.json$/.test(latest.file))throw Error('Missing archive');
      currentBytes=await checked(latest.file,latest.sha256);
      const data=readJson(currentBytes);
      audit(data);
      if(data.updated!==latest.updated||data.projects.length!==latest.projects)throw Error('Edition does not match index');
      edition=latest;currentData=data;verifiedDigest=true;
      byId('file-state').textContent=data.projects.length+' 个项目的归档累计和 14 天克隆数均已复算，文件 SHA-256 一致。';
      byId('get-snapshot').disabled=false;
      byId('get-snapshot').onclick=()=>save(currentBytes,'snapshot.json');
      const chainState=byId('chain-state');
      chainState.textContent=latest.status==='pending'?'时间戳服务已收件，等待比特币区块确认。':'时间戳尚未核验，后台会重试。';
      if(latest.status==='confirmed' && /^[a-f0-9]{64}$/.test(latest.block)){
        chainState.textContent='发布任务已核对比特币区块 ';
        const block=document.createElement('a');block.href='https://mempool.space/block/'+latest.block;block.textContent=String(latest.height);chainState.append(block);
      }
      byId('get-ots').disabled=!latest.proofSha256;
      byId('get-ots').onclick=async()=>{try{save(await checked(latest.file+'.ots',latest.proofSha256),'snapshot.json.ots')}catch{chainState.textContent='时间戳文件校验失败。请刷新后重试。'}};
      return data;
    }catch{
      byId('file-state').textContent='无法核验最新归档。下方显示页面内保存的快照。';
      byId('chain-state').textContent='当前快照的链上状态未知。';
      byId('source-state').textContent='须先取得并核验本期归档。';
      return fallback;
    }
  }
  async function loadWitness(){
    if(!verifiedDigest||witness)return;
    try{
      const rows=readJson(await downloadBytes('witness-index.json',cacheKey()));
      if(!rows.length){byId('source-state').textContent='尚无来源凭证。';return;}
      const row=rows.at(-1);
      if(!/^witness\/\d+-\d+\.json$/.test(row.file))throw Error('Invalid observation path');
      witnessBytes=await checked(row.file,row.sha256);
      const proof=readJson(witnessBytes);
      const metric=TrafficWitness.verifyWitness(proof);
      const sampled=new Date(proof.claim.timestampS*1000);
      const project=currentData.projects.find(p=>p.name==='nanobot');
      const matches=project?.windowDays && project.window===metric.total &&
        metric.days.length===Object.keys(project.windowDays).length && metric.days.every(([d,c])=>project.windowDays[d]===c);
      const date=sampled.toISOString().replace('T',' ').slice(0,16)+' UTC';
      const count=metric.total.toLocaleString('en-US');
      byId('source-state').textContent='浏览器已核验 Reclaim 独立见证签名。'+date+' 实测 '+count+' 次；'+
        (matches?'近 14 天总数及全部逐日值与本期一致。':'该次采样与页面本期窗口不同。');
      byId('get-witness').disabled=false;
      byId('get-witness').onclick=()=>save(witnessBytes,'nanobot-source-proof.json');
      witness=proof;
    }catch{byId('source-state').textContent='无法验证独立见证签名或读取来源凭证。';}
  }
  function bind(){
    const button=byId('verify-button'), panel=byId('verify-panel');
    button.addEventListener('click',()=>{
      panel.hidden=!panel.hidden;
      button.setAttribute('aria-expanded',String(!panel.hidden));
      if(!panel.hidden)loadWitness();
    });
  }
  return {load,bind};
})();
