'use strict';
// Adapted from Take One's slider-crank demo. The connecting rod retains a
// fixed length as the crank rotates, constraining the piston to its axis.
function drawScene(canvas, frame, tall, state, names) {
const ctx=canvas.getContext('2d');
const PI=Math.PI, orange='#dc1f3a', cream='#fff8e8';
function box(x,y,w,h,color,r=0) {
  ctx.fillStyle=color;
  if(!r) {ctx.fillRect(x,y,w,h);return}
  ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fill();
}
function line(x,y,a,b,c,w=1) {
  ctx.strokeStyle=c;ctx.lineWidth=w;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(a,b);ctx.stroke();
}
function ring(x,y,r,c,w=0){
  ctx.beginPath();ctx.arc(x,y,r,0,2*PI);
  if(w){ctx.lineWidth=w;ctx.strokeStyle=c;ctx.stroke()}
  else {ctx.fillStyle=c;ctx.fill()}
}
function gradient(a,b,c,d,colors){
  const g=ctx.createLinearGradient(a,b,c,d);
  colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color));return g;
}
function label(txt,x,y,size,color=cream,anchor='left'){
  ctx.fillStyle=color;ctx.textAlign=anchor;ctx.textBaseline='middle';
  ctx.font='bold '+size+'px ui-monospace, Menlo, Consolas, monospace';ctx.fillText(txt,x,y);
}
const steel=['#3f4342','#e2ded2','#898a83','#62655e','#383c39','#999b90','#454844'];
const alloy=["#143833","#b0ffea","#7edfc7","#4b9785","#22403d","#7defd1","#233b36"];
const copper=['#361016','#ff8393','#ff4258','#dc1f3a','#a81220','#f41c38','#560f1a'];
function bolt(x,y,r) {
  ring(x,y,r+2,'#101212');ring(x,y,r,gradient(x-r,y-r,x+r,y+r,steel));
  ring(x,y,r*.7,'#383b38');ring(x,y,r*.54,'#0f100f');
  line(x-r*.36,y,x+r*.36,y,'#71746b',r*.18);
}
function wheel(){
  ring(0,0,145,'#090b0a');
  ring(0,0,141,gradient(-124,-94,110,134,steel));
  ring(0,0,136,'#191b1a');ring(0,0,132,'#6c716a',2);
  ring(0,0,126,gradient(-72,-124,30,86,['#363938','#1b1e1f','#333633']));
  for(let i=0;i<72;i++){
    ctx.rotate(PI/36);
    line(0,-135,0,i%6===0?-120:-129,i%6===0?cream:'#82837d',i%6===0?2:1);
  }
  for(let i=0;i<8;i++) {
    ctx.rotate(PI/4);
    ring(0,94,25,'#74756d');
    ring(0,93,25,'#0f1211');ring(0,91,21,'#070807');
    ctx.save();ctx.rotate(PI/8);bolt(0,106,6);ctx.restore();
  }
  ring(0,0,64,'#121514');ring(0,0,60,'#424440');ring(0,0,54,'#191b18');bolt(0,0,37);
  box(-28,-89,56,101,gradient(-28,0,28,0,copper),17);
  ring(0,-89,34,gradient(-37,-57,23,-120,steel));bolt(0,-89,25);
}
function cylinder(){
  for(let sign of [-1,1]){
    ctx.save();ctx.scale(1,sign);
    box(166,71,428,45,'#171914');
    box(166,71,428,40,gradient(0,71,0,111,['#7c7c73','#383932','#252626','#514f49']),3);
    box(160,70,443,5,'#99988d');
    box(160,75,443,2,'#353632');
    for(let i=0;i<40;i++)line(169+i*10,106,193+i*10,82,'#777769',1.35);
    for(let i=0;i<13;i++)box(181+i*31,110,19,8,'#30312e',2);
    box(156,66,12,53,gradient(156,0,168,0,steel),1);
    box(586,66,12,53,gradient(586,0,598,0,steel),1);
    ctx.restore();
  }
  box(583,-67,15,134,gradient(0,-70,0,70,steel));
}
function piston(x){
  ctx.save();ctx.translate(x,0);
  box(-64,-69,143,138,gradient(0,-69,0,69,steel),5);
  box(-64,-59,104,117,gradient(0,-60,0,60,['#252624','#131410','#4e514d']),4);
  box(40,-69,40,138,gradient(0,-69,0,69,alloy),3);
  for(let i of [43,51,62]){box(i,-70,5,140,'#0f1110');box(i+3,-69,1,138,'#bba591')}
  for(let i of [-1,1]){box(-60,i*57-3,97,5,'#92938a',2);box(-57,i*63-1,91,2,'#454740',1)}
  ring(0,0,47,'#111310');ring(0,0,44,gradient(-27,-34,28,35,steel));
  ctx.restore();
}
function rod(x,y,a,b) {
  ctx.save();ctx.translate(x,y);ctx.rotate(Math.atan2(b-y,a-x));
  const len=Math.hypot(a-x,b-y);
  box(0,-19,len,38,gradient(0,-19,0,19,copper),2);
  box(35,-10,len-70,20,'#710c19',9);box(37,-7,len-74,15,'#ca1022',7);
  line(46,-8,len-46,-8,'#4a1b10',1.5);
  for(let z of [0,len]){
    ring(z,0,38,gradient(z-25,-25,z+23,34,copper));
    ring(z,0,32,'#702212');ring(z,0,28,'#ff415b');
    bolt(z,0,26);
  }
  ctx.restore();
}
function paint() {
  const w=tall?540:960,h=tall?960:540;
  ctx.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
  const t=frame/30, phase=Math.floor(t/3), angle=t*PI*.8333333333333334-.44;
  const bg=ctx.createRadialGradient(w*.53,h*.32,40,w*.58,h*.49,w*.72);
  bg.addColorStop(0,'#363339');bg.addColorStop(.6,'#1c1b1e');bg.addColorStop(1,'#101013');
  box(0,0,w,h,bg);
  for(let i=0;i<w;i+=32)line(i,0,i,h,'#e6dbc00f');
  for(let i=0;i<h;i+=32)line(0,i,w,i,'#e6dbc00f');
  const zoom=state.zoom ? Math.max(0,Math.min(1,(t-4.5)*1.6,(8.5-t)*1.6)) : 0;
  const size=(tall ? .74+zoom*.035 : 1.045*(1+zoom*.19));
  const x=89*Math.cos(angle), y=89*Math.sin(angle);
  const px=x+Math.sqrt(370**2-y**2);
  ctx.save();ctx.translate(tall?251:244-zoom*98,tall?530+zoom*12:247);
  if(tall)ctx.rotate(-PI/2);
  ctx.scale(size,size);
  line(-175,0,624,0,'#eeeecc48');
  ring(0,0,165,'#aaa89670',1);
  for(let i=0;i<48;i++){ctx.rotate(PI/24);line(0,-163,0,-158,'#b5b4a280',1.2)}
  box(160,-70,428,140,'#0e0f0e88');
  box(px+79,-69,506-px,138,gradient(px+80,0,586,0,['#ff425830','#c3102010']));
  cylinder();
  ctx.save();ctx.rotate(angle+PI/2);wheel();ctx.restore();piston(px);
  ctx.shadowColor='#0009';ctx.shadowBlur=12;ctx.shadowOffsetY=8;
  rod(x,y,px,0);ctx.shadowBlur=0;ctx.shadowOffsetY=0;
  ring(0,0,89,'#ff425899',1.2);
  const point=[[x,y],[(x+px)*.5,y*.5],[px,0],[px+76,0]][phase];
  ctx.restore();
  const sx=tall?251+point[1]*size:244-zoom*98+point[0]*size;
  const sy=tall?530+zoom*12-point[0]*size:247+point[1]*size;
  if (state.labels) {
  const text=names[phase].toUpperCase();
  const ex=tall?136:Math.max(170,Math.min(828,sx+68)),ey=tall?phase<2?322:139:79;
  line(sx,sy,ex,ey,'#f8f2e4aa',1.35);ring(sx,sy,10,'#f6f1d6bb',1.4);ring(sx,sy,4,cream);
  ctx.font='bold 17px monospace';
  const len=ctx.measureText(text).width+24;
  box(ex-len/2,ey-29,len,29,orange,2);label(text,ex,ey-14,17,'#fff','center');
  }
  label('FIG. 01',25,32,15,'#bfbdb1');
  label('SLIDER–CRANK',w-25,32,15,'#bfbdb1','right');
  if(state.cc){
    const [a,b]=state.words[phase];
    const fs=state.size*(tall?.9:1);
    ctx.font='bold '+fs+'px Arial, sans-serif';
    const gap=a && b ? ctx.measureText(' ').width : 0;
    const aw=ctx.measureText(a).width, bw=ctx.measureText(b).width;
    const scale=Math.min(1,(w-64)/(tall?Math.max(aw,bw):aw+gap+bw));
    ctx.save();
    ctx.translate(w/2,h-(tall?241:63));ctx.scale(scale,scale);
    ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.fillStyle=cream;ctx.fillText(a,tall?0:-(gap+bw)/2,tall?-fs*.55:0);
    ctx.fillStyle=state.color;ctx.fillText(b,tall?0:(gap+aw)/2,tall?fs*.55:0);
    ctx.restore();
  }
}
paint();
}
