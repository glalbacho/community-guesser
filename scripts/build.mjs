// Package only browser assets. Never publish src/server or the functions source as static files.
import {cp,mkdir,rm,copyFile} from "node:fs/promises";
import {build} from "esbuild";
await rm("dist",{recursive:true,force:true});
await mkdir("dist",{recursive:true});
for(const directory of ["assets","css"]){
  await cp(directory,"dist/"+directory,{recursive:true});
}
await mkdir("dist/js",{recursive:true});
for(const file of ["js/disclosures.js","js/site-select.js","js/episodes.js","js/daily-share.js","js/swipe.js","js/sounds.js","js/play-viewport.js","js/game.js","js/meme-renderer.js","js/meme.js","js/multiplayer-meme.js","js/multiplayer-preload.js","js/drawing-editor.js","js/multiplayer-drawing.js","js/multiplayer.js","index.html","_routes.json","_headers"]){
  await copyFile(file,"dist/"+file);
}
await build({
  entryPoints: ["js/accounts.js"],
  bundle: true,
  format: "esm",
  minify: true,
  outfile: "dist/js/accounts.js"
});
