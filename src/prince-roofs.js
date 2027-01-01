// Measured along the street edge from its first survey vertex. The values
// are end distances, not lot widths. Null includes the rest of the edge.
const north={
  depth:18.5,start:8,end:9,
  runs:{8:[[10.9,76],[20.9,80],[37.9,86],[50,92],[60,98],[76.3,102],[null,'northCorner']]}
};
const south={
  depth:11.6,start:1,end:18,
  runs:{
    1:[[null,'southA']],3:[[null,'southB']],5:[[null,'southC']],
    7:[[null,120]],9:[[null,122]],11:[[null,126]],13:[[null,126]],
    15:[[12.3,126],[27.6,154],[null,160]],17:[[null,162]]
  }
};

export function streetPlan({outer,minX,minZ,maxX,maxZ}){
  if(minX< -160||minX> -134||minZ< -254||minZ> -147)return;
  const key=[Math.round(minX*10),Math.round(minZ*10),outer.length,Math.round(maxX*10),Math.round(maxZ*10)].join('/');
  if(key==='-1586/-2537/16/-814/-1536')return north;
  if(key==='-1357/-1481/46/-590/-57')return south;
}

export function frontages(outer,plan){
  const parts=[];
  for(const [key,entries] of Object.entries(plan.runs)){
    const edge=Number(key),a=outer[edge],d=outer[edge+1];
    const len=Math.hypot(d[0]-a[0],d[1]-a[1]);
    let start=a;
    for(const [end,address] of entries){
      const stop=end==null?d:a.map((v,i)=>v+(d[i]-v)*end/len);
      if(stop[1]-start[1]<3||Math.abs(stop[0]-start[0])>.4*(stop[1]-start[1]))return [];
      parts.push({edge,address,start,stop});
      start=stop;
    }
  }
  return parts;
}
