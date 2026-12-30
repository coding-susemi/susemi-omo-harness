import React from 'react';
import {clamp,type Format} from './ShowcaseParts';
export const ink='#141632',red='#E71922',ivory='#FFF4DA',gold='#FFCF43';
export function label(x:number,y:number,w:number,size:number):React.CSSProperties{
  return {position:'absolute',left:x,top:y,width:w,textAlign:'center',fontSize:size,lineHeight:1.14,letterSpacing:-size*.055,whiteSpace:'nowrap'};
}
export function Paper({f,format,dark=false,children}:React.PropsWithChildren<Readonly<{f:number;format:Format;dark?:boolean}>>){
  const short=format==='short',w=short?1080:1280,h=short?1920:720;
  return <div style={{position:'absolute',inset:0,overflow:'hidden',background:dark?ink:ivory,color:dark?ivory:ink,fontFamily:'Pret',fontWeight:800}}>
    <svg style={{position:'absolute'}} width={w} height={h}>
      <pattern id="stitch" width="28" height="28" patternUnits="userSpaceOnUse" patternTransform={'translate('+(f*.55)+' 0) rotate(12)'}><circle cx="4" cy="4" r="1.6" fill={dark?'#514969':'#EAD6BD'}/></pattern>
      <rect width="100%" height="100%" fill="url(#stitch)"/>
      {[0,1].map(i=><g key={i} transform={'translate(0 '+(i?h:0)+') scale(1 '+(i?-1:1)+')'}>
        <path d={'M-90 180 Q190 '+(-94+25*Math.sin(f*.16))+' 580 -54 T1380 144'} fill="none" stroke={i?red:dark?'#6B60F6':gold} strokeWidth={short?210:100}/>
        <path d="M-40 210 Q210 -34 580 -20 T1400 236" fill="none" stroke={i?red:dark?'#A593FF':'#F8AB13'} strokeDasharray="12 11" strokeDashoffset={f*3} strokeWidth="4"/>
      </g>)}
      {Array.from({length:19},(_,i)=>{
        const x=(i*347+92)%w,y=(i*241+f*(1+i%3)+16)%h;
        return <path key={i} d={i%3?'M-4 -10h8v20h-8z':'M0 -19Q2 -2 18 0 Q2 2 0 19 Q-2 2 -18 0Q-2 -2 0 -19'} transform={'translate('+x+' '+y+') rotate('+(i*73+f*3)+')'} opacity={x>w*.18&&x<w*.82?.22:1} fill={[red,'#8874FF',gold][i%3]}/>;
      })}
    </svg>{children}
  </div>;
}
export function Wipe({f,end}:{readonly f:number;readonly end:number}){
  const p=clamp((f-end+6)/5);
  return <div style={{position:'absolute',inset:'-10% -40%',background:red,borderLeft:'38px solid '+gold,transform:'translateX('+(84-84*(1-(1-p)**2))+'%) skewX(-14deg)'}}/>;
}
