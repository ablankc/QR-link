'use strict';
const $ = id => document.getElementById(id);
const video = document.querySelector('video');
const canvas = document.createElement('canvas');
const ctx = canvas.getContext('2d',{willReadFrequently:true});
const key = 'qr-link-web-v1';
let db, records = [], current, timer, session = 0, limit = 50;
function count(){
  $('log').textContent='기록 '+records.length;
  const size = new Blob([JSON.stringify(records)]).size;
  $('usage').textContent='전체 '+records.length+'건 · 기록 데이터 약 '+(size<1048576?(size/1024).toFixed(1)+' KB':(size/1048576).toFixed(2)+' MB');
}
function transaction(action,mode='readwrite'){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('items',mode);
    tx.oncomplete=()=>resolve(request?.result);
    tx.onabort=()=>reject(tx.error);
    let request;
    try {request=action(tx.objectStore('items'));}
    catch(e){tx.abort();reject(e);}
  });
}
async function init(){
  db=await new Promise((resolve,reject)=>{
    const req=indexedDB.open('qr-link-web',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('items',{keyPath:'id',autoIncrement:true});
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
  const legacy=JSON.parse(localStorage.getItem(key)||'[]');
  if(legacy.length){
    await transaction(store=>legacy.slice().reverse().forEach((r,i)=>store.put({...r,id:i-legacy.length})));
  }
  records=(await transaction(store=>store.getAll(),'readonly')).reverse();
  if(legacy.length && legacy.every((r,i)=>records.some(v=>v.id===-1-i && v.raw===r.raw && v.date===r.date && v.place===r.place && v.format===r.format))) localStorage.removeItem(key);
  $('loc').checked=localStorage.getItem(key+'-loc')==='yes';
  $('address').checked=$('loc').checked&&localStorage.getItem(key+'-address')==='yes';
  $('address').disabled=!$('loc').checked;
  count();
}
$('loc').onchange=()=>{
  $('address').disabled=!$('loc').checked;
  if(!$('loc').checked) $('address').checked=false;
  localStorage.setItem(key+'-loc',$('loc').checked?'yes':'no');
  $('address').onchange();
};
$('address').onchange=()=>localStorage.setItem(key+'-address',$('address').checked?'yes':'no');
const controls=['log','scan','save','photo','loc'];
controls.forEach(id=>$(id).disabled=true);
const ready=init().then(()=>controls.forEach(id=>$(id).disabled=false)).catch(()=>{
  $('message').textContent='저장소를 열지 못했어요. 기존 데이터를 지우지 말고 앱을 다시 열어 주세요.';
});
function show(id){
  session++;
  clearTimeout(timer);
  video.srcObject?.getTracks().forEach(track=>track.stop());
  video.srcObject=null;
  for(const name of ['home','camera','result','history']) $(name).hidden = name!==id;
  $('message').textContent='';
  window.scrollTo(0,0);
}
function classify(raw){
  const value=raw.trim();
  if(/^https?:\/\/[^\s\\]+$/i.test(value)){
    try {
      const u=new URL(value), host=u.hostname, flags=[];
      if(u.protocol==='http:') flags.push('암호화되지 않은 HTTP');
      if(u.username||u.password) flags.push('로그인 정보 포함');
      if(host.includes('xn--')) flags.push('국제화 도메인');
      if(/^[\d.]+$|:/.test(host)) flags.push('IP 주소');
      if(/^(bit\.ly|t\.co|tinyurl\.com|is\.gd|url\.kr|me2\.do|naver\.me)\.?$/.test(host)) flags.push('단축 주소');
      return {format:'URL',host,flags:[...flags,'사이트 안전성 및 불법 여부 미확인'].join(' · ')};
    } catch {}
  }
  const types={'WIFI:':'Wi-Fi','BEGIN:VCARD':'연락처','MECARD:':'연락처','BEGIN:VCALENDAR':'일정','BEGIN:VEVENT':'일정','TEL:':'전화','SMS:':'문자','SMSTO:':'문자','MAILTO:':'이메일','MATMSG:':'이메일','GEO:':'위치','OTPAUTH:':'OTP','OTPAUTH-MIGRATION:':'OTP'};
  for(const [prefix,format] of Object.entries(types)) if(value.toUpperCase().startsWith(prefix)) return {format};
  try {if(/^[{[]/.test(value)) {JSON.parse(value);return {format:'JSON'};}} catch {}
  return {format:'텍스트'};
}
function display(item){
  current=item;
  show('result');
  $('format').textContent='포맷 · '+item.format;
  $('host').textContent=item.host||'원문';
  $('raw').textContent=item.raw;
  $('flags').textContent=item.flags||'';
  $('meta').textContent=metadata(item);
}
function metadata(item){
  return [item.date,item.place,item.coords!==item.place?item.coords:null].filter(Boolean).join(' · ');
}
function refresh(){
  count();
  if(!$('history').hidden) renderList();
}
async function updatePlace(item,place){
  if(!records.includes(item))return;
  try{
    await transaction(s=>s.put({...item,place}));
    item.place=place;
    if(current===item) $('meta').textContent=metadata(item);
    refresh();
  } catch { $('message').textContent='장소 저장 실패 · 원문은 저장됐어요.'; }
}
let lastLookup=0;
async function lookup(item){
  if(!$('address').checked||!item.coords||!records.includes(item))return;
  const cached=records.find(r=>r!==item&&r.coords===item.coords && r.place!==r.coords);
  if(cached) return updatePlace(item,cached.place);
  if(Date.now()-lastLookup<2000 || !navigator.onLine)return;
  lastLookup=Date.now();
  const [lat,lon]=item.coords.split(', ').map(Number);
  if(!Number.isFinite(lat)||!Number.isFinite(lon))return;
  try{
    const url=new URL('https://photon.komoot.io/reverse');
    url.search=new URLSearchParams({lat,lon,limit:1,radius:0.15});
    const res=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(7000)});
    if(!res.ok)return;
    const p=(await res.json()).features[0]?.properties;
    if(!p)return;
    const parts=[p.state,p.city,p.district,p.street||p.locality,p.street&&p.housenumber];
    const address=[...new Set(parts.filter(Boolean))].join(' ');
    if(address && $('address').checked) await updatePlace(item,address);
  }catch{ /* Keep the saved coordinates when offline. */ }
}
async function save(raw,binary=false){
  if(!raw){$('message').textContent='내용을 입력하세요.';return;}
  const date=new Date().toLocaleString('sv-SE').slice(0,16);
  const item={raw,date,place:'위치 미기록',...binary?{format:'바이너리 (Base64)'}:classify(raw)};
  display(item);
  try{
    item.id=await transaction(store=>store.add(item));
    records.unshift(item);
    refresh();
  }catch{
    $('message').textContent='저장에 실패했어요. 메모로 공유해 보관하세요.';
    return;
  }
  if(!$('loc').checked||!navigator.geolocation)return;
  if(current===item)$('meta').textContent=date+' · 위치 확인 중';
  navigator.geolocation.getCurrentPosition(async ({coords})=>{
    if(!$('loc').checked)return updatePlace(item,'위치 미기록');
    item.coords=coords.latitude.toFixed(4)+', '+coords.longitude.toFixed(4);
    await updatePlace(item,item.coords);
    await lookup(item);
  },()=>updatePlace(item,'위치 미확인'),{timeout:8000,maximumAge:30000});
}
$('save').onclick=()=>{save($('input').value);$('input').value='';};
function renderList(){
  const query=$('search').value.trim().toLowerCase();
  const matches=records.filter(r=>[r.date,r.format,r.place,r.coords,r.raw,r.host].some(v=>v?.toLowerCase().includes(query)));
  $('list').replaceChildren();
  $('matches').textContent=query?'검색 결과 '+matches.length+'건':'';
  for(const r of matches.slice(0,limit)){
    const row=document.createElement('article');
    const button=document.createElement('button');
    button.textContent=r.date+' · '+r.format+'\n'+r.place+'\n'+r.raw;
    button.onclick=()=>display(r);
    const remove=document.createElement('button');
    remove.textContent='삭제';
    remove.onclick=async()=>{
      if(!confirm('이 기록 하나를 삭제할까요?'))return;
      try{
        await transaction(s=>s.delete(r.id));
        records=records.filter(v=>v.id!==r.id);
        refresh();
      }catch{$('message').textContent='삭제하지 못했어요.';}
    };
    row.append(button,remove);
    $('list').append(row);
  }
  if(!records.length)$('list').textContent='아직 저장된 기록이 없어요.';
  $('more').hidden=matches.length<=limit;
  for(const id of ['clear','backup','csv']) $(id).disabled=!records.length;
}
$('search').oninput=()=>{limit=50;renderList();};
$('more').onclick=()=>{limit+=50;renderList();};
$('log').onclick=()=>{show('history');limit=50;renderList();};
$('clear').onclick=async()=>{
  if(!confirm('검색 조건과 관계없이 전체 '+records.length+'건을 삭제할까요?'))return;
  try{
    await transaction(s=>s.clear());
    records=[];refresh();
  }catch{$('message').textContent='삭제하지 못했어요.';}
};
function entry(r){
  return ['날짜 '+r.date,'장소 '+r.place,r.coords&&r.coords!==r.place?'좌표 '+r.coords:null,'포맷 '+r.format,'내용 '+r.raw].filter(Boolean).join('\n');
}
async function share(text){
  try{
    if(navigator.share)await navigator.share({text,title:'QR link'});
    else {await navigator.clipboard.writeText(text);alert('복사했어요. 메모에 붙여 넣으세요.');}
  }catch(e){if(e.name!=='AbortError')alert('공유하지 못했어요. 기록 화면에서 CSV로 저장해 주세요.');}
}
$('share').onclick=()=>share('QR link\n'+entry(current));
$('backup').onclick=()=>share('QR link\n전체 '+records.length+'건\n\n'+records.map(entry).join('\n\n────────\n\n'));
function csvCell(value=''){
  const safe=/^[\s\uFEFF]*[=+@-]/.test(value)?"'"+value:value;
  return '"'+safe.replaceAll('"','""')+'"';
}
$('csv').onclick=()=>{
  const rows=[['날짜','장소','좌표','포맷','내용'],...records.map(r=>[r.date,r.place,r.coords,r.format,r.raw])];
  const csv=rows.map(row=>row.map(csvCell).join(',')).join('\r\n');
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}));
  a.download='QR-link-'+new Date().toLocaleDateString('sv-SE')+'.csv';
  document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),60000);
};
function decode(source,w,h,max){
  const scale=Math.min(1,max/Math.max(w,h));
  canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
  ctx.drawImage(source,0,0,canvas.width,canvas.height);
  const frame=ctx.getImageData(0,0,canvas.width,canvas.height);
  const qr=jsQR(frame.data,frame.width,frame.height);
  if(!qr)return false;
  if(!qr.data||qr.chunks.some(c=>c.type==='byte'&&!c.text&&c.bytes.length)) save(btoa(String.fromCharCode(...qr.binaryData)),true);
  else save(qr.data);
  return true;
}
$('scan').onclick=async()=>{
  show('camera');
  const token=session;
  try {
    const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280}},audio:false});
    if(token!==session){stream.getTracks().forEach(t=>t.stop());return;}
    video.srcObject=stream;await video.play();
    function tick(){
      if(session!==token)return;
      if(video.readyState>=2 && decode(video,video.videoWidth,video.videoHeight,960))return;
      timer=setTimeout(tick,180);
    }
    tick();
  } catch {
    if(session===token){show('home');$('message').textContent='카메라 접근 권한을 확인하거나 사진에서 읽기를 이용하세요.';}
  }
};
$('photo').onclick=()=>$('file').click();
$('file').onchange=async()=>{
  const file=$('file').files[0];if(!file)return;
  $('file').value='';
  const url=URL.createObjectURL(file), image=new Image();
  try{
    image.src=url;await image.decode();
    if(!decode(image,image.naturalWidth,image.naturalHeight,1800)) $('message').textContent='QR을 찾지 못했어요. 사진을 확대해서 다시 선택하세요.';
  }catch{$('message').textContent='사진을 읽지 못했어요.';}
  finally{URL.revokeObjectURL(url);}
};
for(const id of ['back','again','stop']) $(id).onclick=()=>show('home');
document.onvisibilitychange=()=>{if(document.hidden&&!$('camera').hidden)show('home');};
if('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>$('offline').textContent='오프라인 사용 준비 완료').catch(()=>$('offline').textContent='오프라인 준비 실패 · 연결을 확인하세요.');
