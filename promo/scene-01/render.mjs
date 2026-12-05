// Из корня репозитория после npm run build: node promo/scene-01/render.mjs
// Звук требует Python с NumPy/SciPy, сборка MP4 — FFmpeg с libx264.
// --stills оставляет кадры и запись в выведенной временной папке; --take=путь/take.json повторяет запись.
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCanvas, loadImage, Path2D } from '@napi-rs/canvas';
import { StrokeBuilder } from '../../src/core/stroke-builder.ts';
import { fountainOutline } from '../../src/core/outline.ts';
import { loopsToSvg } from '../../src/files/codec.ts';
import { capture, inPhaint, verifyLetters } from './capture.mjs';
import { brush, fps, frames, hand, ink, pressFrame, strokes } from './lettering.mjs';

const W = 1920, H = 1080;
const sheet = { x: (W - 1302 * 1.09) / 2, y: 341, scale: 1.09, height: 650 };
const clamp = x => Math.max(0, Math.min(1, x));
const ease = x => { x = clamp(x); return x * x * (3 - 2 * x); };
const between = (frame, from, to) => ease((frame - from) / (to - from));
const lerp = (a, b, u) => a + (b - a) * u;
const identity = (x, y) => ({ x, y });

function randomSeed(seed) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
}

function makeMoves(keys) {
  const random = randomSeed(2903);
  const first = ['space', 'P', 'esc'].map(label => keys.find(k => k.label === label));
  const selected = keys.find(k => k.label === 'F');
  if (!selected || first.some(key => !key)) throw Error('Раскладка шпаргалки изменилась');
  const shuffled = keys.filter(k => k !== selected && !first.includes(k)).map(key => ({ key, order: random() }));
  shuffled.sort((a, b) => a.order - b.order);
  const ordered = [...first, ...shuffled.map(v => v.key), selected];
  return ordered.map((key, i) => ({
    ...key, on: 2 + (key.y - 104) * .026 + (key.x - 36) * .0025,
    off: 281 + i + Math.round(47 * (1 - Math.exp(-i / 2.85))),
    dx: 12 * (random() - .5), turn: .065 * (random() - .5),
  }));
}

function prepareInk(recorded) {
  return recorded.map((take, index) => {
    const stroke = strokes[index], [first] = take.samples;
    const builder = new StrokeBuilder(brush, identity, 1, first[1], first[2]);
    const poses = [];
    let sample = 0, loops;
    for (let frame = stroke.start; frame <= stroke.end; frame++) {
      while (sample < take.samples.length && take.samples[sample][0] <= frame * 1000 / fps + 1e-6) {
        const [t, x, y, pressure] = take.samples[sample++];
        builder.add(x, y, pressure, t);
      }
      const [, x, y] = take.samples[sample - 1];
      if (frame === stroke.end) builder.releaseAt(x, y);
      const { nibAngle, nibAspect } = builder.brush;
      loops = fountainOutline(builder.previewPoints(), nibAngle, nibAspect);
      poses.push({ x, y, path: new Path2D(loopsToSvg(loops, 2)) });
    }
    // Монтажный движок получает те же отсчёты, что и окно. Сверяем запись побитно до сборки кадров.
    const raw = Buffer.from(take.points, 'base64'), pts = builder.finish();
    if (!raw.equals(Buffer.from(pts.buffer, pts.byteOffset, pts.byteLength)) ||
        Math.abs(take.ox - first[1]) > .001 || Math.abs(take.oy - first[2]) > .001) {
      throw Error('Траектория монтажа и штрих Phaint разошлись на букве ' + stroke.letter);
    }
    const world = loops.map(loop => loop.map((p, i) => p + (i % 2 ? take.oy : take.ox)));
    return { ...stroke, ox: take.ox, oy: take.oy, poses, d: loopsToSvg(world, 2) };
  });
}

