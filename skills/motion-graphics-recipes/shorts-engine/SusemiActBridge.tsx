import React from 'react';
import {clamp,spring,type Format} from './ShowcaseParts';
import {SusemiRedMascot,type Side} from './ShowcaseParts';
import {Paper,label,ink,gold,red,Wipe} from './SignaturePaper';

export function SusemiActBridge({f,act,title,stat,format='wide',avoid='left'}:Readonly<{
  f:number;act:number;title:string;stat:string;format?:Format;avoid?:Side}>){
  const s=format==='short', w=s?850:1280, left=avoid==='right';
  const x=s?45:left?380:60, width=s?760:840, y=s?548:208;
  const slide=1-(1-clamp(f/7))**3;
  return <Paper f={f} format={format} dark>
    <div style={{position:'absolute',top:y-50+clamp((f-3)/15)*382,left:x,width,height:5,background:red,opacity:f<19?.7:0}}/>
    <div style={{position:'absolute',left:x,top:y,width,height:290,transform:'rotate(-4deg) scale('+spring(f)+')'}}>
      <div style={{...label(0,0,width,Math.min(96,width/(title.length+4))),background:red,color:'white',padding:'23px 0',borderRadius:16,boxShadow:'0 12px #930421',clipPath:'inset(0 '+(1-slide)*100+'% 0 0)'}}>
        <span data-safe="act"><span style={{fontFamily:'Jet',fontSize:'.78em',letterSpacing:0}}>ACT {String(act).padStart(2,'0')}</span> · {title}</span>
      </div>
      {f>=5&&<div style={{...label(0,190,width,44),transform:'scale('+spring(f-5)+')'}}><span data-safe="stat" style={{display:'inline-block',background:gold,color:ink,padding:'9px 28px',borderRadius:60}}>{stat}</span></div>}
    </div>
    <SusemiRedMascot f={f} avoid={avoid} safeWidth={w} size={s?460:360} y={s?885:254} look={left?1:-1} bounce={1.4} face={f<10?'smile':'gasp'}/>
    <Wipe f={f} end={30}/>
  </Paper>;
}
