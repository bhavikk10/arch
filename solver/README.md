# Layout optimisation

Run the app with npm run dev. The Vite development and preview servers expose POST /api/layout-solve. Install solver/requirements.txt in the Python environment selected by CAD_PYTHON (defaults to python). Static hosting alone cannot serve the solver. The endpoint receives integer option indices, scores and incompatibilities. Geometry stays in JavaScript.

## Scope

The automatic combined living and dining worker runs a bounded beam over movable groups and additional chairs. CP-SAT recombines anchor sofas, compatible companion groups, coffee tables and dining groups. Pairwise conflicts exclude incompatible selections. Each returned proposal goes through the room audit. A solver optimum applies only to that discrete shortlist. A proposal can still fail circulation.

Neighbourhood search removes a seating or dining group, tries replacements and offsets, then revisits promising survivors. Coordinate search adjusts both groups in millimetres with decreasing step sizes. It preserves orientation and dimensions. These stages skip locked layouts to protect explicit choices. The initial search and later refinements have separate budgets. The time shown for a mode is not a whole-run deadline.

Whole-floor CP-SAT selects one generated option per room while excluding cross-room conflicts and fixed obstacles detected by the floor audit. It can choose bedroom, kitchen and bathroom options, whose internal generators remain specialised. Enumeration remains available if Python fails. Review warnings and verify dimensions before issuing a design.

## Reproduce

Run node --test tests/*.test.js for regression coverage. Run node references/first-floor-generation/revamp-high.mjs from the project root for the F-01 diagnostic. This uses Python directly with the same model as the endpoint. It fails if there are no CP-SAT proposals. Inspect references/first-floor-generation/revamp-high/index.html and run.json. The diagrams are schematic footprints. The reported passage is a sampled width band, not a certified clearance or surveyed door width.

## Bedroom, bathroom and kitchen search

The worker also uses the shared ranked search for these three rooms. It retains candidates by room-specific keys, then revisits several leading families with progressively smaller offsets. Bedrooms move proposed beds laterally and rebuild companion furniture. Bare bathrooms slide fixtures along supporting walls and exchange compatible vanity and WC groups. Bare kitchens move an unanchored appliance and recompute the other available stations. Fitted geometry stays under the existing evidence rules.

When more passing families exist than the picker can display, the worker asks CP-SAT to preserve the highest-ranked result and select a diverse subset. This is a bounded selection problem after physical validation. It does not establish a global geometric optimum. Low returns one option and skips portfolio selection. If Python fails the ranked options remain available.

Run node references/first-floor-generation/verify-extended-worker.mjs with the development server on port 5173 to regenerate references/extended-rooms.html. These footprint diagrams omit some CAD details. The checked count includes refinement attempts.

## Furniture domains and visual output

The catalogue groups observed width, height and depth triples by existing tags. Explicit concept sizes cover selected furniture types. The automatic combined planner can vary sectional and dining footprints. Bedrooms search compact wall desks and multiple floating console depths. The catalogue inventory includes categories without dedicated placement rules.

The room worker queries the local semantic service after geometry selection. Unverified products appear as review suggestions. Automatic replacement is restricted to supported seating or bedside slots, compatible reviewed models and preserved dimensions. A model is a visual proxy and supplies no verified price. If search is offline the planned model remains. Start the service with npm run semantic:start. On Windows error 1455 the loader can read the pinned weights incrementally. Set CAD_STREAM_MODEL=1 to request this directly.

Use Save all layout diagrams in the floor options panel to download the current alternatives as standalone HTML. For the two studio floors, run references/first-floor-generation/verify-extended-worker.mjs with Node and the app running on port 5173. This saves the selected room and combined alternatives in references/extended-rooms.html, the scene records in references/extended-scenes.json and individual images in references/layout-images. The diagnostic combines the rooms it requests and omits other spaces. The diagrams are schematic. Intermediate search trials are excluded.
