// Repeat one storey of running bond below each projecting sill. All noise
// is sampled at texture creation, never per frame. Dark values hold grime,
// midtones carry the measured brick colour and pale deposits lose saturation.
export function brickPatina(u,v,noise,size){
  const sample=(x,y)=>noise[((y+size)%size)*size+(x+size)%size];
  const field=(cols,rows,offset)=>{
    const x=u*cols,y=v*rows,i=Math.floor(x),j=Math.floor(y);
    const a=x-i,b=y-j;
    const pair=k=>sample(i,offset+k)*(1-a)+sample((i+1)%cols,offset+k)*a;
    return pair(j)*(1-b)+pair((j+1)%rows)*b;
  };
  const row=Math.floor(v*41),x=u*18+.5*(row%2);
  const brick=sample(Math.floor(x)%18,row);
  const grain=sample(Math.floor(u*size),Math.floor(v*size));
  const joint=v*41%1<.15||x%1<.115;
  const cloud=.56*field(6,5,45)+.30*field(15,11,53)+.14*grain;
  const trail=field(47,3,69)*.68+field(21,2,74)*.32;
  const runoff=Math.max(0,trail-.48)**1.3*Math.exp(-v*3.8)*2.8;
  const salt=Math.max(0,cloud-.53)*(1.45*v*v+.39)*(.45+grain);
  const clay=.55+.32*(brick-.5)+.33*(cloud-.5)+.09*(grain-.5);
  const value=(joint ? .72+.1*grain : clay)+salt-runoff-.29*Math.exp(-v*19);
  return Math.max(.06,Math.min(1,value));
}
