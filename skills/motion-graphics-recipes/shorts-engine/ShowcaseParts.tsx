import React from 'react';
import {SusemiRedMascot as Pixel} from './SusemiRedMascot';
import {TypewriterCaption} from './KineticCaptionV2';
export {clamp} from './KineticCaptionV2';
export type Format='wide'|'short';
export type Side='left'|'right';
export const spring=(f:number)=>1-.35*Math.cos(f*.61)*Math.exp(-f*.23);

type Props=Readonly<{f:number;size:number;x?:number;y:number;side?:Side;avoid?:Side;safeWidth?:number;wave?:boolean;
  face?:'smile'|'gasp'|'laugh'|'sneeze';look?:number;bounce?:number}>;
export function SusemiRedMascot({f,size,x,y,side='right',avoid,safeWidth=1280,wave,face}:Props){
  const left=avoid?avoid==='right':side==='left';
  const zoom=safeWidth===850?4:3;
  const offset=(size-48*zoom)/2;
  const smile=face==='laugh' && f<58;
  const pose=face==='sneeze'?'sneeze_react':face==='gasp'?'shock':smile?'love_laugh':wave?'wave':'idle';
  const hop=smile?Math.max(0,25-5*Math.abs(f-53)):0;
  return <Pixel pose={pose} zoom={zoom} x={(x??(left?12:safeWidth-size-12))+offset} y={y+offset-hop}/>;
}
export function KineticCaptionV2({f,format='wide',keyword,words,lead=16}:Readonly<{
  f:number;format?:Format;keyword:string;words:readonly string[];lead?:number}>){
  const short=format==='short',size=short?52:60;
  return <div style={{position:'absolute',left:0,top:short?1275:540,width:short?850:1280,
    display:'flex',alignItems:'center',justifyContent:'center',gap:14,whiteSpace:'nowrap',
    font:'800 '+size+'px Pret',letterSpacing:-2,color:'white'}}>
    {[keyword,...words].map((word,i)=><span key={i} data-safe="caption" style={{width:size*(word.length+.5),height:size*1.25,textShadow:'0 5px #10132A'}}>
      <TypewriterCaption frame={f-(i===0?0:lead+5*(i-1))} frames={i?5:12} goldFrom={i?Infinity:0} text={word}/>
    </span>)}
  </div>;
}
