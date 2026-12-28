# Using Phaint

[Русский](GUIDE.ru.md) · [Keyboard cheat sheet](keyboard.svg) · [About Phaint](../README.md)

## First launch

Open the downloaded **Phaint.dmg**, drag **Phaint** into **Applications**, then launch it from that folder. If macOS can’t verify the developer and you trust your copy, go to **System Settings → Privacy & Security → Open Anyway** and confirm. [Apple’s instructions](https://support.apple.com/en-us/102445)

Choose your language, press **D** and draw your first line with a pen or mouse. Use the toolbar or the default shortcuts below. They work with any keyboard layout. **⌘** means Command, **⌥** Option (Alt), **⌃** Control (Ctrl) and **⇧** Shift.

| Key | What it does |
| --- | --- |
| **N** | Show or hide the toolbar. **Shift+B** does the same. |
| **B** | Open or close the settings for the current tool. If you have a shape selected, you can adjust it here. |
| **⌘,** | Open **Phaint → Settings…** to change the language, reassign shortcuts and gesture modifiers, edit **Tab colors** or view the **Keyboard map**. Click **Save** to apply your changes. |
| **Z** / **Y** | Undo / redo. **Esc** cancels a gesture, text recognition or file processing. |
| **Tab** / **Shift+Tab** | Cycle to the next color / open the palette. **Q** selects blue, **W** green and **E** red. |
| **F1** / **F2** | Make the stroke thinner / thicker. Press **1** for a solid line, **2** for dashes or **3** for dots. **Shift+2** cycles backward through the styles. |
| **F5** | Remember the color and line style for each tool. Press again to return to shared settings. |
| **Space** | Hold and move the pointer without clicking to pan. With nothing selected, the arrow keys pan and **⌘←** / **⌘→** rotate the canvas by 22.5°. |
| **−** / **=** | Zoom out / in. You can also pinch the trackpad or hold **Ctrl** and scroll. **0** resets zoom to 100% and clears rotation. **F11** toggles full screen. |
| **G** / **Shift+G** | Show or hide the grid / adjust grid spacing and snapping. Snapping works even when the grid is hidden. Hold **Option** while drawing a shape to temporarily reverse the snap setting. |
| **V** / **Option+V** | Paste an image from the clipboard. **V** snaps to nearby images and the grid. **Option+V** places the top left corner exactly at the pointer. |
| **⌘S** | Save the drawing. New drawings default to **.phaint**. If anything is selected, only the selection is saved in a separate SVG or SVGZ. Press **Esc** first to save the whole drawing. |
| **⌘E** | Export the selection or the whole drawing as SVG, SVGZ, PDF, PNG or JPG. |

In **⌘, → Keyboard map**, choose modifiers to see their shortcuts. The map reflects your selection and unsaved key assignments. For example, by default **⌘→** moves a selection two grid cells to the right. With nothing selected, it rotates the view.

Click **Gestures** for the current tool or pick another tool from the list. Click a gesture to see how it works.

## Tools

With snapping enabled, the first point snaps immediately. In **L, A, O, R, C, P**, the other end follows the pen and snaps when you pause for 0.2 seconds or lift the pen. For sine waves and free curves drawn with **H** or **Shift+H**, only the first point snaps to the grid.

### Selection — X

Press **X** and drag an object to move it, or drag from an empty spot to select several objects. To start a box on an object or handle, press **Option+X**, release the keys and drag. The box selects everything fully inside it. Press **X** to move the selection.

In any drawing tool, hold **⌘** before touching an object to switch to **X** and move it immediately. If you move a single object while using the pen **D**, you can resume writing as soon as you lift the pen. Clicking without moving, dragging a group or drawing a selection box keeps **X** active.

In **X**, **⌘-click** adds or removes one object. **⌘+Option-drag** starts a box anywhere. If the box fully encloses any selected objects, it removes them from the selection. Otherwise it adds the enclosed objects. **⌘A** selects everything, **Esc** clears the selection.

Drag inside the box to move the selection. **Option** releases shapes and images from snapping and enables grid snapping for imported SVG objects. To see the colored handles on a shape, select it on its own.

| Action | How to do it |
| --- | --- |
| Resize or flip | Drag a white corner horizontally. Hold **Shift** to change the proportions or **Ctrl** to resize from the center. Drag past the opposite edge to flip. Press **B** to turn off **Preserve line width**. |
| Rotate | Drag the circle above the box. Hold **Shift** for 15° increments. Drag the cross to move the center of rotation. Hold **Option** to keep it from snapping to the box. If the cross is hidden, click the circle. |
| Rotate by keyboard | **[** / **]** for 90°, **,** / **.** for 15°, **Shift+,** / **Shift+.** for 1°. |
| Nudge with the arrow keys | Each press moves ⅕ of a cell. Hold **Ctrl** for ½ cell, **⌘** or **Shift** for 2 cells, or **Option** for 1 screen pixel. One Undo reverses the entire move while the key was held. |
| Change appearance | Pick a color, press **1**, **2** or **3** for line style, or **F1** / **F2** for stroke width. |
| Change stacking order | **Ctrl+F** brings the selection to the front, **Ctrl+B** sends it to the back. Add **Shift** to move past the nearest overlapping object. |
| Group | **⌘G** creates a group. **⌘+Shift+G** removes one level of grouping or splits a single SVG text object into letters. |
| Copy or delete | **⌘C** copies, **⌘X** cuts and **⌘V** pastes at the pointer, even in another window. **Delete** removes the selection. |
| Copy text from an image | Select one raster image and press **Ctrl+C** or choose **Recognize and Copy Text** in **B**. Phaint recognizes Russian and English text locally on your Mac and copies it without the opening problem number. |

**Width in B.** When the selection includes handwriting, the slider scales all selected strokes, including shapes and highlighter marks. Return to 100% to restore the original widths while keeping changes to color, dash style and position. A new selection, F1/F2, Undo or Redo sets a new baseline. Without handwriting, the slider shows width in canvas units.

### Pen — D

Write freehand. Press **B** and set the widths at light and firm pressure with the two slider handles or enter the values directly. Bring the handles together for a constant width.

The pen reaches minimum width at 10% pressure or less and maximum width at 90% or more. A soft pen thickens early, a firm pen thickens late, and the middle setting gives an even increase.

The three rows below **Pen firmness** show the same handwritten formula at light, medium and firm pressure. The number next to the slider shows the width of the middle row at 50% pressure. It changes in equal steps across the slider. The top and bottom rows show the width limits. To match the samples, set **End taper** and **Thin fast strokes** to 0%.

### Fountain pen — F

Stroke width depends on both pressure and direction. Press **B** to adjust **Broad stroke**, **Thin stroke** and **Nib slant**. The three samples at the bottom show the result at light, medium and firm pressure.

**Nib firmness** works like pen firmness in D. The number next to the slider shows the broad stroke width at 50% pressure. The nib narrows on turns, leaving space inside small loops. **Restore defaults** sets the broad stroke to 2.2–5.6, the thin stroke to 20%, firmness to 0.16, slant to 20° left and smoothing to 51%. It keeps your color and stroke pattern.

### Highlighter — 4

Drag over text or a drawing. A stroke stays the same shade where it crosses itself. Hold **Shift** for a straight stroke in 15° increments. Press **B** to adjust width and opacity. Touch a highlighter stroke with the eraser to remove the whole stroke.

### Eraser — ⌘+Shift+E

Drag over the part of a line you want to erase. **Z** restores everything erased in one pass. To erase imported artwork, click the button below the eraser or press **B** and enable **Erase SVGs, images and PDF pages**.

### Line — L

Drag from one endpoint to the other. Hold **Shift** to constrain the angle to 15° increments. To move one end later, select the line with **X** and drag the orange square at that end.

To connect two rectangles drawn with **R**, drag from the midpoint of one side to the midpoint of a side on the other rectangle. In **L** and **A**, the yellow dot stays hidden while you hover. Pause for 0.2 seconds while drawing to see where the endpoint snaps. You can also snap to the top, bottom, left or right edge of a circle or ellipse drawn with **O**. Snapping also works when you drag an endpoint with **X**. By default, holding **Option** turns snapping off.

### Arrow — A

Start at the tail and lift the pen where you want the arrowhead. **Shift+A** selects a double-headed arrow. Press **B** to adjust the shape, length and width of the arrowhead. For a selected or newly drawn arrow or pair of axes, use **Shift+F1/F2** for head width and **Ctrl+F1/F2** or **Ctrl+,** / **Ctrl+.** for length.

With **X**, drag either the tip or the square at the base of the arrowhead. Select one line or arrow and press **A** to cycle through heads at the end, start, both ends or neither end. **Shift+A** cycles backward, **Ctrl+A** moves a single head to the opposite end and **L** removes the heads while keeping the curve.

### Bézier curve — Ctrl with a line or arrow

Draw a line or arrow, or select one with **X**. Hold **Ctrl**, touch the canvas and drag to bend the line. Touch down again with **Ctrl** held to add a second control point. In **X**, drag the orange squares without holding any keys. Right-click a control point to remove it. Removing the last one straightens the line.

### Circle and ellipse — O

For a circle, drag from the center to the edge. For an ellipse, hold **Shift** and drag from the center to a corner of the imaginary rectangle that encloses it.

By default, the center snaps to grid intersections and the midpoints of cell edges. When you pause or lift the pen, the radius rounds to the nearest half cell, so you can draw a pulley three cells across. For an ellipse, each radius snaps independently.

Hold **Option** after touching down to adjust the size freely. To place the center anywhere, hold **Option** as you touch down. Release **Option** and the point closest to a grid line snaps to it. The center stays put.

### Rectangle — R

Drag from one corner to the opposite corner. Hold **Shift** for a square. Press **B** to round the corners or fill the rectangle with the line color.

If the first corner snaps to the grid, width and height round to whole cells.

- **Weight and string.** Start at a grid intersection and draw a weight one cell tall. Use **L** to draw the string from the midpoint of the short side.
- **Resistor.** For a horizontal wire, start half a cell above the wire, midway along a vertical cell edge. With the yellow dot visible, drag two cells right and one cell down. The ends of the resistor meet the wire at grid intersections. For a vertical wire, start half a cell to its left.

In **Shift+G**, you can set **L**, **A**, **R** and **O** to snap to the midpoints of cell edges, cell centers or both. Only midpoints are enabled by default. Clear both boxes to snap only to intersections on an empty grid.

### Coordinate axes — C

Start where you want the tip of the vertical axis and drag down and right to the tip of the horizontal axis. With **X**, drag the squares at the bases of the arrowheads to change the length of each axis. To extend an axis in the negative direction, drag its orange square away from the origin. Drag it back to the origin to remove the extension.

### Sine wave — S

Drag horizontally to the end of the section you want to draw. Press **B** to set amplitude and period. With **X**, drag the orange square on the first crest to change the amplitude, the square on the midline to change the period, or the square below the end of the curve to change the number of cycles. Drag the amplitude handle across the midline to flip the wave.

### Parabola — P

To draw the path of an object launched horizontally, hold **Shift** and drag from the vertex to the landing point. Lift the pen to finish the arc.

To set the bend yourself, drag between the endpoints and lift the pen without holding **Shift**. Drag again to set the bend. Hold **Shift** during this second gesture to level the endpoints. Press **Esc** between gestures to cancel the arc.

In both modes, the endpoints snap to grid intersections. Hold **Option** after touching down to toggle snapping for just the second endpoint. To adjust the bend later, use **X** and drag the orange square.

### Hyperbola (isotherm) — H

Draw axes with **C** or select existing axes with **X**. Press **H**, hover in the quadrant you want and trace the highlighted branch. To draw without axes, close any open panels and press **Esc** before touching down. On a free hyperbola or adiabat, the drag direction determines the quadrant. Drag down and right for the first quadrant.

With **X**, drag the endpoint squares to shorten or extend the arc. Drag the **yellow square** along the dashed line away from the origin to move the branch farther from the axes, or back toward the origin to bring it closer. In the first quadrant, the upper endpoint slides horizontally and the right endpoint slides vertically. Drag the yellow square across an axis to reflect the branch.

### Adiabat — Shift+H

Trace an arc on the axes as you would for an isotherm. Press **B** to choose the exponent γ, for example **7/5** or **5/3**. To connect two isotherms, start on the first and trace the adiabat until it meets the second. A yellow circle shows when the endpoint snaps to the intersection. With **X**, drag the yellow square to move the adiabat or the endpoint squares to change where the arc starts and ends.

### Insert vertical space — ⌘+Shift+V

Touch the canvas where you want a gap and drag down. Everything entirely below that point moves together, including PDF pages. Drag up to narrow the gap. You can scroll while dragging. **Esc** cancels the move.

## Files and windows

- **⌘O** opens a Phaint file, SVG, SVGZ, image or PDF. **⌘R** opens your last working file, even after restarting Phaint.
- When opening a PDF, choose **As screenshots** to write on whole pages or **As originals** to edit individual lines, labels and images where possible.
- **⌘T** creates a canvas in a new window, **⌘N** in the current window. **⌘W** closes the window, **⌘Q** quits Phaint.
- **⌘+\`** switches to the next Phaint window and **⌘+Shift+\`** to the previous one, including in full screen.
- Opening a file from Finder or another Phaint window brings its existing window to the front. To reload it from disk, use **⌘O** in its own window. Reloading clears the undo history.

**To keep editing later**, clear the selection and press **⌘S**. Phaint saves the entire drawing, including pressure data and shape settings. Existing working files keep their format. New drawings, imported images and PDFs default to **.phaint**. Use **⌘+Shift+S** to choose **.phaint**, **SVG** or **SVGZ**. SVG and SVGZ backgrounds are transparent by default. For white, check **Save white background**.

Phaint 0.8.9 and later use **.phaint v3** exclusively. To move a v2 drawing, open it in Phaint 0.8.8. Clear the selection and press **⌘+Shift+S** to save the whole drawing as **SVG** or **SVGZ**. Open that copy in the new version and save it as **.phaint**.

With a selection, **⌘S** and **⌘+Shift+S** export only the selected objects to a separate SVG or SVGZ. Like copies exported with **⌘E**, this file omits the Phaint data needed to restore pen pressure and shape settings. Your working file stays unchanged.

## Export — ⌘E

Select the objects you want or press **Esc** to clear the selection. Then press **⌘E**. The **≈** symbol at the bottom of the window marks an estimated file size. After export, press **F12** for the exact size. To include the grid, show it on the canvas with **G** before exporting and check **Include grid**.

| Format | What to choose |
| --- | --- |
| SVG / SVGZ | **Optimize SVG (SVGO)** shortens the markup. **Save as SVGZ** compresses the file further without losing quality. The viewer must support SVGZ. |
| PDF | For annotated PDFs, choose **Original pages** to keep the page breaks and omit the grid. **One long page** also includes notes outside the pages. |
| PNG / JPG | Set the width in pixels. Phaint calculates the height and uses a white background. PNG compression affects file size and writing time. Lower JPG quality reduces file size and may obscure details. |

For SVG, SVGZ and PDF, additional controls depend on what the drawing or selection contains.

- Under **Pen**, choose **Pen pressure** to keep width variations in **D** and **F** strokes. Try **Average per stroke** or **Fixed for all** for a smaller file. Increasing **Bézier tolerance** usually reduces the point count and may smooth out details. Zero keeps every point.
- Under **Images**, try **Automatic (balanced)** for screenshots. With **Longest side** set to **Auto**, text keeps its resolution and photos may shrink. For dark text on white, try **Black and white, 1 bit** and zoom in to check small characters. **Original** keeps the source pixels and colors.
