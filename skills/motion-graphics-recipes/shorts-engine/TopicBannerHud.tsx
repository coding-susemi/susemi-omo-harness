import React from 'react';
import {AbsoluteFill} from 'remotion';
import {TypewriterCaption,clamp,easeOut} from './KineticCaptionV2';
import {SusemiRedMascot,type Pose} from './SusemiRedMascot';

const gold='#ffbd45';
const ink='#11152a';
const shadow='0 3px 3px #07091ac0';
const headline: React.CSSProperties={display:'flex',alignItems:'center',gap:13,fontSize:44,letterSpacing:-1.3,lineHeight:'54px',whiteSpace:'nowrap',textShadow:shadow};
const sub: React.CSSProperties={fontSize:25,letterSpacing:-.45,lineHeight:'36px',whiteSpace:'nowrap',textShadow:shadow};
const meta: React.CSSProperties={fontSize:22,display:'flex',gap:15,alignItems:'center',lineHeight:'29px',color:'#fff'};
function Check({on}:Readonly<{on:boolean}>){
  return <div style={{width:35,height:35,background:on?'#f57629':'#10142870',border:'3px solid white',borderRadius:7,boxShadow:shadow}}>
    {on && <div style={{width:18,height:10,borderLeft:'4px solid white',borderBottom:'4px solid white',transform:'translate(6px,7px) rotate(-45deg)'}}/>}
  </div>;
}
function Meter({value}:Readonly<{value:number}>){
  return <div style={{display:'flex',gap:3}}>{Array.from({length:12},(_,i)=><div key={i} style={{width:14,height:8,background:i<value?gold:'#ffffff4d'}}/>)}</div>;
}
function Opening({t}:Readonly<{t:number}>){
  const scan=clamp((t-15)/15), reveal=easeOut((t-16)/6);
  const landing=Math.round(32*(1-easeOut(t/8))-20*Math.max(0,1-Math.abs(t-19)/5));
  return <>
    <AbsoluteFill style={{background:'radial-gradient(ellipse 770px 260px at 0 0,#081636cc,transparent)'}}/>
    {t>=15 && t<30 && <div style={{position:'absolute',top:720*scan,width:'100%',height:3,background:'#ffe39a',boxShadow:'0 0 16px 5px #ffb21ea0'}}/>}
    <div style={{position:'absolute',left:48,top:47,textShadow:shadow}}>
      <div style={meta}><span style={{color:gold}}>곰하</span><span style={{opacity:clamp((t-2)/3)}}>2026.07.28</span>{t>=15 && <Meter value={Math.ceil(12*scan)}/>}</div>
      <div style={{...headline,position:'relative',width:'max-content',marginTop:3}}>
        <Check on={t>=15}/><TypewriterCaption frame={t} frames={15} text="2026 곰다람쥐 연말정산" goldFrom={10}/>
        <div style={{position:'absolute',left:'100%',top:-49}}>
          <SusemiRedMascot pose={t<15?'typing':t<47?'wave':'love_laugh'} x={12+Math.round(30*easeOut((t-15)/7))} y={landing}/>
          {t>=15 && t<28 && <div style={{position:'absolute',left:37,top:5,color:gold,fontSize:34}}>✦</div>}
        </div>
      </div>
      <div data-safe="line" style={{...sub,opacity:reveal,transform:'translateY('+8*(1-reveal)+'px)',clipPath:'inset(0 '+100*(1-easeOut(scan*1.6))+'% 0 0)'}}>AI 비서 개발수세미 편집 · <span style={{color:gold}}>331편</span> 전수 채굴</div>
    </div>
  </>;
}

