'use strict';

// The far clock in the standard desktop board layout. Each row describes
// ink coverage in 2x2 cells (0 empty, 1 half, + three quarters, 2 full). Comparing whole
// glyphs lets an obscured stroke fail instead of guessing a plausible time.
const digits=[
 '0122210 0221220 1200021 2200022 2100012 2200022 1200021 0221220 0122210',
 '0012+00 0122+00 021++00 000++00 000++00 000++00 000++00 000++00 000++00',
 '0122200 1211220 0000021 0000120 0001220 0012200 0122000 0221110 1222221',
 '0122200 1211210 0000120 0011210 0022210 0000120 0000120 1211220 0122200',
 '0000220 0002220 0012220 0021220 0220220 2221221 2222222 0000220 0000220',
 '0122220 0211100 0210000 0222200 0111220 0000021 0000021 0111220 0022210',
 '0012210 0221100 1200000 1222200 1221220 1200021 1200021 0221220 0022200',
 '1222221 0111121 0000220 0001210 0002200 0012100 0022000 0121000 0220000',
 '0022200 0221220 0210120 0221220 0222220 1200021 1200021 0221220 0122210',
 '0122200 1221220 1200121 1200121 0221221 0122121 0000121 0011220 0222100'
].map(mask);
const colon=mask('000 000 020 021 000 000 021 020 000');
function mask(rows){return Array.from(rows.replaceAll(' ',''),n=>n==='+' ? 0.75 : Number(n)/2);}

function cells(pixels,x,y,width){
 const values=[];
 for(let j=0;j<18;j+=2){
  for(let i=0;i<width;i+=2){
   const k=(y+j)*80+x+i;
   values.push((pixels[k]+pixels[k+1]+pixels[k+80]+pixels[k+81])/4);
  }
 }
 return values;
}
function distance(a,b){
 let error=0;
 for(let i=0;i<a.length;i++)error+=(a[i]-b[i])**2;
 return error/a.length;
}
function recognize(cells){
 const scores=digits.map((digit,n)=>({n,error:distance(cells,digit)})).sort((a,b)=>a.error-b.error);
 // Require a close fit and a clear margin over the next digit.
 if(scores[0].error>.065||scores[1].error-scores[0].error<.03)return null;
 return scores[0].n;
}

// Input is one 80x32 gray8 crop at boardRight-81, boardTop-45 in 1920x1080.
// No interpolation or history. Never synthesize a tick between observations.
function readClock(gray){
 if(!(gray instanceof Uint8Array)||gray.length!==80*32)return null;
 const tone=gray[8*80+7],active=tone>=40&&tone<=95;
 if(!active&&(tone<115||tone>195))return null;
 const pixels=new Uint8Array(gray.length);
 for(let k=0;k<gray.length;k++){
  const diff=active?gray[k]-tone:tone-gray[k];
  const x=k%80,y=Math.floor(k/80);
  if((x<18||x>=77||y<4||y>=30)&&Math.abs(diff)>20)return null;
  pixels[k]=Number(diff>(active?88:24));
 }
 // Align on the separator, independently of the value shown.
 let best=Infinity,dx,dy;
 for(let y=-2;y<=2;y++)for(let x=-2;x<=2;x++){
  const error=distance(cells(pixels,38+x,8+y,6),colon);
  if(error<best){best=error;dx=x;dy=y;}
 }
 if(best>.055)return null;
 const [m,t,s]=[23,46,60].map(x=>recognize(cells(pixels,x+dx,8+dy,14)));
 if(m===null||t===null||s===null||t>5)return null;
 return String(m)+':'+t+s;
}
// The near clock stays light-on-dark even while stopped. Normalize its
// two background tones separately and keep the same glyph tests.
function readNear(gray){
 if(!(gray instanceof Uint8Array)||gray.length!==80*32)return null;
 const bg=gray[8*80+7];
 if(bg<30||bg>70)return null;
 const threshold=bg<50?127:52;
 return readClock(gray.map(v=>v-bg>threshold?220:55));
}
module.exports={readClock,readNear};
