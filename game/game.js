'use strict';
/* Monsoon Bay Kart Grand Prix — an original pseudo-3D kart racer.
   Sunset circuit around a tropical bay: 8 karts on the grid, item crates,
   drift boosts, three laps, and a finish gantry you can cross first.
   Canvas + WebAudio only; no assets, no network. */
const cv=document.getElementById('c'),ctx=cv.getContext('2d');
const W=1280,H=720,TAU=Math.PI*2;
const clamp=(v,a,b)=>v<a?a:v>b?b:v,lerp=(a,b,t)=>a+(b-a)*t;
const overlap=(x1,w1,x2,w2,p=1)=>{const h1=w1*p/2,h2=w2*p/2;return!(x1+h1<x2-h2||x1-h1>x2+h2);};
const fmt=t=>{if(!isFinite(t))return'--:--.--';const m=Math.floor(t/60),s=t-m*60;return m+':'+(s<10?'0':'')+s.toFixed(2);};
let seed=987654321;const rnd=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x7fffffff;};
const pick=a=>a[Math.floor(rnd()*a.length)];

/* ---------- track ---------- */
const SEG=200,RUMBLE=3,ROAD_W=2100,LANES=3,CAM_H=1150,CAM_D=0.84,PLAYER_Z=CAM_H*CAM_D;
const DRAW=110,FOG=5,CENTRIFUGAL=0.31,MAX_SPEED=SEG*62,ACCEL=MAX_SPEED/4.2,BRAKE=-MAX_SPEED*0.9,DECEL=-MAX_SPEED/6,OFFROAD_DECEL=-MAX_SPEED/1.1,OFFROAD_LIMIT=MAX_SPEED/4;
let segments=[],trackLength=0;
function lastY(){return segments.length?segments[segments.length-1].p2.world.y:0;}
function addSeg(curve,y){
  const n=segments.length;
  segments.push({index:n,curve,
    p1:{world:{x:0,y:lastY(),z:n*SEG},camera:{},screen:{}},
    p2:{world:{x:0,y,z:(n+1)*SEG},camera:{},screen:{}},
    sprites:[],karts:[],crates:[],color:Math.floor(n/RUMBLE)%2,looped:false,fog:0,clip:0});
}
function addRoad(enter,hold,leave,curve,y){
  const startY=lastY(),endY=startY+y*SEG,total=enter+hold+leave;
  for(let n=0;n<enter;n++)addSeg(curve*n/enter,lerp(startY,endY,n/total));
  for(let n=0;n<hold;n++)addSeg(curve,lerp(startY,endY,(enter+n)/total));
  for(let n=0;n<leave;n++)addSeg(curve*(1-n/leave),lerp(startY,endY,(enter+hold+n)/total));
}
function addSprite(seg,type,offset){segments[seg%segments.length].sprites.push({type,offset});}
function buildTrack(){
  segments=[];
  addRoad(25,25,25,0,0);            // start straight past the gantry
  addRoad(30,30,30,2,12);           // climb along the harbour wall
  addRoad(35,35,35,-3,6);           // sweeping left over the bay
  addRoad(25,25,25,0,-14);          // drop to the beach
  addRoad(40,40,40,4,4);            // palm esses, right
  addRoad(30,30,30,-4,10);          // esses back left, uphill
  addRoad(28,28,28,1,-8);           // lantern village bend
  addRoad(45,45,45,-2,0);           // long monsoon straight
  addRoad(30,30,30,5,16);           // hairpin climb
  addRoad(25,25,25,0,-20);          // plunge to the finish
  addRoad(20,20,20,-1,4);
  // flatten the seam so the loop joins smoothly
  const dy=segments[segments.length-1].p2.world.y;
  segments.forEach((s,i)=>{const t=i/segments.length;s.p1.world.y-=dy*t;s.p2.world.y-=dy*(i+1)/segments.length;});
  trackLength=segments.length*SEG;
  for(let i=0;i<segments.length;i+=3){
    if(rnd()<0.75)addSprite(i,pick(['palm','palm','lantern','sign','rock']),-(1.25+rnd()*1.1));
    if(rnd()<0.75)addSprite(i,pick(['palm','lantern','hut','rock','sign']),1.25+rnd()*1.1);
    if(rnd()<0.16)addSprite(i,'boat',-(5+rnd()*4));
  }
  for(let i=40;i<segments.length;i+=52)for(const off of[-0.55,0,0.55])segments[i].crates.push({offset:off,taken:0});
}
const findSeg=z=>segments[Math.floor(z/SEG)%segments.length];

/* ---------- racers ---------- */
const RIVALS=[
  {name:'SARI',color:'#ff5d8f',skill:0.965},{name:'BIMA',color:'#ffb020',skill:0.955},
  {name:'LUNA',color:'#8b7bff',skill:0.975},{name:'TEGUH',color:'#2ec4b6',skill:0.945},
  {name:'MIRA',color:'#ff7847',skill:0.96},{name:'JAKA',color:'#4cc9f0',skill:0.95},
  {name:'RINA',color:'#a7e83c',skill:0.97}];
const ITEMS=[{id:'chili',label:'CHILI BOOST',icon:'🌶'},{id:'coconut',label:'COCONUT',icon:'🥥'},
  {id:'shield',label:'UMBRELLA SHIELD',icon:'☂'},{id:'peel',label:'BANANA PEEL',icon:'🍌'}];
let state='title',position=0,speed=0,playerX=0,skyOff=0,hillOff=0,lap=1,raceTime=0,lapStart=0,
    bestLap=Infinity,lastLap=0,countdown=0,finished=false,finishTime=0,finalPos=0,
    item=null,boostT=0,shieldT=0,spinT=0,drift=0,driftCharge=0,steerVis=0,shake=0,msg='',msgT=0,
    karts=[],peels=[],shells=[],particles=[],keys={},muted=false,shotMode=0,frame=0;
function resetRace(){
  buildTrack();position=0;speed=0;playerX=0;lap=1;raceTime=0;lapStart=0;bestLap=Infinity;lastLap=0;
  finished=false;item=null;boostT=shieldT=spinT=drift=driftCharge=shake=0;peels=[];shells=[];particles=[];
  karts=RIVALS.map((r,i)=>({...r,offset:(i%2?0.45:-0.45),z:(i+1)*SEG*2.2,speed:0,lap:1,spin:0,wob:rnd()*TAU,finished:false}));
  state='count';countdown=3.6;msg='';msgT=0;
}
function totalProgress(lapN,z){return (lapN-1)*trackLength+z;}
function playerPos(){
  const mine=totalProgress(lap,position+PLAYER_Z);
  let p=1;for(const k of karts)if(totalProgress(k.lap,k.z)>mine)p++;
  return p;
}
function say(t){msg=t;msgT=2.4;}

