// Запись настоящего окна Phaint. Поверх окна добавляются только указатель и показ ввода.
const NS = 'http://www.w3.org/2000/svg';
const arrow = '<svg xmlns="' + NS + '" width="23" height="27" viewBox="0 0 23 27"><path d="M2 2L19 15L11 16L15 23L11 25L7.5 17L2 22Z" fill="#24324a" stroke="white" stroke-width="1.7" stroke-linejoin="round"/></svg>';
const url = svg => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
const smooth = u => u * u * (3 - 2 * u);
const nextPaint = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
export function check(value, message) { if (!value) throw Error(message); }

function penCursor(icon) {
  const doc = new DOMParser().parseFromString(icon, 'image/svg+xml');
  const nib = doc.getElementById('nib').cloneNode(true);
  nib.removeAttribute('transform');
  nib.querySelector('path[fill="url(#metal)"]').setAttribute('stroke', '#8795aa');
  return url('<svg xmlns="' + NS + '" width="48" height="68" viewBox="0 0 48 68"><g transform="translate(2 65) rotate(23) scale(.6) translate(0 -120)">' +
    doc.getElementById('metal').outerHTML + '<path d="M-6 55L-5 25Q-5 20 0 20Q5 20 5 25L6 55Z" fill="#253b78"/>' + nib.outerHTML + '</g></svg>');
}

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
    this.nib = penCursor(options.icon);
    this.arrow = url(arrow);
    const style = document.createElement('style');
    style.textContent = [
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
    const [x,y] = this.position;
    let source = this.arrow, w = 17, h = 21, ox = 1.5, oy = 1.5;
    const onCanvas = document.elementFromPoint(x,y) === this.live;
    if (onCanvas && this.app.tool.id === 'fountain') {
      source = this.nib; w = 39; h = 55.25; ox = 1.625; oy = 52.8;
    } else if (onCanvas && this.app.tool.id !== 'select') {
      const css = this.live.style.cursor;
      const bitmap = css.match(/data:image\/png;base64,[a-zA-Z0-9+/=]+/);
      const spot = css.match(/(\d+)\s+(\d+),\s*crosshair/);
      if (bitmap && spot) { source = bitmap[0]; ox = +spot[1]; oy = +spot[2]; w = 2*ox; h = 2*oy; }
    }
    if (this.tip.getAttribute('src') !== source) this.tip.src = source;
    Object.assign(this.tip.style, { width:w+'px', height:h+'px', transform:'translate('+ (x-ox)+'px,'+(y-oy)+'px)' });
    Object.assign(this.touch.style, { left:x+'px', top:y+'px' });
    this.touch.hidden = !this.contact || this.app.tool.id === 'fountain';
  }
  async frame(duration = 1) {
    if (!duration) return;
    this.cursor();
    const index = this.sequence.length;
    this.sequence.push({ frames: duration, start: this.total });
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
  axis(d) {
    const path = document.createElementNS(NS,'path'); path.setAttribute('d',d); return path;
  }
  async write(d, origin, scale, duration, pressure) {
    const path = this.axis(d), length = path.getTotalLength(), steps = Math.max(duration*3,Math.ceil(length*scale/1.35));
    const start = this.total;
    let i=0, p;
    for (let f=0;f<duration;f++) {
      const stop=Math.round((f+1)*steps/duration);
      for (;i<=stop;i++) {
        const u=i/steps, s=length*(u-.61*Math.sin(2*Math.PI*u)/(2*Math.PI));
        const pos=path.getPointAtLength(s), a=path.getPointAtLength(Math.max(0,s-1)), b=path.getPointAtLength(Math.min(length,s+1));
        const down=(b.y-a.y)/(Math.hypot(b.x-a.x,b.y-a.y)||1);
        p=[origin[0]+scale*pos.x,origin[1]+scale*pos.y];
        this.pointer(i?'pointermove':'pointerdown',p,pressure(s,length,down,u),(start+u*duration)*1000/60);
      }
      if (f===duration-1) this.pointer('pointerup',p,0,(start+duration)*1000/60);
      await this.frame();
    }
    return [...this.app.doc.values()].at(-1);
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
