import test from "node:test";
import assert from "node:assert/strict";
import {createDrawingGame,drawingSettings,drawingTask,submitDrawing,advanceDrawing,drawingResults} from "../src/server/drawing-game.js";

const ids=["a","b","c"];
const frames=ids.map((id,i)=>({token:"frame-"+id,episode:"episode-"+i}));
function game(settings={}) {return createDrawingGame(ids,frames,settings,0);}
function complete(g,values,now) {
  ids.forEach((id,i)=>submitDrawing(g,id,g.step,values[i],now));
  assert.equal(advanceDrawing(g,now),true);
}
test("settings defaults and bounds",()=>{
  assert.equal(drawingSettings().rounds,3);
  assert.equal(drawingSettings().seconds,60);
  assert.throws(()=>drawingSettings({drawingRounds:0}));
  assert.throws(()=>drawingSettings({drawingRounds:11}));
  assert.throws(()=>drawingSettings({drawingTime:301}));
});
test("private task rotates to preceding drawing, with no episode metadata",()=>{
  const g=game();
  assert.deepEqual(drawingTask(g,"a").source,{kind:"frame",value:"frame-a"});
  assert.equal(drawingTask(g,"unknown"),null);
  assert.equal(drawingResults(g),null);
  complete(g,["drawing-a","drawing-b","drawing-c"],1);
  assert.deepEqual(drawingTask(g,"b").source,{kind:"draw",value:"drawing-a"});
});
test("draw and guess supports more drawing rounds than players",()=>{
  const g=game({drawingRounds:4});
  for(let i=0;i<4;i++){
    assert.equal(drawingTask(g,"a").kind,"draw");
    complete(g,ids.map(id=>id+"-"+i),i+1);
  }
  assert.equal(drawingTask(g,"a").kind,"guess");
  complete(g,["episode-2","episode-0","episode-1"],5);
  assert.equal(g.phase,"review");
  assert.ok(drawingResults(g).every(c=>c.history.length===5&&c.history.at(-1).correct));
});
test("telephone alternates drawing and describing",()=>{
  const g=game({mode:"telephone",drawingRounds:3});
  for(const [i,type] of ["draw","describe","draw"].entries()){
    assert.equal(drawingTask(g,"a").kind,type);
    complete(g,ids.map(id=>id+"-"+i),i+1);
  }
  assert.equal(g.phase,"review");
});
test("copy mode has no guessing phase and can decrease time",()=>{
  const g=game({mode:"copyFrame",drawingRounds:2,decreasingTime:true});
  complete(g,ids,1);
  assert.equal(g.deadline,48001);
  complete(g,ids,2);
  assert.equal(g.phase,"review");
});
test("deadline advances with missing submissions and rejects stale or duplicate writes",()=>{
  const g=game();
  submitDrawing(g,"a",0,"drawing-a",1);
  assert.throws(()=>submitDrawing(g,"a",0,"duplicate",2));
  assert.throws(()=>submitDrawing(g,"unknown",0,"drawing",2));
  assert.equal(advanceDrawing(g,59999),false);
  assert.throws(()=>submitDrawing(g,"b",0,"late",60000));
  assert.equal(advanceDrawing(g,60000),true);
  assert.throws(()=>submitDrawing(g,"b",0,"stale",60001));
  assert.equal(drawingTask(g,"a").source.value,null);
});
