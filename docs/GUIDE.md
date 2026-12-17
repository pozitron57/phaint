# Using Phaint

[Русский](GUIDE.ru.md) · [Keyboard cheat sheet](keyboard.svg) · [About Phaint](../README.md)

## First launch

Open the downloaded **Phaint.dmg**, drag **Phaint** into **Applications**, then launch it from that folder. If macOS can’t verify the developer and you trust your copy, go to **System Settings → Privacy & Security → Open Anyway** and confirm. [Apple’s instructions](https://support.apple.com/en-us/102445)

Choose your language, press **D** and draw your first line with a pen or mouse. You can choose tools from the toolbar or use their keyboard shortcuts.

| Key | What it does |
| --- | --- |
| **N** | Show or hide the toolbar. **Shift+B** does the same. |
| **B** | Open or close the settings for the current tool. If you have a shape selected, you can adjust it here. |
| **⌘,** (Command and comma) | Open **Phaint → Settings…** to change the language, reassign shortcuts or view the **Keyboard map**. Click **Save** to apply your changes. |
| **Z** / **Y** | Undo / redo. |
| **Tab** / **Shift+Tab** | Cycle to the next color / open the palette. **Q** selects blue, **W** green and **E** red. |
| **F1** / **F2** | Make the stroke thinner / thicker. Press **1** for a solid line, **2** for dashes or **3** for dots. |
| **Space** | Hold and drag to pan the canvas. Pinch the trackpad to zoom. Press **0** to return to 100% zoom and clear the rotation. |
| **G** / **Shift+G** | Show or hide the grid / adjust grid spacing and snapping. Snapping works even when the grid is hidden. Hold **Option** while drawing a shape to temporarily reverse the snap setting. |
| **V** / **Option+V** | Paste an image from the clipboard at the pointer. Use **Option+V** to place it exactly there without snapping. |
| **⌘S** | Save the drawing as an SVG. If you have objects selected, only those objects are saved. To save the whole canvas, press **Esc** first to clear the selection. |

## Tools

When you draw a shape, the first point snaps immediately. The shape follows the pen smoothly as you drag. Pause for 0.2 seconds to preview where it will snap. Start moving again to keep adjusting the shape. You can also lift the pen without pausing. The shape snaps as you lift.

### Selection — X

Press **X** and drag an object to move it, or drag from an empty spot to select several objects. To start a box on an object or handle, press **Option+X**, release the keys and drag. The box selects everything fully inside it. Press **X** to move the selection.

While drawing, hold **⌘** and drag an object to move it. **⌘+Option-drag** starts a box anywhere. If the box fully encloses any selected objects, it removes them from the selection. Otherwise it adds the enclosed objects. In the selection tool, **⌘-click** adds or removes one object. **Esc** clears the selection.

Drag inside the box to move the selection, drag a **white corner square** to resize it, or drag the **circle above the box** to rotate it. To see the colored handles on a line, arrow or graph, select that shape on its own.

Use **⌘C** to copy selected objects and **⌘V** to paste them. **⌘G** groups them and **⌘+Shift+G** removes one level of grouping. **Delete** removes the selected objects.

### Pen — D

Use the pen to write freehand. On a drawing tablet, pressing harder makes the stroke thicker. Press **B** and use the two slider handles to set the widths at light and firm pressure. Bring the handles together for a constant width.

### Fountain pen — F

Stroke width depends on both pressure and direction. Press **B** to adjust **Broad stroke**, **Thin stroke** and **Nib slant**. The three samples at the bottom show the result at light, medium and firm pressure.

For cursive writing, turn on **Calligraphy** below the samples. The nib narrows sooner on turns, leaving more space inside small loops. Clear the checkbox to return to your usual pen. Each mode remembers its own settings. **Reset nib** affects only the current mode.

### Highlighter — 4

Drag over text or a drawing to highlight it. Hold **Shift** for a straight stroke. Press **B** to adjust width and opacity. Touch a highlighter stroke with the eraser to remove the whole stroke.

### Eraser — ⌘+Shift+E

Drag over the part of a line you want to erase. **Z** restores everything erased in one pass. To edit imported artwork, press **B** and enable **Erase SVGs, images and PDF pages**.

### Line — L

Drag from one endpoint to the other. Hold **Shift** to constrain the angle to 15° increments. To move one end later, select the line with **X** and drag the orange square at that end.

To connect two rectangles drawn with **R**, hover over the midpoint of one side and drag to the midpoint of a side on the other rectangle. A yellow dot marks the snap point. You can also snap to the top, bottom, left or right edge of a circle or ellipse drawn with **O**. This works for lines and arrows, including when you drag an endpoint with **X**. By default, holding **Option** turns snapping off.

### Arrow — A

Start at the tail and lift the pen where you want the arrowhead. **Shift+A** selects a double-headed arrow. Press **B** to adjust the shape, length and width of the arrowhead. With **X**, drag either the tip or the square at the base of the arrowhead to move that end. **Ctrl+A** moves a single arrowhead to the opposite end.

### Bézier curve — Ctrl with a line or arrow

Draw a line or an arrow. Hold **Ctrl**, touch the canvas and drag to bend the line. Touch down again with **Ctrl** held to add a second control point. To adjust the curve later, select it with **X** and drag the orange squares. Right-click a control point to remove it.

### Circle and ellipse — O

For a circle, drag from the center to the edge. For an ellipse, hold **Shift** and drag from the center to a corner of the imaginary rectangle that encloses it.

By default, the center snaps to grid intersections and the midpoints of cell edges. When you pause or lift the pen, the radius rounds to the nearest half cell, so you can draw a pulley three cells across. For an ellipse, each radius snaps independently.

Hold **Option** after touching down to adjust the size freely. To place the center anywhere, hold **Option** as you touch down. Release **Option** and the point closest to a grid line snaps to it. The center stays put.

### Rectangle — R

Drag from one corner to the opposite corner. Hold **Shift** for a square. Press **B** to round the corners or fill the rectangle with the line color.

The first corner sets the position. Width and height round to whole cells when you pause or lift the pen.

- **Weight and string.** Start at a grid intersection and draw a weight one cell tall. Use **L** to draw the string from the midpoint of the short side.
- **Resistor.** For a horizontal wire, start half a cell above the wire, midway along a vertical cell edge. With the yellow dot visible, drag two cells right and one cell down. The ends of the resistor meet the wire at grid intersections. For a vertical wire, start half a cell to its left.

In **Shift+G**, you can set **L**, **A**, **R** and **O** to snap to the midpoints of cell edges, cell centers or both. Only midpoints are enabled by default. Clear both boxes to snap only to intersections on an empty grid.

### Coordinate axes — C

Start where you want the tip of the vertical axis and drag down and right to the tip of the horizontal axis. With **X**, drag the squares at the bases of the arrowheads to change the length of each axis. To extend an axis in the negative direction, drag its orange square away from the origin. Drag it back to the origin to remove the extension.

### Sine wave — S

Drag horizontally to the end of the section you want to draw. With **X**, drag the orange square on the first crest to change the amplitude, the square on the midline to change the period, or the square below the end of the curve to change the number of cycles. Drag the amplitude handle across the midline to flip the wave.

### Parabola — P

Drag from one endpoint of the arc to the other and lift the pen. Touch down again to set the bend, then lift. Hold **Shift** to keep the endpoints level. To adjust the bend later, use **X** and drag the orange square.

### Hyperbola (isotherm) — H

Draw axes with **C** or select existing axes with **X**. Press **H**, hover in the quadrant you want and trace the highlighted branch from the start to the end of the section you want to draw. To draw independently of the axes, press **Esc** before touching down.

With **X**, drag the endpoint squares to shorten or extend the arc. Drag the **yellow square** along the dashed line away from the origin to move the branch farther from the axes, or back toward the origin to bring it closer. In the first quadrant, the upper endpoint slides horizontally and the right endpoint slides vertically. Drag the yellow square across an axis to reflect the branch.

### Adiabat — Shift+H

Trace an arc on the axes as you would for an isotherm. Press **B** to choose the exponent γ, for example **7/5** or **5/3**. To connect two isotherms, start on the first and trace the adiabat until it meets the second. A yellow circle shows when the endpoint snaps to the intersection. With **X**, drag the yellow square to move the adiabat or the endpoint squares to change where the arc starts and ends.

### Insert vertical space — ⌘+Shift+V

Touch the canvas where you want a gap and drag down. Everything entirely below that point moves together, including PDF pages. Drag up to narrow the gap.

## Images, files and export

- **⌘O** opens an SVG, image or PDF. Use the same tools to write and draw on PDF pages. **⌘T** opens another canvas in a separate window.
- A new SVG has a transparent background. For a white background, select **Save white background** the first time you save. Use **⌘+Shift+S** to change this choice later. The same checkbox is available when exporting an SVG or saving a selection.
- **⌘E** exports the whole drawing or the selection as SVG, PDF, PNG or JPG. To save an annotated PDF with its original page breaks, choose **PDF → Original pages**.
- For drawings with screenshots, **⌘E → SVG** or **PDF** shows two sliders under **Embedded images**. Try **1200 px** on the longest side and **80%** quality for text. The image keeps its size on the canvas. For small subscripts or diagrams, raise the limit or choose **Original**.
- **Auto** links each slider to the overall compression level. **Lossless** applies to encoding after resizing. Choose **Original** and **Lossless** to keep every pixel. A regular **⌘S** always preserves full resolution and exact pen data.
