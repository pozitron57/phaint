# Using Phaint

[Русский](GUIDE.ru.md) · [Keyboard cheat sheet](keyboard.svg) · [README](../README.md)

## Install on a Mac

Download the universal DMG, open it and drag **Phaint** onto **Applications**. Eject the disk image and launch Phaint from Applications. The same download runs natively on Apple silicon and Intel Macs with macOS 13 Ventura or later. A mouse or trackpad works too. Pen pressure was tested with a Wacom CTL-672. [GitHub Releases](https://github.com/pozitron57/phaint/releases/latest)

On first launch, choose **English** or **Русский**. To change the language for all windows, open **Phaint → Settings…** (**⌘,**), choose a language and click **Save**.

The release uses an ad-hoc signature and has no Apple notarization. If macOS blocks the first launch and you trust this download, try opening Phaint once, then go to **System Settings → Privacy & Security → Open Anyway** and confirm. Managed Macs may restrict this option. [Apple’s first-launch instructions](https://support.apple.com/en-us/102445)

## Draw a diagram during a lesson

1. Press **C**. Start where the vertical arrow should end and drag down and right to the tip of the horizontal arrow. Phaint draws both axes in one gesture.
2. Press **S** and drag sideways to draw a sine wave, or **P** for a parabola. For a parabola, drag between its endpoints, lift the pen, then drag again to set the bend.
3. Press **D** to write labels by hand. **Q**, **W** and **E** choose blue, green and red. **4** selects the highlighter. **Z** undoes the last change and **Y** redoes it.
4. Hold **Space** and move the pointer to pan. Pinch the trackpad or hold **Control** while scrolling to zoom. **0** resets the zoom and rotation.

| Key | What it draws |
| --- | --- |
| L / A / Shift+A | Straight line, arrow or double-ended arrow. Hold Shift while dragging for 15° increments. |
| O | Circle from its centre. Hold Shift during the drag for an ellipse. |
| R | Drag between opposite corners to draw a rectangle. Hold Shift for a square. Use **B** to change line width, corner rounding and fill, including on a selected rectangle. |
| H / Shift+H | Draw an isotherm or adiabat on the last axes drawn with **C**. Press **Esc** before touching down to draw freely. |
| 1 / 2 / 3 | A solid, dashed or dotted stroke. F1 and F2 change the width. |
| ⌘⇧E | Eraser. Undo restores a whole erasing gesture. To erase parts of imported SVGs, raster images and PDF pages, enable the option in **B** or click the matching button below the eraser. |

For handwritten labels, press **F** for the **Fountain pen** and **B** for its settings. Try writing a lowercase “u” and “o” with steady pressure. **Nib slant** sets the direction of the broadest stroke in degrees left or right of straight down. Adjust the slider to match your handwriting.

Use the two handles under **Broad stroke** to set the width at light and firm pressure. **Thin stroke** sets the width of a cross stroke as a percentage of the broad stroke at the same pressure. For example, with a range of 2–10 and a thin stroke of 20%, cross strokes range from 0.4 to 2.

The three rows show the same handwriting at light, medium and firm pressure. Watch the middle row as you adjust **Nib firmness**. A soft nib brings it closer to the bottom row, a firm nib closer to the top. Bring the two width handles together to keep stroke widths steady as pressure changes. Use **D** for the regular pen. Its preview shows how width changes as pressure increases.

**Restore defaults** restores the writing settings of the active pen. The regular pen starts at 1.4–6 with 39% smoothing. The fountain pen starts at 2.2–9, with thin strokes at 18% of the broad width, a 15° left slant and 41% smoothing. Each pen keeps its own settings between sessions.

## Hyperbolas and the Carnot cycle

Draw axes with **C** or select existing axes with **X**. In **X**, drag the orange squares near the origin to extend either axis in the negative direction. Drag a square back to the origin to remove that extension.

Press **H** and hover in any of the four quadrants. Touch down to set the start of the faint hyperbola and trace the curve to the desired endpoint. Hold **Option** as you touch down to start between grid points.

In **X**, drag the yellow square on the angle bisector. In the first quadrant, the upper endpoint slides horizontally and the right endpoint slides vertically. Dashed lines show which y- and x-coordinates stay fixed. Drag the endpoint squares to change these limits. Drag the yellow square across either axis to reflect the branch or through the origin to move it to the opposite quadrant.

For a Carnot cycle, draw two isotherms in the first quadrant. Press **Shift+H** and connect the isotherms with two adiabats. The endpoint snaps to a nearby intersection and the circle turns yellow. Use **X** to drag the ends of the isotherms to the intersections.

## Adjust the board

**Tab** cycles through your drawing colors in order. Open **⌘, → Tab colors** to change a swatch, add or remove colors, or move them up and down. Click **Save** to apply the list. **Shift+Tab** opens the full palette.

Press **X** and drag from empty space to select several objects. From a drawing tool, **⌘-drag** selects an object and starts moving it with the first movement of the pen. In **X**, **⌘-click** adds or removes an object. Hold **⌘** and drag from an unselected object to add it and move the combined selection in the same gesture.

Hold **⌘+Option** to draw a box starting anywhere, including over an object or handle. It removes the selected objects fully inside it. If all enclosed objects are unselected, it adds them. Pressing **X** again keeps the selection active.

**⌘G** groups the selection. **⌘⇧G** removes one group level or splits a selected SVG text label into letters. Clear the selection and click a letter to edit it individually. **Tab** changes solid fills and strokes throughout the selection in one undo step. Drag imported SVG text and artwork freely, or hold **Option** to snap to the grid.

Drag inside the selection to move it, use a corner to resize or flip it, and drag the round handle to rotate. For a small selection, click the round handle to show or hide the rotation centre. The arrow keys nudge selected objects. When the selection is empty, they pan the canvas. The coloured handles adjust shape parameters, such as the period of a sine wave. Press **B** for the current tool or selection settings.

**G** shows or hides the grid. **Shift+G** opens grid spacing, grid snapping and image snapping. A hidden grid can still snap. Option temporarily reverses grid snapping while drawing a shape. Press **V** to paste a clipboard image at the pointer, or **Option+V** for exact placement. Use **⌘C / ⌘V** to copy and paste selected objects.

**⌘⇧V** makes room between parts of a lesson. Touch the canvas and drag vertically to move objects entirely below that point. **N** or **Shift+B** toggles the toolbar independently of the tool settings in **B**. **⌘,** opens the searchable shortcut editor. Select an assignment, press your preferred keys and click **Save**. Shortcuts follow physical key positions in any keyboard layout. The **Keyboard map** tab shows the default shortcuts. Click the map to enlarge it.

## Save and share

- **⌘O** opens an SVG, image or PDF. An image or the widest PDF page fills 80% of the window width at the usual grid spacing. Use **X** to move, rotate or resize individual PDF pages. External SVG paths can be edited separately. Some elements, including filter effects and complex groups, stay together as vector artwork. Embed external images in the SVG before opening it.
- **⌘S** saves the board as an editable SVG with pen pressure and shape parameters. With an active selection it saves those objects to a separate SVG. Press **Esc** first to save the whole board.
- A new SVG has a transparent background. Select **Save white background** when saving for the first time, or use **⌘⇧S** to change it later. The same checkbox is available when exporting an SVG or saving a selection.
- **⌘S** and **⌘⇧S** save as SVG 1.1 by default. To switch to 2.0, open **Settings** with **⌘,**, set **SVG version when saving** to **2.0** and click **Save**. The export dialog remembers its own SVG version.
- **⌘E** exports the selection or the whole board as SVG, PDF, PNG or JPG. The dialog includes grid and compression options. When you reopen a compressed SVG from Phaint, **X** selects individual paths and **G** toggles the grid at its original spacing. For an annotated PDF, choose the original page layout to keep the pages and their vector content.
- **⌘T** opens a separate canvas. Each window keeps its own undo history and crash recovery. After an interruption, reopen Phaint and accept the recovery prompt.

## Build from source

On macOS, install Node.js 22.18 or later with npm and the Xcode Command Line Tools. Install the dependencies and launch Phaint from the repository root.

```sh
npm ci
npm start
```

`npm run dmg` creates the universal DMG in `release/<version>/`. To check a build, run `npm run typecheck`, `npm test` and `npm run e2e`.

Phaint is distributed under the GNU Affero General Public License, version 3 or any later version. Each release links to its matching source. The Mac app includes third-party notices in `Contents/Resources/Licenses`. The bundled MuPDF 1.28.6 source includes the WebAssembly build scripts in `platform/wasm`. [Phaint license](../LICENSE) · [MuPDF source and submodules](https://github.com/ArtifexSoftware/mupdf/tree/1.28.6)

## Add a language

1. From the repository root, copy `src/locales/en.json` into the same directory using the new language code, such as `fr.json` or `pt-BR.json`. Set `name` to the language’s own name, such as `Français`. The next build adds it to the first-launch dialog and Settings.
2. Translate each value in `messages` and keep the keys. For example, `file.saved` could read `«{name}» enregistré`. Keep the placeholder names and braces. You can change the order of words and placeholders.
3. Run `npm run check:locales`. It reports the language and key for missing, empty or extra entries and for placeholder errors. To find text that may still be in English, run the command below with your language code in place of `fr`. Review the matches by hand. Format names and keyboard shortcuts may legitimately match.

   ```sh
   node -e 'const en = require("./src/locales/en.json").messages;
   for (const [key, text] of Object.entries(require("./src/locales/fr.json").messages))
     if (text === en[key]) console.log(key, text)'
   ```

4. Run `npm start`, select the language in **⌘,** and save a drawing. Check the menu wording and the filename in the save notification. Run `npm run keyboard` to regenerate the keyboard cheat sheets and check their layout.
