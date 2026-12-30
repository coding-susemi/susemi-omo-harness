import React from 'react';

export const clamp = (v: number) => Math.min(1, Math.max(0, v));
export const easeOut = (v: number) => 1 - (1 - clamp(v)) ** 3;

type Input = Readonly<{text: string; frame: number; frames: number; goldFrom?: number}>;

export function TypewriterCaption({text, frame, frames, goldFrom = Infinity}: Input) {
  if (frame < 0) return null;
  const chars = Array.from(text.normalize('NFC'));
  const end = Math.ceil(chars.length * clamp((frame + 1) / frames));
  const visible = chars.slice(0, end);
  return <span data-safe="text" style={{whiteSpace:'pre'}}>
    {visible.slice(0, goldFrom).join('')}<span style={{color:'#ffcf53'}}>{visible.slice(goldFrom).join('')}</span>
    {frame < frames + 3 && <span data-safe="cursor" style={{color:'#ffad39',marginLeft:2}}>|</span>}
  </span>;
}
export {TypewriterCaption as KineticCaptionV2};
