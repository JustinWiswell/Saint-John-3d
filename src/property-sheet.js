// Property sheet UI helpers; no renderer or network dependency.
export const STATES=['standard','expanded'];
export function nextSheetState(state,dy){
 const i=STATES.indexOf(state);
 if(i<0||Math.abs(dy)<40)return state;
 return dy<0?STATES[Math.min(i+1,STATES.length-1)]:i===0?'dismiss':STATES[i-1];
}
export function taxDistribution(total,share){
 if(!Number.isFinite(total)||total<=0||!Number.isFinite(share)||share<0||share>1)return null;
 return {city:total*(1-share),province:total*share,cityPct:(1-share)*100,provincePct:share*100};
}
export function bindPropertySheet(card,handle,buttons,onChange,onDismiss,{label='Property sheet',initial='expanded'}={}){
 let state=initial,start=null,swiped=false;
 function set(next,notify=true){
  if(!STATES.includes(next))return;
  state=next;card.dataset.state=next;card.scrollTop=0;
  for(const b of buttons)b.setAttribute('aria-pressed',String(b.dataset.sheetState===next));
  handle.setAttribute('aria-label',label+': '+next+'. Tap to change size or swipe up or down.');
  if(notify)onChange(next);
 }
 for(const b of buttons)b.addEventListener('click',()=>set(b.dataset.sheetState));
 handle.addEventListener('pointerdown',e=>{start={id:e.pointerId,y:e.clientY};swiped=false;handle.setPointerCapture?.(e.pointerId);});
 handle.addEventListener('pointercancel',()=>{start=null;swiped=false;});
 handle.addEventListener('pointerup',e=>{
  if(!start||start.id!==e.pointerId)return;
  const dy=e.clientY-start.y;start=null;
  if(Math.abs(dy)<40)return;
  swiped=true;const next=nextSheetState(state,dy);
  if(next==='dismiss')onDismiss();else set(next);
 });
 handle.addEventListener('click',()=>{if(swiped){swiped=false;return;}set(state==='expanded'?'standard':'expanded');});
 set(initial,false);
 return {set,get state(){return state;}};
}
