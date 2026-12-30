import React, {useLayoutEffect} from 'react';
import {AbsoluteFill, Audio, Composition, Img, OffthreadVideo, Sequence, cancelRender, continueRender, delayRender, registerRoot, staticFile, useCurrentFrame} from 'remotion';

const ink='#090A10', paper='#F7F5F0', clay='#D97757';
declare global { type Timer = ReturnType<typeof setTimeout>; }
const mono='Jet, Pret, monospace';
const box=(left:number,top:number,width:number,height:number):React.CSSProperties=>({position:'absolute',left,top,width,height});
const ease=(f:number,d:number)=>1-Math.pow(1-Math.min(1,f/d),3);
type Scene={frame:number;title:string;second:string;file:string;code:string;ghost:string;media?:string};
type Word={text:string;frame:number;accent:boolean;scene:number};
type Film={frames:number;scenes:Scene[];words:Word[]};

export function StageBackground({f,light,ghost}:{f:number;light:boolean;ghost:string}) {
  return <AbsoluteFill style={{background:light?paper:ink,overflow:'hidden'}}>
    <svg width="1080" height="1920"><defs><pattern id="dots" width="42" height="42" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="2.1" fill="currentColor" opacity=".16"/></pattern></defs><rect width="100%" height="100%" fill="url(#dots)"/></svg>
    {[0,1].map(i=><div key={i} style={{...box(-80+(i?1:-1)*f*1.4,i?1430:-178,1800,510),font:'700 432px '+mono,letterSpacing:-34,opacity:.065}}>{ghost}</div>)}
  </AbsoluteFill>;
}

export function PixelMascot({f}:{f:number}) {
  const rows=['...#....#...','..########..','.##########.','###..##..###','###..##..###','############','..########..','..##....##..'];
  return <svg data-safe="mascot" style={box(682,642+Math.round(12*Math.sin(f*.25)),144,108)} viewBox="0 0 12 9" shapeRendering="crispEdges">
    {rows.map((r,y)=>[...r].map((c,x)=>c==='#'||(y===3&&f%39<3&&x>2&&x<9)?<rect key={y*12+x} x={x} y={y+(y===7&&((f%16<8)===(x<6))?1:0)} width="1" height="1" fill={clay}/>:null))}
  </svg>;
}

export function HybridMediaLayer({src}:{src:string}) {
  const style:React.CSSProperties={width:'100%',height:'100%',objectFit:'contain'};
  return /\.(mp4|webm|mov)$/i.test(src)?<OffthreadVideo muted src={staticFile(src)} style={style}/>:<Img src={staticFile(src)} style={style}/>;
}

function Track({i,f,word}:{i:number;f:number;word:Word}) {
  const head=(f*9)%636;
  if(i===0) return <>{[0,1].map(k=><div key={k} style={{...box(0,k*65,636,51),border:'3px dashed #7778'}}>{[0,1,2].map(j=><div key={j} style={{...box(j*209+6,5,Math.max(0,193-Math.max(0,f-28-j*9)*8),35),background:k===0?clay:ink,opacity:.85}}/>)}</div>)}<div style={{...box(head,0,4,120),background:clay}}/></>;
  if(i===1||i===3) return <div style={{fontSize:64,letterSpacing:-2}}>{i===1?'9:16  /  30 FPS':word.text}<div style={{...box(0,97,Math.min(636,10*f),8),background:clay}}/></div>;
  if(i===4) return <>{[0,1].map(k=><div key={k} style={{...box(0,k*65,636,42),borderBottom:'2px solid #8887'}}><div style={{...box(300+(k?1:-1)*Math.round(255*(1-ease(f%36,24))),0,38,38),background:k?clay:ink,borderRadius:k?0:38}}/></div>)}</>;
  return <>{Array.from({length:64},(_,j)=>{
    const gap=i===2&&Math.abs(j-32)>8?Math.sign(j-32)*76*(1-ease(f,48)):0;
    const h=i===2&&Math.abs(j-32)<=8?5+ease(f,48)*68:12+Math.abs(Math.sin(j*2.1+f*.13)*Math.cos(j*.17-f*.08))*100;
    return <div key={j} style={{...box(9*j+28+gap,60-h/2,6,h),background:j*10<head?clay:'currentColor'}}/>;
  })}</>;
}