/* ---------- audio ---------- */
let AC=null,engOsc=null,engGain=null;
function audio(){
  if(AC||muted)return;
  try{AC=new(window.AudioContext||window.webkitAudioContext)();
    engOsc=AC.createOscillator();engOsc.type='sawtooth';
    const f=AC.createBiquadFilter();f.type='lowpass';f.frequency.value=520;
    engGain=AC.createGain();engGain.gain.value=0;
    engOsc.connect(f);f.connect(engGain);engGain.connect(AC.destination);engOsc.start();
  }catch(e){AC=null;}
}
function beep(fr,dur=0.14,type='square',vol=0.06){
  if(!AC||muted)return;const o=AC.createOscillator(),g=AC.createGain();
  o.type=type;o.frequency.value=fr;g.gain.setValueAtTime(vol,AC.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001,AC.currentTime+dur);
  o.connect(g);g.connect(AC.destination);o.start();o.stop(AC.currentTime+dur);
}
function jingle(notes){notes.forEach((n,i)=>setTimeout(()=>beep(n,0.22,'triangle',0.08),i*130));}

/* ---------- update ---------- */
function update(dt){
  frame++;
  if(msgT>0)msgT-=dt;
  if(state==='count'){
    const before=Math.ceil(countdown);countdown-=dt;
    if(Math.ceil(countdown)!==before&&countdown>0)beep(440,0.16);
    if(countdown<=0){state='race';beep(880,0.4);say('GO!');}
    updateKarts(dt,true);return;
  }
  if(state!=='race'&&state!=='finish')return;
  raceTime+=dt;
  const seg=findSeg(position+PLAYER_Z),speedPct=speed/MAX_SPEED;
  const dx=dt*2.1*speedPct,startPos=position;
  const left=keys.ArrowLeft||keys.KeyA,right=keys.ArrowRight||keys.KeyD;
  steerVis=lerp(steerVis,(right?1:0)-(left?1:0),Math.min(1,dt*9));
  if(spinT>0){spinT-=dt;speed=Math.max(0,speed-MAX_SPEED*dt*1.4);}
  else{
    if(left)playerX-=dx;if(right)playerX+=dx;
    playerX-=dx*speedPct*seg.curve*CENTRIFUGAL;
    // drift: hold Shift while steering at speed, release for a boost
    if((keys.ShiftLeft||keys.ShiftRight)&&(left||right)&&speedPct>0.45){
      drift=clamp(drift+dt*3,0,1);driftCharge=clamp(driftCharge+dt,0,1.6);
      if(frame%2===0)particles.push({x:W/2+steerVis*-90+(rnd()-0.5)*40,y:H-96,vx:(rnd()-0.5)*60,vy:-40-rnd()*60,life:0.5,c:driftCharge>0.9?'#ffd23f':'#ffffff',r:5+rnd()*7});
    }else{
      if(driftCharge>0.55&&state==='race'){boostT=Math.max(boostT,driftCharge*0.75);say('DRIFT BOOST!');beep(720,0.2,'triangle',0.07);}
      drift=Math.max(0,drift-dt*4);driftCharge=0;
    }
    const cap=boostT>0?MAX_SPEED*1.32:MAX_SPEED;
    if(keys.ArrowUp||keys.KeyW)speed+=ACCEL*dt*(boostT>0?1.7:1);
    else if(keys.ArrowDown||keys.KeyS)speed+=BRAKE*dt;
    else speed+=DECEL*dt;
    if(boostT>0){boostT-=dt;speed+=MAX_SPEED*dt*0.55;
      particles.push({x:W/2+(rnd()-0.5)*70,y:H-78,vx:(rnd()-0.5)*30,vy:160,life:0.3,c:pick(['#ff9f1c','#ffd23f','#ff5d3a']),r:7+rnd()*9});}
    if(shieldT>0)shieldT-=dt;
    if(Math.abs(playerX)>1){
      if(speed>OFFROAD_LIMIT)speed+=OFFROAD_DECEL*dt;
      if(frame%3===0)particles.push({x:W/2+(rnd()-0.5)*150,y:H-84,vx:(rnd()-0.5)*120,vy:-70,life:0.45,c:'#e8d8a8',r:5+rnd()*6});
    }
    speed=clamp(speed,0,cap);
  }
  playerX=clamp(playerX,-2.4,2.4);
  position=(position+speed*dt)%trackLength;if(position<0)position+=trackLength;
  skyOff+=seg.curve*speedPct*dt*0.6;hillOff+=seg.curve*speedPct*dt*1.4;
  // lap crossing
  if(startPos>position&&speed>0&&state==='race'){
    lastLap=raceTime-lapStart;lapStart=raceTime;
    if(lap>=1&&lastLap>5)bestLap=Math.min(bestLap,lastLap);
    lap++;
    if(lap>3){state='finish';finished=true;finishTime=raceTime;finalPos=playerPos();
      jingle(finalPos===1?[523,659,784,1046]:[392,523,659]);say(finalPos===1?'YOU WIN!':'FINISHED P'+finalPos);}
    else{say(lap===3?'FINAL LAP!':'LAP '+lap);beep(660,0.2,'triangle',0.08);}
  }
  // crates
  for(const c of seg.crates){
    if(c.taken>0){c.taken-=dt;continue;}
    if(!item&&overlap(playerX,0.55,c.offset,0.34,1.15)){
      c.taken=6;item=pick(ITEMS);say(item.label+'!  [Space]');beep(980,0.16,'triangle',0.08);
    }
  }
  // rival collision
  for(const k of karts){
    if(k.spin>0)continue;
    const kz=((k.z-(position+PLAYER_Z))%trackLength+trackLength)%trackLength;
    if(kz<SEG*0.9&&overlap(playerX,0.55,k.offset,0.55,0.85)&&speed>k.speed){
      if(shieldT>0){k.spin=1.6;say(k.name+' SPUN OUT!');}
      else{speed=k.speed*0.82;shake=0.35;beep(140,0.18,'sawtooth',0.07);}
      playerX+=playerX<k.offset?-0.14:0.14;
    }
  }
  // peels
  for(const p of peels){
    const pz=((p.z-(position+PLAYER_Z))%trackLength+trackLength)%trackLength;
    if(pz<SEG*0.7&&overlap(playerX,0.5,p.offset,0.3,1)&&spinT<=0&&speed>MAX_SPEED*0.25){
      if(shieldT>0){p.z=-99999;say('SHIELD BLOCKED IT!');}
      else{spinT=1.3;shake=0.5;say('SLIPPED!');beep(220,0.35,'sawtooth',0.08);}
    }
  }
  peels=peels.filter(p=>p.z>-90000);
  updateShells(dt);updateKarts(dt,false);
  particles=particles.filter(p=>(p.life-=dt)>0);
  for(const p of particles){p.x+=p.vx*dt;p.y+=p.vy*dt;}
  if(shake>0)shake-=dt;
  if(engOsc&&AC){engOsc.frequency.value=55+speedPct*165+(boostT>0?35:0);
    engGain.gain.value=muted?0:0.018+speedPct*0.03;}
}
function updateKarts(dt,grid){
  const mine=totalProgress(lap,position+PLAYER_Z);
  for(const k of karts){
    if(k.spin>0){k.spin-=dt;k.speed=Math.max(0,k.speed-MAX_SPEED*dt); }
    else{
      const ahead=findSeg(k.z+SEG*7);
      let target=MAX_SPEED*k.skill*(1-Math.min(0.34,Math.abs(ahead.curve)*0.055));
      const gap=totalProgress(k.lap,k.z)-mine;           // gentle rubber-banding
      if(gap>SEG*90)target*=0.94;else if(gap<-SEG*90)target*=1.045;
      if(grid)target=0;
      k.speed+=clamp(target-k.speed,-MAX_SPEED*dt*0.8,MAX_SPEED*dt*0.32);
      k.wob+=dt*1.7;
      const want=Math.sin(k.wob)*0.55-clamp(ahead.curve,-5,5)*0.07;
      k.offset=lerp(k.offset,clamp(want,-0.8,0.8),Math.min(1,dt*1.4));
    }
    const old=k.z;k.z=(k.z+k.speed*dt)%trackLength;
    if(old>k.z&&k.speed>0)k.lap++;
    for(const p of peels){
      const pz=((p.z-k.z)%trackLength+trackLength)%trackLength;
      if(pz<SEG*0.7&&overlap(k.offset,0.5,p.offset,0.3,1)&&k.spin<=0){k.spin=1.5;p.z=-99999;if(Math.abs(totalProgress(k.lap,k.z)-mine)<SEG*60)say(k.name+' SLIPPED!');}
    }
  }
  peels=peels.filter(p=>p.z>-90000);
}
function updateShells(dt){
  for(const s of shells){
    s.z=(s.z+MAX_SPEED*1.45*dt)%trackLength;s.life-=dt;
    for(const k of karts){
      const kz=((k.z-s.z)%trackLength+trackLength)%trackLength;
      if(kz<SEG&&overlap(s.offset,0.3,k.offset,0.55,1)&&k.spin<=0){
        k.spin=1.8;s.life=0;say('DIRECT HIT ON '+k.name+'!');beep(180,0.3,'square',0.08);
      }
    }
  }
  shells=shells.filter(s=>s.life>0);
}
function useItem(){
  if(!item||state!=='race')return;
  const it=item;item=null;
  if(it.id==='chili'){boostT=Math.max(boostT,1.7);say('CHILI BOOST!');beep(760,0.25,'triangle',0.09);}
  else if(it.id==='shield'){shieldT=7;say('UMBRELLA SHIELD UP!');beep(540,0.25,'triangle',0.08);}
  else if(it.id==='coconut'){shells.push({z:(position+PLAYER_Z+SEG*2)%trackLength,offset:playerX,life:6});say('COCONUT AWAY!');beep(320,0.2,'square',0.07);}
  else{peels.push({z:(position+PLAYER_Z-SEG*1.5+trackLength)%trackLength,offset:playerX});say('PEEL DROPPED!');beep(300,0.18,'square',0.06);}
}

