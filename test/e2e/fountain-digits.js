// Цифры из записи: косой спуск с полкой, два разворота и замкнутая петля.
const { app, test } = window.__phaint;
const live = document.getElementById('live');
const scene = document.getElementById('scene');
// Положение курсора на кадрах Retina-видео (60 Гц), от первого касания.
const samples = [
  [ // 2
    [0,0], [0,-3], [0,-4], [0,-9], [0,-12], [2,-17], [4,-23], [6,-29], [10,-35], [16,-41],
    [22,-43], [28,-45], [28,-45], [42,-45], [48,-42], [52,-38], [56,-36], [58,-32], [62,-28], [62,-22],
    [60,-18], [57,-12], [47,-4], [41,2], [35,8], [27,14], [19,22], [7,30], [1,34], [-3,38],
    [-5,40], [-5,44], [-5,48], [-5,52], [-5,54], [-2,58], [6,60], [14,60], [24,58], [32,55],
    [44,53], [50,53], [56,53], [60,56], [62,56], [62,56], [68,56]
  ],
  [ // 2
    [0,0], [-2,0], [-4,-2], [-4,-4], [-5,-9], [-2,-13], [8,-19], [16,-23], [24,-25], [32,-27],
    [40,-18], [44,-10], [46,-2], [46,8], [46,22], [39,28], [33,36], [27,44], [17,50], [17,50],
    [-3,62], [-5,64], [-5,68], [-5,72], [-3,74], [4,74], [12,74], [22,76], [34,76], [42,76],
    [50,76]
  ],
  [ // 3
    [0,0], [0,0], [0,0], [2,0], [7,-2], [20,-7], [28,-7], [36,-7], [44,-7], [48,-4],
    [52,2], [52,6], [52,12], [47,18], [37,26], [29,30], [21,34], [15,38], [11,40], [9,40],
    [9,40], [13,40], [17,38], [17,38], [34,36], [42,36], [48,36], [56,38], [60,42], [64,48],
    [66,54], [66,60], [63,68], [59,74], [51,80], [41,84], [31,86], [11,85], [1,81], [-5,79],
    [-9,77], [-7,73], [-1,71]
  ],
  [ // 3
    [0,0], [0,0], [2,0], [5,-4], [14,-7], [24,-9], [36,-8], [44,-8], [50,-6], [54,-2],
    [54,4], [51,12], [47,20], [41,26], [33,30], [21,36], [15,38], [11,38], [9,38], [9,38],
    [13,36], [17,34], [17,34], [32,34], [42,32], [48,34], [52,36], [58,38], [62,42], [66,48],
    [66,54], [66,60], [63,64], [55,72], [47,76], [35,80], [21,82], [7,82], [-9,81], [-15,79],
    [-17,77], [-17,75]
  ],
  [ // 8
    [0,0], [-2,-2], [-11,-3], [-17,0], [-25,4], [-29,8], [-35,16], [-35,22], [-30,28], [-22,32],
    [-12,34], [4,37], [12,42], [18,46], [18,46], [24,54], [24,62], [21,68], [13,72], [5,76],
    [-13,80], [-25,82], [-35,81], [-43,77], [-47,73], [-47,65], [-44,59], [-38,51], [-31,44], [-18,32],
    [-12,23], [-6,14], [-2,5], [2,-1], [4,-5]
  ],
  [ // 8
    [0,0], [-2,-1], [-4,-3], [-4,-2], [-9,-5], [-19,-5], [-27,-1], [-36,6], [-45,12], [-51,20],
    [-53,28], [-51,32], [-44,36], [-34,40], [-22,42], [-22,42], [8,49], [16,52], [20,56], [20,60],
    [18,68], [9,70], [1,74], [-9,76], [-27,78], [-37,78], [-41,73], [-45,69], [-47,65], [-45,59],
    [-40,54], [-34,48], [-24,39], [-10,29], [-2,23], [2,15], [4,9], [6,-1], [6,-7], [4,-11],
    [4,-13]
  ]
];
const rect = { x: 118, y: 120, width: 1060, height: 215 };
const zoom = 135 / (24*2); // 135 пикселей записи на клетку 24 единицы.
app.selectTool('fountain', false);
app.settings.grid.enabled = false;
app.settings.input.predict = true;
Object.assign(app.settings.fountain, {color:'#315ba8', width:3.15, pressure:.53});
app.settings.sharedStyle.color = '#315ba8';
app.settingsChanged();
app.view.reset();
app.view.zoomAt(rect.x, rect.y, zoom);
await test.idle();
const dpr = app.view.dpr;
let time = 5000, predictionRequests = 0;
function pointer(type, p, pressure) {
  const event = new PointerEvent(type, {clientX:p.x, clientY:p.y, pointerType:'pen', pointerId:5,
    pressure, buttons:type === 'pointerup' ? 0 : 1, button:type === 'pointermove' ? -1 : 0,
    cancelable:true, bubbles:true, isPrimary:true});
  Object.defineProperty(event, 'timeStamp', {value:time});
  if (type === 'pointermove') Object.defineProperty(event, 'getPredictedEvents', {value:() => {
    predictionRequests++;
    return [];
  }});
  time += 1000/60;
  live.dispatchEvent(event);
}
function snapshot(canvas, area) {
  return canvas.getContext('2d').getImageData(area.x*dpr, area.y*dpr, area.width*dpr, area.height*dpr);
}
// Сравниваем непрозрачный след с чистым холстом в обе стороны. Полупрозрачную
// кайму и окрестность текущего движения исключаем из измерения.
function changedInk(before, after, area, start, end, clearance) {
  let changed = 0;
  const dx = end.x - start.x, dy = end.y - start.y;
  const length2 = dx*dx + dy*dy;
  for (let i=3; i<before.data.length; i+=4) {
    const a=before.data[i], b=after.data[i];
    if (Math.min(a,b) > 20 || Math.max(a,b) < 235) continue;
    const index = (i-3)/4;
    const x = area.x + (index%before.width+.5)/dpr - start.x;
    const y = area.y + (Math.floor(index/before.width)+.5)/dpr - start.y;
    const t = length2 ? Math.min(1, Math.max(0, (x*dx+y*dy)/length2)) : 0;
    if ((x-t*dx)**2 + (y-t*dy)**2 > clearance**2) changed++;
  }
  return changed / (dpr*dpr);
}
// Плитки рисуют синим по белому, живой слой рисует тем же цветом по прозрачному.
// Разность синего и красного каналов сцены пропорциональна покрытию чернилами.
function releaseDifference(contact, background, settled) {
  let changed = 0;
  for (let i = 0; i < contact.data.length; i += 4) {
    if (background.data[i+2] - background.data[i] > 4) continue;
    const alpha = contact.data[i+3];
    const coverage = (settled.data[i+2] - settled.data[i]) * 255 / (0xa8 - 0x31);
    if (Math.min(alpha, coverage) <= 20 && Math.max(alpha, coverage) >= 235) changed++;
  }
  return changed / (dpr*dpr);
}
const changed = [], released = [];
async function writeDigits(width, rowY) {
  app.settings.fountain.width = width;
  // Проверяем чернила за пределами рабочей площадки пера.
  const clearance = 1.5 * zoom * width;
  for (const [digit, path] of samples.entries()) {
    const x = rect.x + 14 + digit*61 - Math.min(...path.map(p => p[0]))/2;
    const y = rowY + 9 - Math.min(...path.map(p => p[1]))/2;
    const area = {x:rect.x + digit*61, y:rowY, width:64, height:76};
    const background = snapshot(scene, area);
    let previous, previousTip, p, worst = 0;
    for (const [i, point] of path.entries()) {
      p = {x:x+point[0]/2, y:y+point[1]/2};
      // В видео видны координаты пера. Нажим задаём одинаковым на всех повторах.
      const contact = Math.min(1,(i+1)/4,(path.length-i)/4);
      pointer(i ? 'pointermove' : 'pointerdown', p, .22+.66*contact);
      await test.frames(1);
      const current = snapshot(live, area);
      if (digit === 0 && i === 32) {
        // Перо задерживается у основания двойки дольше, чем живёт прогноз ручки.
        await test.frames(8);
        const paused = snapshot(live, area);
        if (current.data.some((value, j) => value !== paused.data[j])) throw Error('При паузе изменился видимый след');
      }
      if (previous) worst = Math.max(worst, changedInk(previous, current, area, previousTip, p, clearance));
      previous = current;
      previousTip = p;
    }
    pointer('pointerup', p, 0);
    await test.idle();
    changed.push(worst);
    released.push(releaseDifference(previous, background, snapshot(scene, area)));
  }
}
const rowGap = 78;
await writeDigits(3.15, rect.y);
await writeDigits(1.2, rect.y + rowGap);
test.pointer('pointermove', rect.x+rect.width+50, rect.y+rect.height+50, 0, 'pen', {buttons:0});
const enlargement = 2.85;
app.view.zoomAt(rect.x, rect.y, enlargement);
await test.idle();
await test.shot('digits', rect);
await test.shot('fine', {...rect, y:rect.y + Math.round(rowGap * enlargement)});
if (app.doc.size !== 2*samples.length) throw Error('Каждая цифра должна состоять из одного штриха');
if (predictionRequests !== 0) throw Error('Перо запросило прогноз обычной ручки');
// Допуск в один квадратный экранный пиксель учитывает округления растеризатора.
if (Math.max(...changed, ...released) > 1) {
  throw Error(`Изменились уже нанесённые чернила в кв. px: во время письма ${changed}, при отрыве ${released}`);
}
return {ok:true, changed, released};