export function MacWindowCard({scene,i,f,word}:{scene:Scene;i:number;f:number;word:Word}) {
  const light=i%2===1;
  return <div data-safe="card" style={{...box(86,770+24*(1-ease(f,8)),732,378),background:light?ink:paper,color:light?paper:ink,borderRadius:28,overflow:'hidden',fontFamily:mono}}>
    <div style={{height:80,borderBottom:'2px solid #8885',display:'flex',alignItems:'center',paddingLeft:38,gap:14}}>
      {[1,.55,.28].map(opacity=><div key={opacity} style={{width:19,height:19,borderRadius:19,background:clay,opacity}}/>)}
      <span data-safe="file" style={{marginLeft:32,fontSize:29}}>{scene.file}</span>
    </div>
    <span data-safe="code" style={{position:'absolute',left:42,top:105,fontSize:40,whiteSpace:'nowrap'}}>{scene.code.slice(0,1+Math.floor(f*.63))}<b style={{color:clay,opacity:f%16<12?1:.3}}>|</b></span>
    <div style={{...box(48,200,636,126),overflow:'hidden'}}>{scene.media?<HybridMediaLayer src={scene.media}/>:<Track {...{i,f,word}}/>}</div>
  </div>;
}

export function KineticCaption({word,age}:{word:Word;age:number}) {
  return <div style={{...box(55,1210,784,188),display:'flex',alignItems:'center',justifyContent:'center'}}>
    <span data-safe="caption" style={{fontSize:Math.min(123,716/word.text.length),whiteSpace:'nowrap',letterSpacing:-4,color:word.accent?clay:'white',WebkitTextStroke:'8px black',paintOrder:'stroke fill',textShadow:'0 3px 0 black',transform:'scale('+(0.88+.12*ease(age,5))+')'}}>{word.text}</span>
  </div>;
}

export function RetentionHUD({scene,i,f,total,frame,cta}:{scene:Scene;i:number;f:number;total:number;frame:number;cta:boolean}) {
  return <>
    <div data-safe="progress" style={{...box(88,264,730,69),display:'flex',alignItems:'center',gap:22,fontFamily:mono,fontSize:28}}>
      <div style={{background:clay,width:22,height:22,borderRadius:cta?20:0}}/>코딩수세미
      <div style={{width:334,background:'#8884',height:7}}><div style={{width:(frame+1)*100/total+'%',height:7,background:clay}}/></div>
      {String(i+1).padStart(2,'0')} / {cta?'REC':'CUT'}
    </div>
    {[scene.title,scene.second].map((text,k)=><span key={k} data-safe={'title'+k} style={{position:'absolute',left:79,top:370+k*143+34*(1-ease(f,8)),fontSize:Math.min(139,736/text.length),letterSpacing:-7,lineHeight:1.14,whiteSpace:'nowrap',color:k===1&&!cta&&i%2===0?clay:'inherit'}}>{text}</span>)}
  </>;
}

function Studio({film}:{film:Film}) {
  const frame=useCurrentFrame();
  const word=film.words.filter(w=>w.frame<=frame).at(-1)!;
  const i=word.scene,scene=film.scenes[i],f=frame-scene.frame,light=i%2===1;
  useLayoutEffect(()=>{
    const handle=delayRender('Local fonts and bounding boxes');
    Promise.all([document.fonts.load('800 120px Pret'),document.fonts.load('700 32px Jet')]).then(loaded=>{
      if(loaded.some(set=>!set.length))throw Error('Font absent');
      const base=document.getElementById('stage')!.getBoundingClientRect();
      const scale=1080/base.width;
      const bounds=Array.from(document.querySelectorAll<HTMLElement>('[data-safe]'),el=>{
        const r=el.getBoundingClientRect();
        return [el.dataset.safe,...[r.left-base.left,r.top-base.top,r.right-base.left,r.bottom-base.top].map(x=>Math.round(x*scale*100)/100)];
      });
      console.log('BOX:'+JSON.stringify({frame,i,word:word.text,bounds}));
      continueRender(handle);
    }).catch(cancelRender);
  },[frame,i,word]);
  return <AbsoluteFill id="stage" style={{color:light?ink:paper,fontFamily:'Pret',fontWeight:800}}>
    <style>{'@font-face{font-family:Pret;font-weight:800;src:url('+staticFile('Pretendard-ExtraBold.woff2')+')}@font-face{font-family:Jet;font-weight:700;src:url('+staticFile('jetbrains-mono-latin-700-normal.woff2')+')} body{margin:0}'}</style>
    <StageBackground {...{f,light,ghost:scene.ghost}}/>
    <RetentionHUD {...{scene,i,f,frame,total:film.frames,cta:i===film.scenes.length-1}}/>
    <PixelMascot f={f}/>
    <Sequence from={scene.frame}><MacWindowCard {...{scene,i,f,word}}/></Sequence>
    <KineticCaption word={word} age={frame-word.frame}/>
    <Audio src={staticFile('master.wav')}/>
  </AbsoluteFill>;
}

registerRoot(()=> <Composition id="Short" component={Studio} width={1080} height={1920} fps={30} durationInFrames={1} defaultProps={{film:{frames:1,scenes:[],words:[]} as Film}} calculateMetadata={({props})=>({durationInFrames:props.film.frames})}/>);
