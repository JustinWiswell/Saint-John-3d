export const ROUTE_MS=60000, WARMUP_MS=10000;
const points=[[0,0,650],[450,0,450],[650,450,1050],[0,650,1500],[-450,250,500],[0,0,650]];
export function routePose(ms){
 const t=Math.max(0,Math.min(1,ms/ROUTE_MS))*(points.length-1);
 const i=Math.min(points.length-2,Math.floor(t)),u=t-i,e=u*u*(3-2*u);
 return points[i].map((v,j)=>v+(points[i+1][j]-v)*e);
}
