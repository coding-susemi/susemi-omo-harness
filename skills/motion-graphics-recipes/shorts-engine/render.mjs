import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {join,resolve,basename} from 'node:path';
import {mkdtempSync,copyFileSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';

const [dir,width='1080']=process.argv.slice(2);
if(!dir || dir==='--help' || !['1080','1440'].includes(width)) {
  console.log('node render.mjs OUT [1080|1440]');
  process.exit(dir==='--help'?0:2);
}
const here=fileURLToPath(new URL('.',import.meta.url));
const deps=process.env.SHORTS_MODULES||`${(process.env.USERPROFILE||process.env.HOME||'').replace(/\\/g,'/')}/orca/projects/openchatcut-piomo/OpenChatCut/node_modules`;
const req=createRequire(join(deps,'studio.cjs'));
for(const name of ['remotion','@remotion/bundler','@remotion/renderer']) {
  const version=JSON.parse(readFileSync(join(deps,name,'package.json'),'utf8')).version;
  if(version!=='4.0.542') throw Error(name+' '+version+' (expected 4.0.542)');
}
const {bundle}=req('@remotion/bundler');
const {selectComposition,renderFrames}=req('@remotion/renderer');
const out=resolve(dir), film=JSON.parse(readFileSync(join(out,'word_timestamps.json'),'utf8'));
const work=mkdtempSync(join(tmpdir(),'short-studio-'));
const name='demo-short-'+width+'x'+(Number(width)*16/9);
try {
  const pub=join(work,'public');
  const {mkdirSync}=req('node:fs');
  mkdirSync(pub);
  for(const font of ['Pretendard-ExtraBold.woff2','jetbrains-mono-latin-700-normal.woff2'])copyFileSync(join(here,'fonts',font),join(pub,font));
  copyFileSync(join(out,'master.wav'),join(pub,'master.wav'));
  for(const {media} of film.scenes) if(media){
    if(basename(media)!==media||!/^[-\w.]+\.(png|webp|jpg|jpeg|mp4|mov|webm)$/i.test(media))throw Error('Invalid local media basename');
    copyFileSync(join(out,media),join(pub,media));
  }
  const serveUrl=await bundle({entryPoint:join(here,'Studio.tsx'),outDir:join(work,'bundle'),publicDir:pub,enableCaching:false,
    webpackOverride:c=>({...c,resolve:{...c.resolve,modules:[deps,'node_modules']},resolveLoader:{...c.resolveLoader,modules:[deps,'node_modules']}})});
  const rows=new Map();
  const opts={serveUrl,browserExecutable:process.env.SHORTS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',inputProps:{film},onBrowserLog:log=>{
    if(log.text.startsWith('BOX:')){const row=JSON.parse(log.text.slice(4)); rows.set(row.frame,row);}
  }};
  const composition=await selectComposition({...opts,id:'Short'});
  // The frame API only produces local images. FFmpeg owns encoding and audio.
  await renderFrames({...opts,composition,concurrency:2,muted:true,outputDir:null,scale:Number(width)/1080,imageFormat:'png',
    onFrameBuffer:(buffer,frame)=>writeFileSync(join(work,frame+'.png'),buffer),
    onStart:({frameCount})=>console.log('frames',frameCount),
    onFrameUpdate:r=>{if(r%120===0)console.log('frame',r);}});
  writeFileSync(join(out,name+'.layout.json'),JSON.stringify([...rows.values()].sort((a,b)=>a.frame-b.frame)));
  if(rows.size!==film.frames)throw Error('Rendered frame bounds missing '+rows.size+'/'+film.frames);
  execFileSync('ffmpeg',['-v','error','-y','-threads','2','-framerate','30','-i',join(work,'%d.png'),'-i',join(out,'master.wav'),'-map','0:v','-map','1:a','-c:v','libx264','-threads','2','-preset','veryfast','-crf','17','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-movflags','+faststart',join(out,name+'.mp4')]);
  console.log('DONE',name,rows.size);
} finally {rmSync(work,{recursive:true,force:true});}
