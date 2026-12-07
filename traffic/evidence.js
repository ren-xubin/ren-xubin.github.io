const TrafficEvidence = (() => {
  const dataRoot = 'https://raw.githubusercontent.com/ren-xubin/ren-xubin.github.io/traffic-proof-data/';
  const byId = id => document.getElementById(id);
  const sha256 = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
  let edition, currentBytes, currentData, selectedRepo, dashboard, verifiedDigest = false;
  let selectedKind = 'clones';
  const observations = new Map(), loading = new Map();
  const names = {clones:'克隆',views:'访问'};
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
      byId('file-state').textContent='未能读取已核验的归档。';
      byId('chain-state').textContent='当前快照的链上状态未知。';
      byId('source-state').textContent='须先取得并核验本期归档。';
      return fallback;
    }
  }
  async function loadDashboard() {
    if (!verifiedDigest || !edition.dashboardSha256) throw Error('Dashboard unavailable');
    const bytes = await checked(edition.file.replace(/^editions\//,'dashboards/'), edition.dashboardSha256);
    const data = readJson(bytes);
    if (data.org !== 'HKUDS' || ![1,2].includes(data.schema) || data.updated !== currentData.updated ||
        data.projects.length !== currentData.projects.length) throw Error('Dashboard edition mismatch');
    dashboardDates = data.dates;
    dashboard = new Map(data.projects.map(p => [p.name,p]));
    byId('get-dashboard').disabled = false;
    byId('get-dashboard').onclick = () => save(bytes,'dashboard.json');
    byId('metrics-state').textContent = data.projects.length+' 个项目的展示数据已通过 SHA-256 校验。';
    return data;
  }
  function agrees(project,proof,kind) {
    const day = new Date(proof.claim.timestampS*1000).toISOString().slice(0,10);
    if (day !== currentData.updated.slice(0,10)) return false;
    if (kind === 'clones') {
      return project.windowDays && project.window === proof.metric.total &&
        Object.keys(project.windowDays).length === proof.metric.days.length &&
        proof.metric.days.every(([d,n]) => project.windowDays[d] === n);
    }
    const views = dashboard?.get(project.name)?.views;
    return views?.window === proof.metric.total &&
      proof.metric.days.every(([d,n]) => dashboardDates.indexOf(d)>=0 && views.series[dashboardDates.indexOf(d)]===n);
  }
  let dashboardDates = [];
  function renderProof() {
    if (!names[selectedKind]) {
      byId('get-project-witness').disabled = byId('get-witness').disabled = true;
      byId('source-state').textContent = 'Star 数据来自 GitHub 公开接口，不签发来源凭证；切换到克隆或访问可查看签名。';
      byId('project-proof-state').textContent = '';
      return;
    }
    const kind = selectedKind, text = names[kind], obs = observations.get(kind);
    const one = byId('get-project-witness'), all = byId('get-witness');
    const proof = obs?.proofs.get(selectedRepo);
    all.textContent='下载全部'+text+'凭证'; all.disabled=!obs?.proofs.size;
    one.textContent='下载本项目'+text+'凭证'; one.disabled=!proof;
    byId('source-state').textContent = obs ?
      '已验签 '+obs.proofs.size+'/'+currentData.projects.length+' 个项目的'+text+'凭证，'+obs.matches+' 个与本期窗口总数和凭证中的逐日值一致。':
      '正在读取'+text+'来源凭证。';
    byId('project-proof-state').textContent = proof ? selectedRepo+' · '+
      new Date(proof.claim.timestampS*1000).toISOString().slice(0,16).replace('T',' ')+' UTC · 近 14 天'+text+' '+proof.metric.total.toLocaleString('en-US')+' 次' :
      (obs?'本期暂无此项目的'+text+'凭证。':'');
    if (proof) one.onclick=()=>save(JSON.stringify(proof)+'\n',selectedRepo+'-'+kind+'-proof.json');
    if (obs) all.onclick=()=>save(JSON.stringify({schema:1,proofs:[...obs.proofs.values()]})+'\n','HKUDS-'+kind+'-proofs.json');
  }
  async function fetchWitnesses(kind) {
    const file=kind==='clones'?'witness-latest.json':'witness-views-latest.json';
    const bundle=readJson(await downloadBytes(file,cacheKey()));
    if(bundle.schema!==1||!Array.isArray(bundle.proofs))throw Error('Invalid witness bundle');
    const allowed=new Map(currentData.projects.map(p=>[p.name,p])), proofs=new Map();
    let matches=0;
    for(const proof of bundle.proofs){
      const name=TrafficWitness.repoFor(proof);
      if(!allowed.has(name))continue;
      if(TrafficWitness.kindFor(proof)!==kind||proofs.has(name))throw Error('Invalid witness assignment');
      TrafficWitness.verifyWitness(proof);
      proofs.set(name,proof);
      if(agrees(allowed.get(name),proof,kind))matches++;
    }
    observations.set(kind,{proofs,matches});
  }
  function showProject(name,kind) {
    selectedRepo=name;selectedKind=kind;
    if(byId('verify-panel').hidden||!verifiedDigest)return;
    renderProof();
    if(!names[kind]||observations.has(kind)||loading.has(kind))return;
    loading.set(kind,fetchWitnesses(kind).then(()=>{
      if(selectedKind===kind)renderProof();
    }).catch(()=>{
      if(selectedKind===kind)byId('source-state').textContent='来源凭证暂时无法核验，关闭后可重新打开重试。';
    }).finally(()=>loading.delete(kind)));
  }
  function bind(){
    const button=byId('verify-button'),panel=byId('verify-panel');
    button.addEventListener('click',()=>{
      panel.hidden=!panel.hidden;
      button.setAttribute('aria-expanded',String(!panel.hidden));
      if(!panel.hidden)showProject(selectedRepo,selectedKind);
    });
  }
  return {load,loadDashboard,bind,showProject};
})();