/* ---------- projection & scenery ---------- */
function project(p,camX,camY,camZ){
  p.camera.x=(p.world.x||0)-camX;p.camera.y=p.world.y-camY;p.camera.z=p.world.z-camZ;
  p.screen.scale=CAM_D/Math.max(1,p.camera.z);
  p.screen.x=Math.round(W/2+p.screen.scale*p.camera.x*W/2);
  p.screen.y=Math.round(H/2-p.screen.scale*p.camera.y*H/2);
  p.screen.w=Math.round(p.screen.scale*ROAD_W*W/2);
}
function poly(x1,y1,x2,y2,x3,y3,x4,y4,c){ctx.fillStyle=c;ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.lineTo(x3,y3);ctx.lineTo(x4,y4);ctx.closePath();ctx.fill();}
function drawSky(){
  const g=ctx.createLinearGradient(0,0,0,H*0.62);
  g.addColorStop(0,'#2b1a5e');g.addColorStop(0.45,'#8e3a7a');g.addColorStop(0.78,'#ff7e47');g.addColorStop(1,'#ffc65c');
  ctx.fillStyle=g;ctx.fillRect(0,0,W,H*0.62);
  // sun with banding, drifting with the curves
  const sx=W/2-((skyOff*900)%(W*1.6))-W*0.1,sy=H*0.40;
  ctx.save();ctx.beginPath();ctx.arc(sx,sy,86,0,TAU);ctx.clip();
  const sg=ctx.createLinearGradient(0,sy-86,0,sy+86);sg.addColorStop(0,'#ffe9a3');sg.addColorStop(1,'#ff7e47');
  ctx.fillStyle=sg;ctx.fillRect(sx-86,sy-86,172,172);
  ctx.fillStyle='rgba(142,58,122,0.55)';
  for(let i=0;i<5;i++)ctx.fillRect(sx-86,sy+18+i*15,172,3+i*1.6);
  ctx.restore();
  // distant islands + sea glitter
  ctx.fillStyle='#4a2a6e';
  for(let layer=0;layer<2;layer++){
    const off=((hillOff*(layer?260:130))%(W)) ;
    ctx.beginPath();ctx.moveTo(0,H*0.52);
    for(let x=0;x<=W;x+=40){
      const y=H*0.52-Math.abs(Math.sin((x+off*(layer+1))*0.006+layer*2))* (layer?34:58)-layer*8;
      ctx.lineTo(x,y);
    }
    ctx.lineTo(W,H*0.56);ctx.lineTo(0,H*0.56);ctx.closePath();
    ctx.fillStyle=layer?'#5d357f':'#3c2264';ctx.fill();
  }
  const sea=ctx.createLinearGradient(0,H*0.52,0,H*0.62);
  sea.addColorStop(0,'#ff9e5e');sea.addColorStop(1,'#7a3a7a');
  ctx.fillStyle=sea;ctx.fillRect(0,H*0.52,W,H*0.10);
  ctx.fillStyle='rgba(255,233,163,0.7)';
  for(let i=0;i<46;i++){const x=(i*173+((frame*2+i*37)%60))%W,y=H*0.53+((i*53)%64);ctx.fillRect(x,y,16+(i%4)*9,2);}
}
function drawSprite(type,x,y,scale){
  const s=scale;if(s<=0)return;
  ctx.save();ctx.translate(x,y);
  if(type==='palm'){
    const h=340*s;ctx.strokeStyle='#6b4632';ctx.lineWidth=Math.max(1,13*s);ctx.lineCap='round';
    ctx.beginPath();ctx.moveTo(0,0);ctx.quadraticCurveTo(26*s,-h*0.6,58*s,-h);ctx.stroke();
    ctx.strokeStyle='#1e8a5a';ctx.lineWidth=Math.max(1,9*s);
    for(let i=0;i<7;i++){const a=-Math.PI*0.95+i*0.34;
      ctx.beginPath();ctx.moveTo(58*s,-h);
      ctx.quadraticCurveTo(58*s+Math.cos(a)*95*s,-h+Math.sin(a)*70*s-26*s,58*s+Math.cos(a)*155*s,-h+Math.sin(a)*70*s+44*s);ctx.stroke();}
    ctx.fillStyle='#8a5a2b';ctx.beginPath();ctx.arc(50*s,-h+10*s,11*s,0,TAU);ctx.arc(68*s,-h+12*s,10*s,0,TAU);ctx.fill();
  }else if(type==='lantern'){
    const h=250*s;ctx.strokeStyle='#3a2a4a';ctx.lineWidth=Math.max(1,8*s);
    ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(0,-h);ctx.stroke();
    const cols=['#ff5d8f','#ffd23f','#2ec4b6'];
    cols.forEach((c,i)=>{const ly=-h+22*s+i*46*s;
      ctx.fillStyle=c;ctx.beginPath();ctx.ellipse(0,ly,21*s,27*s,0,0,TAU);ctx.fill();
      ctx.fillStyle='rgba(255,255,255,0.35)';ctx.beginPath();ctx.ellipse(-6*s,ly-8*s,7*s,11*s,-0.4,0,TAU);ctx.fill();});
  }else if(type==='hut'){
    const w=210*s,h=130*s;ctx.fillStyle='#8a5a3a';ctx.fillRect(-w/2,-h,w,h);
    ctx.fillStyle='#c96f3a';ctx.beginPath();ctx.moveTo(-w*0.62,-h);ctx.lineTo(0,-h-84*s);ctx.lineTo(w*0.62,-h);ctx.closePath();ctx.fill();
    ctx.fillStyle='#ffe9a3';ctx.fillRect(-w*0.3,-h*0.72,w*0.22,h*0.3);ctx.fillRect(w*0.1,-h*0.72,w*0.22,h*0.3);
    ctx.fillStyle='#4a2f1d';ctx.fillRect(-w*0.09,-h*0.52,w*0.18,h*0.52);
  }else if(type==='sign'){
    const h=190*s;ctx.fillStyle='#5a4632';ctx.fillRect(-5*s,-h,10*s,h);
    ctx.fillStyle='#14635d';ctx.beginPath();ctx.roundRect(-72*s,-h-58*s,144*s,62*s,10*s);ctx.fill();
    ctx.strokeStyle='#ffd23f';ctx.lineWidth=Math.max(1,4*s);ctx.stroke();
    ctx.fillStyle='#fff3d6';ctx.font='bold '+Math.max(6,30*s)+'px system-ui';ctx.textAlign='center';
    ctx.fillText('BAY →',0,-h-16*s);
  }else if(type==='boat'){
    const w=200*s;ctx.fillStyle='#7a3a4a';ctx.beginPath();
    ctx.moveTo(-w/2,0);ctx.lineTo(w/2,0);ctx.lineTo(w*0.34,26*s);ctx.lineTo(-w*0.34,26*s);ctx.closePath();ctx.fill();
    ctx.strokeStyle='#3a2a4a';ctx.lineWidth=Math.max(1,6*s);
    ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(0,-150*s);ctx.stroke();
    ctx.fillStyle='#fff3d6';ctx.beginPath();ctx.moveTo(0,-150*s);ctx.lineTo(64*s,-8*s);ctx.lineTo(0,-8*s);ctx.closePath();ctx.fill();
    ctx.fillStyle='#ff5d8f';ctx.beginPath();ctx.moveTo(0,-150*s);ctx.lineTo(38*s,-132*s);ctx.lineTo(0,-116*s);ctx.closePath();ctx.fill();
  }else{ // rock
    ctx.fillStyle='#6e5a7a';ctx.beginPath();
    ctx.moveTo(-70*s,0);ctx.lineTo(-38*s,-58*s);ctx.lineTo(6*s,-84*s);ctx.lineTo(52*s,-44*s);ctx.lineTo(74*s,0);ctx.closePath();ctx.fill();
    ctx.fillStyle='#8a76a0';ctx.beginPath();ctx.moveTo(-38*s,-58*s);ctx.lineTo(6*s,-84*s);ctx.lineTo(20*s,-30*s);ctx.lineTo(-16*s,-18*s);ctx.closePath();ctx.fill();
  }
  ctx.restore();
}
function drawKart(x,y,w,color,steer,spin,flame,name){
  const h=w*0.62;ctx.save();ctx.translate(x,y);
  if(spin)ctx.rotate(Math.sin(frame*0.55)*0.5);
  ctx.rotate(steer*0.05);
  ctx.fillStyle='rgba(20,10,40,0.35)';ctx.beginPath();ctx.ellipse(0,0,w*0.56,w*0.11,0,0,TAU);ctx.fill();
  if(flame){for(const fx of[-0.2,0.2]){const fl=w*(0.2+Math.random()*0.12);
    const fg=ctx.createLinearGradient(0,-h*0.16,0,fl);fg.addColorStop(0,'#fff3a3');fg.addColorStop(0.5,'#ff9f1c');fg.addColorStop(1,'rgba(255,60,40,0)');
    ctx.fillStyle=fg;ctx.beginPath();ctx.moveTo(fx*w-w*0.07,-h*0.16);ctx.lineTo(fx*w+w*0.07,-h*0.16);ctx.lineTo(fx*w,fl);ctx.closePath();ctx.fill();}}
  // rear wheels
  for(const s of[-1,1]){
    ctx.fillStyle='#191924';ctx.beginPath();ctx.roundRect(s*w*0.5-w*0.11,-h*0.42,w*0.22,h*0.42,w*0.06);ctx.fill();
    ctx.fillStyle='#3c3c4e';ctx.beginPath();ctx.roundRect(s*w*0.5-w*0.11,-h*0.42,w*0.22,h*0.13,w*0.05);ctx.fill();
    ctx.fillStyle='#cfd6e4';ctx.beginPath();ctx.arc(s*w*0.5,-h*0.2,w*0.055,0,TAU);ctx.fill();
  }
  // body
  const bg=ctx.createLinearGradient(0,-h,0,0);bg.addColorStop(0,color);bg.addColorStop(1,shade(color,-42));
  ctx.fillStyle=bg;ctx.beginPath();
  ctx.moveTo(-w*0.46,-h*0.1);ctx.quadraticCurveTo(-w*0.48,-h*0.62,-w*0.24,-h*0.7);
  ctx.lineTo(w*0.24,-h*0.7);ctx.quadraticCurveTo(w*0.48,-h*0.62,w*0.46,-h*0.1);
  ctx.quadraticCurveTo(0,h*0.04,-w*0.46,-h*0.1);ctx.closePath();ctx.fill();
  ctx.fillStyle='rgba(255,255,255,0.28)';ctx.beginPath();ctx.ellipse(-w*0.18,-h*0.58,w*0.2,h*0.09,-0.3,0,TAU);ctx.fill();
  // spoiler + stripe
  ctx.fillStyle=shade(color,-30);ctx.beginPath();ctx.roundRect(-w*0.52,-h*0.98,w*1.04,h*0.13,w*0.05);ctx.fill();
  ctx.fillRect(-w*0.34,-h*0.88,w*0.09,h*0.24);ctx.fillRect(w*0.25,-h*0.88,w*0.09,h*0.24);
  ctx.fillStyle='#fff7e0';ctx.fillRect(-w*0.07,-h*0.7,w*0.14,h*0.56);
  // exhausts + lights
  ctx.fillStyle='#9aa3b5';for(const s of[-1,1]){ctx.beginPath();ctx.arc(s*w*0.2,-h*0.16,w*0.055,0,TAU);ctx.fill();
    ctx.fillStyle='#2a2a38';ctx.beginPath();ctx.arc(s*w*0.2,-h*0.16,w*0.032,0,TAU);ctx.fill();ctx.fillStyle='#9aa3b5';}
  ctx.fillStyle='#ff3b30';for(const s of[-1,1]){ctx.beginPath();ctx.roundRect(s*w*0.36-w*0.07,-h*0.34,w*0.14,h*0.09,4);ctx.fill();}
  // driver: suit, arms, helmet
  ctx.fillStyle=shade(color,-18);ctx.beginPath();ctx.ellipse(0,-h*0.7,w*0.17,h*0.2,0,0,TAU);ctx.fill();
  ctx.strokeStyle=shade(color,-18);ctx.lineWidth=w*0.065;ctx.lineCap='round';
  for(const s of[-1,1]){ctx.beginPath();ctx.moveTo(s*w*0.14,-h*0.78);
    ctx.quadraticCurveTo(s*w*0.3,-h*0.8,s*w*0.2,-h*0.9);ctx.stroke();}
  const hg=ctx.createRadialGradient(-w*0.07,-h*1.28,w*0.03,0,-h*1.14,w*0.24);
  hg.addColorStop(0,'#ffffff');hg.addColorStop(0.35,color);hg.addColorStop(1,shade(color,-38));
  ctx.fillStyle=hg;ctx.beginPath();ctx.arc(0,-h*1.08,w*0.155,0,TAU);ctx.fill();
  ctx.fillStyle='rgba(20,24,48,0.85)';ctx.beginPath();ctx.ellipse(0,-h*1.04,w*0.11,h*0.08,0,0,Math.PI);ctx.fill();
  ctx.fillStyle='#fff7e0';ctx.fillRect(-w*0.035,-h*1.24,w*0.07,h*0.24);
  if(name&&w>64){ctx.font='bold '+Math.min(19,w*0.13)+'px system-ui';ctx.textAlign='center';
    ctx.lineWidth=4;ctx.strokeStyle='rgba(20,10,40,0.75)';ctx.strokeText(name,0,-h*1.52);
    ctx.fillStyle='#ffffff';ctx.fillText(name,0,-h*1.52);}
  ctx.restore();
}
function shade(hex,amt){
  const n=parseInt(hex.slice(1),16);
  const r=clamp((n>>16)+amt,0,255),g=clamp(((n>>8)&255)+amt,0,255),b=clamp((n&255)+amt,0,255);
  return'rgb('+r+','+g+','+b+')';
}
function drawCrate(x,y,w){
  const bob=Math.sin(frame*0.09+x*0.01)*w*0.06;ctx.save();ctx.translate(x,y-w*0.5+bob);
  ctx.fillStyle='rgba(255,210,63,0.25)';ctx.beginPath();ctx.arc(0,0,w*0.75,0,TAU);ctx.fill();
  const g=ctx.createLinearGradient(0,-w/2,0,w/2);g.addColorStop(0,'#ffe27a');g.addColorStop(1,'#ff9f1c');
  ctx.fillStyle=g;ctx.beginPath();ctx.roundRect(-w/2,-w/2,w,w,w*0.16);ctx.fill();
  ctx.strokeStyle='#b85c00';ctx.lineWidth=Math.max(1.5,w*0.06);ctx.stroke();
  ctx.fillStyle='#fff7e0';ctx.font='bold '+w*0.62+'px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.fillText('?',0,w*0.03);ctx.restore();ctx.textBaseline='alphabetic';
}

