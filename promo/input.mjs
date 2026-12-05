// Запись настоящего окна Phaint. Поверх окна добавляются только указатель и показ ввода.
const NS = 'http://www.w3.org/2000/svg';
const arrow = '<svg xmlns="' + NS + '" width="23" height="27" viewBox="0 0 23 27"><path d="M2 2L19 15L11 16L15 23L11 25L7.5 17L2 22Z" fill="#24324a" stroke="white" stroke-width="1.7" stroke-linejoin="round"/></svg>';
const url = svg => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
const smooth = u => u * u * (3 - 2 * u);
const nextPaint = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
export function check(value, message) { if (!value) throw Error(message); }

export class Take {
  constructor(options) {
    this.app = window.__phaint.app;
    this.test = window.__phaint.test;
    this.native = window.phaintNative;
    this.live = document.getElementById('live');
    this.preview = options.preview;
    this.firstShot = options.firstShot ?? 0;
    this.lastShot = options.lastShot ?? Infinity;
    this.total = 0;
    this.sequence = [];
    this.marks = {};
    this.events = [];
    this.position = [105, 118];
    this.modifiers = {};
    this.contact = false;
    this.arrow = url(arrow);
    const style = document.createElement('style');
    style.textContent = [
      '#ui > .toast{display:none}',
      '.cast-hud,.cast-tip,.cast-touch{position:fixed;pointer-events:none;z-index:10000}',
      '.cast-hud{left:16px;bottom:15px;display:flex;gap:11px;align-items:center;padding:8px 13px 8px 8px;background:#1f304e;color:white;border:1px solid #53627a;border-radius:12px;box-shadow:0 3px 12px #1f304e26;font:550 15px/1.1 -apple-system,BlinkMacSystemFont,sans-serif;white-space:nowrap}',
      '.cast-hud kbd{font:650 17px/1.15 -apple-system,BlinkMacSystemFont,sans-serif;letter-spacing:.03em;min-width:26px;text-align:center;padding:4px 8px;border:1px solid #8a9ab5;border-bottom-width:2px;border-radius:6px;color:#fff4d9;background:#344661}',
      '.cast-hud small{font-size:13px;font-variant-numeric:tabular-nums;color:#d1def4}',
      '.cast-hud.gesture kbd{border:0;background:#41526d;font:550 13px/1.5 -apple-system,sans-serif;color:#f6d8b8}',
      '.cast-prev{position:absolute;bottom:calc(100% + 4px);left:0;padding:5px 9px;border-radius:6px;white-space:nowrap;background:#31415b;color:white;font:500 12px/1.2 -apple-system,sans-serif}',
      '.cast-tip{left:0;top:0;transform-origin:0 0;filter:drop-shadow(0 1px 1px #172b4659)}',
      '.cast-touch{left:0;top:0;width:17px;height:17px;border-radius:50%;border:1.6px solid #be7445;background:#f8bc7924;transform:translate(-50%,-50%)}',
      '.cast-hud[hidden],.cast-touch[hidden]{display:none}',
    ].join('\n');
    document.head.append(style);
    this.hud = document.createElement('div'); this.hud.className = 'cast-hud'; this.hud.hidden = true;
    this.keycap = document.createElement('kbd'); this.caption = document.createElement('span'); this.count = document.createElement('small');
    this.previous=document.createElement('span');this.previous.className='cast-prev';this.previous.hidden=true;
    this.hud.append(this.keycap, this.caption, this.count, this.previous);
    this.tip = document.createElement('img'); this.tip.className = 'cast-tip';
    this.touch = document.createElement('div'); this.touch.className = 'cast-touch';
    document.body.append(this.hud, this.touch, this.tip);
  }
  cue(keys, label, count = '', gesture = false) {
    if (!gesture && this.lastKey && this.lastKey.keys!==keys && this.total-this.lastKey.at<72) {
      this.previous.textContent=this.lastKey.keys+'  ·  '+this.lastKey.label;
      this.previousUntil=this.total+55;
    } else if (gesture || this.lastKey?.keys!==keys) this.previousUntil=0;
    if (!gesture) this.lastKey={keys,label,at:this.total};
    this.hud.classList.toggle('gesture',gesture);
    this.keycap.textContent = keys; this.caption.textContent = label; this.count.textContent = count;
    this.count.hidden = !count; this.hud.hidden = false;
    this.events.push({ at: this.total, keys, label, count, gesture, x:this.position[0] });
  }
  gestureCue(label) {this.cue('Жест',label,'',true);}
  keyEvent(type, code, mods = {}, repeat = false) {
    window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true, ...this.modifiers, ...mods, repeat }));
  }
  key(code, keys, label, mods = {}, count = '') {
    this.cue(keys, label, count);
    this.keyEvent('keydown', code, mods); this.keyEvent('keyup', code, mods);
  }
  pointer(type, p, pressure = .55, time = this.total * 1000 / 60) {
    this.position = p;
    if (type === 'pointerdown') this.contact = true;
    if (type === 'pointerup') this.contact = false;
    const e = new PointerEvent(type, { pointerId: 5, pointerType: 'pen', isPrimary: true,
      clientX: p[0], clientY: p[1], pressure: this.contact ? pressure : 0, bubbles: true, cancelable: true,
      button: type === 'pointermove' ? -1 : 0, buttons: this.contact ? 1 : 0, ...this.modifiers });
    Object.defineProperty(e, 'timeStamp', { value: time });
    this.live.dispatchEvent(e);
  }
  cursor() {
    this.previous.hidden=!(this.total<this.previousUntil);
    const panel=this.app.panels.brush;
    this.hud.style.left=panel.open ? (panel.el.getBoundingClientRect().right+14)+'px' : '';
    const [x,y] = this.position;
    let source = this.arrow, w = 17, h = 21, ox = 1.5, oy = 1.5;
    const onCanvas = document.elementFromPoint(x,y) === this.live;
    if (onCanvas && this.app.tool.id !== 'select') {
      const css = this.live.style.cursor;
      const bitmap = css.match(/data:image\/png;base64,[a-zA-Z0-9+/=]+/);
      const spot = css.match(/(\d+)\s+(\d+),\s*crosshair/);
      if (bitmap && spot) { source = bitmap[0]; ox = +spot[1]; oy = +spot[2]; w = 2*ox; h = 2*oy; }
    }
    if (this.tip.getAttribute('src') !== source) this.tip.src = source;
    Object.assign(this.tip.style, { width:w+'px', height:h+'px', transform:'translate('+ (x-ox)+'px,'+(y-oy)+'px)' });
    Object.assign(this.touch.style, { left:x+'px', top:y+'px' });
    this.touch.hidden = !this.contact;
  }
  async frame(duration = 1) {
    if (!duration) return;
    this.cursor();
    const index = this.sequence.length;
    const app=this.app, menu=app.panels.brush.open;
    const toolbarVisible=!app.toolbar.el.hidden;
    check(toolbarVisible===menu && !app.panels.background.open && !app.palette.open,
      'Панели должны появляться и скрываться вместе, кадр '+this.total);
    this.sequence.push({frames:duration,start:this.total,...(menu?{menu:true,tool:app.tool.id}:{})});
    if (!this.preview && index >= this.firstShot && index < this.lastShot) {
      await nextPaint();
      await this.native.shot('f' + String(index).padStart(5, '0'));
    } else if (!this.preview && index < this.firstShot && index >= this.firstShot-54) await nextPaint();
    this.total += duration;
  }
  async mark(name) {
    this.marks[name] = this.total;
    if (this.preview) {
      this.cursor();
      await this.test.idle(); await nextPaint();
      await this.native.shot(name);
    }
  }
  async travel(to, frames, drag = false) {
    const from = this.position;
    if (!frames) { this.pointer('pointermove',to); return; }
    for (let i=1;i<=frames;i++) {
      const u = smooth(i/frames);
      this.pointer('pointermove',[from[0]+(to[0]-from[0])*u,from[1]+(to[1]-from[1])*u],drag ? .58 : 0);
      await this.frame();
    }
  }
  async tap(p, moveFrames = 7, downFrames = 3, mods = {}) {
    await this.travel(p,moveFrames);
    this.modifiers = mods;
    if (mods.metaKey) this.keyEvent('keydown','MetaLeft',mods);
    this.pointer('pointerdown',p); await this.frame(downFrames); this.pointer('pointerup',p);
    this.modifiers = {};
    if (mods.metaKey) this.keyEvent('keyup','MetaLeft');
  }
  async gesture(a,b,moveFrames,drawFrames,holdFrames=5) {
    await this.travel(a,moveFrames); this.pointer('pointerdown',a); await this.frame(holdFrames);
    await this.travel(b,drawFrames,true); this.pointer('pointerup',b); await this.frame(3);
  }
  // Направление движения и нажим берём из оси и переменной ширины образца.
  async writeStroke(points, origin, scale, duration, widthScale) {
    const length=[0];
    for(let i=1;i<points.length;i++)length.push(length[i-1]+Math.hypot(points[i][0]-points[i-1][0],points[i][1]-points[i-1][1]));
    const begin=this.total, steps=duration*4;
    const brush=this.app.settings.pen;
    check(brush.pressure===1 && brush.curve===0 && brush.speed===0 && brush.smoothing===0,'Пресет ручки для воспроизведения нажима');
    let segment=1, previousPressure, p, lastDistance=0;
    const emit=(x,y,w,t)=>{
      p=[origin[0]+scale*x,origin[1]+scale*y];
      const desired=w*widthScale/(2*this.app.ink.width);
      // StrokeBuilder усредняет текущий и предыдущий нажим планшета.
      const input=Math.max(.005,Math.min(1,previousPressure===undefined?desired:2*desired-previousPressure));
      this.pointer(previousPressure===undefined?'pointerdown':'pointermove',p,input,(begin+t*duration)*1000/60);
      previousPressure=previousPressure===undefined?input:(previousPressure+input)*.5;
    };
    for(let step=0;step<=steps;step++) {
      const t=step/steps, s=length.at(-1)*(t-.48*Math.sin(2*Math.PI*t)/(2*Math.PI));
      while(segment<points.length-1 && length[segment]<s) {
        const fraction=(length[segment]-lastDistance)/(s-lastDistance||1);
        emit(...points[segment],(step-1+fraction)/steps);
        segment++;
      }
      const a=points[segment-1], b=points[segment];
      const u=Math.max(0,Math.min(1,(s-length[segment-1])/(length[segment]-length[segment-1]||1)));
      emit(a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u,a[2]+(b[2]-a[2])*u,t);
      lastDistance=s;
      if(step===steps)this.pointer('pointerup',p,0,(begin+duration)*1000/60);
      if(step && step%4===0)await this.frame();
    }
    return [...this.app.doc.values()].at(-1);
  }
  async panelControl(element, caption) {
    const panel=element.closest('.panel'), bounds=panel.getBoundingClientRect();
    const rect=element.getBoundingClientRect();
    const shift=rect.bottom>bounds.bottom-16 ? rect.bottom-bounds.bottom+42 :
      rect.top<bounds.top+12 ? rect.top-bounds.top-30 : 0;
    if(shift) {
      await this.travel([bounds.x+bounds.width*.75,bounds.y+bounds.height*.6],12);
      this.gestureCue('Прокрутить панель');
      const start=panel.scrollTop;
      for(let f=1;f<=16;f++){panel.scrollTop=start+shift*smooth(f/16);await this.frame();}
    }
    const r=element.getBoundingClientRect(), point=[r.x+r.width/2,r.y+r.height/2];
    check(element.contains(document.elementFromPoint(...point)),'Элемент панели должен быть видим');
    this.gestureCue(caption); await this.travel(point,16);
    this.contact=true; await this.frame(5); element.click(); this.contact=false; element.blur(); await this.frame(16);
  }
  async open(name, svg, expected) {
    await this.native.testFiles('prepare',{name,text:svg});
    await this.native.testFiles('choices',{choices:{opens:[name],unsaved:['discard']}});
    this.key('KeyO','⌘ O','Открыть '+name,{metaKey:true});
    for (let i=0;i<600 && (this.app.doc.size!==expected || this.app.input.blocked);i++) await sleep(12);
    check(this.app.doc.size===expected,'Не открылся '+name);
    await this.test.idle();
  }
  snapshot(objects) {
    const data=this.app.files.snapshot();
    return this.app.files.worker.run('svg',objects?{...data,objects}:data);
  }
}
