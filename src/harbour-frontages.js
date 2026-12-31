// Opening positions use the pilot's 0–200 coordinates, left to right as
// seen from the street. IDs are Canadian Register photograph sets. A missing
// ID means the design is an estimate, not a measured elevation.
function bays(n,fill=.57){
  return Array.from({length:n*2},(_,i)=>Math.round(200*((i>>1)+.5+(i%2?1:-1)*fill/2)/n));
}
const row=(style,xs)=>[style,typeof xs==='number'?bays(xs):xs];
function profile(address,id,colour,paint,shop,parapet,rows,options={}){
  return {address:String(address),id,colour,paint,shop,parapet,rows,
    trim:'724434',number:true,...options};
}
const three=[17,57,79,121,143,183],five=[10,33,47,71,88,112,129,153,167,190];
const arches=(n,k)=>Array.from({length:k},()=>row('segment',n));
const flats=(n,k)=>Array.from({length:k},()=>row('flat',n));
const paired=(n,k)=>Array.from({length:k},()=>row('paired',n));
const stone={ashlar:true,trim:'caba9e',displays:['lights']};

export const prince={
  76:profile(76,12201,'905442','bdb49c','WWD','metal',arches([12,28,33,49,66,83,101,118,136,152,157,174],3),{trim:'c3b39f',displays:['lights','gallery']}),
  80:profile(80,6160,'995847','643831','WWD','dentil',[
    row('paired',[24,84,119,177]),row('segment',[30,55,71,133,148,175]),row('segment',4)]),
  86:profile(86,7245,'ad5c49','34534e','DWWDWWD','corbel',[
    row('round',9),row('round',[9,20,29,53,66,77,86,97,113,124,133,144,156,167,176,188]),row('round',9)],{displays:['gallery','lights','shelves','gallery']}),
  92:profile(92,9304,'ac604b','443836','WWDWW','panel',[
    row('round',five),row('round',five),row('round',7)],{trim:'ad856a',portal:true}),
  98:profile(98,null,'865446','294244','WDW','metal',paired(4,3),{number:false}),
  102:profile(102,12203,'945342','312e2d','DWDWDWDWD','dentil',flats(7,3)),
  85:profile(85,null,'994e3e','2e4a43','WWDWWD','dentil',[...arches(6,2),row('round',6)],{displays:['lights','gallery','shelves','lights']}),
  111:profile(111,null,'954437','273e50','WDW','panel',paired(3,3),{displays:['gallery','gallery']}),
  127:profile(127,null,'914c3b','33473c','WDW','dentil',arches(3,2)),
  115:profile(115,9300,'9e8979','324941','WDW','metal',[...flats(4,2),row('round',4),row('flat',3)],{...stone,portal:true}),
  120:profile(120,null,'a4664f','3a4539','DWWW','dentil',arches(4,3),{streetHeight:21}),
  122:profile(122,8387,'b69d80','36514d','DWWD','metal',[...paired([18,41,60,81,90,110,119,140,159,182],2),row('flat',three)],{...stone,dormers:true,streetHeight:21}),
  154:profile(154,7563,'a85441','47342a','DWDWD','dentil',[row('round',bays(5,.7)),row('paired',5)],{trim:'caac87',streetHeight:16}),
  160:profile(160,7520,'954635','e0cfac','WWDWW','corbel',[...arches(6,2),row('flat',6)],{trim:'cfac89',streetHeight:21}),
  162:profile(162,null,'834534','3d4a50','DWWWD','panel',[...flats(5,2),row('round',5)],{streetHeight:21}),
  177:profile(177,null,'97593f','623833','WWDW','dentil',arches(5,2))
};

// Water-facing openings read separately from the Prince William photographs.
// The short upper lights of 9299 share a head height below the green coping.
export const water={
  smalley:{id:9303,colour:0x9f5044,rows:[...arches([37,62,78,115,133,160],3),row('round',[38,63,80,116,134,161])]},
  dearborn:{id:9305,colour:0x93493d,rows:[...arches(five,2),...flats(five,2)]},
  hall:{id:9299,colour:0x834b3e,rows:paired([13,70,82,118,130,187],4)},
  leonard:{id:11897,colour:0x9f5948,rows:arches(three,1)}
};
