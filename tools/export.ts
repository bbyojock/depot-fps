import { writeFileSync } from 'node:fs';
import { boxes, barrels, lamps, SUN_DIR, SUN_COLOR, SKY_COLOR } from '../shared/map.ts';
import { buildFaces, ATLAS, PROBE } from '../shared/atlas.ts';
const albedo:Record<string,number[]>={floor:[.24,.23,.21],wall:[.42,.40,.36],brick:[.30,.12,.07],metal:[.25,.26,.27],rust:[.19,.09,.05],
  wood:[.36,.22,.10],contRed:[.36,.045,.03],contBlue:[.035,.11,.27],contGreen:[.06,.19,.10],hazard:[.45,.32,.03],roof:[.22,.22,.22],lamp:[.5,.5,.5]};
const L:string[]=[`${ATLAS} ${PROBE.n.join(' ')} ${PROBE.min.join(' ')} ${PROBE.max.join(' ')}`,`${SUN_DIR.join(' ')} ${SUN_COLOR.join(' ')} ${SKY_COLOR.join(' ')}`];
const occ=[...boxes.map(b=>[...b.min,...b.max,...albedo[b.mat]]),...barrels.map(b=>[b.x-b.r*.8,0,b.z-b.r*.8,b.x+b.r*.8,b.h,b.z+b.r*.8,...albedo[b.mat]])];
L.push(String(occ.length),...occ.map(o=>o.join(' ')));
L.push(String(lamps.length),...lamps.map(l=>[...l.min,...l.max,...l.color,l.intensity].join(' ')));
const F=buildFaces(); L.push(String(F.length),...F.map(f=>[f.x,f.y,f.w,f.h,...f.o,...f.u,...f.v,...f.n].join(' ')));
writeFileSync('baker/scene.txt',L.join('\n'));
console.log('faces',F.length,'texels',F.reduce((s,f)=>s+f.w*f.h,0));