function letterAsset(takes) {
  const paths = [...'Phaint'].map(letter => {
    const d = takes.filter(t => t.letter === letter).map(t => t.d).join('');
    return { letter, d, box: new Path2D(d).computeTightBounds() };
  });
  const extent = (i, fn) => fn(...paths.map(p => p.box[i]));
  const x = Math.floor(extent(0, Math.min)) - 8, y = Math.floor(extent(1, Math.min)) - 8;
  const w = Math.ceil(extent(2, Math.max)) - x + 8, h = Math.ceil(extent(3, Math.max)) - y + 8;
  const body = paths.map(p => '<path id="letter-' + p.letter + '" aria-label="' + p.letter + '" d="' + p.d + '"/>');
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="' +
    [x, y, w, h].join(' ') + '" fill="' + ink + '">\n<title>Phaint</title>\n' + body.join('\n') + '\n</svg>\n';
}

function paper() {
  const surface = createCanvas(W, H), ctx = surface.getContext('2d');
  const pixels = ctx.createImageData(W, H), data = pixels.data, random = randomSeed(714);
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) {
    const u = x / W, v = y / H;
    const shade = 3.2 * ((2 * u - 1) ** 2 + .75 * (2 * v - .65) ** 2);
    const grain = (random() - .5) * 2.9;
    data[i] = 251 - 5 * u - shade + grain;
    data[i + 1] = 249 - 2.3 * u - shade + grain;
    data[i + 2] = 242 + 6 * u - shade + grain;
    data[i + 3] = 255;
  }
  ctx.putImageData(pixels, 0, 0);
  return surface;
}

