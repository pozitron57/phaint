// Объём файла не зависит от того, какую картинку открыли для сравнения.
// Ни расчёт, ни закрытие во время расчёта не должны менять документ.
const {app,test}=window.__phaint,native=window.phaintNative;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const el=q=>document.querySelector('.export-dialog '+q);
const format=f=>el('[data-format="'+f+'"]').click();
const change=(selector,value)=>{
  const input=el(selector);input.value=value;
  input.dispatchEvent(new Event(input.type==='range'?'input':'change'));
};
const estimate=async label=>{
  for(let i=0;i<500&&(el('.export-estimate[aria-busy]')||el('.export-source[aria-busy]'));i++)await test.sleep(20);
  const output=el('.export-result'),bytes=Number(output.dataset.bytes);
  assert(!el('.export-estimate[aria-busy]')&&bytes>0&&output.textContent.startsWith(label+' ≈ '),'оценка '+label+' — '+output.textContent);
  assert(+el('.export-source').dataset.bytes>0,'есть размер оригинала');
  return bytes;
};
async function close(job){
  el('.export-cancel').click();
  assert(!await job&&!document.querySelector('.export-dialog'),'отмена');
}
app.selectTool('pen',false);
for(let j=0;j<4;j++)await test.pen(Array.from({length:80},(_,i)=>[120+4*i,160+j*60+20*Math.sin(i/6),.15+.7*Math.sin(i/26)]),0);
const before=JSON.stringify(app.settings.export),state=app.history.state;
let job=app.files.export();
format('svg');
const svg=await estimate('SVG');
assert(el('.export-source').textContent.startsWith('Phaint ≈ '),'у несохранённого рисунка своя оценка');
el('#gzip').click();
assert(await estimate('SVGZ')<svg,'учтена упаковка SVGZ');
el('#gzip').click();
change('#inkTolerance',0);
const exact=await estimate('SVG');
for(let i=0;i<=200;i++)change('#inkTolerance',i/100);
assert(await estimate('SVG')<exact,'выбран последний допуск');
await test.shot('ink');
format('pdf');await estimate('PDF');
format('png');
const width='.export-width input[type=range]',png='input[aria-label="Сжатие PNG"]',jpeg='input[aria-label="Качество JPG"]';
change(width,850);change(png,0);
const raw=await estimate('PNG');
change(png,9);assert(await estimate('PNG')<raw/2,'сжатие PNG');
change(png,0);change(width,200);
assert(await estimate('PNG')<raw/8,'ширина PNG');
format('jpg');change(width,800);change(jpeg,100);
const full=await estimate('JPG');
change(jpeg,10);assert(await estimate('JPG')<full,'качество JPG');
format('svg');await test.sleep(10);format('png');format('jpg');
assert(await estimate('JPG')<full,'при смене формата приходит последний результат');
await close(job);
assert(!app.files.lastWrite&&app.history.state===state&&JSON.stringify(app.settings.export)===before,'оценка не меняет статистику, историю и настройки');
await native.testFiles('choices',{choices:{saves:['оценка.svg']}});
assert(await app.files.save(true),'рабочий файл записан');
const size=app.files.lastWrite.bytes;
job=app.files.export();format('svg');await estimate('SVG');
assert(+el('.export-source').dataset.bytes===size,'размер сохранённого файла');
await close(job);
app.selectTool('select',false);app.selection.show([...app.doc.values()][0]);
job=app.files.save();await estimate('SVG');
assert(+el('.export-source').dataset.bytes<size&&el('.export-source').textContent.startsWith('Phaint ≈ '),'выделение сравнивается только со своей копией');
el('#gzip').click();await close(job);
assert(app.files.lastWrite.bytes===size&&!app.files.dirty,'оценка не записывает файл');
