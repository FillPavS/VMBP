const $=id=>document.getElementById(id);
let view='vmbp_stable',id=view,active=0,draftStarted=false;
let parts={},loading=false,serial=0,urls=[];
const inputs=[],sliders=[],columns=[],cards={},rows={},rejected=new Set();
const fmt=v=>String(v).replace('.',',');
const presetScale=name=>name==='stock'?STOCK_SCALE:defaults(name);
const values=()=>view!=='custom'?presetScale(view):inputs.map(input=>Number(input.value.trim().replace(',','.')));
const complete=()=>ENTRIES.every(([name])=>!!parts[name]);
const online=['http:','https:'].includes(location.protocol);
$('targetMCU').textContent=TARGET.mcu;
$('targetSW').textContent=TARGET.sw;
$('targetHW').textContent=TARGET.hw;
$('compatibility').textContent=compatibilityWarning;
$('stockName').textContent=stockName;
$('offline').hidden=!online;
$('local').hidden=online;
$('coffee').onclick=()=>$('support').showModal();
$('dismiss').onclick=()=>$('support').close();

// A file: page sends no HTTP Referer, so YouTube rejects inline playback (153).
// Never load video resources until the visitor expands the overview.
$('watch').hidden=!online;
$('cover').href=$('watch').href;
$('overview').ontoggle=()=>{
  const open=$('overview').open;
  if(!online){
    $('cover').hidden=!open;
    if(open)$('cover').style.backgroundImage='url("https://i.ytimg.com/vi/ka8A0dtQzI8/maxresdefault.jpg")';
    return;
  }
  const host=$('player');
  host.replaceChildren();
  if(!open)return;
  const frame=document.createElement('iframe');
  frame.title='Видеообзор — уменьшение яркости ММС Lada Vesta';
  frame.referrerPolicy='strict-origin-when-cross-origin';
  frame.allow='encrypted-media; picture-in-picture; fullscreen';
  frame.allowFullscreen=true;
  frame.src='https://www.youtube-nocookie.com/embed/ka8A0dtQzI8?playsinline=1';
  host.append(frame);
};