function grid(ctx, camera) {
  const step = 44 * camera.s, dy = camera.dy * .42, dx = W / 2 * (1 - camera.s);
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#5276a216';
  ctx.beginPath();
  for (let x = dx % step; x < W; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
  for (let y = dy % step; y < H; y += step) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
  ctx.stroke();
}

function cardSurface() {
  const surface = createCanvas(1510, 815), ctx = surface.getContext('2d');
  // Тень бумаги рисуется один раз, с запасом вокруг края.
  ctx.translate(43, 40);
  ctx.scale(sheet.scale, sheet.scale);
  ctx.fillStyle = '#f8fafc';
  ctx.shadowColor = '#273c5836';
  ctx.shadowBlur = 21;
  ctx.shadowOffsetY = 11;
  ctx.beginPath(); ctx.roundRect(0, 0, 1302, sheet.height, 18); ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = '#9aa9bc8a'; ctx.lineWidth = .9; ctx.stroke();
  return surface;
}

function drawSheet(ctx, images, moves, frame) {
  const open = between(frame + 4, 0, 25);
  const furniture = open * (1 - between(frame, 299, 335));
  const drop = 32 * (1 - open) + 156 * between(frame, 352, 411);
  ctx.save();
  ctx.translate(sheet.x, sheet.y + drop);
  if (furniture > 0) {
    ctx.globalAlpha = furniture;
    ctx.drawImage(images.card, -43, -40);
  }
  ctx.scale(sheet.scale, sheet.scale);
  // Исходные подписи и значки. У легенды на видеолисте чуть плотнее интерлиньяж.
  function strip(y, height, destination) {
    ctx.drawImage(images.atlas, 0, y * 2, 2604, height * 2, 0, destination, 1302, height);
  }
  if (furniture > 0) {
    strip(0, 98, 0);
    strip(471, 57, 451);
    for (let row = 0; row < 4; row++) strip(530 + row * 37, 34, 506 + row * 31);
  }
  for (const k of moves) {
    const enter = between(frame, k.on, k.on + 13), leave = between(frame, k.off, k.off + 9);
    if (enter === 0 || leave === 1) continue;
    ctx.save();
    ctx.globalAlpha = enter * (1 - leave);
    ctx.translate(k.x + k.w / 2 + k.dx * leave, k.y + k.h / 2 + 11 * (1 - enter) + 16 * leave);
    ctx.rotate(k.turn * leave);
    const push = k.label === 'F' ? Math.sin(Math.PI * clamp((frame - pressFrame) / 14)) : 0;
    const scale = 1 - .075 * (1 - enter) - .16 * leave - .065 * push;
    ctx.scale(scale, scale);
    const x = -k.w / 2 - 2, y = -k.h / 2 - 2, w = k.w + 4, h = k.h + 4;
    ctx.drawImage(images.atlas, (k.x - 2) * 2, (k.y - 2) * 2, w * 2, h * 2, x, y, w, h);
    if (k.label === 'F' && frame >= pressFrame) {
      ctx.globalAlpha *= between(frame + 1, pressFrame, pressFrame + 4);
      ctx.drawImage(images.activeF, x, y, w, h);
      const ring = clamp((frame - pressFrame) / 23);
      if (ring < 1) {
        ctx.globalAlpha *= 1 - ring;
        ctx.strokeStyle = '#e39471'; ctx.lineWidth = 2.8 - 1.5 * ring;
        ctx.beginPath(); ctx.roundRect(x - ring * 9, y - ring * 9, w + ring * 18, h + ring * 18, 8 + ring * 9); ctx.stroke();
      }
    }
    ctx.restore();
  }
  ctx.restore();
}

function nibAt(takes, moves, frame) {
  const key = moves.at(-1), first = takes[0], last = takes.at(-1);
  const home = { x: sheet.x + (key.x + key.w - 20) * sheet.scale, y: sheet.y + (key.y + 21) * sheet.scale };
  if (frame < pressFrame || frame > last.end + 14) return;
  if (frame < first.start) {
    const u = between(frame, pressFrame + 5, first.start);
    return { x: lerp(home.x, first.ox, u) + 56 * Math.sin(Math.PI * u),
      y: lerp(home.y, first.oy, u) - 48 * Math.sin(Math.PI * u), lift: Math.sin(Math.PI * u),
      alpha: between(frame, pressFrame, pressFrame + 6) };
  }
  for (let i = 0; i < takes.length; i++) {
    const take = takes[i];
    if (frame >= take.start && frame <= take.end) return { ...take.poses[frame - take.start], alpha: 1, lift: 0 };
    const next = takes[i + 1], tip = take.poses.at(-1);
    if (next && frame > take.end && frame < next.start) {
      const u = between(frame, take.end, next.start), lift = Math.sin(Math.PI * u);
      return { x: lerp(tip.x, next.ox, u), y: lerp(tip.y, next.oy, u) - 13 * lift, alpha: 1, lift };
    }
  }
  const u = between(frame, last.end, last.end + 14), tip = last.poses.at(-1);
  return { x: tip.x + 37 * u, y: tip.y - 33 * u, alpha: 1 - u, lift: u };
}

function drawFrame(ctx, images, moves, takes, frame) {
  const center = between(frame, 353, 429);
  const camera = { s: 1 + .21 * center, dy: 338 * center };
  ctx.drawImage(images.paper, 0, 0);
  grid(ctx, camera);
  drawSheet(ctx, images, moves, frame);
  ctx.save();
  ctx.translate(W / 2, 188 + camera.dy); ctx.scale(camera.s, camera.s); ctx.translate(-W / 2, -188);
  ctx.fillStyle = ink;
  for (const take of takes) {
    if (frame < take.start) break;
    const pose = take.poses[Math.min(frame, take.end) - take.start];
    ctx.save(); ctx.translate(take.ox, take.oy); ctx.fill(pose.path); ctx.restore();
  }
  const tip = nibAt(takes, moves, frame);
  if (tip) {
    ctx.translate(tip.x, tip.y); ctx.rotate(.40 + .13 * tip.lift);
    const size = .64 + .09 * tip.lift;
    ctx.scale(size, size);
    ctx.globalAlpha = tip.alpha;
    ctx.shadowColor = '#303d5778'; ctx.shadowBlur = 2 + 4 * tip.lift;
    ctx.shadowOffsetX = 1.4 + 2 * tip.lift; ctx.shadowOffsetY = 2 + 4 * tip.lift;
    ctx.drawImage(images.nib, -27, -101, 54, 104);
  }
  ctx.restore();
}

async function encode(canvas, paint, temp, moves) {
  const cues = join(temp, 'cues.json'), wav = join(temp, 'score.wav'), mp4 = join(temp, 'scene-01.mp4');
  writeFileSync(cues, JSON.stringify({ duration: frames / fps, press: pressFrame / fps,
    keys: moves.map(k => [k.off / fps, (k.x + k.w / 2) / 651 - 1]) }));
  execFileSync('python3', [join(import.meta.dirname, 'score.py'), cues, wav], { stdio: 'inherit' });
  const ffmpeg = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba',
    '-s', W + 'x' + H, '-r', String(fps), '-i', 'pipe:0', '-i', wav, '-c:v', 'libx264', '-preset', 'medium',
    '-crf', '16', '-pix_fmt', 'yuv420p', '-vf', 'scale=out_color_matrix=bt709:out_range=tv,' +
      'setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709',
    '-c:a', 'aac', '-b:a', '224k', '-movflags', '+faststart+write_colr', mp4], { stdio: ['pipe', 'ignore', 'inherit'] });
  const finished = once(ffmpeg, 'close');
  try {
    for (let frame = 0; frame < frames; frame++) {
      paint(frame);
      if (!ffmpeg.stdin.write(canvas.data())) await once(ffmpeg.stdin, 'drain');
    }
    ffmpeg.stdin.end();
    const [code] = await finished;
    if (code !== 0) throw Error('FFmpeg завершился с кодом ' + code);
  } finally { ffmpeg.stdin.destroy(); }
  return mp4;
}

