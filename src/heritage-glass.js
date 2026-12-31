import {glassHeight} from './heritage-trim.js';
// Six recessed glazing treatments in one shared tile. Channels are linear
// RGB, paint tint, reflection coverage and ambient visibility. Each cell
// has a padded inset to prevent neighbouring panes bleeding at the edges.
export const panes={sash:0,blind:1,curtain:2,gallery:3,shelves:4,lights:5};
export function paneUV(cell,u,v){
  return [(cell%3+.055+.89*u)/3,(Math.floor(cell/3)+.06+.88*v)*glassHeight/224];
}

export function paintGlazing(u,v){
  const cell=Math.floor(u*3)+3*Math.floor(v*2);
  const x=(u*3%1-.055)/.89,y=(v*2%1-.06)/.88;
  const edge=Math.min(x,1-x),shop=cell>=3;
  const solid=(r,g,b)=>[r,g,b,0,0,1];
  const wood=(n)=>[n,n,n,1,0,1];
  if(edge<.042||y<.023||y>.978)return wood(.52);
  if(!shop&&Math.abs(y-.51)<.018)return wood(1);
  const shade=Math.min(1,.28+edge*4,.24+y*4);
  if(cell===panes.blind&&y<.38)return solid(.66,.57,.43);
  if(cell===panes.curtain&&edge<.2+.05*Math.cos(7*y)){
    const n=.38+.14*Math.sin(x*58);
    return solid(n,n*.92,n*.82);
  }
  const glow=Math.max(0,1.1-1.7*Math.abs(y-.5)-.75*Math.abs(x-.5));
  // Diagonal bands suggest the roof and windows across the street.
  const line=y+x*.17;
  const sky=line<.41 ? .33 : line<.46 ? .12 : line<.71&&x*4%1<.53 ? .03 : .085;
  if(!shop)return [.15+sky,.245+sky,.32+sky,0,.53,shade];
  if(Math.abs(y-.206)<.014||y<.2&&Math.abs(x-.5)<.022)return wood(.95);
  if(y<.2)return [.38,.48,.51,0,.42,shade];
  const interior=(r,g,b)=>[r+sky*.52,g+sky*.65,b+sky*.8,0,.24,shade];
  if(y>.85)return interior(.17,.09,.044);
  if(cell===panes.gallery){
    if(edge>.17&&y>.35&&y<.76){
      if(edge<.21||y<.38||y>.73)return interior(.36,.21,.085);
      if(edge<.265||y<.427||y>.68)return interior(.93,.81,.64);
      if(y>.59+.05*Math.sin(x*11))return interior(.09,.25,.22);
      if(Math.hypot(x-.58,y-.51)<.052)return interior(1,.63,.21);
      return interior(.27,.49,.56);
    }
  }else if(cell===panes.shelves){
    if(edge>.1&&y>.41){
      const row=(y-.41)/.22;
      if(row%1>.83)return interior(.57,.31,.13);
      const n=Math.floor(x*13)+Math.floor(row)*3;
      if(row%1>.14+.09*(n%4))return interior(...[[.77,.54,.24],[.25,.39,.31],[.56,.18,.11],[.7,.62,.48]][n%4]);
    }
  }else{
    const dx=Math.abs(edge-.285);
    if(y<.43&&dx<.022)return solid(.08,.06,.04);
    if(y>.4&&y<.5&&dx<(y-.36)*1.05)return interior(1,.69,.26);
    if(y>.71&&y<.76)return interior(.83,.48,.24);
    if(y>=.76&&dx<.032)return interior(.08,.05,.03);
  }
  return interior(.09+.29*glow,.072+.16*glow,.05+.06*glow);
}
