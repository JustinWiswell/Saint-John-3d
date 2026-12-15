import * as THREE from 'three';
// Exact typed-array bytes in JSON, so workplace proxies need not accept binary files.
const TYPES={Float32Array,Uint8Array,Uint16Array,Uint32Array,Int16Array};
function encode(a){const bytes=new Uint8Array(a.buffer,a.byteOffset,a.byteLength);let out='';for(let i=0;i<bytes.length;i+=8192)out+=String.fromCharCode(...bytes.subarray(i,i+8192));return {type:a.constructor.name,data:btoa(out)};}
function decode(o){const Type=TYPES[o.type];if(!Type)throw Error('unknown array type');const s=atob(o.data),b=new Uint8Array(s.length);for(let i=0;i<s.length;i++)b[i]=s.charCodeAt(i);if(b.byteLength%Type.BYTES_PER_ELEMENT)throw Error('unaligned array');return new Type(b.buffer);}
export function encodeGeometry(g){return {attributes:Object.fromEntries(Object.entries(g.attributes).map(([k,a])=>[k,{...encode(a.array),size:a.itemSize,normalized:a.normalized}])),index:encode(g.index.array)};}
export function decodeGeometry(o){const g=new THREE.BufferGeometry();for(const [k,a] of Object.entries(o.attributes))g.setAttribute(k,new THREE.BufferAttribute(decode(a),a.size,a.normalized));g.setIndex(new THREE.BufferAttribute(decode(o.index),1));const p=g.attributes.position,c=g.attributes.color;if(!p||p.itemSize!==3||!c||c.count!==p.count||g.index.count%3)throw Error('invalid surface geometry');for(const i of g.index.array)if(i>=p.count)throw Error('invalid index');g.computeBoundingSphere();return g;}
export function tileKey(x,z){return Math.floor(x/1000)+','+Math.floor(z/1000);}
export const ROAD_LAYERS=new Set(['road','major','path','marking']);
export function decodeTile(tile){if(tile.version!==1||!/^[-]?\d+,[-]?\d+$/.test(tile.tile)||!Array.isArray(tile.meshes)||!tile.meshes.length)throw Error('invalid tile');const result=new Map();for(const m of tile.meshes){if(!ROAD_LAYERS.has(m.layer)||result.has(m.layer))throw Error('invalid layer');result.set(m.layer,decodeGeometry(m.geometry));}return result;}