const temp = mkdtempSync(join(tmpdir(), 'phaint-scene-01-'));
const takeArg = process.argv.find(s => s.startsWith('--take='));
const data = takeArg ? JSON.parse(readFileSync(takeArg.slice(7), 'utf8')) : inPhaint(temp, 'capture', capture, {
  sheet: readFileSync('docs/keyboard.ru.svg', 'utf8'), icon: readFileSync('assets/icon.svg', 'utf8'), strokes, hand, brush, ink, fps,
});
if (!takeArg) writeFileSync(join(temp, 'take.json'), JSON.stringify(data));
const takes = prepareInk(data.recorded), svg = letterAsset(takes), moves = makeMoves(data.keys);
const canvas = createCanvas(W, H), ctx = canvas.getContext('2d');
const images = { paper: paper(), card: cardSurface() };
for (const key of ['atlas', 'activeF', 'nib']) images[key] = await loadImage(Buffer.from(data[key], 'base64'));
const paint = frame => drawFrame(ctx, images, moves, takes, frame);
if (process.argv.includes('--stills')) {
  for (const f of [28, 43, 74, 106, 151, 196, 241, 276, 300, 360, 390, 406, 440]) {
    paint(f);
    writeFileSync(join(temp, 'frame-' + f + '.png'), canvas.toBuffer('image/png'));
  }
  writeFileSync(join(temp, 'Phaint.svg'), svg);
  console.log(temp);
} else {
  const probes = data.recorded.map((take, index) => {
    const buf = Buffer.from(take.points, 'base64'), pts = new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4);
    const points = [];
    for (let pct = 50; pct < 140; pct += 3) {
      const i = 3 * Math.floor((pts.length / 3 - 1) * (pct % 100) / 100);
      points.push([take.ox + pts[i], take.oy + pts[i + 1]]);
    }
    return { letter: strokes[index].letter, points };
  });
  const count = inPhaint(temp, 'verify', verifyLetters, { svg, probes });
  console.log(count, 'букв проверены в Phaint.');
  const mp4 = await encode(canvas, paint, temp, moves);
  const target = join(import.meta.dirname, 'scene-01.mp4');
  copyFileSync(mp4, target + '.tmp'); renameSync(target + '.tmp', target);
  const asset = join(import.meta.dirname, 'Phaint.svg');
  writeFileSync(asset + '.tmp', svg); renameSync(asset + '.tmp', asset);
  rmSync(temp, { recursive: true, force: true });
  console.log(target);
}
