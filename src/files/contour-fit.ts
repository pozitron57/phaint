// Короткие квадратичные/кубические кривые вместо готового контура. Не фильтр пера.
// Проверяется вся дуга между отсчётами: выпуклая оболочка разности двух кривых
// ограничивает ошибку в обе стороны, включая выбросы между контрольными замерами.
export interface ContourPoint { x:number; y:number; tolerance:number }
export interface Curve { p0:ContourPoint; p1:ContourPoint; p2:ContourPoint; p3:ContourPoint; line:boolean; tolerance:number; quadratic?:ContourPoint }
type XY={x:number;y:number};
const point=(x:number,y:number):ContourPoint=>({x,y,tolerance:0});
const unit=(x:number,y:number,length=Math.hypot(x,y)):XY=>{const n=length||1;return {x:x/n,y:y/n};};
const mix=(a:XY,b:XY,t:number):ContourPoint=>point(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t);
export function curvePoint(c:Curve,t:number):ContourPoint {
  const s=1-t;return point(s*s*s*c.p0.x+3*s*s*t*c.p1.x+3*s*t*t*c.p2.x+t*t*t*c.p3.x,s*s*s*c.p0.y+3*s*s*t*c.p1.y+3*s*t*t*c.p2.y+t*t*t*c.p3.y);
}
function derivative(c:Curve,t:number):XY {
  const s=1-t;return {x:3*(s*s*(c.p1.x-c.p0.x)+2*s*t*(c.p2.x-c.p1.x)+t*t*(c.p3.x-c.p2.x)),y:3*(s*s*(c.p1.y-c.p0.y)+2*s*t*(c.p2.y-c.p1.y)+t*t*(c.p3.y-c.p2.y))};
}
/** Подбор кривых многократно проверяет пересекающиеся участки одной ломаной.
 * Храним длины рёбер, но суммируем от начала каждого участка в прежнем порядке. */