/* ---------- render ---------- */
function render(){
  ctx.save();
  if(shake>0)ctx.translate((Math.random()-0.5)*shake*22,(Math.random()-0.5)*shake*14);
  drawSky();
  const base=findSeg(position),basePct=(position%SEG)/SEG;
  const playerSeg=findSeg(position+PLAYER_Z),playerPct=((position+PLAYER_Z)%SEG)/SEG;
  const playerY=lerp(playerSeg.p1.world.y,playerSeg.p2.world.y,playerPct);
  let maxY=H,x=0,dx=-(base.curve*basePct);
  const drawn=[];
  for(let n=0;n<DRAW;n++){
    const seg=segments[(base.index+n)%segments.length];
    seg.looped=seg.index<base.index;seg.fog=Math.pow(n/DRAW,2)*FOG;seg.clip=maxY;
    const camZ=position-(seg.looped?trackLength:0);
    project(seg.p1,playerX*ROAD_W-x,playerY+CAM_H,camZ);
    project(seg.p2,playerX*ROAD_W-x-dx,playerY+CAM_H,camZ);
    x+=dx;dx+=seg.curve;
    seg.p1.screen.y=Math.round(seg.p1.screen.y);seg.p2.screen.y=Math.round(seg.p2.screen.y);
    if(seg.p1.camera.z<=CAM_D||seg.p2.screen.y>=seg.p1.screen.y||seg.p2.screen.y>=maxY)continue;
    drawSegment(seg);maxY=seg.p1.screen.y;drawn.push(seg);
  }
  // sprites, karts, crates back-to-front
  for(let n=drawn.length-1;n>=0;n--){
    const seg=drawn[n],scale=seg.p1.screen.scale;
    for(const sp of seg.sprites){
      const sx=seg.p1.screen.x+scale*sp.offset*ROAD_W*W/2;
      drawSprite(sp.type,sx,seg.p1.screen.y,scale*W*1.7);
    }
    for(const c of seg.crates)if(c.taken<=0){
      const sx=seg.p1.screen.x+scale*c.offset*ROAD_W*W/2;
      drawCrate(sx,seg.p1.screen.y,Math.max(4,scale*ROAD_W*W*0.055));
    }
    for(const p of peels)if(findSeg(p.z)===seg){
      const sx=seg.p1.screen.x+scale*p.offset*ROAD_W*W/2,w=Math.max(3,scale*ROAD_W*W*0.035);
      ctx.font=w*1.6+'px system-ui';ctx.textAlign='center';ctx.fillText('🍌',sx,seg.p1.screen.y);
    }
    for(const s of shells)if(findSeg(s.z)===seg){
      const sx=seg.p1.screen.x+scale*s.offset*ROAD_W*W/2,w=Math.max(3,scale*ROAD_W*W*0.032);
      ctx.font=w*1.7+'px system-ui';ctx.textAlign='center';ctx.fillText('🥥',sx,seg.p1.screen.y-w*0.4);
    }
    for(const k of karts)if(findSeg(k.z)===seg){
      const pct=(k.z%SEG)/SEG;
      const sx=lerp(seg.p1.screen.x,seg.p2.screen.x,pct)+scale*k.offset*ROAD_W*W/2;
      const sy=lerp(seg.p1.screen.y,seg.p2.screen.y,pct);
      drawKart(sx,sy,Math.max(6,scale*ROAD_W*W*0.13),k.color,0,k.spin>0,false,k.name);
    }
  }
  // player kart
  const bounce=speed>0?Math.sin(frame*0.7)*Math.min(2.4,speed/MAX_SPEED*2.4):0;
  const px=W/2+steerVis*26,py=H-34+bounce;
  if(shieldT>0){ctx.strokeStyle='rgba(120,220,255,0.85)';ctx.lineWidth=4;
    ctx.fillStyle='rgba(120,220,255,0.16)';ctx.beginPath();ctx.arc(px,py-95,128,0,TAU);ctx.fill();ctx.stroke();}
  drawKart(px,py,300,'#19b8a6',steerVis,spinT>0,boostT>0,null);
  for(const p of particles){ctx.globalAlpha=clamp(p.life*2,0,1);ctx.fillStyle=p.c;
    ctx.beginPath();ctx.arc(p.x,p.y,p.r,0,TAU);ctx.fill();}
  ctx.globalAlpha=1;
  ctx.restore();
  drawHUD();
  if(state==='title')drawTitle();
  if(state==='count')drawCountdown();
  if(state==='finish')drawFinish();
  if(state==='pause')drawPause();
}
function drawSegment(seg){
  const p1=seg.p1.screen,p2=seg.p2.screen,c=seg.color;
  const sand=c?'#2a945f':'#31a36c',grass=c?'#2e9e6b':'#35ab74';
  ctx.fillStyle=seg.index%17<9?grass:sand;ctx.fillRect(0,p2.y,W,p1.y-p2.y);
  const r1=p1.w*0.13,r2=p2.w*0.13,l1=p1.w*0.035,l2=p2.w*0.035;
  poly(p1.x-p1.w-r1,p1.y,p1.x-p1.w,p1.y,p2.x-p2.w,p2.y,p2.x-p2.w-r2,p2.y,c?'#e63946':'#fff7e0');
  poly(p1.x+p1.w+r1,p1.y,p1.x+p1.w,p1.y,p2.x+p2.w,p2.y,p2.x+p2.w+r2,p2.y,c?'#e63946':'#fff7e0');
  poly(p1.x-p1.w,p1.y,p1.x+p1.w,p1.y,p2.x+p2.w,p2.y,p2.x-p2.w,p2.y,c?'#4a4a5e':'#51516a');
  if(c)for(let lane=1;lane<LANES;lane++){
    const lx1=p1.x-p1.w+2*p1.w*lane/LANES,lx2=p2.x-p2.w+2*p2.w*lane/LANES;
    poly(lx1-l1/2,p1.y,lx1+l1/2,p1.y,lx2+l2/2,p2.y,lx2-l2/2,p2.y,'rgba(255,247,224,0.85)');
  }
  if(seg.index===0){ // chequered start line
    const cols=10;for(let i=0;i<cols;i++){
      const fx1=p1.x-p1.w+2*p1.w*i/cols,fx2=p1.x-p1.w+2*p1.w*(i+1)/cols;
      const gx1=p2.x-p2.w+2*p2.w*i/cols,gx2=p2.x-p2.w+2*p2.w*(i+1)/cols;
      poly(fx1,p1.y,fx2,p1.y,gx2,p2.y,gx1,p2.y,i%2?'#15151f':'#ffffff');
    }
  }
  if(seg.fog>0.02){ctx.fillStyle='rgba(255,158,94,'+clamp(seg.fog*0.16,0,0.62)+')';
    ctx.fillRect(0,p2.y,W,p1.y-p2.y);}
}
function panel(x,y,w,h){ctx.fillStyle='rgba(22,14,48,0.72)';ctx.beginPath();ctx.roundRect(x,y,w,h,16);ctx.fill();
  ctx.strokeStyle='rgba(255,210,63,0.55)';ctx.lineWidth=2;ctx.stroke();}
