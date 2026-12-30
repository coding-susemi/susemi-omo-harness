import React from 'react';
import {Img, staticFile} from 'remotion';

export type Pose = 'idle' | 'typing' | 'sneeze_react' | 'shock' | 'love_laugh' | 'wave';
type Sticker = Readonly<{pose: Pose; x: number; y: number; zoom?: 3 | 4}>;

export function SusemiRedMascot({pose, x, y, zoom = 3}: Sticker) {
  return <Img data-safe="mascot" data-pose={pose} src={staticFile('pixels/'+pose+'.png')}
    width={48*zoom} height={48*zoom} style={{position:'absolute',left:Math.round(x),top:Math.round(y),
      imageRendering:'pixelated',filter:'drop-shadow(0px 4px 2px #10091e70)'}}/>;
}
