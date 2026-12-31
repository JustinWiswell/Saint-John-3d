// Three rows of hand-set lettering and a strip of moulded brick share
// the 112px paint tile. Leave the corners free for lamps and plain trim.
export const glassHeight=68;
const letters={
  A:[14,17,17,31,17,17,17],B:[30,17,17,30,17,17,30],C:[15,16,16,16,16,16,15],
  D:[30,17,17,17,17,17,30],E:[31,16,16,30,16,16,31],F:[31,16,16,30,16,16,16],
  H:[17,17,17,31,17,17,17],I:[14,4,4,4,4,4,14],J:[7,2,2,2,2,18,12],
  L:[16,16,16,16,16,16,31],M:[17,27,21,21,17,17,17],N:[17,25,25,21,19,19,17],
  O:[14,17,17,17,17,17,14],P:[30,17,17,30,16,16,16],R:[30,17,17,30,20,18,17],
  S:[15,16,16,14,1,1,30],T:[31,4,4,4,4,4,4],W:[17,17,17,21,21,21,10],
  Y:[17,17,10,4,4,4,4],"'":[4,4,8,0,0,0,0],'&':[12,18,20,8,21,18,13],
  '9':[14,17,17,15,1,2,12],'7':[31,1,2,4,8,8,8],' ':[0,0,0,0,0,0,0]
};
const rows=[["SMALLEY'S","DEARBORN"],["RAILWAY","MAJOR","97"],["HALL & FAIRWEATHER"]];
export const signs=new Map();
const ink=new Uint8Array(112*112);
for(const [row,names] of rows.entries()){
  let x=2;
  const y=80+row*11;
  for(const name of names){
    const start=x;
    for(const ch of name){
      for(const [j,bits] of letters[ch].entries())
        for(let i=0;i<5;i++)if(bits&(16>>i))ink[(y+j)*112+x+i]=1;
      x+=6;
    }
    signs.set(name,[start-1,y-1,x,y+8]);
    x+=3;
  }
}
export function paintTrim(i,j){
  if(j<78){
    // Twelve corbels, each with a projecting lip and a dark underside.
    const x=i%9,y=j-69;
    const s=y===0||y===6?1:y===1||y===5?.32:x<2?.27:x===2?1:x===7?.46:.82;
    return [s,s,s,1];
  }
  if(ink[j*112+i])return [1,.84,.49,0];
  const s=.82+.14*Math.sin(i*.48+j*.27);
  return [s,s,s,1];
}
