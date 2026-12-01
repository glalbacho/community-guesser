import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";

const source=readFileSync(new URL("../js/drawing-editor.js",import.meta.url),"utf8");

function surface(w=7,h=5){
  const pixels=new Uint8ClampedArray(w*h*4),listeners=new Map();
  const context={
    fillRect(){pixels.fill(255);},
    getImageData(){return {data:pixels.slice(),width:w,height:h};},
    putImageData(image){pixels.set(image.data);}
  };
  const canvas={width:w,height:h,style:{},getContext:()=>context,
    getBoundingClientRect:()=>({left:0,top:0,width:w,height:h}),
    addEventListener:(name,fn)=>listeners.set(name,fn)};
  const window={};vm.runInNewContext(source,{window});
  let changes=0;
  const editor=window.COMMUNITY_DRAWING_EDITOR(canvas,{onChange:()=>changes++});
  const set=(x,y,rgb)=>pixels.set([...rgb,255],4*(y*w+x));
  const get=(x,y)=>Array.from(pixels.slice(4*(y*w+x),4*(y*w+x)+3));
  const click=(x,y)=>listeners.get("pointerdown")({button:0,pointerId:1,clientX:x+.5,clientY:y+.5,preventDefault(){}});
  return {editor,set,get,click,changes:()=>changes};
}

test("Fill bucket colors only the connected region and supports undo",()=>{
  const {editor,set,get,click,changes}=surface();
  for(let y=0;y<5;y++)set(3,y,[0,0,0]);
  editor.setColor("#ff0000");editor.setFill(true);click(0,0);
  assert.deepEqual(get(2,4),[255,0,0]);
  assert.deepEqual(get(3,2),[0,0,0]);
  assert.deepEqual(get(4,4),[255,255,255]);
  assert.equal(changes(),1);
  click(1,1);assert.equal(changes(),1);
  editor.undo();assert.deepEqual(get(2,4),[255,255,255]);
  editor.setEnabled(false);click(5,1);
  assert.deepEqual(get(5,1),[255,255,255]);
});

test("Fill bucket can color the whole blank canvas, including its edges",()=>{
  const {editor,get,click}=surface();
  editor.setFill(true);editor.setColor("#0088ff");click(6,4);
  for(let y=0;y<5;y++)for(let x=0;x<7;x++)assert.deepEqual(get(x,y),[0,136,255]);
});
