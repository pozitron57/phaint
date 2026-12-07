// У скрытого окна нет системного указателя или фокуса. Задаём их для
// сценария stationary-cursor, остальной путь проходит через настоящие IPC и Chromium.
const { app, screen } = require('electron');
const { existsSync } = require('node:fs');
const { join } = require('node:path');

app.once('browser-window-created', (_event, win) => {
  const contents = win.webContents;
  win.isFocused = contents.isFocused = () => true;
  const nativePath = join(__dirname, '../dist/phaint_native.node');
  if (existsSync(nativePath))
    require(nativePath).canRefreshCursor = handle => handle.equals(win.getNativeWindowHandle());
  screen.getCursorScreenPoint = () => {
    const bounds = win.getContentBounds();
    return { x: bounds.x + 240, y: bounds.y + 170 };
  };
  contents.on('cursor-changed', (_event, type, image) => {
    const cursor = type === 'custom' ? image.toDataURL() : type;
    void contents.executeJavaScript('window.testSystemCursor = ' + JSON.stringify(cursor));
  });
});
require('../dist/main.cjs');
