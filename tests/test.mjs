// Execute the scripts embedded in the distributed HTML, with an in-memory DOM.
import assert from 'node:assert/strict';
import { readFileSync as read, writeFileSync } from 'node:fs';
import { createContext,runInContext } from 'node:vm';
import { createHash } from 'node:crypto';
import { resolveObjectURL } from 'node:buffer';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const file=p=>new URL(p,import.meta.url);
execFileSync(process.execPath,[fileURLToPath(file('../build.mjs')),'--check']);
const html=read(file('../offline/Vesta-MMC-Backlight-Patcher.html'),'utf8');
assert.match(html,/connect-src 'none'/);
const topics=Array.from(html.matchAll(/<details([^>]*)>\s*<summary>(.*?)<\/summary>/g),m=>[m[2],m[1].includes(' open')]);
assert.deepEqual(topics.slice(0,5),[
  ['Видеообзор',false],
  ['Установка и возврат к заводской версии',true],
  ['Как выбрать профиль и проверить минимум',false],
  ['Какие файлы подходят',false],
  ['Как узнать сборку по файлу RdDnl.upg',false]
]);
assert(html.includes('id="watch" href="https://youtu.be/ka8A0dtQzI8"'));
assert(html.indexOf('<details id="overview">') < html.indexOf('<div class="layout">'));
assert.doesNotMatch(html,/<iframe\b/i);
assert.match(html,/frame-src https:\/\/www\.youtube-nocookie\.com;/);
assert.match(html,/HW005/);
assert.match(html,/id="feedback"[\s\S]*id="target"[\s\S]*id="compatibility"[\s\S]*id="consent"[\s\S]*id="build"/);
const stems=['vmbp_4120_stable','vmbp_4120_belowone_mmc_test','vmbp_4120_belowone'];
const stockName='vmbp_4120_stock.zip';
const warning='Успешная проверка пяти файлов подтверждает их соответствие исходной прошивке. Совместимость с вашей магнитолой автоматически не проверяется. Штатный загрузчик может принять несовместимую прошивку.';
assert.match(html,/id="templates"[\s\S]*id="graph"[\s\S]*id="editor"[\s\S]*id="additional"/);
const about=html.match(/<details class="about">([\s\S]*?)<\/details>/)[1];
const license=read(file('../LICENSE'),'utf8').trim().replaceAll('\r\n','\n');
const plain=about.replace(/<summary>.*?<\/summary>/,'').replaceAll('<br>','\n')
  .replace(/<[^>]+>/g,'').replaceAll('&lt;','<').replaceAll('&amp;','&').trim();
assert.equal(plain,license.replaceAll('\n\n','\n'));

