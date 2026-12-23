# Architectural CAD Assistant

From this folder, run `npm ci` and `npm run dev`. Open the local address Vite prints. The app opens with the included sample, a 6,400 × 4,700 mm room with seven wall paths and five furniture objects.

1. Confirm the drawing units and review the wall layers under **Import details**.
2. Select an object in the plan, 3D view, inspector, or draft quote. Check its source block and footprint, then confirm its category.
3. Enter manual INR rates or mark an item as client supplied or excluded. Confirm scale before exporting the draft CSV.

## CAD and 3D model exchange

**CAD to 3D.** Choose **Open CAD** and select a text DXF or DWG. Confirm drawing units and wall layers, then open **3D view** to inspect the schematic room and edit assumed heights. **Export schematic GLB** downloads the room in metres, with the model origin centred on the CAD drawing. It includes the current reviewed openings and simplified furniture.

The 3D sidebar groups controls under **Edit**, **Design** and **Library**. Click furniture to inspect its model dimensions in millimetres. Use **Apply size** for an exact width, height or depth, or enable **Scale handles** to resize it directly on its local axes. **Reset size** restores the original scale. Resizing changes the model and GLB while the CAD footprint and quote measurements stay sourced from the original drawing. Click a drawn upper cupboard to inspect its dimensions and open its elevation controls.

Choose **Suggest render views** below the viewport to rank cameras using framing and scene visibility. Select a thumbnail to apply its camera, then save the angle or render it through the usual controls.

