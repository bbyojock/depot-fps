import { writeFileSync, mkdirSync } from 'node:fs';
import { getMap, MAP_IDS } from '../shared/map.ts';
import { buildFaces, probeGrid, ATLAS } from '../shared/atlas.ts';
const albedo:Record<string,number[]>={floor:[.24,.23,.21],wall:[.42,.40,.36],brick:[.30,.12,.07],metal:[.25,.26,.27],rust:[.19,.09,.05],
  wood:[.36,.22,.10],contRed:[.36,.045,.03],contBlue:[.035,.11,.27],contGreen:[.06,.19,.10],hazard:[.45,.32,.03],roof:[.22,.22,.22],
  sand:[.50,.36,.19],snow:[.80,.82,.86],asphalt:[.09,.09,.095],stone:[.44,.33,.20]};
mkdirSync('baker/scenes',{recursive:true});
for(const id of MAP_IDS){
  const m=getMap(id), P=probeGrid(m), F=buildFaces(m);
  const L:string[]=[`${ATLAS} ${P.n.join(' ')} ${P.min.join(' ')} ${P.max.join(' ')}`,`${m.sun.join(' ')} ${m.sunColor.join(' ')} ${m.sky.join(' ')}`];
  const occ=[...m.boxes.map(b=>[...b.min,...b.max,...albedo[b.mat]]),...m.barrels.map(b=>[b.x-b.r*.8,0,b.z-b.r*.8,b.x+b.r*.8,b.h,b.z+b.r*.8,...albedo[b.mat]])];
  L.push(String(occ.length),...occ.map(o=>o.join(' ')));
  L.push(String(m.lamps.length),...m.lamps.map(l=>[...l.min,...l.max,...l.color,l.intensity].join(' ')));
  L.push(String(F.length),...F.map(f=>[f.x,f.y,f.w,f.h,...f.o,...f.u,...f.v,...f.n].join(' ')));
  writeFileSync(`baker/scenes/${id}.txt`,L.join('\n'));
  console.log(id,'faces',F.length,'texels',F.reduce((s,f)=>s+f.w*f.h,0));
}
