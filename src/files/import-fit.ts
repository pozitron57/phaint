// При открытии масштабируем объекты по ширине окна. Сетка остаётся в исходном масштабе.
export function importFit(sourceWidth:number,screenWidth:number,screenHeight:number){
  const width=screenWidth*.8;
  return {scale:width/sourceWidth,view:{scale:1,rotSteps:0,x:width/2,y:screenHeight/2-30}};
}
