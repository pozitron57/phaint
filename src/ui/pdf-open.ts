// Выбор способа импорта после получения PDF из файлового диалога.
import { t } from '../core/language.ts';
import { h } from './dom.ts';

export type PdfOpenMode = 'screenshots' | 'originals';

export function choosePdfMode(name:string):Promise<PdfOpenMode|null> {
  return new Promise(resolve=>{
    const title=h('h3',{id:'pdf-open-title'},t('pdf.openTitle'));
    const dialog=h('dialog',{class:'file-dialog pdf-open-dialog','aria-labelledby':title.id},title,h('p',null,name));
    const finish=(mode:PdfOpenMode|null)=>{dialog.close();dialog.remove();resolve(mode);};
    for(const mode of ['screenshots','originals'] as const){
      dialog.append(h('button',{class:'btn pdf-mode','data-mode':mode,onclick:()=>finish(mode)},
        h('strong',null,t(mode==='screenshots'?'pdf.screenshots':'pdf.originals')),
        h('span',null,t(mode==='screenshots'?'pdf.screenshotsHint':'pdf.originalsHint'))));
    }
    dialog.append(h('button',{class:'btn',onclick:()=>finish(null)},t('settings.cancel')));
    dialog.oncancel=e=>{e.preventDefault();finish(null);};
    document.body.append(dialog);dialog.showModal();
  });
}
