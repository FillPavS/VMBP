// No shared storage. Discard WASM state, file references and worker after each drop.
function collect(files,have,onPart){
  const u=URL.createObjectURL(new Blob([document.getElementById('reader').textContent],
    {type:'text/javascript'}));
  let worker,timer;
  return new Promise((resolve,reject)=>{
    worker=new Worker(u);
    timer=setTimeout(()=>reject(Error('Проверка заняла больше 45 секунд. Выберите папку с распакованными файлами.')),45000);
    worker.onerror=()=>reject(Error('Браузер не смог запустить распаковщик. Попробуйте актуальный Chrome или Edge.'));
    worker.onmessage=({data:m})=>{
      if(m.type==='part'){
        const row=ENTRIES.find(([n])=>n===m.name);
        if(row&&m.data.length===row[1])onPart(m.name,m.data);
      }else if(m.type==='done')resolve(m);
      else reject(Error(m.message));
    };
    worker.postMessage({files,entries:ENTRIES,have});
  }).finally(()=>{
    clearTimeout(timer);
    worker?.terminate();
    URL.revokeObjectURL(u);
  });
}

// Read all batches from directory readers. The first call may return only 100 items.
async function droppedFiles(transfer){
  const entries=Array.from(transfer.items||[],i=>i.webkitGetAsEntry?.());
  const fallback=Array.from(transfer.files);
  if(!entries.length||entries.some(e=>!e)||!entries.some(e=>e.isDirectory))return fallback;
  const found=[];
  const queue=entries.slice();
  for(let i=0;i<queue.length;i++){
    const entry=queue[i];
    if(entry.isFile)found.push(await new Promise((ok,fail)=>entry.file(ok,fail)));
    if(entry.isDirectory){
      const reader=entry.createReader();
      for(;;){
        const batch=await new Promise((ok,fail)=>reader.readEntries(ok,fail));
        if(!batch.length)break;
        queue.push(...batch);
        check(queue.length<=20000,'Выберите папку с прошивкой меньшего размера.');
      }
    }
  }
  return found;
}