function drawHUD(){
  if(state==='title')return;
  const pos=state==='finish'?finalPos:playerPos();
  panel(24,22,238,104);
  ctx.fillStyle='#ffd23f';ctx.font='900 54px system-ui';ctx.textAlign='left';
  ctx.fillText('P'+pos,42,82);
  ctx.fillStyle='#ffffff';ctx.font='bold 21px system-ui';
  ctx.fillText('LAP '+Math.min(lap,3)+' / 3',140,58);
  ctx.font='600 18px system-ui';ctx.fillStyle='#cfd6ff';
  ctx.fillText(fmt(raceTime),140,86);
  panel(W-262,22,238,104);
  ctx.textAlign='right';ctx.fillStyle='#ffffff';ctx.font='900 50px system-ui';
  ctx.fillText(Math.round(speed/MAX_SPEED*168),W-118,82);
  ctx.font='bold 19px system-ui';ctx.fillStyle='#ffd23f';ctx.fillText('km/h',W-44,82);
  // item slot
  panel(W-150,H-168,118,118);
  ctx.textAlign='center';
  if(item){ctx.font='58px system-ui';ctx.fillText(item.icon,W-91,H-96);
    ctx.font='bold 14px system-ui';ctx.fillStyle='#ffd23f';ctx.fillText('[Space]',W-91,H-66);}
  else{ctx.font='bold 15px system-ui';ctx.fillStyle='rgba(255,255,255,0.55)';
    ctx.fillText('NO ITEM',W-91,H-104);}
  if(boostT>0){ctx.fillStyle='#ff9f1c';ctx.font='900 24px system-ui';ctx.fillText('BOOST!',W-91,H-182);}
  if(driftCharge>0.1){panel(W/2-110,H-46,220,26);
    ctx.fillStyle=driftCharge>0.9?'#ffd23f':'#7be0d3';
    ctx.beginPath();ctx.roundRect(W/2-102,H-39,204*clamp(driftCharge/1.2,0,1),12,6);ctx.fill();}
  drawMinimap();
  if(msgT>0&&state!=='finish'){
    ctx.font='900 44px system-ui';ctx.textAlign='center';
    ctx.lineWidth=8;ctx.strokeStyle='rgba(22,14,48,0.8)';ctx.strokeText(msg,W/2,150);
    ctx.fillStyle='#ffd23f';ctx.fillText(msg,W/2,150);
  }
  ctx.font='600 16px system-ui';ctx.textAlign='left';ctx.fillStyle='rgba(255,255,255,0.8)';
  ctx.fillText('↑ drive · ←→ steer · Shift drift · Space item · P pause · M mute',26,H-24);
}
function drawMinimap(){
  const mx=44,my=H-212,mw=190,mh=150;
  panel(mx-14,my-14,mw+28,mh+28);
  const pts=[];let x=0,y=0,ang=-Math.PI/2;
  for(const s of segments){ang+=s.curve*0.011;x+=Math.cos(ang);y+=Math.sin(ang);pts.push([x,y]);}
  let minX=1e9,maxX=-1e9,minY=1e9,maxY=-1e9;
  for(const p of pts){minX=Math.min(minX,p[0]);maxX=Math.max(maxX,p[0]);minY=Math.min(minY,p[1]);maxY=Math.max(maxY,p[1]);}
  const sc=Math.min(mw/(maxX-minX),mh/(maxY-minY));
  const map=p=>[mx+(p[0]-minX)*sc,my+(p[1]-minY)*sc];
  ctx.strokeStyle='rgba(255,255,255,0.9)';ctx.lineWidth=5;ctx.lineJoin='round';ctx.beginPath();
  pts.forEach((p,i)=>{const q=map(p);i?ctx.lineTo(q[0],q[1]):ctx.moveTo(q[0],q[1]);});
  ctx.closePath();ctx.stroke();
  for(const k of karts){const q=map(pts[findSeg(k.z).index]);
    ctx.fillStyle=k.color;ctx.beginPath();ctx.arc(q[0],q[1],4.5,0,TAU);ctx.fill();}
  const q=map(pts[findSeg(position+PLAYER_Z).index]);
  ctx.fillStyle='#19b8a6';ctx.strokeStyle='#ffffff';ctx.lineWidth=2.5;
  ctx.beginPath();ctx.arc(q[0],q[1],7,0,TAU);ctx.fill();ctx.stroke();
}
function bigTitle(lines,y0){
  ctx.textAlign='center';
  lines.forEach((L,i)=>{ctx.font='900 '+L[1]+'px system-ui';
    ctx.lineWidth=10;ctx.strokeStyle='rgba(22,14,48,0.85)';
    ctx.strokeText(L[0],W/2,y0+i*L[1]*1.12);ctx.fillStyle=L[2];ctx.fillText(L[0],W/2,y0+i*L[1]*1.12);});
}
function drawTitle(){
  const g=ctx.createLinearGradient(0,0,0,H);g.addColorStop(0,'rgba(22,14,48,0.25)');g.addColorStop(1,'rgba(22,14,48,0.72)');
  ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
  bigTitle([['MONSOON BAY',86,'#ffd23f'],['KART GRAND PRIX',86,'#ffffff']],128);
  ctx.font='700 25px system-ui';ctx.fillStyle='#ffe9c9';ctx.textAlign='center';
  ctx.fillText('8 karts · 3 laps · item crates · drift boosts — cross the gantry first!',W/2,330);
  panel(W/2-330,362,660,158);
  ctx.font='600 22px system-ui';ctx.fillStyle='#ffffff';
  ctx.fillText('↑ / W  drive        ← →  steer        ↓ / S  brake',W/2,408);
  ctx.fillText('Shift + steer  drift, release for boost',W/2,446);
  ctx.fillText('Space  use item  🌶 chili  🥥 coconut  ☂ shield  🍌 peel',W/2,484);
  const pulse=1+Math.sin(frame*0.08)*0.04;
  ctx.save();ctx.translate(W/2,592);ctx.scale(pulse,pulse);
  ctx.fillStyle='#ff5d3a';ctx.beginPath();ctx.roundRect(-190,-38,380,76,38);ctx.fill();
  ctx.fillStyle='#ffffff';ctx.font='900 34px system-ui';ctx.fillText('▶  START RACE',0,12);ctx.restore();
  ctx.font='600 17px system-ui';ctx.fillStyle='rgba(255,255,255,0.85)';
  ctx.fillText('Press Enter or click to race',W/2,664);
}
function drawCountdown(){
  const n=Math.ceil(countdown);
  ctx.textAlign='center';
  for(let i=0;i<3;i++){ctx.beginPath();ctx.arc(W/2-70+i*70,190,27,0,TAU);
    ctx.fillStyle=(3-n)>=i?'#ff3b30':'rgba(255,255,255,0.25)';ctx.fill();
    ctx.strokeStyle='rgba(22,14,48,0.7)';ctx.lineWidth=4;ctx.stroke();}
  bigTitle([[n>0?String(n):'GO!',120,'#ffd23f']],360);
  ctx.font='700 24px system-ui';ctx.fillStyle='#ffffff';
  ctx.fillText('Hold ↑ … and launch on GO!',W/2,430);
}
function drawFinish(){
  ctx.fillStyle='rgba(22,14,48,0.55)';ctx.fillRect(0,0,W,H);
  // confetti
  for(let i=0;i<90;i++){const x=(i*137+frame*(1+i%3))%W,y=(i*89+frame*(2+i%4))%H;
    ctx.fillStyle=['#ffd23f','#ff5d8f','#2ec4b6','#ffffff'][i%4];
    ctx.save();ctx.translate(x,y);ctx.rotate(frame*0.05+i);ctx.fillRect(-6,-3,12,6);ctx.restore();}
  bigTitle([[finalPos===1?'🏆 YOU WIN!':'FINISHED P'+finalPos,84,finalPos===1?'#ffd23f':'#ffffff']],150);
  panel(W/2-300,196,600,300);
  const rows=[['Race time',fmt(finishTime)],['Best lap',fmt(bestLap)],['Final position','P'+finalPos+' of 8']];
  rows.forEach((r,i)=>{ctx.font='600 25px system-ui';ctx.fillStyle='#cfd6ff';ctx.textAlign='left';
    ctx.fillText(r[0],W/2-240,262+i*62);
    ctx.font='900 32px system-ui';ctx.fillStyle='#ffffff';ctx.textAlign='right';
    ctx.fillText(r[1],W/2+240,262+i*62);});
  // podium of rivals by progress
  const order=[...karts].sort((a,b)=>totalProgress(b.lap,b.z)-totalProgress(a.lap,a.z)).slice(0,3);
  ctx.textAlign='center';ctx.font='700 21px system-ui';ctx.fillStyle='#ffd23f';
  ctx.fillText('Closest rivals: '+order.map(k=>k.name).join(' · '),W/2,462);
  ctx.font='900 30px system-ui';ctx.fillStyle='#ffffff';
  ctx.fillText('Press Enter to race again',W/2,576);
}
function drawPause(){
  ctx.fillStyle='rgba(22,14,48,0.6)';ctx.fillRect(0,0,W,H);
  bigTitle([['PAUSED',72,'#ffffff']],320);
  ctx.font='700 24px system-ui';ctx.fillStyle='#ffe9c9';ctx.textAlign='center';
  ctx.fillText('P or Esc to resume · R to restart',W/2,390);
}

