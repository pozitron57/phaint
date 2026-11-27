// Точка входа рендерера: читает настройки и запускает приложение.
import { setLanguage } from './core/language.ts';
import { chooseBrowserLanguage } from './files/browser.ts';
import { App } from './app.ts';
import { mergeSettings, type SharedSettings } from './core/settings.ts';
import { installDebug } from './debug.ts';
import { getPlatform } from './platform.ts';

async function start(): Promise<void> {
  const platform = getPlatform();
  let app:App|undefined;
  const latest:SharedSettings={};
  platform.onSharedSettings(value => {
    Object.assign(latest,value);
    if(app && value.startFullscreen!==undefined){
      app.settings.startFullscreen=value.startFullscreen;
      app.shortcuts.syncStartFullscreen();
    }
    if(app && value.language)app.changeLanguage(value.language);
    if(app && value.svgVersion)app.settings.svgVersion=value.svgVersion;
  });
  const settings=mergeSettings(await platform.loadSettings().catch(() => null));
  if (!settings.language && !platform.native) {
    latest.language=settings.language=await chooseBrowserLanguage();
    await platform.saveSettings(settings,{language:settings.language});
  }
  settings.language=latest.language ?? settings.language ?? 'ru';
  settings.startFullscreen=latest.startFullscreen ?? settings.startFullscreen;
  settings.svgVersion=latest.svgVersion ?? settings.svgVersion;
  setLanguage(settings.language);document.documentElement.lang=settings.language;
  app = new App(platform, settings);
  await app.files.ready;
  installDebug(app);
}

void start();
