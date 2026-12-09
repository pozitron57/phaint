// Используемая часть API Skia PathKit. Объекты путей живут в куче WASM до delete().
declare module 'pathkit-wasm' {
  interface SkRect { fLeft:number; fTop:number; fRight:number; fBottom:number }
  export interface SkPath {
    delete():void;
    copy():SkPath;
    moveTo(x:number,y:number):this;
    lineTo(x:number,y:number):this;
    quadTo(cx:number,cy:number,x:number,y:number):this;
    cubicTo(ax:number,ay:number,bx:number,by:number,x:number,y:number):this;
    close():this;
    setFillType(type:object):void;
    getFillTypeString():'nonzero'|'evenodd';
    computeTightBounds():SkRect;
    toCmds():number[][];
    transform(a:number,c:number,e:number,b:number,d:number,f:number,g:number,h:number,i:number):this;
    stroke(options:{width:number;cap:object;join:object;miter_limit?:number}):this|null;
    op(other:SkPath,op:object):this|null;
  }
  export interface PathKit {
    NewPath():SkPath;
    FromSVGString(d:string):SkPath|null;
    MakeFromOp(a:SkPath,b:SkPath,op:object):SkPath|null;
    PathOp:{INTERSECT:object;DIFFERENCE:object;UNION:object};
    FillType:{WINDING:object;EVENODD:object};
    StrokeCap:{BUTT:object;ROUND:object;SQUARE:object};
    StrokeJoin:{MITER:object;ROUND:object;BEVEL:object};
    MOVE_VERB:number;LINE_VERB:number;QUAD_VERB:number;CONIC_VERB:number;CUBIC_VERB:number;CLOSE_VERB:number;
  }
  export default function init(options:{wasmBinary:Uint8Array}):Promise<PathKit>;
}
declare module 'pathkit-wasm/bin/pathkit.wasm' {
  const wasmBinary:Uint8Array;
  export default wasmBinary;
}