const readme=read(file('../README.md'),'utf8');
const videoList=html.match(/<ol class="videos">([\s\S]*?)<\/ol>/)[1];
const guide=read(file('../GUIDE.md'),'utf8');
const videos=[
  ['Обзор регулировки яркости','ka8A0dtQzI8','e81649df9e1ae6892ebf8835afb719e7'],
  ['Проверка совместимости ММС','fl5EC9rTAY4','2514cb9efd18a7dcb4271af3d1530c08'],
  ['Подготовка прошивки — полная версия','JWY7THtbGtQ','0ef5cc15fb93ef1a4896fe3fc51c62bf'],
  ['Подготовка прошивки — короткая версия','oKSFPLKmAEU','128b0592c2ee7e5493827823ed57d3c9'],
  ['Установка прошивки в магнитолу','9LHXhHh1I2A','2920e7d0ce41a01cde6dfaa09851bc61']
];
const rows=Array.from(videoList.matchAll(/<li>([\s\S]*?)<\/li>/g),m=>m[1]);
assert.equal(rows.length,videos.length);
const overview=html.match(/<details id="overview">([\s\S]*?)<\/details>/)[1];
for(const [i,[title,yt,ru]] of videos.entries()){
  const youtube='https://youtu.be/'+yt, rutube='https://rutube.ru/video/'+ru+'/';
  assert(rows[i].includes('<span>'+title+'</span>'));
  for(const url of [youtube,rutube]){
    const link='href="'+url+'" target="_blank" rel="noopener noreferrer"';
    assert(rows[i].includes(link),title+' — '+url);
    if(i===0)assert(overview.includes(link));
  }
  assert(readme.includes('| '+(i+1)+' | '+title+' | [YouTube]('+youtube+') · [RUTUBE]('+rutube+') |'));
  assert(guide.split('\n').some(line=>line.includes(youtube) && line.includes(rutube)),title);
}
const support=readme.match(/^\[support\]: (\S+)$/m)[1];
const project=license.split('\n')[3];
assert.equal(project,'https://github.com/FillPavS/VMBP');
assert(about.includes(`href="${project}"`));
assert(html.includes(`href="${project}" target="_blank" rel="noopener noreferrer">GitHub</a>`));
for(const ext of ['html','zip']){
  const ref='[download-'+ext+']';
  assert(readme.includes(']'+ref),'Missing README link '+ref);
  assert(readme.split(/\r?\n/).includes(ref+': '+project+'/releases/latest/download/Vesta-MMC-Backlight-Patcher.'+ext),
    'Check release URL and asset name for '+ext);
}
assert.doesNotMatch(readme,/Download raw file|\/raw\/refs\/heads\//i);
assert.equal(read(file('../.github/FUNDING.yml'),'utf8').trim(),`custom: ${JSON.stringify([support])}`);
const dialog=html.match(/<dialog id="support"[^>]*>([\s\S]*?)<\/dialog>/)[1];
assert.ok(dialog.includes(`href="${support}" target="_blank" rel="noopener noreferrer"`));
assert.match(dialog,/<svg [^>]+>.*<path fill="black"/);
assert.equal(html.split(support).length,3); // Dialog and shared kit metadata
assert.doesNotMatch(dialog,/<(?:script|iframe|img|form)\b/i);
class Element {
  children=[];style={setProperty(){}};
  setAttribute(name,value){this[name]=value}
  append(...items){this.children.push(...items)}
  get lastChild(){return this.children.at(-1)}
  replaceChildren(){this.children=[]}

}
const std={crypto,TextEncoder,TextDecoder,Blob,Response,DecompressionStream,URL,atob,setTimeout,clearTimeout,performance};
class Worker {
  constructor(url){this.code=resolveObjectURL(url).text()}
  terminate(){}
  async postMessage(data){
    try{
      const ctx=createContext({...std,location:{href:'blob:http://localhost/test'},
        self:{postMessage:data=>this.onmessage({data})}});
      runInContext(await this.code,ctx);
      await ctx.self.onmessage({data});
    }catch(e){console.error(e.message);this.onerror()}
  }
}
function page(protocol){
  const els=Object.fromEntries(Array.from(html.matchAll(/ id="([^"]+)"/g),m=>[m[1],new Element()]));
  els.reader.textContent=html.match(/id="reader">([\s\S]*?)<\/script>/)[1];
  const ctx=createContext({...std,Worker,location:{protocol},
    document:{getElementById:name=>els[name],createElement:()=>new Element()},
    window:{addEventListener(){}}
  });
  const run=s=>runInContext(s,ctx);
  run(html.match(/<script>([\s\S]+?)<\/script>/)[1]);
  assert.equal(els.targetMCU.textContent,'TR8005-4120');
  assert.equal(els.targetSW.textContent,'27.0.0.4120');
  assert.equal(els.targetHW.textContent,'HW005');
  assert.equal(els.compatibility.textContent,warning);
  assert.equal(els.stockName.textContent,stockName);
  assert.equal(els.build.disabled,true);
  assert.equal(els.offline.hidden,protocol==='file:');
  assert.equal(els.player.children.length,0);
  els.overview.open=true;
  els.overview.ontoggle();
  if(protocol==='file:'){
    assert.equal(els.player.children.length,0);
    assert.equal(els.cover.hidden,false);
    assert.match(els.cover.style.backgroundImage,/ka8A0dtQzI8/);
  }else{
    assert.equal(els.player.children.length,1);
    assert.equal(els.player.children[0].src,'https://www.youtube-nocookie.com/embed/ka8A0dtQzI8?playsinline=1');
  }
  els.overview.open=false;
  els.overview.ontoggle();
  assert.equal(els.player.children.length,0);
  assert.equal(els.support.open,undefined);
  els.support.showModal=()=>{els.support.open=true};
  els.support.close=()=>{els.support.open=false};
  els.coffee.onclick();
  assert.equal(els.support.open,true);
  els.dismiss.onclick();
  assert.equal(els.support.open,false);
  assert.equal(els.build.disabled,true);
  assert.equal(els.templates.children.length,3);
  assert.equal(els.additional.children.length,2);
  assert.equal(els.consent.checked,false);
  assert.equal(els.levels.children.length,11);
  return {els,run,ctx};
}
page('https:');
const {els,run,ctx}=page('file:');
const api=run('({loadFiles,describe,defaults,PROFILES,RADIO,parseImage,encodeImage,patch,pack,identifyRadio,ENTRIES})');
const ids=['vmbp_stable','vmbp_belowone_mmc_test','vmbp_belowone'];
assert.deepEqual(Object.keys(api.PROFILES),ids);
for(const id of ids)api.describe(id,api.defaults(id));
assert.throws(()=>api.describe(ids[0],api.defaults(ids[1])));
assert.throws(()=>api.describe(ids[1],[0.75,1,4,7,11,16,23,33,48,69,100]));
assert.throws(()=>api.describe(ids[1],[0.75,2,4,7,11,16,24,33,48,69,100]));
const fields=run('inputs'),sliders=run('sliders'),cards=[...els.templates.children,...els.additional.children];
const consent=checked=>{els.consent.checked=checked;els.consent.onchange()};
for(const card of cards)assert.doesNotMatch(card.innerHTML,/class="preview"/);
assert.match(cards[4].innerHTML,/Стоковые значения/);
cards[4].onclick();
assert.equal(run('view'),'stock');
assert(els.editor.hidden&&els.risk.hidden&&els.build.disabled);
assert.equal(els.value.textContent,'18%');
assert(els.summary.textContent.includes(stockName));
assert.deepEqual([...run('values()')],[18,26,34,42,50,58,66,74,82,90,100]);
cards[0].onclick();
assert.equal(els.editor.hidden,true);
assert.equal(els.graph.children.length,11);
assert.equal(els.value.textContent,'1%');
assert.equal(els.stock.textContent,'18%');
els.graph.children[8].onclick();
assert.equal(els.value.textContent,'48%');
assert.equal(els.stock.textContent,'82%');
cards[1].onclick();
assert.equal(els.value.textContent,'0,75%');
assert(els.editor.hidden&&!els.risk.hidden);
cards[3].onclick();
assert(!els.editor.hidden&&els.restore.checked);
assert.equal(sliders[0].value,'0');
sliders[0].value='1';sliders[0].oninput();
assert.equal(fields[0].value,'1');
assert(els.risk.hidden);
sliders[0].value='0';sliders[0].oninput();
assert.equal(fields[0].value,'0,75');
assert(!els.risk.hidden);
els.agree.checked=true;els.agree.onchange();
fields[8].value='51';fields[8].oninput();
assert.equal(sliders[8].value,'51');
assert.equal(els.value.textContent,'51%');
assert.equal(els.agree.checked,false);
cards[0].onclick();
assert(els.editor.hidden&&els.risk.hidden);
assert.equal(run('values()[8]'),48);
cards[3].onclick();
assert.equal(run('values()[8]'),51);
els.reset.onclick();
assert(!els.restore.checked&&els.risk.hidden);
fields[1].value='0.75';fields[1].oninput();
assert.match(els.problem.textContent,/один код MCU/);
fields[0].value='2';fields[0].oninput();
assert(!els.order.hidden&&!els.risk.hidden);
assert.equal(els.problem.textContent,'');
els.restore.checked=true;els.restore.onchange();
assert.match(els.problem.textContent,/только на ступень 0/);
els.reset.onclick();
cards[0].onclick();
const note=new TextDecoder().decode(run("kitNote('vmbp_stable',defaults('vmbp_stable'),PROFILES.vmbp_stable.sha)"));
assert(note.includes('TR8005-4120 | 27.0.0.4120 | HW005'));
assert.deepEqual([...run('Object.keys(PROFILES).map(id=>kitName(id))')],stems.map(stem=>stem+'.zip'));
assert(note.includes(warning) && note.includes(stockName));
const installation=html.match(/<details class="installation" open>([\s\S]*?)<\/details>/)[1];
const plainText=s=>s.replace(/<[^>]*>/g,'');
assert(note.includes(plainText(installation.match(/<li>(.*?)<\/li>/)[1]).replaceAll('. ','.\r\n')));
assert(note.includes(installation.match(/<p class="notice">(.*?)<\/p>/)[1]));
assert(note.includes('на свой страх и риск. Автор не несёт ответственности за возможный ущерб.'));
assert(note.split('\r\n').includes(project));
const wrong=new File([new Uint8Array(818208)],'RdDnl.upg');
await api.loadFiles([wrong]);
assert.equal(els.build.disabled,true);
assert.match(els.components.children[0].lastChild.textContent,/Не совпадает/);
await api.loadFiles([new File(['PKbroken'],'x.zip')]);
assert(els.build.disabled&&els.feedback.textContent);
els.clear.onclick();
console.log('Page, worker, template rules, damaged files OK');
if(!process.argv[2]){console.log('For full tests provide the original ZIP.');process.exit(0)}
const zip=new File([read(process.argv[2])],'другое имя.zip');
await api.loadFiles([zip]);
assert.equal(els.compatibility.textContent,warning);
assert.equal(els.feedback.textContent,'Все пять файлов совпадают с заводским комплектом Radio 41.20.');
assert(els.build.disabled);
await els.build.onclick();
assert(!els.downloads.children.length);
consent(true);
assert.equal(els.build.disabled,false,els.feedback.textContent);
const original=run('parts');
const zipHashes=[];
const originalHashes=['0d1ccc00c072420b92386bed03a114bafbc366e0a32ea7492841cfe1fde422fb',
 '1057db669e06b44552d85154813c7b87fe2b46850fa9c506f6b7018b7e6cc816',
 'd26174c6d04ab40382fd45e55e7409bfbb3069e6cf8f6bf405d6b13d0a26cbf2'];
const buffer=async link=>Buffer.from(await resolveObjectURL(link.href).arrayBuffer());
const hash=b=>createHash('sha256').update(b).digest('hex');
async function inspect(data){
  els.inspect.files=[new File([data],'renamed.upg')];
  await els.inspect.onchange();
  return els.identity.textContent;
}
assert.match(await inspect(original[api.RADIO]),/Заводской/);
const stockBytes=Buffer.from(await run('stockKit(parts)').arrayBuffer());
assert(stockBytes.includes(Buffer.from('readme.txt')) && stockBytes.includes(Buffer.from(warning)));
const out=process.argv[3];
const save=(name,b)=>{if(out)writeFileSync(join(out,name+'.zip'),b,{flag:'wx'})};
for(const [i,card] of els.templates.children.entries()){
  card.onclick();
  if(i){assert(els.build.disabled);els.agree.checked=true;els.agree.onchange()}
  assert(!els.build.disabled);
  await els.build.onclick();
  const links=els.downloads.children;
  assert.equal(links.length,2,els.status.textContent);
  assert.equal(links[0].download,stems[i]+'.zip');
  assert.equal(links[1].download,stockName);
  const bytes=await buffer(links[0]);
  zipHashes.push(hash(bytes));
  const raw=await api.patch(original[api.RADIO],ids[i]);
  assert.equal(hash(Buffer.from(await api.pack({...original,[api.RADIO]:raw}).arrayBuffer())),originalHashes[i]);
  assert.deepEqual(await buffer(links[1]),stockBytes);
  const code='VMBP-'+hash(raw).slice(0,8).toUpperCase();
  const label=await inspect(raw);
  assert(label.includes(ids[i]) && label.includes(code) && els.status.textContent.includes(code));
  assert(bytes.includes(Buffer.from('readme.txt')) && bytes.includes(Buffer.from(code)));
  assert(!bytes.includes(Buffer.from('ПРОЧТИ МЕНЯ.txt')));
  assert(bytes.includes(Buffer.from(support)) && bytes.includes(Buffer.from(hash(raw))));
  assert.equal(els.downloads.children[0].href,links[0].href);
  save(ids[i],bytes);

  const v=i?[0.75,3,6,9,13,23,30,40,52,68,99]:[2,3,6,9,13,23,30,40,52,68,99];
  cards[3].onclick();
  els.restore.checked=i===1;
  v.forEach((value,k)=>fields[k].value=String(value).replace('.',','));
  fields[0].oninput();
  assert(!els.downloads.children.length);
  assert.equal(resolveObjectURL(links[0].href),undefined);
  els.agree.checked=true;els.agree.onchange();
  assert(!els.build.disabled,els.problem.textContent);
  await els.build.onclick();
  assert.match(els.downloads.children[0].download,/_custom_/);
  save(ids[i]+'_custom',await buffer(els.downloads.children[0]));
  const custom=await api.patch(original[api.RADIO],ids[i],v);
  assert.equal(els.downloads.children[0].download,stems[i]+'_custom_'+hash(custom).slice(0,8)+'.zip');
  assert.equal(els.downloads.children[1].download,stockName);
  const report=await api.identifyRadio(custom);
  assert.equal(report.id,ids[i]);
  assert.equal(report.standard,false);
  assert.deepEqual([...report.values],v);
  assert((await inspect(custom)).includes('своя шкала'));
  const img=api.parseImage(custom).image;
  assert.deepEqual(Array.from(img.slice(0x41cc0,0x41ccb)),v.map(n=>n<1?1:n));
  if(i===1)assert.equal(img[0x1585a],5);
  if(i){
    const integer=[1,...v.slice(1)];
    const b=await api.patch(original[api.RADIO],ids[i],integer);
    const r=await api.identifyRadio(b);
    assert.equal(r.id,ids[i]); assert.deepEqual([...r.values],integer);
  }
  const unknown=api.parseImage(custom);
  unknown.image[0x4ce16]^=1;
  assert.equal(await api.identifyRadio(api.encodeImage(unknown,unknown.image)),null);
  if(i===1){
    const invalid=api.parseImage(custom);
    invalid.image[0x1585a]=6;
    assert.equal(await api.identifyRadio(api.encodeImage(invalid,invalid.image)),null);
  }
  fields[1].value='0';fields[1].oninput();
  assert(els.build.disabled && els.problem.textContent && !els.downloads.children.length);
  els.reset.onclick();
  console.log(ids[i],'reference ZIP and custom OK');
}
const nonzero=[2,4,0.75,7,11,16,23,33,48,69,100];
cards[3].onclick();
nonzero.forEach((value,k)=>fields[k].value=String(value));
fields[2].oninput();
assert(!els.order.hidden&&!els.risk.hidden);
els.agree.checked=true;els.agree.onchange();
assert(els.build.disabled);
els.free.checked=true;els.free.onchange();
assert(!els.build.disabled);
await els.build.onclick();
assert.equal(els.downloads.children.length,2,els.status.textContent);
const lowFile=await api.patch(original[api.RADIO],ids[2],nonzero,true);
assert.equal(els.downloads.children[0].download,stems[2]+'_custom_'+hash(lowFile).slice(0,8)+'.zip');
assert.equal(els.downloads.children[1].download,stockName);
assert.deepEqual([...(await api.identifyRadio(lowFile)).values],nonzero);
const nonzeroZip=await buffer(els.downloads.children[0]);
assert(nonzeroZip.includes(Buffer.from(lowFile)));
save('vmbp_belowone_nonzero',nonzeroZip);
fields[2].value='5';fields[2].oninput();
assert(els.risk.hidden&&els.order.hidden&&!els.free.checked&&!els.agree.checked);
els.reset.onclick();
els.templates.children[0].onclick();
const loose=api.ENTRIES.map(([name],i)=>new File([original[name]],'renamed-'+i));
await api.loadFiles([wrong,...loose.slice(1)]);
assert(els.build.disabled);
assert.equal(els.count.textContent,'4 / 5');
await api.loadFiles([wrong,loose[0]]);
assert(!els.consent.checked&&els.build.disabled);
consent(true);
assert.equal(els.build.disabled,false);
await els.build.onclick();
assert.equal(hash(await buffer(els.downloads.children[0])),zipHashes[0]);
cards[4].onclick();
consent(false);
assert(els.build.disabled&&!els.downloads.children.length);
consent(true);
await els.build.onclick();
assert.equal(els.downloads.children.length,1,els.status.textContent);
assert.equal(els.downloads.children[0].download,stockName);
const recovered=await buffer(els.downloads.children[0]);
assert.deepEqual(recovered,stockBytes);
save('vmbp_stock',recovered);
consent(false);
assert(els.build.disabled&&!els.downloads.children.length);
cards[0].onclick();
await api.loadFiles([wrong]);
assert(els.build.disabled&&!els.downloads.children.length);
await api.loadFiles(loose);
consent(true);
assert(!els.build.disabled);
const pending=els.build.onclick();
els.clear.onclick();
await pending;
assert(els.build.disabled&&!els.downloads.children.length);
assert.equal(els.count.textContent,'0 / 5');
const broken=original[api.RADIO].slice();broken[99]^=1;
assert.throws(()=>api.parseImage(broken));
await assert.rejects(api.patch(broken,ids[0]));
for(const path of process.argv.slice(4)){
  els.clear.onclick();
  await api.loadFiles([new File([read(path)],path)]);
  consent(true);
  assert(!els.build.disabled,els.feedback.textContent+' '+path);
  await els.build.onclick();
  assert.equal(hash(await buffer(els.downloads.children[0])),zipHashes[0]);
  console.log(path.split(/[\\/]/).pop(),'OK');
}
console.log('Cumulative files, duplicates, replacement, cancellation, negative checks OK');
