// Из корня проекта после npm run build выполнить node promo/render.mjs.
// --scene=N снимает отдельную сцену. --draft монтирует черновик с финалом, --join — основной ролик.
import { execFileSync, spawnSync } from 'node:child_process';
import { closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import electron from 'electron';
import { buildSync } from 'esbuild';
import { opening } from './scene-01/animation.mjs';
import { brush } from './scene-01/lettering.mjs';
import { ending } from './scene-05/animation.mjs';
import { nativeSvgData } from '../src/files/codec.ts';

const here=import.meta.dirname;
const option=name=>process.argv.find(s=>s.startsWith('--'+name+'='))?.split('=').slice(1).join('=');
const work=resolve(option('work')??mkdtempSync(join(tmpdir(),'phaint-promo-')));
mkdirSync(work,{recursive:true});
const scene=Number(option('scene')??0);
if (![0,1,2,3,4,5].includes(scene)) throw Error('Для --scene укажите номер от 1 до 5');
const preview=process.argv.includes('--preview');
const read=p=>readFileSync(p,'utf8');
const dir=n=>join(here,'scene-0'+n);
console.log('Материалы записи',work);

async function record(n,title,folder,presets) {
  const options={preview,title,scene:n,initialCount:(await nativeSvgData(title)).objects.length};
  const bundle=buildSync({entryPoints:[join(here,'shoot.mjs')],platform:'browser',bundle:true,format:'iife',globalName:'PhaintFilm',target:'es2022',write:false});
  const script=join(folder,'shoot.js'), batch=550;
  let first=Number(option('resume-at')??0), result;
  // У окна --run есть штатный предел в две минуты. Каждый новый процесс воспроизводит весь ввод,
  // а сохраняет свою последовательность снимков. Модель пера получает те же временные метки.
  do {
    Object.assign(options,{firstShot:first,lastShot:first+batch});
    writeFileSync(script,bundle.outputFiles[0].text+'\nreturn await PhaintFilm.record('+JSON.stringify(options)+');');
    const profile=mkdtempSync(join(folder,'profile-'));
    if(presets)writeFileSync(join(profile,'settings.json'),JSON.stringify(presets));
    const log=join(folder,'electron-'+first+'.log'), fd=openSync(log,'w');
    let run;
    try {
      run=spawnSync(electron,['.','--run='+script,'--shot='+join(folder,'screen.png'),'--size=1280x720',
        '--test-data='+profile],{stdio:['ignore',fd,'inherit'],timeout:132000});
    } finally {closeSync(fd);}
    const line=read(log).split('\n').find(s=>s.startsWith('RESULT '));
    const value=line&&JSON.parse(line.slice(7));
    if(run.status!==0 || !value?.ok) throw Error(value?.error||run.error?.message||'Проверить '+log);
    if(result && (JSON.stringify(value.result.sequence)!==JSON.stringify(result.sequence) ||
       JSON.stringify(value.result.events)!==JSON.stringify(result.events)))throw Error('Разошлось время жестов в частях записи');
    result=value.result;
    first+=batch;
  } while(!preview && first<result.sequence.length);
  if(!preview)for(let i=0;i<result.sequence.length;i++){
    if(!existsSync(join(folder,'screen.f'+String(i).padStart(5,'0')+'.png')))throw Error('Отсутствует снимок '+i);
  }
  writeFileSync(join(folder,'take.json'),JSON.stringify(result));
  return result;
}

function ffmpeg(args) {execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y',...args],{stdio:'inherit'});}
function publish(source,target) {copyFileSync(source,target+'.tmp');renameSync(target+'.tmp',target);}
function publishText(text,target) {writeFileSync(target+'.tmp',text);renameSync(target+'.tmp',target);}

function media(path) {
  const output=execFileSync('ffprobe',['-v','error','-show_streams','-of','json',path],{encoding:'utf8'});
  const {streams}=JSON.parse(output);
  return {picture:streams.find(s=>s.codec_type==='video'),audio:streams.find(s=>s.codec_type==='audio')};
}
function verifyMovie(path,frames) {
  const {picture,audio}=media(path);
  if(picture?.codec_name!=='h264'||picture.width!==1920||picture.height!==1080||picture.avg_frame_rate!=='60/1'||
    Number(picture.nb_frames)!==frames||audio?.codec_name!=='aac'||audio.channels!==2||Number(audio.sample_rate)!==48000||
    Number(picture.start_time)!==0||Number(audio.start_time)!==0||
    Math.abs(Number(audio.duration)-frames/60)>.001) throw Error('Длительность или формат дорожек в '+path);
}
async function verifyDocuments(take) {
  const title=await nativeSvgData(take.title);
  if(take.scene===4) {
    const graph=await nativeSvgData(take.graph), byId=new Map(graph?.objects.map(o=>[o.id,o]));
    const curve=byId.get(take.sineId), letters=take.letterSources;
    const ink=take.formula.map(id=>byId.get(id)), pen=ink[0];
    const highlight=graph?.objects.at(-1);
    if(!highlight?.marker||highlight.color!=='#79ad65'||highlight.opacity!==.5||
      !ink.every(o=>o&&o.bbox.minY>highlight.bbox.minY&&o.bbox.maxY<highlight.bbox.maxY&&
        o.bbox.minX>highlight.bbox.minX&&o.bbox.maxX<highlight.bbox.maxX))
      throw Error('Зелёный маркер должен охватывать всю формулу в SVG');
    if(!title||!graph||JSON.stringify(title.view)!==JSON.stringify(graph.view)||
      !title.objects.every(o=>o.id>=4&&o.id<=9?byId.get(letters[o.id])?.nibAngle!==undefined:
        JSON.stringify(o)===JSON.stringify(byId.get(o.id)))||
      ![5,6,7,8].every(id=>letters[id]!==id&&!byId.has(id))||
      !ink.every(o=>o?.nibAngle!==undefined&&Math.sin(o.nibAngle)<-.9&&
        o.color===pen.color&&o.nibAspect===pen.nibAspect&&Math.abs(o.nibAngle-pen.nibAngle)<.0001)||
      take.formula.length!==19||new Set(take.formula).size!==19||
      curve?.shape?.kind!=='sine'||curve.shape.amplitude!==80||curve.shape.period!==320||curve.shape.cycles!==2)
      throw Error('Проверка букв, синусоиды и возврата холста');
    // Сравниваем все три оси из заставки с вырезанными, повёрнутыми и уменьшенными штрихами.
    const original=id=>title.objects.find(o=>o.id===id), placed=id=>byId.get(letters[id]);
    const scale=(placed(5).oy-placed(7).oy)/(original(7).ox-original(5).ox);
    if(scale<=0||scale>=1)throw Error('Масштаб вставленных букв');
    for(const id of [5,6,7]) {
      const a=original(id).pts,b=placed(id).pts;
      if(!ink.includes(placed(id))||a.length!==b.length)throw Error('Состав вставки in');
      for(let j=0;j<a.length;j+=3) {
        if(Math.abs(b[j]-scale*a[j+1])>.001||Math.abs(b[j+1]+scale*a[j])>.001)
          throw Error('Изменилась траектория вставленных букв');
      }
    }
    return;
  }
  if(take.scene===3) {
    const graph=await nativeSvgData(take.graph),end=await nativeSvgData(take.end);
    if(!title||!graph||!end)throw Error('Не восстановились холсты PV');
    const letter=title.objects.filter(o=>o.groups?.includes('letter-P'));
    const rest=title.objects.filter(o=>!letter.includes(o));
    const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
    if(!rest.every(o=>same(o,graph.objects.find(n=>n.id===o.id))))throw Error('Повреждены объекты предыдущей сцены');
    const pv=graph.objects.filter(o=>!rest.some(n=>n.id===o.id));
    const axes=pv.find(o=>o.shape?.kind==='coordinates');
    const curves=pv.filter(o=>o.shape?.kind==='hyperbola');
    const t1=curves.find(o=>o.color==='#c9514e'), t2=curves.find(o=>o.color==='#79ad65');
    const cell=graph.grid.step;
    if(letter.length!==2 || pv.length!==take.graphObjects || !axes ||
      axes.shape.length!==12*cell || axes.shape.height!==-11*cell || curves.length!==2 ||
      !t1?.shape.pv || !t2?.shape.pv || t1.shape.pv.diagonal<=t2.shape.pv.diagonal ||
      !curves.every(o=>o.ox===axes.ox && o.oy===axes.oy && o.pts[2]===axes.pts[2] &&
        Math.abs(Math.max(o.pts[0],o.pts.at(-3))-axes.shape.length)<.01 &&
        Math.abs(Math.min(o.pts[1],o.pts.at(-2))-axes.shape.height)<.01) ||
      !letter.every(p=>pv.some(o=>o.id===p.id&&o.groups?.includes('letter-P'))) ||
      end.objects.length!==graph.objects.length || !same(end.view,title.view))
      throw Error('Состав или положение объектов PV-графика');
    const labels={volume:['#315ca8',1],zero:['#315ca8',1],greenLabel:['#79ad65',3],redLabel:['#c9514e',3],
      greaterLeft:['#c9514e',3],sign:['#315ca8',1],greaterRight:['#79ad65',3]};
    for(const [name,[color,count]] of Object.entries(labels)) {
      const ids=take.movements[name];
      if(ids.length!==count || !ids.every(id=>pv.some(o=>o.id===id && o.color===color && !o.shape && o.nibAngle===undefined)))
        throw Error('Рукописные штрихи '+name);
    }
    for(const o of graph.objects) {
      const after=end.objects.find(n=>n.id===o.id);
      const dy=o.bbox.minY>=take.guideY?take.shiftY:0;
      if(!after || after.oy!==o.oy+dy || Math.abs(after.bbox.minY-o.bbox.minY-dy)>.001 ||
        !same({...after,oy:o.oy,bbox:o.bbox},o) || (pv.includes(o)&&after.bbox.minY<=720))
        throw Error('Результат вертикального раздвижения');
    }
    return;
  }
  if(!title || new Set(title.objects.map(o=>o.groups?.[0]??o.id)).size!==6) throw Error('Шесть букв не восстановились');
  if(!take.graph)return;
  const graph=await nativeSvgData(take.graph),end=await nativeSvgData(take.end);
  if(!graph||!end||graph.objects.length!==end.objects.length)throw Error('График не восстановился');
  const shifted=graph.objects.filter(o=> {
    const after=end.objects.find(a=>a.id===o.id);
    if(!after || after.oy!==o.oy)throw Error('Структура холста после Shift+→');
    if(after.ox===o.ox)return false;
    if(after.bbox.minX<=1280 || Math.abs(after.ox-o.ox-take.repeats*2*graph.grid.step)>1e-6)throw Error('Шаг сдвига графика');
    return true;
  });
  if(shifted.length!==take.graphObjects||graph.objects.length-shifted.length!==8)throw Error('Выделение захватило лишние штрихи');
}

function graphVideo(n,take,folder) {
  const entries=[];
  let expected=0;
  for (const [i,f] of take.sequence.entries()) {
    if(f.start!==expected)throw Error('Пропущен кадр '+expected);
    expected+=f.frames;
    const file='screen.f'+String(i).padStart(5,'0')+'.png';
    entries.push("file '"+file+"'\noption framerate 60\nduration "+(f.frames/60).toFixed(9));
  }
  if(expected!==take.frames||!entries.length)throw Error('Неполная запись графика');
  entries.push(entries.at(-1).split('\nduration')[0]);
  const list=join(folder,'frames.ffconcat'),video=join(folder,'picture.mp4');
  writeFileSync(list,'ffconcat version 1.0\n'+entries.join('\n')+'\n');
  const editor='fps=60,scale=1920:1080:flags=lanczos:out_color_matrix=bt709:out_range=tv,'+
    'setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709,format=yuv420p';
  let filters=['-vf',editor];
  if(n===2) {
    // Пока надпись неподвижна, за четверть секунды проявляется сетка холста.
    const intro=join(dir(1),'scene-01.mp4'), last=Number(media(intro).picture.nb_frames)-1;
    const paper='[1:v]trim=start_frame='+last+',setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=0.25,'+
      'format=yuva420p,fade=t=out:start_frame=0:nb_frames=15:alpha=1[paper]';
    const transition='[0:v]'+editor+'[editor];'+paper+';[editor][paper]overlay=eof_action=pass:repeatlast=0[v]';
    filters=['-i',intro,'-filter_complex',transition,'-map','[v]'];
  }
  ffmpeg(['-f','concat','-safe','0','-i',list,...filters,'-an','-frames:v',String(take.frames),
    '-c:v','libx264','-preset','fast','-crf','16','-pix_fmt','yuv420p','-video_track_timescale','60000','-movflags','+faststart+write_colr',video]);
  return video;
}

function mux(args,wav,start,end,out) {
  ffmpeg([...args,'-i',wav,'-map','0:v:0','-map','1:a:0','-c:v','copy',
    '-af','atrim=start_sample='+start*800+':end_sample='+end*800+',asetpts=PTS-STARTPTS',
    '-c:a','aac','-b:a','224k','-movflags','+faststart+write_colr',out]);
}

function soundtrack(frames,events,musicOffset=0) {
  const wav=join(work,'score.wav');
  const cues=join(work,'music.json');
  writeFileSync(cues,JSON.stringify({frames,events,musicOffset}));
  execFileSync('python3',[join(here,'score.py'),cues,wav],{stdio:'inherit'});
  return wav;
}

function montage(clips,wav,start=0,name='Phaint.mp4') {
  const list=join(work,name+'.ffconcat'), out=join(work,name);
  const entries=clips.map(({file,frames})=>{
    const quoted=file.replaceAll("'","'\\''");
    return "file '"+quoted+"'\nduration "+(frames/60).toFixed(9);
  });
  writeFileSync(list,'ffconcat version 1.0\n'+entries.join('\n')+'\n');
  const total=clips.reduce((sum,clip)=>sum+clip.frames,0);
  mux(['-f','concat','-safe','0','-i',list],wav,start,start+total,out);
  verifyMovie(out,total);
  return out;
}

function framesBefore(n) {
  let total=0;
  for(let i=1;i<n;i++)total+=Number(media(join(dir(i),'scene-0'+i+'.mp4')).picture.nb_frames);
  return total;
}

function joinSavedScenes(draft=false,through=Infinity) {
  const scenes=readdirSync(here,{withFileTypes:true}).filter(d=>d.isDirectory() && /^scene-\d+$/.test(d.name));
  scenes.sort((a,b)=>a.name.localeCompare(b.name,'en',{numeric:true}));
  const clips=[], events=[];
  let total=0;
  for(const {name} of scenes) {
    if(Number(name.slice(6))>(draft?5:through))continue;
    const file=join(here,name,name+'.mp4');
    if(!existsSync(file))continue;
    const frames=Number(media(file).picture?.nb_frames);
    verifyMovie(file,frames);
    const cues=join(here,name,'music.json');
    if(existsSync(cues)) {
      const local=JSON.parse(read(cues));
      if(local.frames!==frames)throw Error('Музыкальные метки не совпадают с длиной '+name);
      for(const event of local.events)events.push({...event,at:event.at+total});
    }
    // У AAC есть упреждающий пакет. Список для монтажа должен отсчитывать время от первого видеокадра.
    const picture=join(work,name+'-picture.mp4');
    ffmpeg(['-i',file,'-map','0:v:0','-c:v','copy','-an','-video_track_timescale','60000',picture]);
    clips.push({name,file:picture,frames});
    total+=frames;
  }
  if(!clips.length)throw Error('Нет готовых сцен для монтажа');
  if(draft && clips.map(c=>c.name).join(',')!=='scene-01,scene-02,scene-03,scene-04,scene-05')
    throw Error('Для черновика нужны пять сцен по порядку');
  const wav=soundtrack(total,events), out=montage(clips,wav);
  let start=0;
  const deliveries=[];
  for(const clip of clips) {
    if(!draft||Number(clip.name.slice(6))>=4) {
      const part=join(work,'music-'+clip.name+'.mp4');
      mux(['-i',clip.file],wav,start,start+clip.frames,part);
      verifyMovie(part,clip.frames);
      deliveries.push([part,join(here,clip.name,clip.name+'.mp4')]);
    }
    start+=clip.frames;
  }
  if(draft) {
    const excerpt='Синусоида и финал.mp4', offset=clips.slice(0,3).reduce((sum,c)=>sum+c.frames,0);
    deliveries.push([montage(clips.slice(3),wav,offset,excerpt),join(here,excerpt)]);
  }
  deliveries.push([out,join(here,draft?'Phaint — черновой монтаж.mp4':'Phaint.mp4')]);
  for(const [part,target] of deliveries)publish(part,target);
}

function publishScene(n,picture,frames,events,offset=0) {
  const name='scene-0'+n+'.mp4', out=join(work,name);
  mux(['-i',picture],soundtrack(frames,events,offset),0,frames,out);
  verifyMovie(out,frames);
  publish(out,join(dir(n),name));
  publishText(JSON.stringify({frames,events})+'\n',join(dir(n),'music.json'));
}

async function shoot() {
  let title,end,presets;
  if(!scene||scene===1) {
    const take=await opening(work,preview,option('take'));
    await verifyDocuments(take);
    title=take.title;
    if(!preview) {
      publishScene(1,take.picture,take.frames,take.events);
      publishText(title,join(dir(1),'Phaint.svg'));
    }
    console.log('Вступление',take.frames,'кадров');
    if(scene===1)return;
  }
  for(const n of (scene?[scene]:[2,3,4]).filter(n=>n<5)) {
    const folder=scene?work:join(work,'scene-0'+n);
    mkdirSync(folder,{recursive:true});
    const source=n===2?(title??read(join(dir(1),'Phaint.svg'))):(end??read(join(dir(n-1),'Финал.svg')));
    const preset=n>=3?(presets??JSON.parse(read(join(dir(n-1),'brushes.json')))):
      {version:15,arrow:{headType:'filled'},coordinates:{headType:'open'},selection:{keepWidth:false},pen:{pressure:1,smoothing:0}};
    if(n===4)preset.fountain={...brush,width:2.6};
    const take=process.argv.includes('--encode-only')?JSON.parse(read(join(folder,'take.json'))):await record(n,source,folder,preset);
    await verifyDocuments(take);
    end=take.end; presets=take.brushes;
    console.log('Сцена',n,'· кадров',take.frames,'· объектов графика',take.graphObjects);
    if(take.preview || process.argv.includes('--record-only'))continue;
    const events=take.events.filter(e=>e.keys==='Tab'||e.keys==='E').map(({at,keys})=>({at,keys}));
    if(n===3)events.push({at:take.marks['space-release'],keys:'space-end'});
    publishScene(n,graphVideo(n,take,folder),take.frames,events,framesBefore(n));
    publishText(take.graph,join(dir(n),'График.svg'));
    if(n===4)publishText(JSON.stringify(take.letterSources)+'\n',join(dir(4),'letters.json'));
    if(take.end)publishText(take.end,join(dir(n),'Финал.svg'));
    if(presets&&n<4)publishText(JSON.stringify(presets,null,2)+'\n',join(dir(n),'brushes.json'));
  }
  if((!scene||scene===5)&&!process.argv.includes('--record-only')) {
    const previousMovie=join(dir(4),'scene-04.mp4'), offset=framesBefore(5);
    const take=await ending({work,graphSvg:read(join(dir(4),'График.svg')),logoSvg:read(join(dir(1),'Phaint.svg')),
      letterSources:JSON.parse(read(join(dir(4),'letters.json'))),
      previousMovie,previousFrames:Number(media(previousMovie).picture.nb_frames),musicOffset:offset,preview});
    if(!preview)publishScene(5,take.picture,take.frames,take.events,offset);
    console.log('Финал',take.frames,'кадров');
  }
  if(!scene&&!preview&&!process.argv.includes('--record-only'))joinSavedScenes();
}

if(process.argv.includes('--draft'))joinSavedScenes(true);
else if(process.argv.includes('--join')) {
  const through=option('through');
  if(through!==undefined&&!/^[1-9]\d*$/.test(through))throw Error('Для --through укажите номер последней сцены');
  joinSavedScenes(false,through===undefined?Infinity:Number(through));
}
else await shoot();
