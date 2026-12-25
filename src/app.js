(() => {
'use strict';
const SAMPLE = __SAMPLE__;
const $ = id => document.getElementById(id), all = sel => [...document.querySelectorAll(sel)];
const copy = s => JSON.parse(JSON.stringify(s));
const esc = str => String(str).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;");
const hours = v => Number((v/60).toFixed(2)).toLocaleString('en-US',{maximumFractionDigits:2});
const fmt = s => Math.floor(s/60).toString().padStart(2,'0')+':'+String(s%60).padStart(2,'0');
let ko = false, state = copy(SAMPLE), history = [], mode = '', result, baseline, potential;
const t = (en,kr) => ko?kr:en;
const paths = {
 upload:'M4 16v4h16v-4 M12 15V3m-5 5 5-5 5 5',
 download:'M4 16v4h16v-4 M12 3v12m-5-5 5 5 5-5',
 undo:'M4 9h11a6 6 0 0 1 0 12H9M9 4 4 9l5 5',
 print:'M6 8V3h12v5M5 17H3V8h18v9h-2M6 13h12v8H6zM17 10.5h1',
 pin:'m6 3 12 0-2 3v5l3 3v1H5v-1l3-3V6zM12 15v6',
 local:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 15v2',
 pencil:'m4 16-1 5 5-1L21 7l-4-4zM14 6l4 4',
 tune:'M3 6h5m4 0h9M3 18h9m4 0h5M10 4v4M14 16v4M3 12h2m4 0h12M7 10v4',
 close:'M5 5l14 14M5 19 19 5'
};
function icon(k){return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[k]+'"/></svg>'}
all('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
function localize(){
  document.documentElement.lang=ko?'ko':'en';
  $('language').textContent=ko?'English':'한국어';
  all('[data-en]').forEach(e=>e.textContent=ko?e.dataset.ko:e.dataset.en);
  $('dial').setAttribute('aria-label',t('Write speed, MiB per second','초당 쓰기 속도 MiB'));
}
const fields=['seconds','reserve','setup','speed'];
function updateInputs(){
  for(const k of fields)$(k).value=state[k];
  $('reserve').max=state.seconds-1;
  const d=$('dial'), max=Math.max(2048,2**Math.ceil(Math.log2(state.speed)));
  d.min=state.speed<128?1:128;d.max=max;d.step=1;d.value=state.speed;
  $('slow').textContent=d.min;$('fast').textContent=d.max;
}
function warn(msg){$('status').textContent=msg}
function set(next,remember=true,sync=true){
  SavePlan.plan(next);
  if(remember && JSON.stringify(state)!==JSON.stringify(next)){
    history.push(state);if(history.length>80)history.shift();
  }
  state=next;warn('');if(sync)updateInputs();draw();
}
function headline(){
 const r=result, gain=r.saved-baseline.saved;
 if(!r.ok)return '<span class="eyebrow">'+t('Schedule conflict','저장 순서 충돌')+'</span><div class="alert" style="margin-top:14px">'+t('The pinned jobs cannot all finish.','필수 작업이 제한 시간을 넘습니다.')+'</div>';
 return '<span class="eyebrow">'+t('Work protected','보존하는 작업량')+'</span><div class="mainstat"><b class="'+(hours(r.saved).length>5?'long':'')+'">'+hours(r.saved)+'</b><span>'+t('GPU-hours','GPU시간')+'</span></div>'+
 '<div class="delta '+(gain<0?'negative':'')+'">'+(gain>0?'+':'')+hours(gain)+' '+t('GPU·h vs. input order','GPU시간 · 입력 순서 대비')+'</div>'+
 '<div class="stats"><div><span>'+t('Saving','저장 작업')+'</span><b>'+r.queue.length+' / '+state.jobs.length+'</b></div><div><span>'+t('Finish','완료 시점')+'</span><b>'+fmt(r.used)+'</b></div><div><span>'+t('Still at risk','남는 손실')+'</span><b>'+hours(r.total-r.saved)+' h</b></div></div>';
}
function graph(){
 const r=result,b=baseline;
 if(!r.ok){
   const pinned=[...r.skipped].filter(j=>j.pin).sort((a,b)=>a.limit-b.limit);
   let needed=0,cut=0;for(const j of pinned){needed+=j.duration;cut=j.limit;if(needed>cut)break}
   return '<div><p class="explain">'+t('Pinned writes require ','필수 작업에는 ')+fmt(needed)+t(' by the ','이 필요하지만 제한 시간은 ')+fmt(cut)+t(' cutoff.','입니다.')+'</p><p class="explain">'+t('Short by ','부족한 시간 ')+fmt(needed-cut)+t('. Release a pin, extend the relevant deadline or use a faster lane.','. 필수 지정을 해제하거나 마감·속도를 조정하세요.')+'</p></div><div><button class="edge" style="color:#142927" id="clearPins">'+t('Release all pins','필수 지정 모두 해제')+'</button></div>';
 }
 const W=Math.max(255,Math.floor($('plot').clientWidth-parseFloat(getComputedStyle($('plot')).paddingLeft)*2)),H=156;
 const L=3,R=W-6,T=18,B=124,X=s=>L+(R-L)*s/state.seconds,Y=v=>B-(B-T)*v/Math.max(r.saved,b.saved,1);
 const m=plan=>{let d='M'+L+' '+B,y=0;for(const j of plan.queue){y+=j.value;d+=' H'+X(j.end)+' V'+Y(y)}return d+' H'+R};
 const nodes=plan=>{let y=0;return plan.queue.map(j=>'<circle cx="'+X(j.end)+'" cy="'+Y(y+=j.value)+'" r="3.8" fill="#c3f77c" stroke="#142927" stroke-width="1.6"><title>'+esc(j.id)+' · '+fmt(j.end)+' · '+hours(y)+' GPU·h</title></circle>').join('')};
 const ticks = W<460?3:5;
 let grid='';
 for(let i=0;i<=ticks;i++){
    const s=Math.round(state.seconds*i/ticks),x=X(s);
    grid+='<path d="M'+x+' '+T+'V'+B+'" stroke="#39504c" stroke-dasharray="3 4"/><text x="'+x+'" y="145" text-anchor="'+(i===0?'start':i===ticks?'end':'middle')+'">'+fmt(s)+'</text>';
 }
 const legend='<div class="mode-row"><h2>'+t('Cumulative GPU-hours saved','시간별 누적 보존량')+'</h2><div class="badges"><span><i class="swatch"></i>'+t('Plan','계획')+' '+hours(r.saved)+'</span><span><i class="swatch base"></i>'+t('Input order','입력 순서')+' '+hours(b.saved)+'</span></div></div>';
 const graphic='<svg class="graph" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+t('Cumulative work saved in GPU-hours, by elapsed time','경과 시간별 누적 GPU시간')+'">'+
 '<defs><linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#b9f36c" stop-opacity=".24"/><stop offset="100%" stop-color="#b9f36c" stop-opacity=".03"/></linearGradient><pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse"><path d="M-1 1L1 -1 M0 7L7 0 M6 8L8 6" stroke="#fff" opacity=".18"/></pattern></defs>'+
 grid+'<path d="M'+L+' '+B+'H'+R+'" stroke="#59706d"/><path d="'+m(r)+'V'+B+'H'+L+'Z" fill="url(#fade)"/>'+
 '<rect x="'+X(r.available)+'" y="8" width="'+(R-X(r.available))+'" height="'+(B-8)+'" fill="url(#hatch)"/>'+
 '<path d="'+m(r)+'" fill="none" stroke="#c3f77c" stroke-linejoin="round" stroke-width="2.8"/>'+
 '<path d="'+m(b)+'" fill="none" stroke="#ffc081" stroke-dasharray="6 5" stroke-width="2"/>'+nodes(r)+
 '<text x="'+(L+4)+'" y="13">'+t('GPU·h','GPU시간')+'</text>'+
 '<text x="'+(R-3)+'" y="13" text-anchor="end">'+t('Buffer ','여유 ')+fmt(state.reserve)+'</text></svg>';
 const blocks=r.queue.map((j,i)=>{
    const w=j.duration/state.seconds*100;
    const label=w*W/100>46?esc(j.id):w*W/100>27?String(i+1):'';
    return '<button data-edit="'+state.jobs.findIndex(p=>p.id===j.id)+'" title="'+esc(j.id)+' · '+fmt(j.start)+' – '+fmt(j.end)+'" aria-label="'+esc(j.id)+'" style="width:'+w+'%"><span>'+label+'</span></button>'
 }).join('');
 return legend+graphic+'<div class="lane">'+blocks+'</div><div class="footnote"><span>'+t('Write order · elapsed mm:ss','저장 순서 · 경과 분:초')+'</span><span>'+fmt(r.available-r.used)+t(' unused before buffer',' 남음 · 여유 시간 제외')+'</span></div>';
}
function jobTable(){
 const data=[...result.queue,...result.skipped],titles=all('thead th').map(x=>x.textContent);
 const columns = j => [j.gpus,j.age+'m',j.gib+' GiB',j.deadline?fmt(j.deadline):'—',hours(j.value)].map((v,i)=>'<td data-label="'+titles[i+1]+'">'+v+'</td>').join('');
 return state.jobs.map((raw,i)=>{
   const j=data.find(x=>x.id===raw.id),k=result.queue.indexOf(j),on=k>=0;
   const action=on?fmt(j.end):!result.ok?t('Blocked','충돌'):j.duration>j.limit?t('Too long','시간 초과'):t('Skip','제외');
   return '<tr class="'+(j.pin?'is-pin':'')+'"><td><button class="edit" data-edit="'+i+'"><span>'+esc(j.id)+'</span><i class="icon">'+icon('pencil')+'</i></button></td>'+
    columns(j)+'<td><span class="marker '+(on?'':'skip')+'"><b>'+(on?k+1:'–')+'</b>'+action+'</span></td><td><button class="pin" data-pin="'+i+'" aria-pressed="'+j.pin+'" title="'+t('Require this job','필수 작업 지정')+'" aria-label="'+esc(j.id)+' '+t('required','필수')+'"><i class="icon">'+icon('pin')+'</i></button></td></tr>';
 }).join('');
}
function sensitivity(){
 if(!result.ok)return t('Conflicting pins suspend the plan. No partial handoff is issued.','필수 작업이 충돌하면 계획과 지시서 생성이 중단됩니다.');
 if(!state.jobs.length)return t('Add a job to get started.','작업을 추가하세요.');
 const loss=potential.saved-result.saved;
 if(loss)return t('Required jobs displace ','필수 지정으로 ')+hours(loss)+t(' GPU-hours of other work vs. the unpinned optimum.',' GPU시간만큼 보존량이 줄었습니다.')+
 '<button id="clearPins">'+t('Release all pins','필수 지정 해제')+'</button>';
 if(result.saved===result.total)return t('Every job fits. Test a slower write speed to find headroom.','모든 작업을 저장할 수 있습니다. 쓰기 속도를 낮춰 여유를 확인하세요.');
 // Shortening all writes cannot make a feasible subset infeasible.
 // Find the smallest integer speed at which the current score improves.
 let lo=state.speed+1,hi=32768,best=null;
 while(lo<=hi){
   const mid=Math.floor((lo+hi)/2),candidate=SavePlan.plan({...state,speed:mid});
   if(candidate.ok&&candidate.saved>result.saved){best={speed:mid,delta:candidate.saved-result.saved};hi=mid-1}else lo=mid+1;
 }
 return best?t('Next gain at ','다음 개선 속도 ')+best.speed.toLocaleString('en-US')+' MiB/s'+t(' under these assumptions.',' · 현재 조건 기준')+
 '<button data-try="'+best.speed+'">'+t('Try it','적용')+' · +'+hours(best.delta)+' GPU·h →</button>':
 t('No higher score up to 32,768 MiB/s. Check setup time and deadlines.','최대 속도에서도 개선이 없습니다. 준비 시간과 마감을 확인하세요.');
}
function draw(){
 result=SavePlan.plan(state);
 const relaxed={...state,jobs:state.jobs.map(j=>({...j,pin:false}))};
 baseline=SavePlan.firstFit(relaxed);potential=SavePlan.plan(relaxed);
 $('headline').innerHTML=headline();$('plot').innerHTML=graph();
 $('list').innerHTML=jobTable();$('count').textContent=state.jobs.length;
 $('undo').disabled=!history.length;$('add').disabled=state.jobs.length>=40;
 $('handoff').disabled=$('export').disabled=!result.ok||!state.jobs.length;
 $('usable').innerHTML=t('Usable window','사용 가능 시간')+'<b>'+fmt(result.available)+'</b>';
 $('sensitivity').innerHTML=sensitivity();
 $('hint').textContent=t('Age is minutes since the last checkpoint. A pin requires a save. Click a job name for its trade-off.','경과는 직전 저장 후 지난 분입니다. 핀으로 필수 작업을 지정하고 이름을 눌러 다른 작업에 미치는 영향을 확인하세요.');
 $('printout').innerHTML=result.ok?sheet():'';
}

function sheet(){
 const r=result;
 return '<div class="sheet"><h3>Last Good Save · '+t('Operator sheet','작업 지시서')+'</h3><p>'+
 t('Start at 00:00. Finish by ','00:00에 시작하여 ')+fmt(r.available)+t('. Shutdown at ','까지 완료. 정비 시작 ')+fmt(state.seconds)+
 t('. Buffer ',' · 여유 ')+fmt(state.reserve)+'.</p><p>'+state.speed+' MiB/s · '+state.setup+t(' s setup per job · ','초 준비 · ')+
 hours(r.saved)+' / '+hours(r.total)+' GPU·h · '+fmt(r.available-r.used)+t(' spare before buffer',' 추가 여유')+'</p>'+
 '<h3>'+t('Write in this order','저장 순서')+'</h3><ol>'+r.queue.map(j=>
 '<li><span class="time">'+fmt(j.start)+' – '+fmt(j.end)+'</span> <b>'+esc(j.id)+'</b> '+(j.pin?t('(required)','(필수)'):'')+
 ' · '+j.gib+' GiB · '+hours(j.value)+' GPU·h · '+t('by ','기한 ')+fmt(j.limit)+'</li>').join('')+'</ol>'+
 (!r.queue.length?'<p>'+t('No writes fit.','시간 내에 완료할 수 있는 작업이 없습니다.')+'</p>':'')+
 '<h3>'+t('At risk','미저장 작업')+' · '+hours(r.total-r.saved)+' GPU·h</h3><p style="overflow-wrap:anywhere">'+(r.skipped.map(j=>esc(j.id)+' ('+hours(j.value)+')').join(', ')||'—')+'</p>'+
 '<p class="reason">'+t('Elapsed mm:ss includes setup. Confirm the window, effective speed and job readiness with the operator. Replan if a write is late. This sheet sends no commands.','경과 시간(분:초)에는 준비 시간이 포함됩니다. 담당자와 정비 시점, 실효 속도, 작업 준비 여부를 확인하세요. 지연되면 다시 계산하세요. 이 지시서는 명령을 전송하지 않습니다.')+'</p></div>';
}
function show(title,body,wide=false){
 $('modal').classList.toggle('wide',wide);
 $('modal').setAttribute('aria-labelledby','caption');
 $('content').innerHTML='<div class="modal-top"><h2 id="caption">'+title+'</h2><button id="close" aria-label="'+t('Close','닫기')+'"><i class="icon">'+icon('close')+'</i></button></div>'+body;
 $('close').onclick=()=>$('modal').close();
 $('modal').showModal();$('modal').scrollTop=0;
}
function explain(){
 show(t('How to read the plan','계산 방식과 가정'),'<h3>'+t('What is at stake?','보존할 작업량')+'</h3><p>'+
 t('GPUs × minutes since the last checkpoint measures work at risk now. The estimate is frozen at time zero. It ignores new training, restart costs and incomplete saves. Only a complete checkpoint counts. Displayed hours are rounded.','GPU 수와 마지막 저장 이후 분을 곱한 현재 작업량을 사용합니다. 이후의 학습량, 재시작 비용, 부분 저장은 포함하지 않습니다. 시간 단위 표시는 반올림합니다.')+'</p><h3>'+
 t('One shared write lane','하나의 저장 통로')+'</h3><p>'+
 t('All jobs must be ready now. Each takes setup seconds plus size in GiB × 1024 divided by effective MiB/s, rounded up to a second. Writes run one at a time without interruption. The earlier of the job deadline and the start of the buffer applies. Zero means no individual deadline.','모든 작업은 즉시 시작 가능하며 한 번에 하나씩 중단 없이 저장합니다. 용량(GiB) × 1024를 실효 속도(MiB/s)로 나누고 초 단위로 올린 뒤 준비 시간을 더합니다. 개별 기한과 여유 시간 시작 중 빠른 시각까지 완료해야 합니다. 기한 0은 별도 제한 없음입니다.')+'</p><h3>'+
 t('Why this order?','저장 순서를 정하는 방법')+'</h3><p>'+
 t('For any feasible selection, swapping adjacent jobs with reversed deadlines keeps both on time. In deadline order we track the best GPU-minutes for every possible finish second. Pins are mandatory. Ties favor earlier completion. Input order is a separate first-fit reference that ignores pins and skips jobs that cannot finish in time.','마감이 뒤바뀐 인접 작업을 바꿔도 기한을 지킬 수 있습니다. 기한순으로 각 완료 시점에 보존할 수 있는 최대 GPU분을 계산합니다. 필수 작업은 반드시 포함하고, 동점이면 일찍 끝나는 계획을 선택합니다. 비교용 입력 순서는 필수 지정을 무시하고 순서대로 가능한 작업을 선택합니다.')+'</p><h3>'+
 t('Bring a scenario','데이터 관리')+'</h3><p>'+
 t('Export a plan to see the JSON format. Import its scenario alone or the entire report (up to 256 KiB, 40 jobs, 60–3600 seconds). The schedule is always recalculated. No data leaves this tab unless you export or print. Refresh resets to the fictional example.','저장한 JSON에서 형식을 확인하세요. 전체 파일 또는 scenario 객체를 불러오면 계획을 다시 계산합니다. 최대 256KiB, 40개 작업, 60~3600초까지 지원합니다. 저장·인쇄 외에는 데이터가 이 탭에만 머무릅니다. 새로고침하면 가상 예제로 돌아갑니다.')+'</p>',true);
}
function edit(i){
 const adding=i===state.jobs.length,j=adding?{id:'',gpus:4,age:60,gib:64,deadline:0,pin:false}:state.jobs[i];
 const input=(key,label,min,max)=>'<label>'+label+'<input required name="'+key+'" type="number" min="'+min+'" max="'+max+'" value="'+j[key]+'"></label>';
 let reason='';
 if(!adding){
   const trial=SavePlan.plan({...state,jobs:state.jobs.map((k,n)=>n===i?{...k,pin:!k.pin}:k)});
   const delta=Math.abs(result.saved-trial.saved);
   reason=!trial.ok?t('Requiring these jobs would exceed a cutoff.','필수 작업을 마감 전까지 완료할 수 없습니다.'):
   !result.ok?t('Releasing this pin restores a feasible plan.','이 작업의 필수 지정을 풀면 계획이 가능합니다.'):
   (j.pin?t('Releasing this pin could recover ','필수 지정 해제 시 추가 보존량 '):t('Requiring this save would cost ','필수 지정 시 보존량 감소 '))+hours(delta)+' GPU·h.';
 }
 show(adding?t('New job','작업 추가'):t('Edit job','작업 변경'),'<form id="editor">'+
 (reason?'<p class="reason">'+reason+'</p>':'')+'<label>'+t('Unique job name','작업 이름 (중복 불가)')+'<input type="text" required name="id" maxlength="64" value="'+esc(j.id)+'"></label>'+
 '<div class="pair">'+input('gpus','GPUs',1,1024)+input('age',t('Age · min','경과 · 분'),1,43200)+'</div><div class="pair">'+
 input('gib',t('Size · GiB','용량 · GiB'),1,65536)+input('deadline',t('Due by · sec (0 = off)','기한 · 초 (0은 제한 없음)'),0,3600)+'</div>'+
 '<p><label><input type="checkbox" name="pin" '+(j.pin?'checked':'')+'> '+t('Require this checkpoint','이 작업을 반드시 저장')+'</label></p><div id="error" role="alert"></div>'+
 '<div class="form-actions">'+(adding?'<span></span>':'<button type="button" class="danger" id="remove">'+t('Remove job','작업 삭제')+'</button>')+
 '<button type="submit" class="dark">'+t('Apply changes','적용')+'</button></div></form>');
 if(!adding)$('remove').onclick=()=>{const next=copy(state);next.jobs.splice(i,1);set(next);$('modal').close()};
 $('editor').onsubmit=e=>{
   e.preventDefault();const f=new FormData(e.currentTarget),next=copy(state);
   next.jobs[i]={id:f.get('id').trim(),gpus:+f.get('gpus'),age:+f.get('age'),gib:+f.get('gib'),deadline:+f.get('deadline'),pin:f.has('pin')};
   try{set(next);$('modal').close()}catch(err){$('error').textContent=err.message}
 };
 $('editor').elements.namedItem('id').focus();
}
function exact(obj,keys){
 if(!obj||typeof obj!=='object'||Array.isArray(obj)||Object.keys(obj).length!==keys.length||!keys.every(k=>Object.hasOwn(obj,k)))
 throw Error(t('Check the fields against an exported JSON plan.','내보낸 JSON과 필드 구성을 비교하세요.'));
}
function checked(data){
 if(data?.format==='last-good-save/v1'){
   exact(data,['format','scenario','plan']);data=data.scenario;
 }
 exact(data,[...fields,'jobs']);SavePlan.plan(data);
 for(const j of data.jobs)exact(j,['id','gpus','age','gib','deadline','pin']);
 return data;
}
$('file').onchange=async e=>{
 const file=e.target.files[0];e.target.value='';if(!file)return;
 try{
  if(file.size>262144)throw Error(t('Maximum file size is 256 KiB.','최대 256KiB입니다.'));
  set(checked(JSON.parse(await file.text())));
  warn(t('Imported the scenario and recomputed the plan.','조건을 불러와 다시 계산했습니다.'));
 }catch(err){warn(t('Import failed. ','불러오기 실패. ')+err.message)}
};
$('import').onclick=()=>$('file').click();
$('export').onclick=()=>{
 if(!result.ok)return;
 const report={format:'last-good-save/v1',scenario:state,plan:result};
 const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)+'\n'],{type:'application/json'}));
 const link=document.createElement('a');link.href=url;link.download='last-good-save.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
};
$('handoff').onclick=()=>{
 show(t('Handoff preview','지시서 미리보기'),sheet()+'<div class="form-actions"><span></span><button class="dark" id="print">'+t('Print sheet','인쇄')+'</button></div>',true);
 $('print').onclick=()=>{$('modal').close();window.print()};
};
$('add').onclick=()=>edit(state.jobs.length);
$('learn').onclick=$('model').onclick=explain;
$('sample').onclick=()=>set(copy(SAMPLE));
$('undo').onclick=()=>{if(history.length)set(history.pop(),false)};
$('language').onclick=()=>{ko=!ko;localize();warn('');draw()};
document.addEventListener('click',e=>{
 const btn=e.target.closest('button');if(!btn)return;
 const d=btn.dataset;
 if(d.edit!==undefined)edit(+d.edit);
 if(d.pin!==undefined){const next=copy(state);next.jobs[+d.pin].pin=!next.jobs[+d.pin].pin;set(next);document.querySelector('[data-pin="'+d.pin+'"]').focus({preventScroll:true})}
 if(d.try!==undefined)set({...state,speed:+d.try});
 if(btn.id==='clearPins')set({...state,jobs:state.jobs.map(j=>({...j,pin:false}))});
});
function applySettings(){
 const next={...state};for(const k of fields)next[k]=$(k).valueAsNumber;
 try{set(next)}catch(err){warn(err.message);updateInputs()}
}
fields.forEach(k=>$(k).onchange=applySettings);
$('settings').onsubmit=e=>{e.preventDefault();applySettings()};
$('dial').oninput=()=>{
 if(!mode)mode=state;
 $('speed').value=$('dial').value;set({...state,speed:+$('dial').value},false,false);
};
$('dial').onchange=()=>{
 if(mode){const next=state;state=mode;mode='';set(next)}
};
$('slower').onclick=()=>set({...state,speed:Math.max(1,Math.round(state.speed*.8))});
$('faster').onclick=()=>set({...state,speed:Math.min(32768,Math.max(state.speed+1,Math.round(state.speed*1.2)))});
$('standard').onclick=()=>set({...state,speed:1024});
window.addEventListener('resize',()=>{$('plot').innerHTML=graph()});
localize();updateInputs();draw();
})();
