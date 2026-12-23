import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {readDrawing} from '../src/drawing.js';
import {detectFigures,scopePlan} from '../src/drawing-figures.js';
import {roomDetailLinks} from '../src/room-detail-links.js';
import {detectOpenings} from '../src/openings.js';
import {designLiving,auditAmberEdits} from '../src/residential-living.js';
import {resolveAmberAnchors} from '../src/amber-case.js';
import {getLibraryAsset} from '../src/asset-library.js';

test('Amber searches native dining orientations, regenerates around a lock and audits attached edits',()=>{
  const full=readDrawing(fs.readFileSync(new URL('../references/amber-case/second-bare-room.dxf',import.meta.url),'utf8'));
  const {figures}=detectFigures(full),figure=figures[0];
  const drawing=scopePlan(full,figure);
  const room=roomDetailLinks(full,figure,figures).find(r=>r.kind==='living');
  const context={drawing,room,openings:detectOpenings(drawing),presentation:'case:amber-layouts'};
  const first=designLiving(context);
  assert.ok(first.alternatives.some(x=>x.includes('crosswise')));
  assert.ok(first.alternatives.some(x=>x.includes('lengthwise')));
  const pick=(d,role)=>d.parts.find(p=>p.role===role);
  const sofa=pick(first,'sofa');
  const locked={...context,alternative:1,brief:{caseLocks:{[sofa.id]:sofa}}};
  const regenerated=designLiving(locked);
  assert.deepEqual(pick(regenerated,'sofa'),sofa);
  const table=pick(regenerated,'dining-table');
  assert.ok(table);
  const {width,height,depth}=getLibraryAsset(table.assetId).size;
  assert.deepEqual(table.size,[width,height,depth].map(n=>n*1000));
  assert.equal(auditAmberEdits(regenerated,regenerated.parts,room).feasible,true);
  const edits={[table.id]:{offset:[3000,0,0],yaw:0}};
  const invalid=designLiving({...locked,brief:{...locked.brief,caseEdits:edits}});
  assert.deepEqual(pick(invalid,'dining-table').position,table.position);
  const anchored=resolveAmberAnchors(invalid.parts,edits);
  for(const role of ['pendant','dining-decor']){
    assert.equal(pick(anchored,role).position[0],pick(regenerated,role).position[0]+3000);
  }
  assert.equal(auditAmberEdits(invalid,anchored.parts,room).feasible,false);
});

test("the furnished F-01 CAD audit tolerates tucked chairs and near-touching furniture while keeping access review", {
  skip: !fs.existsSync(new URL("../.browser-checks/second-studio-input.dxf", import.meta.url))
}, () => {
  const full=readDrawing(fs.readFileSync(new URL("../.browser-checks/second-studio-input.dxf",import.meta.url),"utf8"));
  const {figures}=detectFigures(full);
  const figure=figures.find(figure=>figure.sheet==="F-01"&&figure.role==="plan");
  const drawing=scopePlan(full,figure);
  const room=roomDetailLinks(full,figure,figures).find(room=>room.kind==="living");
  const design=designLiving({drawing,room,openings:detectOpenings(drawing),presentation:"case:coordinated"});
  const audit=auditAmberEdits(design,design.parts,room);
  assert.equal(design.condition,"Existing furniture retained");
  assert.ok(audit.warnings.some(note=>note.includes("door approach")));
  assert.ok(audit.warnings.every(note=>!note.includes("conflicts with nearby furniture")));
  const { emptyRouteMm, restingThroughRouteMm, throughRoute } = audit.referenceAccess;
  assert.ok(emptyRouteMm >= 800);
  assert.equal(restingThroughRouteMm, null);
  assert.ok(throughRoute.issues.some(issue => issue.reason === "Disconnected from entry" &&
    issue.reachablePoint?.length === 2 && issue.targetSample?.length === 2));
});
