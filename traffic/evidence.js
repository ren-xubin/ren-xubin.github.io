const TrafficEvidence = (() => {
  const dataRoot = 'https://raw.githubusercontent.com/ren-xubin/ren-xubin.github.io/traffic-proof-data/';
  const byId = id => document.getElementById(id);
  const sha256 = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
  let edition, currentBytes, currentData, selectedRepo, loading, observations, verifiedDigest = false;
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
  function agrees(project, proof) {
    const days = project.windowDays;
    const time = new Date(proof.claim.timestampS * 1000).toISOString();
    return time.slice(0,10) === currentData.updated.slice(0,10) && days && project.window === proof.metric.total &&
      proof.metric.days.length === Object.keys(days).length && proof.metric.days.every(([date,n]) => days[date] === n);
  }
  function renderProject() {
    if (!selectedRepo) return;
    const state = byId('project-proof-state'), button = byId('get-project-witness');
    const proof = observations?.get(selectedRepo);
    button.disabled = !proof;
    if (!proof) {
      state.textContent = observations ? '暂无此项目的独立来源凭证。' : '正在读取来源凭证。';
      return;
    }
    const name = selectedRepo;
    const time = new Date(proof.claim.timestampS * 1000).toISOString().replace('T',' ').slice(0,16);
    const project = currentData.projects.find(p => p.name === name);
    state.textContent = time+' UTC · GitHub 近 14 天 '+proof.metric.total.toLocaleString('en-US')+' 次克隆 · '+
      (agrees(project, proof) ? '签名已核验，与本期逐日值一致。' : '签名已核验，采样与本期窗口分开记录。');
    button.onclick = () => save(JSON.stringify(proof)+'\n', name+'-source-proof.json');
  }
  async function fetchWitnesses() {
    const bundle = readJson(await downloadBytes('witness-latest.json', cacheKey()));
    if (bundle.schema !== 1 || !Array.isArray(bundle.proofs)) throw Error('Invalid witness bundle');
    const allowed = new Map(currentData.projects.map(p => [p.name, p]));
    const checked = new Map();
    let matches = 0;
    for (const proof of bundle.proofs) {
      const name = TrafficWitness.repoFor(proof);
      if (!allowed.has(name)) continue;
      TrafficWitness.verifyWitness(proof);
      if (checked.has(name)) throw Error('Duplicate witness');
      checked.set(name, proof);
      if (agrees(allowed.get(name), proof)) matches++;
    }
    observations = checked;
    byId('source-state').textContent = '已核验 '+checked.size+'/'+allowed.size+' 个项目的 Reclaim 来源签名，其中 '+
      matches+' 个项目的近 14 天克隆总数及逐日值与本期一致。展开项目可查看采样时间。';
    const button = byId('get-witness');
    button.disabled = checked.size === 0;
    button.onclick = () => save(JSON.stringify({schema:1,proofs:[...checked.values()]})+'\n','HKUDS-source-proofs.json');
    renderProject();
  }
  async function loadWitness(){
    if (!verifiedDigest || observations) return;
    if (!loading) loading = fetchWitnesses().catch(() => {
      byId('source-state').textContent = '来源凭证读取或签名核验失败，可重新展开重试。';
      if (selectedRepo) byId('project-proof-state').textContent = '暂时无法核验此项目。';
    }).finally(() => { loading = undefined; });
    await loading;
  }
  function showProject(name) {
    selectedRepo = name;
    renderProject();
    if (verifiedDigest) loadWitness();
    else byId('project-proof-state').textContent = '当前归档无法核验。';
  }
  function bind(){
    const button=byId('verify-button'), panel=byId('verify-panel');
    button.addEventListener('click',()=>{
      panel.hidden=!panel.hidden;
      button.setAttribute('aria-expanded',String(!panel.hidden));
      if(!panel.hidden)loadWitness();
    });
  }
  return {load,bind,showProject};
})();