function clearOutput(){
  serial++;
  urls.forEach(url=>URL.revokeObjectURL(url)); urls=[];
  $('downloads').replaceChildren();
  $('status').textContent='';
}
function renderParts(){
  const n=Object.keys(parts).length;
  $('count').textContent=n+' / '+ENTRIES.length;
  $('clear').hidden=!n&&!rejected.size&&!$('feedback').textContent;
  for(const [name] of ENTRIES){
    const row=rows[name];
    const good=!!parts[name],bad=rejected.has(name);
    row.className=good?'good':bad?'bad':'';
    row.lastChild.textContent=good?'✓ Совпадает':bad?'Не совпадает':'Ожидается';
  }
}
function highlight(i){
  active=i;
  columns.forEach(({button},j)=>button.setAttribute('aria-pressed',String(i===j)));
  $('step').textContent='Ступень '+i;
  $('value').textContent=columns[i].reading.textContent;
  $('stock').textContent=percent(STOCK_SCALE[i]);
}
function draw(v){
  const factory=view==='stock';
  $('scaleName').textContent=factory?'Заводская':view==='custom'?'Своя шкала':PROFILES[view].title;
  $('caption').textContent=factory?'Выберите ступень, чтобы увидеть заводское значение ШИМ.':
    'Выберите ступень, чтобы сравнить её с заводской. Столбцы показывают ШИМ в процентах.';
  columns.forEach(({button,bar,reading},i)=>{
    const x=v[i], valid=x===0.75||Number.isInteger(x)&&x>=1&&x<=100;
    reading.textContent=valid?percent(x):'—';
    bar.style.height=valid?x+'%':'0';
    bar.hidden=!valid;
    button.setAttribute('aria-label','Ступень '+i+', '+reading.textContent+(factory?'':', заводская '+percent(STOCK_SCALE[i])));
    if(view==='custom'&&valid){
      const slider=sliders[i];
      slider.value=String(x===0.75?0:x);
      slider.style.setProperty('--level',slider.value+'%');
      slider.setAttribute('aria-valuetext',percent(x));
    }
  });
  highlight(active);
}
function update(){
  clearOutput();
  const v=values(), custom=view==='custom', low=v.includes(0.75);
  id=view;
  if(custom)id=$('restore').checked?'vmbp_belowone_mmc_test':low?'vmbp_belowone':'vmbp_stable';
  $('build').disabled=true;
  $('risk').hidden=!low;
  $('warning').textContent=id.endsWith('_test')?'При новом включении дисплея ступень 0 заменится на 23%.':'Выбранная ступень сохранится после выключения.';
  $('summary').textContent='';
  $('problem').textContent='';
  $('order').hidden=true;
  draw(v);
  try {
    if(view==='stock'){
      $('summary').textContent=stockName+' · Пять заводских файлов без изменений и readme.txt';
    }else{
      if(custom)check(inputs.every(el=>/^\d{1,3}([.,]\d{1,3})?$/.test(el.value.trim())),'Заполните все поля числовыми значениями.');
      const {reset}=describe(id,v,custom);
      $('order').hidden=!custom||!unordered(v);
      $('summary').textContent='Авто (8 и 2) — '+percent(v[8])+' и '+percent(v[2])+(reset>0?'  ·  Возврат с 0 на '+reset+' (23%)':'  ·  Без возврата');
    }
    $('build').disabled=!complete()||loading||!$('consent').checked||(low&&!$('agree').checked)||(!$('order').hidden&&!$('free').checked);
  }catch(e){$('problem').textContent=e.message}
}
function edit(i){
  active=i;
  $('agree').checked=$('free').checked=false;
  update();
}
function resetEditor(name){
  const v=presetScale(name);
  inputs.forEach((field,i)=>field.value=fmt(v[i]));
  $('restore').checked=name.endsWith('_test');
  edit(0);
}
function select(name){
  const previous=view, custom=name==='custom';
  view=name;
  for(const key in cards)cards[key].setAttribute('aria-pressed',String(key===name));
  cards.custom.setAttribute('aria-expanded',String(custom));
  $('config').setAttribute('data-profile',name);
  $('editor').hidden=!custom;
  if(custom&&!draftStarted){
    draftStarted=true;
    resetEditor(previous);
  }else edit(0);
}
for(const [key,p] of Object.entries({...PROFILES,custom:CUSTOM,stock:FACTORY})){
  const b=document.createElement('button');
  const badge=key==='custom'?'~':percent(presetScale(key)[0]);
  b.className=key==='vmbp_stable'?'stable':key;
  b.innerHTML='<span class="profile-name"><small>'+badge+'</small><strong>'+p.title+'</strong></span>'+
    '<span class="profile-note">'+p.note+'</span>';
  if(key==='custom')b.setAttribute('aria-controls','editor');
  b.onclick=e=>{
    select(key);
    if(key==='custom'){
      $('editor').scrollIntoView?.({block:'nearest'});
      if(e?.detail===0)sliders[0].focus();
    }
  };
  cards[key]=b;
  $(Object.hasOwn(PROFILES,key)?'templates':'additional').append(b);
}
for(let i=0;i<11;i++){
  const control=document.createElement('div'), label=document.createElement('span');
  const slider=document.createElement('input'), field=document.createElement('input');
  label.textContent=String(i);
  // The range's lowest position represents 0.75%, never a 0% PWM command.
  slider.type='range'; slider.min='0'; slider.max='100'; slider.step='1';
  slider.setAttribute('aria-orientation','vertical');
  slider.setAttribute('aria-label','Яркость на ступени '+i);
  slider.oninput=()=>{field.value=fmt(Number(slider.value)||0.75);edit(i)};
  field.type='text'; field.inputMode='decimal'; field.maxLength=7;
  field.setAttribute('aria-label','Ступень '+i+', процент ШИМ');
  field.oninput=()=>edit(i);
  field.onfocus=slider.onfocus=()=>highlight(i);
  control.append(label,slider,field);
  inputs.push(field); sliders.push(slider); $('levels').append(control);

  const button=document.createElement('button'), bars=document.createElement('span');
  const bar=document.createElement('span'), stock=document.createElement('span'), reading=document.createElement('span');
  bars.className='bars'; reading.className='reading';
  stock.style.height=STOCK_SCALE[i]+'%';
  bars.append(bar,stock);
  button.append(reading,bars,String(i));
  button.onclick=button.onmouseenter=button.onfocus=()=>highlight(i);
  columns.push({button,bar,reading}); $('graph').append(button);
}
for(const [name,size,sha] of ENTRIES){
  const row=document.createElement('div'),filename=document.createElement('code');
  filename.textContent=name;
  row.append(filename,document.createElement('span'));
  $('components').append(row);
  rows[name]=row;
  const code=document.createElement('code');
  code.textContent=sha;
  $('hashes').append(name+' · '+size+' байт',code);
}
$('reset').onclick=()=>resetEditor('vmbp_stable');
$('restore').onchange=()=>edit(0);
$('free').onchange=update;
$('consent').checked=false;
$('consent').onchange=update;
$('agree').onchange=update;
select(id);
renderParts();

