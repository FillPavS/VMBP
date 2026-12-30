import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { renderSVG } from './vendor/uqr/index.mjs';
const path = name => new URL(name,import.meta.url);
const read = name => readFileSync(path(name),'utf8').replaceAll('\r\n','\n');
const src = name => read('src/'+name).trimEnd();
const glue = read('vendor/libarchive.js');
const wasm = read('vendor/libarchive.wasm.gz.b64').trim();
const sha = data => createHash('sha256').update(data).digest('hex');
if(sha(glue)!=='a6ff1e5c9b3e43c4c0344b80bcac10b8fbd88167245804d88d923357102c721e' ||
   sha(gunzipSync(Buffer.from(wasm,'base64')))!=='99889a4e7c3d1968303ef334a0ca89efffaf8867eb7cbd7c265602d8e0b50e63'){
  throw Error('Проверьте исходные файлы libarchive-wasm.');
}
// Allow at most 512 MiB of linear memory per disposable worker.
const capped = glue.replace('var getHeapMax=()=>2147483648','var getHeapMax=()=>536870912');
if(capped===glue)throw Error('Missing heap limit');
const worker = [capped,"const WASM_GZ='"+wasm+"';",src('reader.js')].join('\n');
if(/<\/script/i.test(worker))throw Error('Invalid worker source');
const escapeText = text => text.replaceAll('&','&amp;').replaceAll('<','&lt;');
const notice = escapeText(read('vendor/NOTICES.txt'));
// One destination for the README link, GitHub funding button and both HTML editions.
const support = read('README.md').match(/^\[support\]: (\S+)$/m)?.[1];
if(!/^https:\/\/pay\.cloudtips\.ru\/p\/[a-zA-Z0-9_-]+$/.test(support))throw Error('Проверьте ссылку [support] в README.md');
const qr = renderSVG(support,{border:4,ecc:'M',pixelSize:1});
// The first paragraph of LICENSE is the project credit in both HTML editions.
const [credit,...terms] = escapeText(read('LICENSE').trim()).split('\n\n');
const projectCredit = read('LICENSE').split('\n\n')[0].split('\n');
const [name,copyright,authors,url,usage] = credit.split('\n');
if(!usage || !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(url))throw Error('Проверьте подпись в LICENSE');
const link = label => `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`;
const license = [
  `<p><b>${name}</b><br>${copyright}<br>${authors}<br>${link(url)}<br>${usage}</p>`,
  ...terms.map(text => /^\d+\. /.test(text) ? `<h3>${text}</h3>` : `<p>${text}</p>`)
].join('\n');
const html = src('template.html')
  .replace('/*STYLE*/',()=>src('style.css'))
  .replace('/*WORKER*/',()=>worker)
  .replace('/*PROJECT_LICENSE*/',()=>license)
  .replace('/*SUPPORT_URL*/',()=>support)
  .replace('/*SUPPORT_QR*/',()=>qr)
  .replace('/*CREDIT*/',()=>[copyright,authors,link('GitHub')].join(' · '))
  .replace('/*LICENSES*/',()=>notice)
  .replace('/*APP*/',()=>[
    'const PROJECT='+JSON.stringify({credit:projectCredit,support}).replaceAll('<','\\u003c')+';',
    ...['profile.js','core.js','kit.js','loader.js','ui.js'].map(src)
  ].join('\n'))+'\n';
// Keep the published site separate while the offline template is being revised.
const outputs = {
  'offline/Vesta-MMC-Backlight-Patcher.html':html,
  '.github/FUNDING.yml':`custom: ${JSON.stringify([support])}\n`
};
if(process.argv.includes('--sync-pages')){
  outputs['docs/index.html']=html;
  outputs['docs/.nojekyll']='';
}
for(const [dest,content] of Object.entries(outputs)){
  if(process.argv.includes('--check')){
    if(read(dest)!==content)throw Error('Обновите '+dest+' командой node build.mjs'+(dest.startsWith('docs/')?' --sync-pages':''));
  }else{
    mkdirSync(new URL('./',path(dest)),{recursive:true});
    writeFileSync(path(dest),content);
  }
}