function Reaction({t,alarm}:Readonly<{t:number;alarm:boolean}>){
  const hit=t-(alarm?53:84);
  const active=hit>=0 && hit<21;
  const pulse=alarm && hit<0 ? Math.max(0,1-Math.abs(hit+14)/5,1-Math.abs(hit+5)/4) : 0;
  const dx=alarm?([8,-7,5,-4,3,-2,1][hit]??0):0;
  const recoil=alarm?1:([.97,.99,1.01,1.03,1.02,1.01][hit]??1);
  const progress=clamp(hit/14);
  const lift=4*progress*(1-progress)*(alarm?31:15);
  const push=alarm?0:60*easeOut((hit+1)/5)*(1-easeOut((hit-10)/11));
  const pose:Pose=active?(alarm?'shock':'sneeze_react'):t<18?'typing':'idle';
  const reveal=easeOut((t-18)/6);
  const emphasis=[.96,.99,1.02,1.04,1.03,1.01][t-18]??1;
  const accent=alarm?'#ff7055':gold;
  // The rescue shot crosses the old right perch. Keep the entire impulse below the date.
  const perch=alarm?{x:418,y:39}:{x:18,y:169};
  const panel=alarm?{top:38,width:398,height:131,padding:'9px 17px'}:{top:34,width:332,height:110,padding:'6px 12px'};
  return <>
    <div data-safe="banner" style={{position:'absolute',left:36,...panel,boxSizing:'border-box',
      borderRadius:13,background:'#101425df',borderStyle:'solid',borderWidth:'2px 2px 2px 6px',borderColor:'rgba(255,88,50,'+pulse+')',borderLeftColor:accent,
      boxShadow:pulse?'0 0 '+(pulse*24)+'px #ff4622':shadow,transformOrigin:'left center',transform:'translateX('+dx+'px) scale('+recoil+')'}}>
      <div style={{...headline,fontSize:alarm?39:33,lineHeight:alarm?'44px':'37px'}}>
        <span style={{transform:'scale('+emphasis+')',transformOrigin:'left'}}><TypewriterCaption frame={t} frames={16} goldFrom={9} text={alarm?'ACT 02 · 비명·놀람':'ACT 01 · 진짜 재채기'}/></span>
      </div>
      <div style={{...meta,color:'#d0dcf6',fontSize:alarm?22:20,lineHeight:alarm?'29px':'26px'}}><TypewriterCaption frame={t} frames={18} text={alarm?'2026.08.24 · 싱킹시티2':'2026.01.15 · 이블위딘2'}/></div>
      <div style={{...sub,fontSize:alarm?25:22,lineHeight:alarm?'36px':'30px',opacity:reveal,transform:'translateY('+8*(1-reveal)+'px)'}}>{alarm?'손전등 불빛 끝을 보세요':'참다가 결국 터진 테토녀 재채기'}</div>
    </div>
    <SusemiRedMascot pose={pose} x={perch.x+push-7*clamp((hit+12)/6)*(hit<0?1:0)} y={perch.y-lift+(t<18?3*(t%4===0?1:0):0)}/>
    {active && <>
      {hit<12 && [0,1,2].map(i=><div key={i} style={{position:'absolute',left:alarm?518+i*15:perch.x,top:alarm?17+i*9:perch.y+51+i*14-lift,width:(alarm?26:push*.78)*(1-clamp((hit-6)/6)),height:5,background:alarm?gold:'#8eefff',transform:'rotate('+(alarm?-58+i*20:i*10-10)+'deg)'}}/>)}
      <div data-safe="bubble" style={{position:'absolute',left:alarm?264:227,top:(alarm?195:165)-lift*.42,padding:alarm?'7px 16px':'6px 12px',borderRadius:alarm?'17px 2px 17px 17px':'17px 17px 17px 2px',background:'#fff',boxShadow:shadow,color:ink,fontSize:alarm?30:26,opacity:clamp((21-hit)/4)}}>{alarm?'고막 주의!':'에취!'}</div>
    </>}
  </>;
}
function Closing({t}:Readonly<{t:number}>){
  const step=clamp(t/32);
  return <>
    <AbsoluteFill style={{background:'linear-gradient(transparent 53%,rgba(5,7,22,.92) 94%)'}}/>
    <div style={{position:'absolute',left:52,top:550}}>
      <div style={meta}><span style={{color:gold}}>곰바</span>2026.12.16</div>
      <div style={headline}><TypewriterCaption text="HAPPY 2027 · 새로운 곰다와 함께" frame={t} frames={23} goldFrom={13}/></div>
      <div style={{...sub,fontSize:29}}><TypewriterCaption text="Edited by 개발수세미 · 코딩수세미 스튜디오" frame={t-23} frames={29}/></div>
    </div>
    <div style={{position:'absolute',left:52,top:681,width:844*easeOut(t/32),height:4,background:gold}}/>
    <SusemiRedMascot x={829-90*step} y={546-(t<32?[0,3,7,9,10,8,5,2][t%8]:0)} pose={t<32?'idle':t>=51&&t<57?'love_laugh':'wave'}/>
  </>;
}
export function TopicBannerHud({frame}:Readonly<{frame:number}>){
  const start=frame<78?0:frame<198?78:frame<312?198:312;
  const t=frame-start;
  const next=start===0?78:start===78?198:start===198?312:405;
  return <AbsoluteFill style={{color:'white',opacity:start===312?1:clamp((next-frame)/6)}}>
    {start===0?<Opening t={t}/>:start===312?<Closing t={t}/>:<Reaction t={t} alarm={start===198}/>}
  </AbsoluteFill>;
}
