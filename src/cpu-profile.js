// Opt-in bounded frame CPU sampler. Zero-duration samples are valid on coarse clocks.
export const CPU_KEYS=['camera','visibility','buildings','shadows','vegetation','trafficAIS','ui','effects','renderer','frame'];
export class CpuProfile {
 constructor(capacity=16384,now=()=>performance.now()){this.capacity=capacity;this.now=now;this.reset();}
 reset(){this.rows=Object.fromEntries(CPU_KEYS.map(k=>[k,{values:new Float64Array(this.capacity),count:0,next:0,total:0,calls:0}]));}
 start(){return this.now();}
 end(key,start){const row=this.rows[key],ms=Math.max(0,this.now()-start);if(row.count===this.capacity)row.total-=row.values[row.next];else row.count++;row.values[row.next]=ms;row.total+=ms;row.next=(row.next+1)%this.capacity;row.calls++;}
 summary(){return Object.fromEntries(CPU_KEYS.map(k=>{const r=this.rows[k],a=r.values.slice(0,r.count).sort(),p=x=>a[Math.max(0,Math.ceil(a.length*x)-1)]??null;return [k,{calls:r.calls,samples:r.count,meanMs:r.count?r.total/r.count:null,p50Ms:p(.5),p95Ms:p(.95),p99Ms:p(.99),maxMs:p(1)}];}));}
}
export const WARMUP_MS=10000, ROUTE_MS=60000;
const points=[[0,0,650],[450,0,450],[650,450,1050],[0,650,1500],[-450,250,500],[0,0,650]];
export function routePose(ms,stationary=false){if(stationary)return points[0].slice();const t=Math.max(0,Math.min(1,ms/ROUTE_MS))*(points.length-1),i=Math.min(points.length-2,Math.floor(t)),u=t-i,e=u*u*(3-2*u);return points[i].map((v,j)=>v+(points[i+1][j]-v)*e);}