function parameters(p:ContourPoint[],a:number,b:number,lengths:number[]):number[] {
  const u=[0];
  for(let i=a;i<b;i++){
    const step=lengths[i]??=Math.hypot(p[i+1].x-p[i].x,p[i+1].y-p[i].y);
    u.push(u[u.length-1]+step);
  }
  const length=u[u.length-1]||1;for(let i=1;i<u.length;i++)u[i]/=length;
  return u;
}
function minTolerance(p:ContourPoint[],a:number,b:number):number {
  let tolerance=Infinity;for(let i=a;i<=b;i++)tolerance=Math.min(tolerance,p[i].tolerance);
  return tolerance;
}
function generate(p:ContourPoint[],a:number,b:number,u:number[],t0:XY,t1:XY,tolerance:number):Curve {
  const p0=p[a],p3=p[b];let aa=0,ab=0,bb=0,ax=0,bx=0;
  for(let i=a;i<=b;i++){
    const t=u[i-a],s=1-t,b1=3*s*s*t,b2=3*s*t*t;
    const x=p[i].x-p0.x*(s*s*s+b1)-p3.x*(b2+t*t*t),y=p[i].y-p0.y*(s*s*s+b1)-p3.y*(b2+t*t*t);
    aa+=b1*b1;ab-=b1*b2*(t0.x*t1.x+t0.y*t1.y);bb+=b2*b2;
    ax+=b1*(t0.x*x+t0.y*y);bx-=b2*(t1.x*x+t1.y*y);
  }
  const determinant=aa*bb-ab*ab,length=Math.hypot(p3.x-p0.x,p3.y-p0.y);
  let alpha=determinant?((ax*bb-bx*ab)/determinant):length/3,beta=determinant?((aa*bx-ab*ax)/determinant):length/3;
  if(alpha<length*1e-6||beta<length*1e-6||alpha>length*3||beta>length*3)alpha=beta=length/3;
  return {p0,p1:point(p0.x+t0.x*alpha,p0.y+t0.y*alpha),p2:point(p3.x-t1.x*beta,p3.y-t1.y*beta),p3,line:false,tolerance};
}
function quadratic(c:Curve,p:ContourPoint[],a:number,b:number,u:number[]):Curve {
  let xx=0,yy=0,weight=0;
  for(let i=a+1;i<b;i++){
    const t=u[i-a],s=1-t,k=2*s*t;weight+=k*k;
    xx+=k*(p[i].x-s*s*c.p0.x-t*t*c.p3.x);yy+=k*(p[i].y-s*s*c.p0.y-t*t*c.p3.y);
  }
  const q=weight?point(xx/weight,yy/weight):mix(c.p0,c.p3,.5);
  return {...c,line:false,p1:mix(c.p0,q,2/3),p2:mix(c.p3,q,2/3),quadratic:q};
}
/** Сопоставление целых дуг, а не только отсчётов: каждый участок остаётся в своей трубке. */
function error(c:Curve,p:ContourPoint[],a:number,b:number,u:number[],stopAbove=Infinity):{ratio:number;split:number} {
  let ratio=0,split=(a+b)>>1;
  // Соседние дуги делят точку и производную. Переносим расстояние до узла,
  // но делим его на допуск заново: у следующего участка он может быть другим.
  let p0=c.p0,d0=derivative(c,0),startError=0;
  for(let i=a;i<b;i++){
    const start=p[i],end=p[i+1],limit=Math.max(1e-12,Math.min(start.tolerance,end.tolerance)*.72);
    const t=u[i+1-a],p3=curvePoint(c,t),d1=derivative(c,t),h=(t-u[i-a])/3;
    // Внутренние контрольные точки участка Безье — p0+h·d0 и p3−h·d1.
    const q1=mix(start,end,1/3),q2=mix(start,end,2/3);
    const endError=Math.hypot(end.x-p3.x,end.y-p3.y);
    const left=Math.max(startError,Math.hypot(q1.x-(p0.x+h*d0.x),q1.y-(p0.y+h*d0.y)))/limit;
    const right=Math.max(endError,Math.hypot(q2.x-(p3.x-h*d1.x),q2.y-(p3.y-h*d1.y)))/limit;
    if(left>ratio){ratio=left;split=Math.max(a+1,i);}
    if(right>ratio){ratio=right;split=Math.min(b-1,i+1);}
    if(ratio>stopAbove)return {ratio,split};
    p0=p3;d0=d1;startError=endError;
  }
  return {ratio,split};
}
function reparameterize(c:Curve,p:ContourPoint[],a:number,b:number,u:number[]):number[]|null {
  const result=[0];
  for(let i=a+1;i<b;i++){
    const t=u[i-a],s=1-t,q=curvePoint(c,t),d=derivative(c,t),x=q.x-p[i].x,y=q.y-p[i].y;
    const ddx=6*(s*(c.p2.x-2*c.p1.x+c.p0.x)+t*(c.p3.x-2*c.p2.x+c.p1.x)),ddy=6*(s*(c.p2.y-2*c.p1.y+c.p0.y)+t*(c.p3.y-2*c.p2.y+c.p1.y));
    const denominator=d.x*d.x+d.y*d.y+x*ddx+y*ddy,v=denominator?t-(x*d.x+y*d.y)/denominator:t;
    if(v<=result.at(-1)!||v>=1||!Number.isFinite(v))return null;result.push(v);
  }
  result.push(1);return result;
}
/** На пологой дуге разрешаем контрольным точкам менять направление касательных.
 * Метод наименьших квадратов по x и y даёт две системы с одной матрицей. */
function freeCubic(c:Curve,p:ContourPoint[],a:number,b:number,u:number[]):Curve|undefined {
  let aa=0,ab=0,bb=0,ax=0,ay=0,bx=0,by=0;
  for(let i=a+1;i<b;i++){
    const t=u[i-a],s=1-t,l=3*s*s*t,r=3*s*t*t;
    const x=p[i].x-s*s*s*c.p0.x-t*t*t*c.p3.x,y=p[i].y-s*s*s*c.p0.y-t*t*t*c.p3.y;
    aa+=l*l;ab+=l*r;bb+=r*r;ax+=l*x;ay+=l*y;bx+=r*x;by+=r*y;
  }
  const det=aa*bb-ab*ab;if(det<=1e-8)return;
  return {...c,p1:point((ax*bb-ab*bx)/det,(ay*bb-ab*by)/det),p2:point((aa*bx-ab*ax)/det,(aa*by-ab*ay)/det)};
}

function straight(p0:ContourPoint,p3:ContourPoint,tolerance:number):Curve {
  return {p0,p3,p1:mix(p0,p3,1/3),p2:mix(p0,p3,2/3),line:true,tolerance};
}