function clearParts(){
  parts={};rejected.clear();
  $('consent').checked=$('agree').checked=false;
  $('feedback').textContent='';
  renderParts();update();
}
$('clear').onclick=clearParts;
async function loadFiles(source){
  if(loading)return;
  loading=true;
  if(complete())clearParts();
  $('agree').checked=false;
  for(const name of ['drop','folder','clear'])$(name).disabled=true;
  $('feedback').textContent='Проверяем файлы…';
  update();
  try{
    check(globalThis.crypto?.subtle&&globalThis.Worker&&globalThis.DecompressionStream,
      'Откройте страницу в актуальном Chrome или Edge на компьютере.');
    const files=Array.from(await source);
    check(files.length>0&&files.length<=20000,'Выберите от 1 до 20 000 файлов.');
    const result=await collect(files,Object.keys(parts),(name,data)=>{
      parts[name]=data;
      rejected.delete(name);
      renderParts();
    });
    for(const n of result.bad)if(!parts[n])rejected.add(n);
    if(complete()){
      await verifyParts(parts);
      $('feedback').textContent='Все пять файлов совпадают с заводским комплектом Radio '+TARGET.radio+'.';
    }else{
      $('feedback').textContent=[...result.notes, 'Добавьте недостающие файлы из комплекта 4120.'].join(' ');
    }
  }catch(e){
    if(complete())parts={};
    $('feedback').textContent=e.message||'Ошибка чтения. Попробуйте выбрать файлы отдельно.';
  }finally{
    loading=false;
    for(const name of ['drop','folder','clear'])$(name).disabled=false;
    $('file').value=$('dir').value='';
    renderParts();update();
  }
}
$('drop').onclick=()=>$('file').click();
$('folder').onclick=()=>$('dir').click();
for(const el of [$('file'),$('dir')])el.onchange=()=>{
  if(el.files.length)loadFiles(Array.from(el.files));
};
for(const event of ['dragover','drop'])window.addEventListener(event,e=>e.preventDefault());
$('zone').ondragover=()=>$('zone').classList.add('over');
$('zone').ondragleave=()=>$('zone').classList.remove('over');
$('zone').ondrop=e=>{
  e.preventDefault();
  $('zone').classList.remove('over');
  if(!loading)loadFiles(droppedFiles(e.dataTransfer));
};
function download(filename,blob){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob); urls.push(a.href);
  a.download=filename; a.textContent='↓ '+filename;
  $('downloads').append(a);
}
$('build').onclick=async()=>{
  if($('build').disabled||!$('consent').checked)return;
  clearOutput();
  const ticket=serial, selected=id, v=values(), base={...parts};
  const allowUnordered=view==='custom'&&$('free').checked;
  $('build').disabled=true;
  $('status').textContent='Сборка и повторная проверка записей MCU…';
  try{
    await verifyParts(base);
    if(ticket!==serial)return;
    if(selected==='stock'){
      download(stockName,stockKit(base));
      $('status').textContent='Заводской Radio · SHA-256 файла RdDnl.upg · '+STOCK;
      return;
    }
    const radio=await patch(base[RADIO],selected,v,allowUnordered);
    const digest=await hash(radio);
    if(ticket!==serial)return;
    const suffix=describe(selected,v,allowUnordered).standard?'':'_custom_'+digest.slice(0,8);
    const kit=pack({...base,[RADIO]:radio},kitNote(selected,v,digest)),stock=stockKit(base);
    download(kitName(selected,suffix),kit);
    download(stockName,stock);
    $('status').textContent=kitCode(digest)+' · SHA-256 файла RdDnl.upg · '+digest;
  }catch(e){if(ticket===serial)$('status').textContent=e.message}
  finally{if(ticket===serial)$('build').disabled=false}
};

$('inspect').onchange=async()=>{
  const input=$('inspect'), result=$('identity'), file=input.files[0];
  if(!file)return;
  input.disabled=true;
  result.textContent='Проверяем содержимое…';
  try{
    check(file.size===ENTRIES[0][1],'Выберите распакованный RdDnl.upg для TR8005-4120.');
    check(globalThis.crypto?.subtle,'Откройте страницу в актуальном Chrome или Edge.');
    const info=await identifyRadio(new Uint8Array(await file.arrayBuffer()));
    check(info,'Совпадения с известными сборками VMBP нет.');
    result.textContent=info.id==='stock'?'Заводской RdDnl.upg · TR8005-4120':'Совпадает с '+info.id+
      (info.standard?' · шаблон':' · своя шкала')+' · '+kitCode(info.digest)+
      '\nСтупени 0–10 — '+info.values.map(percent).join(' → ');
    result.textContent+='\nSHA-256 · '+info.digest;
  }catch(e){result.textContent=e.message||'Не удалось проверить файл.'}
  finally{input.value='';input.disabled=false}
};