DWG support uses [GNU LibreDWG](https://www.gnu.org/software/libredwg/) on the local Vite server. On another machine, install LibreDWG and set `LIBREDWG_DWGREAD` to the absolute path of `dwgread` in `.env.local`, then restart the server. On Windows the app also checks `.local-tools/libredwg-0.14/dwgread.exe`. A static-only deployment can open DXF and GLB/glTF. DWG conversion needs the local server. Converted model space goes through the same entity and layer checks as DXF. Import details report supported and skipped geometry from the converted DXF.

When LibreDWG drops a model-space AutoCAD Architecture door, the importer checks the original entity's saved vector preview. Supported planar door outlines and swing arcs return on the source layer. Import details reports recovered graphics and unresolved native objects. The recovery provides 2D vectors. Door height and other native AEC properties still need a separate source.

**3D model to CAD.** Open **Model to 2D** and choose **Open model**, **Use sample model**, or **Use current CAD room** after confirming the CAD scale. Select a GLB, or select one glTF with its local buffer and texture files. For native files, use the GLB/glTF export from the authoring app. [SketchUp export](https://help.sketchup.com/en/sketchup/working-gltf-files) · [3ds Max export](https://help.autodesk.com/cloudhelp/2026/ENU/3DSMax-Interoperability/files/GUID-5B4C8EC2-2230-4F9F-B3C6-48D9E347E37D.htm)

Check the measured extent, choose the up axis and plan rotation, then confirm scale and orientation. The floor plan slices the static meshes at the chosen height above the model base. Use **Show cut plane in 3D** to see its location. The top view and four elevations project model linework and feature edges, including hidden edges. **Export editable DXF** writes 2D model-space line entities in millimetres. Click a static mesh to move, turn or uniformly scale it. The drawing preview and DXF use the edited geometry. Export an edited GLB to keep the result. The sample model is the schematic GLB from the included CAD sample. Model assets are read in the browser, with limits of 100 MB, 500,000 static triangles, and 500,000 source line segments.

## Presentation sheet

Confirm scale and frame the room in **3D view**. Select either camera slot, enter a name, and choose **Save angle**. The sheet stores two views, and **Restore angle** recalls the selected pose. Open **Presentation sheet**, choose the saved view for the sheet, edit the title block and revision, then drag the views or labels into place. Focus an element and use the arrow keys to move it 1 mm on paper or Shift with an arrow key to move it 10 mm.

The browser saves the sheet layout, title block, and both cameras per CAD file. The PDF uses the drawing and current review settings for both views. The title block uses a Western European character set, and the 3D view requires WebGL.

Print the PDF on A3 landscape paper at **actual size (100%)**. The plan is vector artwork at 1:50. On the sample, the 6,400 mm dimension spans 128 mm on paper.

## Drawing figures and furnished kitchens

Open **Drawing figures** to review suggested plan and elevation areas. Select an outlined area or draw a new rectangle, assign a role, and link the related elevations. Confirm the drawing units and room height before choosing **Use plan for 3D**. The height field uses a linked ceiling dimension when the drawing provides one. The editable fallback is 3,048 mm. Figure roles, linked elevations, and the active plan are saved locally per file and unit selection. The active plan supplies geometry for 3D, presentation sheets and model export.

Select the overall floor plan and open **Rooms and details** to review labels and candidate detail plans that match the printed room dimensions. **Link detail** records the relationship for that drawing. The room and detail still open independently while their orientation and openings await alignment.

**Project rooms** puts those labels on the floor plan and tracks each room's drawing evidence. Select a room to open its linked detail or walk from its floor-plan label. After assigning all linked elevations to walls, use **Mark finalized** to record approval for that drawing in this browser. Changing the assignment or its orientation returns the room to review. A room with only a plan stays schematic.

Choose a plan or furniture layout in **Project rooms** and select **Open floor in 3D** to review the whole floor. The room list uses labels and CAD boundaries. Detected spaces without a clear label can be assigned a use. Recognised fixtures and furniture use editable schematic geometry based on their measured footprints and assumed heights. The object inspector shows the source block, layer, or inferred linework. Change the category there and use **Apply category to matching blocks** to reuse that correction in this drawing. The app saves the correction in this browser. Stair runs use detected treads and available up/down marks. Riser heights remain assumptions.

In **Project rooms**, choose one of the five shared **Concept styles**, then select **Furnish room** or **Furnish floor**. In 3D, change **Apply to** and **Finish scheme** to compare the options. The concept styles drawn objects in place and adds selectable proposed items where the room boundary, known fixtures, and doorway checks permit. Room overrides take precedence over the whole-plan scheme. **Design kitchen** opens a linked kitchen detail when the generator can furnish it and otherwise opens the kitchen within the floor plan. The concept saves with the drawing and floor and appears in schematic GLB exports. Open **Library** in 3D to search local models by name, type, or category.

For a furnished bedroom, select it in **Project rooms** and choose **Generate bedroom case**. The soft upholstered case uses the reviewed bed footprint, supporting wall and openings. **Bedroom eye-level view** frames the generated layout. Select a piece to see compatible replacements and lock its display choice. The bedroom lock and chosen asset save with the drawing and floor. A fitted curtain requires a confirmed opening and room for at least one stack. [Catalogue and placement results](references/catalogue-placement/README.md)

Select a bathroom, living or dining room, or staircase in **Project rooms** and choose **Generate room design**. **Generate priority rooms** applies the same rules across the selected floor. In 3D, open **Residential design and floor brief** to set shared finishes and lighting, override them per room, compare feasible living or dining layouts, and read drawing and access notes. **Room review camera** frames the result. Select a proposal in 3D to edit or lock that piece. **Draft quote** includes generated quantities, optional items and missing rates. [Residential coverage and fixture evidence](references/residential-coverage/REPORT.md)

For living and dining presentation, choose **Generate room design**, then open **Living presentation study** inside **Residential design and floor brief**. Compare the 2C baseline, curated catalogue, targeted asset study and presentation render. Use **Wall and floor set** to change both surfaces together. The regular camera slots save angles for repeat renders. [F-01 presentation study](references/living-presentation/REPORT.md)

For a separate TV-wall design, open **Design living room** in **Project rooms**. Review the suggested TV mark in plan and confirm the position. Select a design brief and **Generate design options** to compare the five shared kitchen and living finish schemes. Each option keeps the drawn furniture in place, stores its own finish and size edits, and provides a seating view and a TV-cabinet view for local Cycles rendering. **View concept estimate** lists measured proposal finish areas and separate fabrication allowances for studio rates. For a pooja area, **Furnish room** uses the chosen floor concept style to propose an open, slatted, or lattice assembly.

In **3D view**, choose **Walkthrough** for eye-level navigation. Use W/A/S/D, the arrow keys, or the on-screen controls, and drag in the viewport to look around. Movement respects the model's rendered walls and approximates furniture clearance with its footprint bounds. Save the current angle for the sheet or render it from the kitchen's render controls. Esc exits to the original orbit camera.

For a reviewed rectangular room with recognized inside wall faces, open **Wall elevations** and choose **Assign elevations**. Click a wall in 3D, on the plan, or in the wall list. The app ranks elevation thumbnails using observed plan markers, wall span, linked views and fixture evidence. **Flip** reverses the preview, **Choose another** lets you override the suggestion, and **Confirm** saves the assignment for that file, scale and plan. You can also choose a thumbnail first and then click its wall. The overlay keeps the drawing’s millimetres and displays any width difference for review.

Confirmed kitchen elevations can supply worktop heights, cabinet divisions, upper cupboards, niches, shelf levels and glazing heights when the corresponding linework and labels are present. The plan continues to fix appliance and opening footprints. **Elevation cabinet** shows the drawn bottom of each upper cupboard and allows a room-specific adjustment. Cabinet depths, hardware, finishes and appliance models can still be proposals.

Projection callouts such as `+2′-0″ lvl.` set the depth of the cabinet they label and any unlabelled, continuous front row with consistent callouts. The cabinet control shows the source or assumed depth and stores individual corrections. **Grid** toggles the gray 3D ground reference, which is hidden during exports.

The five kitchen schemes use different combinations of scanned cabinet, floor, wall, worktop and backsplash finishes and a replaceable counter accessory. In 3D, **3D asset library** lists the local models. Select a CAD object and choose a compatible **3D model** to swap the display geometry inside its measured footprint. [Material credits](public/materials/CREDITS.md) · [Model credits](public/objects/CREDITS.md)

In **Design brief**, set a direction and a preferred cabinet finish to rank the five schemes. Preview each from the same camera on the same clearance-screened layout. **Edit finishes** changes upper fronts, base and tall fronts, worktops, backsplashes and hardware independently. Finish changes are saved by drawing, room and scheme. **Keep worktops clear** takes out the optional staging accessory.

Select a reviewed upper front in 3D or click its row in **Draft quote**. The inspector shows its source elevation, front dimensions, net finish area and rate. Width changes stay inside the drawn bay. Apply a finish to one front or all unlocked upper fronts. Enter a studio rate per square metre for each finish to compare the last front edit. Width, finish, locks and rates save with the room. The draft CSV includes net front finish areas and source elevations. Assembly, worktop, and installation quantities are still open.

In **3D view**, **Materials and textures** sits above the model. Choose wall and floor colours and apply plaster, wood planks, or tiles. The bundled materials include photographed colour, normal and roughness maps. Texture settings save with the room and travel with the GLB used by the local renderer. [Material sources and credits](public/materials/CREDITS.md)

Choose **Furnish / Enhance**, then **Generate kitchen concepts** to try layouts for a rectangular kitchen with identifiable inside wall faces. The app tests cabinet runs against the room and its read-in aisle obstructions. When the plan labels a back-wall hob and dimensions the fridge, pantry, or crockery bays, the concept uses those locations. The sink uses the CAD position and bounds. Cabinet construction, finishes, and appliance models are concept assumptions. Set the cabinet depth, counter height, lighting, and optional hand-entered hob position, then review the scheme with **Interior camera**.

**Render PNG** sends the active model, camera and lighting to Blender Cycles on the local machine. It offers draft, 1080p and 4K stills. Use `BLENDER_EXECUTABLE` in `.env.local` to point to another Blender installation, then restart Vite. The Windows pilot also looks for `.local-tools/blender-4.5.17-windows-x64/blender.exe`. The server handles one render at a time. A3 export uses the live 3D preview with its existing vector plan.

## Openings and finishes

Confirm scale, then select a marked gap in the 2D plan or a row under **Openings**. Each proposal links a measured gap between aligned rectangular wall paths to door or glazing linework. Review the span, set the assumed opening height and window sill, and confirm the opening before its frame or glazing appears in 3D. An opening that exceeds the wall height needs review before a sheet can be exported.

Use **Room settings** beside the 3D view to change wall height and finishes. Select an object to adjust or reset its height. **Isometric**, **Top**, **Front**, and **Focus selection** frame the relevant geometry. Opening reviews, wall and object heights, and finishes are saved in this browser per CAD file and unit choice. The pilot preserves the CAD geometry and furniture quantities. Unmatched symbols stay as source linework.

## Drawing revisions

Confirm the original drawing scale, open **Revisions**, and choose **Open revised CAD**. Confirm the new drawing's scale to compare measured furniture. **Compare sample revisions** loads a fixture with a moved chair, a removed chair, and a resized table.

The two plans highlight additions, removals, and changes. Unchanged matches carry forward draft rates and confirmations. Open each affected quote line to review it against the previous amount. PDF and CSV downloads made through the app are saved in **Export history** on the same browser.

## Import and review assumptions

- The pilot reads model-space `LINE`, 2D `LWPOLYLINE` with bulged segments, `ARC`, `CIRCLE`, `ELLIPSE`, and named `INSERT` from text DXF files up to 12 MB. The 2D viewer also shows CAD text, dimensions, leaders, common multiline rails, and hatch boundaries. **Zoom to figure** makes the source labels legible. Large inserted detail blocks get independent review areas.
- **Drawing coverage** reports missing content, simplified strokes, and entities hidden by the original file. Raster references show a frame when the image is unavailable. Patterned hatches can appear as outlines and polyline width can remain a centreline. Paper-space entities are listed separately.
- When the file supplies no usable units, choose them before reviewing measurements. The app keeps source coordinates and does its measurements in millimetres. By default it treats layers with “wall” in the name as wall layers. Confirm that choice for each studio drawing.
- The 3D view uses measured footprints and assumed heights. Open furniture linework may appear as a proxy bounded by its transformed points. The default wall height is 2,700 mm. Wall and furniture heights are editable in the 3D view.
- Reviews and rates are kept in the open browser session. Export the CSV to retain the draft. The priced subtotal covers entered rates and leaves unresolved, client-supplied, and excluded items visible.

## Furniture sourcing

In **3D view**, pick a mesh or use **Model objects**. Move, rotate and scale handles edit the display model. Movement can snap to 10 mm and turns to 15°. Enter an exact right, plan-up or lift offset and turn, or use the handles. Reset placement leaves size edits available. **Undo model edit** restores the last placement or size edit for the loaded room. Recognized refrigerator, sink, cooktop, and opening pieces transform together. Use **Edit model geometry** for an independent transform on a fitted object. Source dimensions, measured rates and cutouts remain tied to their dedicated controls. The room stores these display changes alongside the drawing evidence.

Select a room object in 3D to inspect its dimensions, search for supplier leads in Delhi, and enter a draft rate. **Show drawing source** appears for linked CAD objects, openings, wall paths, notes and elevation-derived pieces. Generated parts without drawing evidence can carry a reviewable allowance. An imported GLB/glTF mesh can carry its own session allowance and export it as CSV after scale confirmation. **Use current CAD room** can trace linked nodes back to their current drawing.

Confirm the drawing scale. In **Draft quote**, choose **Find products** on a chair or table line. The pilot searches for furniture around Delhi based on the measured footprint. **Open live web search** works directly from the browser. For in-app discovery, configure `TAVILY_API_KEY` in the local environment or in an ignored `.env.local` file, then restart Vite. The key stays on the local server. Search sends the furniture category, approximate dimensions, and market.

Check the exact variant, item price, dimensions, and delivery to the project PIN on the seller’s page. The Delhi pilot uses PINs beginning with `110`. Record the offer and use the rate once delivery is confirmed. The CSV includes the seller link and date checked. The rate is the item price in INR. Delivery charges are handled separately. A price range appears after three dimensionally comparable, deliverable listings have been recorded for the same PIN.

**Studio rates** stores category rates in this browser. Manual entry remains available in the quote. Editing a sourced rate by hand clears its seller or studio attribution.

## Verification

Run `npm test` and `npm run build`. Verify the sample in the browser, including matching selection across views and a quote with client-supplied and unresolved items.

Milestone One also requires one authorised studio DXF. Compare supported category counts against the architect’s record, check agreed room and furniture dimensions within ±5 mm unless the studio sets a different tolerance before testing, and review the import omissions.
