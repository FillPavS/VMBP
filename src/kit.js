// The supported combination is fixed. It cannot be inferred from uploaded files.
const TARGET={mcu:'TR8005-4120',sw:'27.0.0.4120',hw:'HW005',radio:'41.20'};
const family=TARGET.mcu.split('-').at(-1);
const compatibilityWarning='Успешная проверка пяти файлов подтверждает их соответствие исходной прошивке. Совместимость с вашей магнитолой автоматически не проверяется. Штатный загрузчик может принять несовместимую прошивку.';
const kitName=(profile,suffix='')=>profile.replace(/^vmbp_/,'vmbp_'+family+'_')+suffix+'.zip';
const stockName=kitName('vmbp_stock');
const stockKit=parts=>pack(parts,kitNote('vmbp_stock',STOCK_SCALE,STOCK));

// The short reference identifies a file, not its author or installer.
const kitCode=digest=>'VMBP-'+digest.slice(0,8).toUpperCase();
const percent=n=>String(n).replace('.',',')+'%';
function kitNote(id,v,digest){
  const factory=id==='vmbp_stock';
  const {standard,low,reset}=factory?{}:describe(id,v,true);
  const [name,copyright,authors,url,usage]=PROJECT.credit;
  const lines=[
    'Только для штатной ММС Lada Vesta',
    'Совместимость',
    'MCU         | SW          | HW VERSION',
    '------------|-------------|-----------',
    [TARGET.mcu,TARGET.sw,TARGET.hw].join(' | '),
    'Основа сборки — Radio '+TARGET.radio+'.',
    'Сверьте все три значения на магнитоле. При любом несовпадении не устанавливайте прошивку.',
    compatibilityWarning,'',
    'Комплект создан с помощью '+name,
    copyright+' · '+authors,usage,'',
  ];
  if(factory)lines.push('Заводской комплект '+stockName,
    'Все пять файлов обновления сохранены без изменений.');
  else lines.push('Код сборки    '+kitCode(digest),'Шаблон        '+id,
    'Шкала         '+(standard?'стандартная для шаблона':'пользовательская'));
  lines.push('','Яркость подсветки по ступеням, % ШИМ',
    ...v.map((n,i)=>'  '+String(i).padStart(2)+'    '+percent(n)));
  if(!factory)lines.push('',
    'Автоматический выбор MCU — '+percent(v[8])+' и '+percent(v[2])+' (ступени 8 и 2).',
    reset>0?'При запуске MCU и пробуждении дисплея ступень 0 заменяется на '+reset+' (23%) в обоих профилях.'
      :'Выбранная ступень сохраняется после выключения, включая нулевую.');
  if(unordered(v))lines.push('В этой шкале есть совпадающие или убывающие ступени. Проверьте таблицу перед установкой.');
  if(low)lines.push('При 0,75% дисплей может погаснуть. Проверяйте минимум на стоянке.',
    reset>0?'Перезапуск одной программы может не вызвать возврат.'
      :'Автовозврата нет. Сначала проверьте свою ММС с vmbp_belowone_mmc_test.');
  lines.push('','Перед установкой');
  if(!factory)lines.push('Заранее сохраните заводской комплект '+stockName+' для возврата к Radio '+TARGET.radio+'.');
  lines.push('Заводской комплект не содержит резервной копии прошивки вашей магнитолы.',
    'ВНИМАНИЕ! ПОСЛЕ УСТАНОВКИ ВСЕ НАСТРОЙКИ МАГНИТОЛЫ СБРОСЯТСЯ НА ЗНАЧЕНИЯ ПО УМОЛЧАНИЮ.',
    '',
    'Все действия вы выполняете на свой страх и риск. Автор не несёт ответственности за возможный ущерб.',
    '','Установка',
    'Распакуйте один полученный ZIP в корень пустой карты SDHC объёмом 4–32 ГБ, отформатированной в FAT32.',
    'Кроме пяти файлов обновления в комплект входит readme.txt с таблицей совместимости и параметрами сборки.',
    'Для установки он не обязателен, но при распространении сборки желательно его сохранить.',
    'В сервисном меню выберите только Update Radio. Не прерывайте запись.',
    'Номер MCU останется прежним. Файл RdDnl.upg можно проверить в патчере.',
    '','SHA-256 файла RdDnl.upg',digest,'',
    'Настроить свою шкалу и прочитать инструкцию',url,'',
    'Поддержать проект по желанию — '+PROJECT.support,'');
  return enc.encode('\uFEFF'+lines.join('\r\n'));
}

// For an edited scale, restore only the eleven table entries and, in the test
// mode, its validated return index. Match the entire resulting file against
// a known template. Both Below One profiles also support the stock PWM math.
const integerVariants={
  vmbp_belowone_mmc_test:'f3cedffc87c845fb17abd5a4939980bf738cadeac495e8d66a9d69ed9307cd00',
  vmbp_belowone:'90c037658a73b8ea6ba53bb90e75e5a8e9d165305fff3ce56df8ce1fa6ecde66'
};
async function identifyRadio(bytes){
  const digest=await hash(bytes);
  if(digest===STOCK)return {id:'stock',digest};
  const parsed=parseImage(bytes);
  const codes=Array.from(parsed.image.slice(TABLE,TABLE+11));
  const slot=parsed.image[0x1585a];
  const normalized=parsed.image.slice();
  normalized.set(PWM,TABLE);
  const plain=await hash(encodeImage(parsed,normalized));
  let test=plain;
  if(slot!==6 && slot>0 && slot<11 && codes[slot]===23){
    normalized[0x1585a]=6;
    test=await hash(encodeImage(parsed,normalized));
  }
  for(const [id,p] of Object.entries(PROFILES)){
    const signature=id.endsWith('_test')?test:plain;
    if(signature!==p.sha && signature!==integerVariants[id])continue;
    const v=codes.slice();
    if(signature===p.sha && id!=='vmbp_stable'){
      if(!codes.includes(1))break;
      codes.forEach((code,i)=>{if(code===1)v[i]=0.75});
    }
    const {reset,standard}=describe(id,v,true);
    if(reset>0 && reset!==slot)break;
    return {id,digest,values:v,standard};
  }
  return null;
}
