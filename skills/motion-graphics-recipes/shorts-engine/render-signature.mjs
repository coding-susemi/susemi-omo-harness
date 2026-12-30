import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {join,resolve} from 'node:path';
import {cpSync,mkdtempSync,copyFileSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';

const [dir,format]=process.argv.slice(2);
if(!dir || !['wide','short'].includes(format)){
  console.log('node render-signature.mjs OUT wide|short');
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
const out=resolve(dir), work=mkdtempSync(join(tmpdir(),'signature-'));
try {
  const {mkdirSync}=req('node:fs');
  mkdirSync(out,{recursive:true});
  const pub=join(work,'public');
  mkdirSync(pub);
  cpSync(join(here,'pixels'),join(pub,'pixels'),{recursive:true});
  for(const font of ['Pretendard-ExtraBold.woff2','jetbrains-mono-latin-700-normal.woff2'])copyFileSync(join(here,'fonts',font),join(pub,font));
  const serveUrl=await bundle({entryPoint:join(here,'ShowcaseStage.tsx'),outDir:join(work,'bundle'),publicDir:pub,enableCaching:false,
    webpackOverride:c=>({...c,resolve:{...c.resolve,modules:[deps,'node_modules']},resolveLoader:{...c.resolveLoader,modules:[deps,'node_modules']}})});
  const rows=new Map();
  const opts={serveUrl,browserExecutable:process.env.SHORTS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',inputProps:{},onBrowserLog:log=>{
    if(log.text.startsWith('BOX:')){const row=JSON.parse(log.text.slice(4)); rows.set(row.frame,row);}
  }};
  const composition=await selectComposition({...opts,id:format==='short'?'Short':'Wide'});
  // The frame API only produces local images. FFmpeg owns encoding and audio.
  await renderFrames({...opts,composition,concurrency:1,muted:true,outputDir:null,scale:1,imageFormat:'png',
    onFrameBuffer:(buffer,frame)=>writeFileSync(join(work,frame+'.png'),buffer),
    onStart:({frameCount})=>console.log('frames',frameCount),
    onFrameUpdate:r=>{if(r%120===0)console.log('frame',r);}});
  writeFileSync(join(out,format+'.layout.json'),JSON.stringify([...rows.values()].sort((a,b)=>a.frame-b.frame)));
  if(rows.size!==composition.durationInFrames)throw Error('Missing layout rows: '+rows.size);
  execFileSync('ffmpeg',['-v','error','-y','-threads','2','-framerate','30','-i',join(work,'%d.png'),'-c:v','libx264','-threads','2','-preset','veryfast','-crf','17','-pix_fmt','yuv420p',join(out,format+'.silent.mp4')]);
  console.log('DONE',format,rows.size);
} finally {rmSync(work,{recursive:true,force:true});}
