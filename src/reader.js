// Runs in a disposable Worker. Only candidate bytes pass back to the main thread.
// The caller supplies the five trusted [name, length, SHA-256] tuples.
const MiB=1024*1024;
const MAX_INPUT=256*MiB, MAX_NESTED=192*MiB, MAX_DEPTH=2;
const archiveName=/\.(?:zip|7z|rar)$/i;
const magic=b=> (b[0]===80&&b[1]===75) ||
  (b[0]===55&&b[1]===122&&b[2]===188&&b[3]===175) ||
  (b[0]===82&&b[1]===97&&b[2]===114&&b[3]===33);
const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
  b=>b.toString(16).padStart(2,'0')).join('');

async function startDecoder(){
  const gzip=Uint8Array.from(atob(WASM_GZ),c=>c.charCodeAt(0));
  const stream=new Blob([gzip]).stream().pipeThrough(new DecompressionStream('gzip'));
  const wasmBinary=await new Response(stream).arrayBuffer();
  return libarchive({wasmBinary,printErr:()=>{}});
}

async function scanFiles(files,entries,have,emit){
  let module;
  const accepted=new Set(have), bad=new Set(), notes=new Set();
  let pendingBytes=0, bytesRead=0, count=0, archives=0;
  const complete=()=>accepted.size===entries.length;
  const bySize=new Map(entries.map(row=>[row[1],row]));
  const byName=new Map(entries.map(row=>[row[0].toLowerCase(),row[0]]));
  function identify(path,size){
    const named=byName.get(path.split(/[\\/]/).pop().toLowerCase());
    const row=bySize.get(size);
    if(named&&named!==row?.[0])bad.add(named);
    return row&&!accepted.has(row[0])?row:null;
  }
  async function accept(row,data){
    if(await digest(data)!==row[2]){bad.add(row[0]);return false}
    accepted.add(row[0]);
    emit({type:'part',name:row[0],data});
    return true;
  }
  function limit(ok,message){
    if(!ok){const e=new Error(message);e.limit=true;throw e}
  }
  function account(n){
    bytesRead+=n;
    limit(bytesRead<=768*MiB,'Слишком большой объём данных. Выберите нужные файлы отдельно.');
  }
  async function archive(bytes,depth){
    limit(++archives<=64,'Слишком много архивов. Выберите меньше файлов.');
    const m=module??=await startDecoder();
    const pathOf=m.cwrap('archive_entry_pathname_utf8','string',['number']);
    const nested=[];
    let input=0,reader=0,declared=0,seen=0;
    try{
      input=m._malloc(bytes.length);
      if(!input)throw Error();
      m.HEAPU8.set(bytes,input);
      reader=m._archive_read_new_memory(input,bytes.length,0);
      if(!reader)throw Error();
      while(!complete()){
        const entry=m._archive_read_next_entry(reader);
        if(!entry)break;
        seen++;
        limit(++count<=20000,'Слишком много записей. Выберите меньший архив.');
        const size=Number(m._archive_entry_size(entry));
        const name=pathOf(entry)||'';
        if(m._archive_entry_filetype(entry)!==32768 || m._archive_entry_symlink_utf8(entry) ||
           m._archive_entry_hardlink_utf8(entry))continue;
        if(m._archive_entry_is_encrypted(entry)>0){
          notes.add('Зашифрованные файлы пропущены.');
          continue;
        }
        if(!Number.isSafeInteger(size)||size<=0)continue;
        declared+=size;
        limit(declared<=1024*MiB,'Объём распакованных данных больше 1 ГиБ. Выберите файлы отдельно.');
        const row=identify(name,size), inner=archiveName.test(name);
        if(!row&&!inner)continue;
        if(inner&&!row&&(depth>=MAX_DEPTH||size+pendingBytes>MAX_NESTED)){
          notes.add('Часть вложенных архивов нужно открыть отдельно.');
          continue;
        }
        account(size);
        const out=m._malloc(size+1);
        if(!out)throw Error();
        let data;
        try{
          const n=m._archive_read_data(reader,out,size+1);
          if(n!==size){
            notes.add('Некоторые записи повреждены или не поддерживаются.');
            continue;
          }
          data=m.HEAPU8.slice(out,out+n);
        }finally{m._free(out)}
        if(row&&await accept(row,data))continue;
        if(inner&&magic(data)&&depth<MAX_DEPTH&&size+pendingBytes<=MAX_NESTED){
          pendingBytes+=size;
          nested.push(data);
        }
      }
      if(!seen)notes.add('Архив пуст, защищён паролем или повреждён.');
    }catch(err){
      if(err.limit)throw err;
      notes.add('Не удалось прочитать архив целиком. Можно добавить распакованные файлы.');
    }finally{
      if(reader)m._archive_read_free(reader);
      if(input)m._free(input);
    }
    for(const z of nested){
      if(complete())break;
      await archive(z,depth+1);
    }
  }
  for(const file of files){
    if(complete())break;
    limit(++count<=20000,'Слишком много файлов. Выберите папку с прошивкой.');
    const name=file.name||'';
    const row=identify(name,file.size);
    if(file.size>MAX_INPUT){
      notes.add('Файлы больше 256 МиБ пропущены.');
      continue;
    }
    try{
      if(!row&&!archiveName.test(name)){
        if(file.webkitRelativePath||!magic(new Uint8Array(await file.slice(0,8).arrayBuffer())))continue;
      }
      account(file.size);
      const data=new Uint8Array(await file.arrayBuffer());
      if(row&&await accept(row,data))continue;
      if(magic(data))await archive(data,0);
      else if(archiveName.test(name))notes.add('Не удалось распознать формат архива.');
    }catch(err){
      if(err.limit)throw err;
      notes.add('Ошибка чтения. Добавьте исходные файлы отдельно.');
    }
  }
  return {type:'done',bad:[...bad].filter(n=>!accepted.has(n)),notes:[...notes]};
}
self.onmessage=async({data:{files,entries,have}})=>{
  try{
    const result=await scanFiles(files,entries,have,msg=>self.postMessage(msg,[msg.data.buffer]));
    self.postMessage(result);
  }catch(e){
    self.postMessage({type:'error',message:e.limit?e.message:'Сбой распаковки. Попробуйте выбрать файлы отдельно.'});
  }
};