function candidate(p:ContourPoint[],a:number,b:number,maxDegree:number,iterations:number,lengths:number[]):Curve|undefined {
  const p0=p[a],p3=p[b],dx=p3.x-p0.x,dy=p3.y-p0.y,length2=dx*dx+dy*dy;
  const tolerance=minTolerance(p,a,b);
  const line=straight(p0,p3,tolerance);
  // Для прямой достаточно ортогональных проекций в порядке обхода.
  if(length2>0){
    let previous=0,ok=true;
    for(let i=a+1;i<b;i++){
      const x=p[i].x-p0.x,y=p[i].y-p0.y,t=(x*dx+y*dy)/length2;
      if(t<previous||t>1||Math.hypot(x-t*dx,y-t*dy)>.72*tolerance){ok=false;break;}
      previous=t;
    }
    if(ok)return line;
  }
  if(maxDegree<2)return;
  const seed={...line,line:false},initial=parameters(p,a,b,lengths);
  for(let degree=2;degree<=maxDegree;degree++){
    let u=initial;
    for(let i=0;i<iterations;i++){
      const c=degree===2?quadratic(seed,p,a,b,u):freeCubic(seed,p,a,b,u);
      if(!c)break;
      const {ratio}=error(c,p,a,b,u,4);
      if(ratio<=1)return c;
      if(ratio>4||i+1===iterations)break;
      const next=reparameterize(c,p,a,b,u);if(!next)break;
      u=next;
    }
  }
}

/** Кратчайшая запись в числе пар координат на узлах исходной разбивки.
 * На оси узлы — отсчёты, на замкнутом контуре — концы подобранных ранее дуг.
 * Ограничиваем поиск и по узлам, и по числу проверяемых отсчётов. */
function shortest(p:ContourPoint[],knots:number[],seed:Curve[],axis:boolean,lengths:number[]):Curve[] {
  const cost=[0],prev=[0],best:Curve[]=[];
  // При равном числе координат предпочитаем меньше команд.
  const weight=(c:Curve)=>c.line?101:c.quadratic?201:301;
  for(let j=1;j<knots.length;j++){
    const c=seed[j-1];prev[j]=j-1;best[j]=c;
    cost[j]=cost[j-1]+weight(c);
    for(let i=j-1;i>=Math.max(0,j-(axis?24:7));i--){
      if(knots[j]-knots[i]>150)break;
      const degree=Math.min(3,Math.floor((cost[j]-cost[i]-2)/100));
      if(degree<1)continue;
      const next=candidate(p,knots[i],knots[j],degree,axis?1:4,lengths);
      if(!next)continue;
      prev[j]=i;best[j]=next;cost[j]=cost[i]+weight(next);
    }
  }
  const result:Curve[]=[];
  for(let j=knots.length-1;j>0;j=prev[j])result.push(best[j]);
  return result.reverse();
}

export function fitInkAxis(points:ContourPoint[]):Curve[] {
  const seed=points.slice(1).map((next,i)=>straight(points[i],next,Math.min(points[i].tolerance,next.tolerance)));
  return shortest(points,points.map((_,i)=>i),seed,true,[]);
}

