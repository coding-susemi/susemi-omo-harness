import React, {useLayoutEffect} from 'react';
import {AbsoluteFill,Composition,cancelRender,continueRender,delayRender,registerRoot,staticFile,useCurrentFrame} from 'remotion';
import {SusemiActBridge} from './SusemiActBridge';
import {SusemiSignatureIntro} from './SusemiSignatureIntro';
import {SusemiOutroCredit} from './SusemiOutroCredit';
import {SusemiRedMascot} from './ShowcaseParts';
import {KineticCaptionV2,spring,type Format} from './ShowcaseParts';
import {Paper,label,red,gold,ink} from './SignaturePaper';

function Reaction({f,format,scream}:{f:number;format:Format;scream:boolean}){
  const s=format==='short', w=s?850:1280, y=s?385:108, hit=f>=21;
  const face=!hit?'smile':f>52?'laugh':scream?'gasp':'sneeze';
  const shake=hit?Math.sin(f*2)*22*Math.exp(-(f-21)/7):0;
  const x=s?425:scream?870:410, cy=s?625:315;
  return <Paper f={f} format={format} dark={scream}>
    <svg width={w} height={s?1220:536} style={{position:'absolute'}}>
      <g transform={'translate('+x+' '+cy+') rotate('+(f*.65)+')'}>
        {Array.from({length:24},(_,i)=><path key={i} d="M-4 135 L-16 315 L17 300 L5 135Z" fill={i%2?gold:red} opacity={hit?.48:.16} transform={'rotate('+i*15+') scale('+(hit?.84+.12*Math.sin(i+f*.24):.6)+')'}/>)}
      </g>
    </svg>
    <div style={{...label(s?50:x-328,y+85,s?750:656,s?170:148),transform:'translateX('+shake+'px) rotate(-9deg) scale('+spring(hit?f-21:f)+')'}}>
      <span data-safe="reaction" style={{color:scream?gold:'white',WebkitTextStroke:'22px '+ink,paintOrder:'stroke fill',textShadow:'0 18px '+red}}>{hit?scream?'으아악!':'에취!':scream?'어…?':'에…'}</span>
    </div>
    <SusemiRedMascot f={f} size={s?446:476} safeWidth={w} avoid={scream?'right':'left'} y={s?797:56} face={face} bounce={hit?1.45:.8} look={scream?.75:-.75} wave={f>52}/>
    <KineticCaptionV2 f={f} format={format} keyword={scream?'비명':'재채기'} words={scream?['한 번에','깜짝!']:['참다가','결국!']}/>
  </Paper>;
}
function Show({format}:{format:Format}){
  const frame=useCurrentFrame(), width=format==='short'?1080:1280;
  useLayoutEffect(()=>{
    const handle=delayRender('Local fonts and bounding boxes');
    Promise.all([document.fonts.load('800 120px Pret'),document.fonts.load('700 32px Jet')]).then(loaded=>{
      if(loaded.some(set=>!set.length))throw Error('Font absent');
      const base=document.getElementById('stage')!.getBoundingClientRect();
      const scale=width/base.width;
      const bounds=Array.from(document.querySelectorAll<HTMLElement>('[data-safe]'),el=>{
        const r=el.getBoundingClientRect();
        return [el.dataset.safe,...[r.left-base.left,r.top-base.top,r.right-base.left,r.bottom-base.top].map(x=>Math.round(x*scale*100)/100)];
      });
      console.log('BOX:'+JSON.stringify({frame,bounds}));
      continueRender(handle);
    }).catch(cancelRender);
  },[frame,width]);
  return <AbsoluteFill id="stage" style={{fontFamily:'Pret',fontWeight:800}}>
    <style>{'@font-face{font-family:Pret;font-weight:800;src:url('+staticFile('Pretendard-ExtraBold.woff2')+')}@font-face{font-family:Jet;font-weight:700;src:url('+staticFile('jetbrains-mono-latin-700-normal.woff2')+')} body{margin:0}'}</style>

    {frame<72?<SusemiSignatureIntro f={frame} format={format}/>:
      frame<102?<SusemiActBridge f={frame-72} format={format} act={1} title="재채기" stat="재채기 1회" avoid="left"/>:
      frame<180?<Reaction f={frame-102} format={format} scream={false}/>:
      frame<210?<SusemiActBridge f={frame-180} format={format} act={2} title="비명" stat="놀람 2단계" avoid="right"/>:
      frame<288?<Reaction f={frame-210} format={format} scream/>:
      <SusemiOutroCredit f={frame-288} format={format}/>}
  </AbsoluteFill>;
}
registerRoot(()=><>
  <Composition id="Wide" component={Show} width={1280} height={720} fps={30} durationInFrames={360} defaultProps={{format:'wide' as Format}}/>
  <Composition id="Short" component={Show} width={1080} height={1920} fps={30} durationInFrames={360} defaultProps={{format:'short' as Format}}/>
</>);
