'use strict';

// The 1 Hz analysis pass already supplies 64 × 36 grayscale frames. The
// background moves, so compare the fixed lettering to its local background.
// All intervals below are half-open. No reference image or OCR is required.
function mean(frame,y,left,right){
 let sum=0;
 for(let i=y*64+left,end=y*64+right;i<end;i++)sum+=frame[i];
 return sum/(right-left);
}
function badge(frame,y){
 return mean(frame,y,28,36)-(mean(frame,y,22,26)+mean(frame,y,38,42))/2;
}
function lettering(frame,y,left,right){
 return mean(frame,y,left,right)-(mean(frame,14,left,right)+mean(frame,22,left,right))/2;
}
function ink(frame,x){
 const i=18*64+x;
 return frame[i]-(frame[i-256]+frame[i+256])/2;
}
function detail(frame,y,left,right){
 let sum=0;
 for(let i=y*64+left+1,end=y*64+right-1;i<end;i++)
  sum+=Math.abs(2*frame[i]-frame[i-1]-frame[i+1]);
 return sum/(right-left-2);
}
function matches(frame){
 // Reject ordinary frames cheaply. The narrow, bright top mark has a dark
 // lower edge. The central line must occupy four separate word regions.
 if(frame?.length!==2304||badge(frame,5)<45||badge(frame,7)>-12)return false;
 if(lettering(frame,18,12,27)<24||lettering(frame,18,29,36)<24||
    lettering(frame,18,37,39)<19||lettering(frame,18,41,52)<24||
    Math.abs(lettering(frame,18,6,11))>8||Math.abs(lettering(frame,18,53,59))>8)return false;
 // Flat bars at the expected heights do not have letter strokes.
 if(detail(frame,5,28,36)<9||detail(frame,18,12,27)<5)return false;

 // Look for both spaces around “break” and the two distinct descenders
 // in “progress”. A banner, a subtitle or a generic holding card is insufficient.
 const first=ink(frame,28),second=ink(frame,36);
 if(first>20||second>21||Math.min(ink(frame,27),ink(frame,29))-first<12||
    Math.min(ink(frame,35),ink(frame,37))-second<9)return false;
 if(lettering(frame,19,40,42)-lettering(frame,19,37,40)<7||
    lettering(frame,19,45,47)-Math.max(lettering(frame,19,42,45),lettering(frame,19,47,52))<11)return false;

 // Verify a broad, smooth gradient outside both text areas. Reject a HUD,
 // a face camera, a flat background or a small inset over ordinary footage.
 let noise=0,count=0,lo=255,hi=0;
 for(let y=3;y<33;y+=2)for(let x=3;x<61;x+=2){
  if(y>=15&&y<=21||y<10&&x>23&&x<40)continue;
  const i=y*64+x,p=frame[i];
  const edge=Math.abs(2*p-frame[i-2]-frame[i+2])+Math.abs(2*p-frame[i-128]-frame[i+128]);
  if(edge>35)return false;
  noise+=edge;count++;
  lo=Math.min(lo,p);hi=Math.max(hi,p);
 }
 return noise<=count*7&&hi-lo>=40;
}

module.exports={matches};
