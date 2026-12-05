// Из корня проекта после npm run build выполнить node promo/render.mjs.
// --scene=1 или --scene=2 снимает отдельную сцену. --join монтирует готовые сцены.
import { execFileSync, spawnSync } from 'node:child_process';
import { closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import electron from 'electron';
import { buildSync } from 'esbuild';
import { opening } from './scene-01/animation.mjs';
import { nativeSvgData } from '../src/files/codec.ts';

const here=import.meta.dirname;
const option=name=>process.argv.find(s=>s.startsWith('--'+name+'='))?.split('=').slice(1).join('=');
const work=resolve(option('work')??mkdtempSync(join(tmpdir(),'phaint-promo-')));
mkdirSync(work,{recursive:true});
const scene=Number(option('scene')??0);
if (![0,1,2].includes(scene)) throw Error('Для --scene укажите 1 или 2');
const preview=process.argv.includes('--preview');
const read=p=>readFileSync(p,'utf8');
const reportFile=join(work,'take.json');
const dir=n=>join(here,'scene-0'+n);
console.log('Материалы записи',work);

function record(title) {
  const options={preview,title};
  const bundle=buildSync({entryPoints:[join(here,'shoot.mjs')],platform:'browser',bundle:true,format:'iife',globalName:'PhaintFilm',target:'es2022',write:false});
  const script=join(work,'shoot.js'), batch=550;
  let first=Number(option('resume-at')??0), result;
  // У окна --run есть штатный предел в две минуты. Каждый новый процесс воспроизводит весь ввод,
  // а сохраняет свою последовательность снимков. Модель пера получает те же временные метки.
  do {
    Object.assign(options,{firstShot:first,lastShot:first+batch});
    writeFileSync(script,bundle.outputFiles[0].text+'\nreturn await PhaintFilm.record('+JSON.stringify(options)+');');
    const log=join(work,'electron-'+first+'.log'), fd=openSync(log,'w');
    let run;
    try {
      run=spawnSync(electron,['.','--run='+script,'--shot='+join(work,'screen.png'),'--size=1280x720',
        '--test-data='+mkdtempSync(join(work,'profile-'))],{stdio:['ignore',fd,'inherit'],timeout:132000});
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
    if(!existsSync(join(work,'screen.f'+String(i).padStart(5,'0')+'.png')))throw Error('Отсутствует снимок '+i);
  }
  writeFileSync(reportFile,JSON.stringify(result));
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

function graphVideo(take) {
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
  const list=join(work,'frames-2.ffconcat'),video=join(work,'picture-2.mp4');
  writeFileSync(list,'ffconcat version 1.0\n'+entries.join('\n')+'\n');
  const intro=join(dir(1),'scene-01.mp4'), last=Number(media(intro).picture.nb_frames)-1;
  // Пока надпись неподвижна, за четверть секунды проявляются бумага редактора и его инструменты.
  const editor='[0:v]fps=60,scale=1920:1080:flags=lanczos:out_color_matrix=bt709:out_range=tv,'+
    'setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709,format=yuv420p[editor]';
  const paper='[1:v]trim=start_frame='+last+',setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=0.25,'+
    'format=yuva420p,fade=t=out:start_frame=0:nb_frames=15:alpha=1[paper]';
  const transition=editor+';'+paper+';[editor][paper]overlay=eof_action=pass:repeatlast=0[v]';
  ffmpeg(['-f','concat','-safe','0','-i',list,'-i',intro,'-an','-filter_complex',transition,'-map','[v]','-frames:v',String(take.frames),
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

function montage(clips,wav) {
  const list=join(work,'scenes.ffconcat'), out=join(work,'Phaint.mp4');
  const entries=clips.map(({file,frames})=>{
    const quoted=file.replaceAll("'","'\\''");
    return "file '"+quoted+"'\nduration "+(frames/60).toFixed(9);
  });
  writeFileSync(list,'ffconcat version 1.0\n'+entries.join('\n')+'\n');
  const total=clips.reduce((sum,clip)=>sum+clip.frames,0);
  mux(['-f','concat','-safe','0','-i',list],wav,0,total,out);
  verifyMovie(out,total);
  return out;
}

function joinSavedScenes() {
  const scenes=readdirSync(here,{withFileTypes:true}).filter(d=>d.isDirectory() && /^scene-\d+$/.test(d.name));
  scenes.sort((a,b)=>a.name.localeCompare(b.name,'en',{numeric:true}));
  const clips=[], events=[];
  let total=0;
  for(const {name} of scenes) {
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
  const wav=soundtrack(total,events), out=montage(clips,wav);
  let start=0;
  const deliveries=[];
  for(const clip of clips) {
    const part=join(work,'music-'+clip.name+'.mp4');
    mux(['-i',clip.file],wav,start,start+clip.frames,part);
    verifyMovie(part,clip.frames);
    deliveries.push([part,join(here,clip.name,clip.name+'.mp4')]);
    start+=clip.frames;
  }
  for(const [part,target] of deliveries)publish(part,target);
  publish(out,join(here,'Phaint.mp4'));
}

function publishScene(n,picture,frames,events,offset=0) {
  const name='scene-0'+n+'.mp4', out=join(work,name);
  mux(['-i',picture],soundtrack(frames,events,offset),0,frames,out);
  verifyMovie(out,frames);
  publish(out,join(dir(n),name));
  publishText(JSON.stringify({frames,events})+'\n',join(dir(n),'music.json'));
}

async function shoot() {
  let title;
  if(scene!==2) {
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
  title??=read(join(dir(1),'Phaint.svg'));
  const take=process.argv.includes('--encode-only')?JSON.parse(read(reportFile)):record(title);
  await verifyDocuments(take);
  console.log('График',take.frames,'кадров, объектов',take.graphObjects);
  if(take.preview || process.argv.includes('--record-only'))return;
  const events=take.events.filter(e=>!e.gesture && e.keys==='Tab').map(({at,keys})=>({at,keys}));
  const introFrames=Number(media(join(dir(1),'scene-01.mp4')).picture.nb_frames);
  publishScene(2,graphVideo(take),take.frames,events,introFrames);
  publishText(take.graph,join(dir(2),'График.svg')); publishText(take.end,join(dir(2),'Финал.svg'));
  if(!scene)joinSavedScenes();
}

if(process.argv.includes('--join'))joinSavedScenes();
else await shoot();
