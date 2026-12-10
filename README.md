# Phaint

<img src="assets/icon.svg" width="64" height="64" alt="Phaint app icon">

[Русская версия](README.ru.md) · [Download for macOS](https://github.com/pozitron57/phaint/releases/latest)

Phaint (Paint for physics) is a vector whiteboard for online teaching. Inspired by MyPaint and Xournal++, it includes drawing tools for physics teachers.

https://github.com/user-attachments/assets/7017a1b9-11e9-455e-ad0d-e97039950ad6

- Write on an infinite canvas with a pressure-sensitive pen or fountain pen. Highlight text with a translucent marker. Use **⌘⇧V** to make room between notes by moving everything below the pen.
- Draw axes, straight lines, arrows, Bézier curves, circles, ellipses and rectangles with optional fill and rounded corners. Plot sine waves, parabolas and hyperbolas. On a pressure–volume diagram, draw isotherms and adiabats and snap their endpoints to intersections.
- Move, rotate, resize, recolor and group objects, including paths from imported SVGs. **⌘G** groups a selection. **⌘⇧G** ungroups it or splits an SVG text label into letters.
- Annotate and rearrange PDF pages, paste images and copy text from a selected image with **Ctrl+C**. To erase parts of an imported SVG, image or PDF page, enable the option under the eraser or in its tool settings. Both controls show the same setting.
- Adjust grid spacing and snapping. **F5** switches between shared and per-tool colors and line styles. In **⌘,** you can customize shortcuts, gesture modifiers, the **Tab** color cycle and fullscreen startup.
- Save an editable SVG or export the whole board or a selection to SVG, PDF, PNG or JPG. Choose the grid and compression at export. Each canvas window has its own undo history and crash recovery.

## Tools and selection

**N** toggles the toolbar. **B** independently toggles settings for the current tool or selection. Pressing the active tool's shortcut or clicking its button again keeps it selected.

The two pens have separate **Restore defaults** buttons in **B**. Adjust firmness to change how quickly the stroke widens with pressure. The fountain pen shows handwriting samples at three pressure levels.

| Tool | Width at light to firm pressure | Other defaults |
| --- | --- | --- |
| Pen (**D**) | 1.4–6 | 39% smoothing, 0% end taper and speed thinning, tip prediction off |
| Fountain pen (**F**) | 2.2–9 on broad strokes | Thin strokes at 18% of broad width, 15° left slant, 41% smoothing |

Hold **⌘** and drag from an object to select and move it from the first movement. In **X**, a stationary **⌘-click** adds or removes an object. Hold **⌘+Option** to start a selection box anywhere, including over an object or handle. It removes the selected objects fully inside it, or adds the enclosed objects if they were all unselected.

| Adding velocities | A wheel rolling without slipping |
| --- | --- |
| [![A vector diagram and calculations for crossing a river](docs/screenshots/relative-velocity.png)](docs/screenshots/relative-velocity.png) | [![Velocity vectors at four points on the rim of a wheel](docs/screenshots/rolling-wheel.png)](docs/screenshots/rolling-wheel.png) |

**Installation.** Phaint runs on Apple silicon and Intel Macs with macOS 13 Ventura or later.
Open the DMG and drag Phaint into Applications.
[Installation and user guide](docs/GUIDE.md)

![Default Mac shortcuts, with the drawing tools illustrated on their keys](docs/keyboard.svg)

[Add a language](docs/GUIDE.md#add-a-language)

[User guide](docs/GUIDE.md) · [Technical specification in Russian](docs/SPEC.md) · [AGPL-3.0-or-later](LICENSE)
