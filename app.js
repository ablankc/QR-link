'use strict';
const $ = id => document.getElementById(id);
const video = document.querySelector('video');
const canvas = document.createElement('canvas');
const ctx = canvas.getContext('2d',{willReadFrequently:true});
const key = 'qr-link-web-v1';
let records = [], current, timer, session = 0;
function count(){ $('log').textContent = '기록 ' + records.length; }
try {
  records = JSON.parse(localStorage.getItem(key) || '[]');
  $('loc').checked = localStorage.getItem(key+'-loc') === 'yes';
} catch { $('message').textContent = '기기 저장소를 확인하세요.'; }
count();
$('loc').onchange = () => localStorage.setItem(key+'-loc',$('loc').checked?'yes':'no');
function persist(){
  count();
  try { localStorage.setItem(key,JSON.stringify(records)); }
  catch { $('message').textContent = '저장 실패 · 메모로 공유해 보관하세요.'; }
}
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
  $('meta').textContent=item.date+' · '+item.place;
}
function save(raw,binary=false){
  if(!raw){ $('message').textContent='내용을 입력하세요.';return; }
  const date=new Date().toLocaleString('sv-SE').slice(0,16);
  const item={raw,date,place:'위치 미기록',...binary?{format:'바이너리 (Base64)'}:classify(raw)};
  records.unshift(item);
  display(item);
  persist();
  if(!$('loc').checked||!navigator.geolocation) return;
  const update=place=>{
    if(!records.includes(item))return;
    item.place=place;
    if(current===item) $('meta').textContent=date+' · '+place;
    persist();
  };
  $('meta').textContent=date+' · 위치 확인 중';
  navigator.geolocation.getCurrentPosition(({coords})=>update(coords.latitude.toFixed(4)+', '+coords.longitude.toFixed(4)),()=>update('위치 미확인'),{timeout:8000,maximumAge:30000});
}
$('save').onclick=()=>{save($('input').value);$('input').value='';};
$('log').onclick=()=>{
  show('history');
  $('list').replaceChildren();
  for(const r of records){
    const button=document.createElement('button');
    button.textContent=r.date+' · '+r.format+'\n'+(r.host||r.raw.slice(0,46));
    button.onclick=()=>display(r);
    $('list').append(button);
  }
  if(!records.length) $('list').textContent='아직 저장된 기록이 없어요.';
  $('clear').hidden=!records.length;
};
$('clear').onclick=()=>{
  if(confirm('이 기기의 QR 기록을 모두 지울까요?')){
    localStorage.removeItem(key); records=[]; count(); $('log').click();
  }
};
$('share').onclick=async()=>{
  const {date,place,format,raw}=current;
  const text=['QR link','날짜 '+date,'장소 '+place,'포맷 '+format,'내용 '+raw].join('\n');
  try {
    if(navigator.share) await navigator.share({text,title:'QR link'});
    else {await navigator.clipboard.writeText(text);$('message').textContent='복사했어요. 메모에 붙여 넣으세요.';}
  }catch(e){if(e.name!=='AbortError') $('message').textContent='공유하지 못했어요. 원문을 선택해 복사하세요.';}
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