/* ---------- input / loop / shots ---------- */
addEventListener('keydown',e=>{
  if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code))e.preventDefault();
  keys[e.code]=true;audio();if(AC&&AC.state==='suspended')AC.resume();
  if(e.code==='Space')useItem();
  if(e.code==='Enter'){if(state==='title'||state==='finish')resetRace();}
  if(e.code==='KeyM'){muted=!muted;if(engGain)engGain.gain.value=0;}
  if(e.code==='KeyR'&&state!=='title')resetRace();
  if(e.code==='KeyP'||e.code==='Escape'){
    if(state==='race')state='pause';else if(state==='pause')state='race';}
});
addEventListener('keyup',e=>keys[e.code]=false);
cv.addEventListener('pointerdown',e=>{
  audio();if(AC&&AC.state==='suspended')AC.resume();
  if(state==='title'||state==='finish'){resetRace();return;}
  const r=cv.getBoundingClientRect(),x=(e.clientX-r.left)/r.width;
  keys[x<0.33?'ArrowLeft':x>0.66?'ArrowRight':'ArrowUp']=true;
});
addEventListener('pointerup',()=>{keys.ArrowLeft=keys.ArrowRight=keys.ArrowUp=false;});
function setupShot(n){
  shotMode=n;resetRace();
  if(n===1){state='title';position=SEG*6;speed=0;
    karts.forEach((k,i)=>{k.z=SEG*(8+i*2);k.offset=i%2?0.45:-0.45;});}
  if(n===2){state='race';position=SEG*120;speed=MAX_SPEED*0.82;playerX=-0.25;lap=2;raceTime=74.32;
    item=ITEMS[0];karts.forEach((k,i)=>{k.z=position+SEG*(i<3?9+i*7:-(i-2)*14);k.offset=[-0.5,0.35,0.05,-0.2,0.6,-0.65,0.15][i];k.lap=2;});
    say('LAP 2');}
  if(n===3){state='race';position=SEG*300;speed=MAX_SPEED*0.94;playerX=0.3;lap=3;raceTime=151.08;
    boostT=1.2;driftCharge=1.1;steerVis=0.8;item=ITEMS[1];
    karts.forEach((k,i)=>{k.z=position+SEG*(i<2?7+i*8:-(i-1)*13);k.offset=[0.55,-0.4,0.1,-0.6,0.3,-0.15,0.65][i];k.lap=3;});
    say('FINAL LAP!');}
  if(n===4){state='finish';position=SEG*10;speed=MAX_SPEED*0.4;lap=4;raceTime=finishTime=213.46;
    bestLap=68.21;finalPos=1;finished=true;
    karts.forEach((k,i)=>{k.z=position+SEG*(14+i*9);k.offset=i%2?0.4:-0.4;k.lap=3;});}
  for(let i=0;i<40;i++)update(0); // settle particles/messages without moving
  frame=140;
}
const shot=new URLSearchParams(location.search).get('shot');
if(shot)setupShot(parseInt(shot,10)||1);else{buildTrack();
  karts=RIVALS.map((r,i)=>({...r,offset:i%2?0.45:-0.45,z:(i+1)*SEG*2.2,speed:0,lap:1,spin:0,wob:i,finished:false}));
  state='title';position=SEG*6;}
let last=performance.now();
function loop(now){
  const dt=Math.min(0.05,(now-last)/1000);last=now;
  if(state!=='pause'&&!shotMode)update(dt);
  if(state==='title'&&!shotMode){position=(position+SEG*7*dt)%trackLength;frame++;}
  render();requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
