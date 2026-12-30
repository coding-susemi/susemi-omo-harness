import {TypewriterCaption} from './KineticCaptionV2';
import React from 'react';
import {clamp,spring,type Format} from './ShowcaseParts';
import {SusemiRedMascot} from './ShowcaseParts';
import {Paper,label,red,gold} from './SignaturePaper';

export function SusemiOutroCredit({f,format='wide',message='새로운 곰다와 함께!',credit='Edited by 개발수세미 · 코딩수세미 스튜디오'}:Readonly<{
  f:number;format?:Format;message?:string;credit?:string}>){
  const s=format==='short',x=s?45:66,w=s?760:700,y=s?366:177;
  return <Paper f={f} format={format}>
    <div style={{...label(x,y,w,Math.min(84,w/(message.length*.91))),transform:'translateY('+(-105*(1-clamp(f/7))**3)+'px) scale('+spring(f)+')'}}>
      <span data-safe="year" style={{display:'inline-block',font:'700 101px Jet',letterSpacing:-7,color:red,textShadow:'0 7px '+gold}}>HAPPY 2027</span><br/>
      <span data-safe="message">{message}</span>
    </div>
    <SusemiRedMascot f={f} safeWidth={s?850:1280} x={s?160:748} size={s?530:510} y={s?788:104} wave look={-.6} face={f>47?'laugh':'smile'}/>
    {f>=15&&<div style={{...label(x,y+274,w,Math.min(41,w/(credit.length*.72)))}}>
      <span data-safe="credit"><TypewriterCaption text={credit} frame={f-15} frames={33}/></span>
    </div>}
    <div style={{position:'absolute',inset:0,background:'black',opacity:clamp((f-61)/10)}}/>
  </Paper>;
}
