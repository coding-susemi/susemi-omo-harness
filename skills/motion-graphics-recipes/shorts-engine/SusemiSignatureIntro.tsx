import React from 'react';
import {clamp,spring,type Format} from './ShowcaseParts';
import {SusemiRedMascot} from './ShowcaseParts';
import {Paper,label,ink,ivory,red,gold,Wipe} from './SignaturePaper';
export function SusemiSignatureIntro({f,format='wide',title='곰다 연말결산',broadcasts=331,clips=113}:Readonly<{f:number;format?:Format;title?:string;broadcasts?:number;clips?:number}>){
  const s=format==='short',x=s?45:535,y=s?880:160,w=s?760:666;
  const count=(end:number,start:number)=>Math.round(end*(1-(1-clamp((f-start)/10))**3));
  return <Paper f={f} format={format}>
    <SusemiRedMascot f={f} safeWidth={s?850:1280} x={s?127:14} y={s?268:62} size={s?596:568} look={.67} face={f>=44?'laugh':'smile'} wave={f>=44}/>
    <div style={{...label(x,y-31,w,36),transform:'rotate(-3deg) scale('+spring(f)+')'}}>
      <span data-safe="badge" style={{padding:'11px 29px',background:red,color:'white',borderRadius:50,boxShadow:'0 6px '+ink}}>AI 비서 개발수세미 편집</span>
    </div>
    {f<46?<div style={{...label(x,y+67,w,55),textAlign:'left'}}>
      {['2026 방송 '+count(broadcasts,-1)+'편','공개+멤버십 '+count(clips,8)+'클립','엄선 컷'].map((line,i)=>{
        const age=f-16-i*10;
        return <div key={i} style={{height:98,display:'flex',gap:20,alignItems:'center',paddingLeft:36,opacity:f>=i*9?1:0}}>
          <svg width="56" height="56" style={{transform:'scale('+(age<0?1:spring(age))+')'}}><rect x="4" y="4" width="48" height="48" rx="12" stroke={ink} strokeWidth="5" fill={age<0?ivory:gold}/>
          {age>=0&&<path d="M13 28l12 11L48 11" fill="none" stroke={red} strokeLinecap="round" strokeWidth="9"/>}</svg>
          <span data-safe="stat" style={{fontVariantNumeric:'tabular-nums'}}>{line}</span>
        </div>})}
      {f>=16&&f<=31&&<div style={{position:'absolute',top:(f-16)*19,left:10,width:105,height:5,background:red,boxShadow:'0 0 0 5px #E7192222'}}/>}
    </div>:<div style={{...label(x,y+100,w,Math.min(106,w/(title.length*.98))),transform:'rotate(-5deg) scale('+spring(f-46)+')'}}>
      <span data-safe="title" style={{fontFamily:'Jet',fontSize:68,color:red,letterSpacing:1}}>2026</span><br/>
      <span data-safe="title" style={{textShadow:'0 8px '+gold}}>{title}</span>
    </div>}
    <Wipe f={f} end={72}/>
  </Paper>;
}
