// Bake the browser's own metre-scale models for the native Vulkan renderer.
// Run with Node from any directory. No browser or JavaScript runs on Quest.
import { readFileSync, writeFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const game = new URL('../games/fadenwache/', import.meta.url);
const source = readFileSync(new URL('browser/Fadenwache.html', game), 'utf8');
const asset = new URL('quest/assets/fadenwache.fwa', game);
function section(start, end) {
    const i = source.indexOf(start), j = source.indexOf(end, i);
    if (i < 0 || j < 0) throw Error('Missing Fadenwache mesh source at ' + start);
    return source.slice(i, j);
}

// Use the same primitive builders, omitting WebGL uploads, browser input and
// camera animation. Local +Z points toward the player in the hall.
const meshes = runInNewContext([
    'const tau=2*Math.PI,t=0,s={health:5},READY=1,ACTIVE=2;',
    section('const gold=', 'let t=0, sim='),
    section('const add=(a,b)', 'let W,H,focal'),
    section('const rgbCache=', 'function flush('),
    section('const brass=', '// Paint the hall'),
    section('const trim=', 'const hallSize=hallMesh();'),
    section('function doorway(', 'function path('),
    section('function spider(', 'function drawJumper('),
    section('function lantern(', 'function pistol('),
    `const models=[],hall=0;
    function flush(){ models.push(verts.slice(0,used)); used=0; }
    function emitter(hand) {
      const col=hand?gold:ice, scale=1, across=right,top=up,axis=front;
      const local=(x,y,z)=>[x,y,z];`,
    section('const block=(x,y,z,w,h,d,c,k=2)', 'function burst('),
    `// One environment draw including the doors. Close the rear wall for 360-degree views.
    for(const x of [-1.68,0,1.68])doorway(x,0);
    box([0,1.75,13.46],5.3,3.55,.14,panel);
    for(let i=-3;i<=3;i++){
      box([i*.72,1.66,13.35],.65,2.96,.06,trim);
      box([i*.72,1.66,13.31],.58,2.86,.04,oak);
      box([i*.72,1.66,13.28],.47,2.73,.03,panel);
    }
    hallMesh();
    lantern(origin);flush();
    portal(origin,0);flush();
    for(let rank=1;rank<=3;rank++){tower(origin,{rank});flush();}
    trap(origin);flush();
    for(let color=0;color<3;color++)for(let pose=0;pose<6;pose++){
      spider(origin,color===2?3:0,0,tau*pose/6/14,color,.9); flush();
    }
    emitter(0);flush();emitter(1);flush();
    models;`
].join('\n'), {}, { timeout: 10000 });

// Bake moonlight, candle falloff and metal highlights into vertex colours.
// The floor and runner retain material IDs for fine detail in the shader.
function shade(v, hall) {
    const [x,y,z,nx,ny,nz,r,g,b,kind] = v;
    const c=[r,g,b];
    if (kind===4 || kind===7) return c;
    if (kind===8) return [.38+.09*y,.44+.1*y,.7+.08*y];
    const sky=Math.max(0, -.54*nx+.79*ny-.31*nz);
    const dz=Math.max(1.25,Math.min(11.15,Math.floor((z+.4)/3.3)*3.3+1.25))-z;
    const dx=Math.sign(x)*2.27-x,dy=1.87-y;
    const d2=dx*dx+dy*dy+dz*dz;
    const lamp=(.31+.46*Math.max(0,(nx*dx+ny*dy+nz*dz)/Math.sqrt(d2+.0001)))/(.31+d2);
    const rim=(kind===2||kind===6) ? .21*(1-Math.abs(nz))**2 : 0;
    return c.map((channel,i)=>{
        const light=hall ? [.38,.37,.53][i]+sky*[.38,.45,.58][i]+lamp*[1,.48,.19][i] :
                           .72+.34*sky+.13*Math.max(0,nz);
        const value=channel*light+rim*[.65,.86,1][i];
        return value*1.08/(.9+.3*value);
    });
}

const vertices=[],indices=[],counts=[];
for (let model=0;model<meshes.length;model++) {
    const mesh=meshes[model],start=indices.length,lookup=new Map();
    for(let i=0;i<mesh.length;i+=30){
        const triangle=[];
        for(let j=i;j<i+30;j+=10){
            const v=mesh.subarray(j,j+10);
            const rgb=shade(v,model===0).map(c=>Math.round(Math.min(1,Math.max(0,c))*255));
            const material=model===0 && (v[9]===1 || v[9]===3) ? v[9]===1 ? 10 : 11 : 0;
            const key=[...v.subarray(0,3),...rgb,material].join(',');
            if(!lookup.has(key)){
                const data=Buffer.alloc(16);
                for(let k=0;k<3;k++) data.writeFloatLE(v[k],4*k);
                data.set([...rgb,material],12);
                lookup.set(key,vertices.length);
                vertices.push(data);
            }
            triangle.push(lookup.get(key));
        }
        if(new Set(triangle).size===3) indices.push(...triangle);
    }
    counts.push(indices.length-start);
}
function words(values){
    const data=Buffer.alloc(4*values.length);
    values.forEach((v,i)=>data.writeUInt32LE(v,4*i));
    return data;
}
const bytes=Buffer.concat([Buffer.from('FWA1'),words([vertices.length,indices.length,counts.length,...counts]),
                           ...vertices,words(indices)]);
if(process.argv.includes('--check')){
    if(!readFileSync(asset).equals(bytes)) throw Error('Rebake fadenwache.fwa');
} else writeFileSync(asset,bytes);
console.log(counts.length,'models,',indices.length/3,'triangles,',bytes.length,'bytes');
