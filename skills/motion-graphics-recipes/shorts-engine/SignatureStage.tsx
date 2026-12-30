import React, {useLayoutEffect} from 'react';
import {AbsoluteFill,Composition,cancelRender,continueRender,delayRender,registerRoot,staticFile,useCurrentFrame} from 'remotion';
import {TopicBannerHud} from './TopicBannerHud';
declare global { type Timer = ReturnType<typeof setTimeout>; }

function Pilot(){
  const frame=useCurrentFrame();
  const width=1280;
  useLayoutEffect(()=>{
    const handle=delayRender('Local fonts and bounding boxes');
    Promise.all([document.fonts.load('800 120px Pret'),document.fonts.load('700 32px Jet')]).then(loaded=>{
      if(loaded.some(set=>!set.length))throw Error('Font absent');
      const base=document.getElementById('stage')?.getBoundingClientRect();
      if (!base) throw Error('Missing stage');
      const scale=width/base.width;
      const bounds=Array.from(document.querySelectorAll<HTMLElement>('[data-safe]'),el=>{
        const r=el.getBoundingClientRect();
        return [el.dataset.safe,...[r.left-base.left,r.top-base.top,r.right-base.left,r.bottom-base.top].map(x=>Math.round(x*scale*100)/100)];
      });
      console.log('BOX:'+JSON.stringify({frame,bounds,pose:document.querySelector('[data-pose]')?.getAttribute('data-pose'),
        typed:Array.from(document.querySelectorAll('[data-safe=text]'),el=>el.textContent)}));
      continueRender(handle);
    }).catch(cancelRender);
  },[frame,width]);
  return <AbsoluteFill id="stage" style={{fontFamily:'Pret',fontWeight:800}}>
    <style>{'@font-face{font-family:Pret;font-weight:800;src:url('+staticFile('Pretendard-ExtraBold.woff2')+')}@font-face{font-family:Jet;font-weight:700;src:url('+staticFile('jetbrains-mono-latin-700-normal.woff2')+')} body{margin:0}'}</style>

    <TopicBannerHud frame={frame}/>
  </AbsoluteFill>;
}
registerRoot(()=><Composition id="Pilot" component={Pilot} width={1280} height={720} fps={30} durationInFrames={405}/>);