export function fitContour(points:ContourPoint[]):Curve[] {return fitClosed(points,false);}
export function fitInkContour(points:ContourPoint[]):Curve[] {return fitClosed(points,true);}
function fitClosed(points:ContourPoint[],shorten:boolean):Curve[] {
  const n=points.length;if(n<3)return [];
  const p=[...points,points[0]],corners=new Set<number>(),breaks=new Set([0,n]);
  // Экстремумы фиксированы: кривая не перескакивает через петлю целиком.
  for(const axis of ['x','y'] as const)for(const sign of [-1,1]){
    let at=0;for(let i=1;i<n;i++)if(p[i][axis]*sign>p[at][axis]*sign)at=i;breaks.add(at);
  }
  // Для замкнутой петли все направления уже нужны при поиске углов.
  const lengths:number[]=[],directions:XY[]=[];
  for(let i=0;i<n;i++){
    const x=p[i+1].x-p[i].x,y=p[i+1].y-p[i].y,length=Math.hypot(x,y);
    lengths.push(length);
    directions.push(unit(x,y,length));
  }
  for(let i=0;i<n;i++){
    const a=directions[(i+n-1)%n],b=directions[i];
    if(a.x*b.x+a.y*b.y<.8660254){corners.add(i);breaks.add(i);}
  }
  const tangent=(i:number,outgoing:boolean):XY=>{
    const at=i%n,a=directions[(at+n-1)%n],b=directions[at];
    return corners.has(at)?(outgoing?b:a):unit(a.x+b.x,a.y+b.y);
  };
  const result:Curve[]=[],knots:number[]=[];
  const accept=(curve:Curve,a:number)=>{result.push(curve);if(shorten)knots.push(a);};
  const fit=(a:number,b:number,depth=0):void=>{
    const tolerance=minTolerance(p,a,b),line=straight(p[a],p[b],tolerance);
    if(b===a+1)return accept(line,a);
    let u=parameters(p,a,b,lengths);
    if(error(line,p,a,b,u,1).ratio<=1)return accept(line,a);
    // Квадратичная Безье короче в SVG; допустима лишь с той же проверкой всей дуги.
    const q=quadratic(line,p,a,b,u);
    if(error(q,p,a,b,u,1).ratio<=1)return accept(q,a);
    const t0=tangent(a,true),t1=tangent(b,false);
    let curve=generate(p,a,b,u,t0,t1,tolerance),failure=error(curve,p,a,b,u);
    for(let i=0;i<3&&failure.ratio>1&&failure.ratio<16;i++){
      const next=reparameterize(curve,p,a,b,u);if(!next)break;
      u=next;curve=generate(p,a,b,u,t0,t1,tolerance);failure=error(curve,p,a,b,u);
    }
    if(failure.ratio<=1)return accept(curve,a);
    const split=depth<24?failure.split:(a+b)>>1;fit(a,split,depth+1);fit(split,b,depth+1);
  };
  const indices=[...breaks].sort((a,b)=>a-b),short:Curve[]=[];
  for(let i=1;i<indices.length;i++){
    fit(indices[i-1],indices[i]);
    if(shorten){
      knots.push(indices[i]);
      for(const c of shortest(p,knots,result,false,lengths))short.push(c);
      result.length=knots.length=0;
    }
  }
  return shorten?short:result;
}

/** Координаты округляются до перевода в относительные; тонкие места получают больше знаков. */
export function curvesSvg(curves:Curve[],precision:number,units=1):string|null {
  if(!curves.length)return null;
  const digits=curves.map(c=>Math.min(8,Math.max(precision,Math.ceil(-Math.log10(Math.max(c.tolerance,1e-8)*.12)))));
  const rounded=(p:XY,d:number):XY=>{const factor=10**d;return {x:Math.round(p.x*factor)/(factor/units),y:Math.round(p.y*factor)/(factor/units)};};
  const ends=curves.map((c,i)=>rounded(c.p0,Math.max(digits[i],digits[(i+curves.length-1)%curves.length])));
  const num=(v:number)=>String(Number(v.toFixed(8))).replace(/^0\./,'.').replace(/^-0\./,'-.');
  const pair=(p:XY)=>num(p.x)+(p.y<0?'':' ')+num(p.y),relative=(p:XY,o:XY)=>pair({x:p.x-o.x,y:p.y-o.y});
  let path='M'+pair(ends[0]),previous='';
  for(let i=0;i<curves.length;i++){
    const c=curves[i],start=ends[i],end=ends[(i+1)%curves.length];let command:string,values:string;
    if(c.line){
      // Последнюю прямую уже проводит Z.
      if(i===curves.length-1||start.x===end.x&&start.y===end.y)continue;
      if(start.x===end.x){command='v';values=num(end.y-start.y);}else if(start.y===end.y){command='h';values=num(end.x-start.x);}
      else{const abs=pair(end),rel=relative(end,start);command=rel.length<abs.length?'l':'L';values=command==='l'?rel:abs;}
    }else if(c.quadratic){
      const q=rounded(c.quadratic,digits[i]),abs=pair(q)+' '+pair(end),rel=relative(q,start)+' '+relative(end,start);
      command=rel.length<abs.length?'q':'Q';values=command==='q'?rel:abs;
    }else{
      const p1=rounded(c.p1,digits[i]),p2=rounded(c.p2,digits[i]),abs=[p1,p2,end].map(pair).join(' '),rel=[p1,p2,end].map(p=>relative(p,start)).join(' ');
      command=rel.length<abs.length?'c':'C';values=command==='c'?rel:abs;
    }
    path+=(command===previous?(values[0]==='-'?'':' '):command)+values;previous=command;
  }
  return path.replaceAll(' -','-')+'Z';
}
