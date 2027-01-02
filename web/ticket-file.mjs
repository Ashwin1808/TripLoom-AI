import {fileURLToPath} from 'node:url';
import PDFDocument from 'pdfkit';
import qrcode from 'qrcode-generator';

const font=name=>fileURLToPath(new URL('fonts/NotoSans'+name+'.ttf',import.meta.url));
const scripts=['Devanagari','Bengali','Gurmukhi','Gujarati','Oriya','Tamil','Telugu','Kannada','Malayalam'];
const scriptOf=ch=>scripts[Math.floor((ch.codePointAt(0)-0x900)/128)]||'';
const ist=(date,options)=>new Date(date).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',...options});
export function ticketData(t){
  return {
    id:t.id,ref:'TL-'+t.id.slice(0,8).toUpperCase(),title:t.title,venue:t.venue,poster:t.poster,
    format:t.show_format,seat:Array.from({length:t.seat_count||1},(_,i)=>String.fromCharCode(65+Math.floor((t.seat-1)/6))+((t.seat-1)%6+1+i)).join(', '),
    date:ist(t.starts,{weekday:'short',day:'numeric',month:'short',year:'numeric'}),
    time:ist(t.starts,{hour:'numeric',minute:'2-digit'}).toUpperCase()+' IST',
    amount:(t.paise/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}),
    created:t.created
  };
}

export function matrix(t){
  const qr=qrcode(0,'M');
  qr.addData('TRIPLOOM TEST / NO ADMISSION / '+t.id);
  qr.make();
  const size=qr.getModuleCount();
  return Array.from({length:size},(_,y)=>Array.from({length:size},(_,x)=>qr.isDark(y,x)?'1':'0').join(''));
}

export function ticketPdf(t){
  return new Promise((resolve,reject)=>{
    const doc=new PDFDocument({size:[680,356],margin:0,info:{
      Title:'Triploom test ticket '+t.ref,Author:'Triploom',CreationDate:new Date(t.created)
    }});
    doc.registerFont('bold',font('-Bold'));
    doc.registerFont('regular',font('-Regular'));
    for(const script of scripts)doc.registerFont(script,font(script+'-Regular'));
    const chunks=[];
    doc.on('data',b=>chunks.push(b));
    doc.on('error',reject);
    doc.on('end',()=>resolve(Buffer.concat(chunks)));
    const ink='#191921',gold='#FFD04A',paper='#FFFDF6',dim='#585965';
    const line=(x,y,x2,y2)=>doc.moveTo(x,y).lineTo(x2,y2).stroke('#D6D4CB');
    function label(text,x,y,width,size=11,color=ink,bold=false,align='left',height=42){
      const face=bold?'bold':'regular';
      doc.font(face).fontSize(size).fillColor(color);
      // Select the matching embedded font for each run of Indic text.
      if(/[\u0900-\u0d7f]/u.test(text)){
        // PDFKit's continued text advances the cursor across script changes.
        // Position shaped words explicitly to keep film and venue in their boxes.
        const words=text.trim().split(/\s+/u).map(word=>{
          const runs=[];
          for(const ch of word){
            const family=scriptOf(ch)||(/[\u200c\u200d]/u.test(ch)&&runs.at(-1)?.family)||face;
            if(runs.at(-1)?.family!==family)runs.push({family,text:''});
            runs.at(-1).text+=ch;
          }
          return runs;
        });
        const measure=()=>{
          const space=doc.font(face).widthOfString(' ');
          const positions=[];
          let dx=0,dy=0,overflow=false;
          for(const word of words){
            for(const run of word)run.width=doc.font(run.family).widthOfString(run.text);
            const w=word.reduce((n,r)=>n+r.width,0);
            if(w>width)overflow=true;
            if(dx&&dx+w>width){dx=0;dy+=1.55*size}
            for(const run of word){
              positions.push({...run,dx,dy});
              dx+=run.width;
            }
            dx+=space;
          }
          return {positions,fits:!overflow&&dy+1.55*size<=height};
        };
        let layout=measure();
        while(!layout.fits&&size>8){doc.fontSize(--size);layout=measure()}
        doc.save().rect(x,y,width,height).clip();
        for(const r of layout.positions)
          doc.font(r.family).text(r.text,x+r.dx,y+r.dy,{lineBreak:false});
        doc.restore();
        return;
      }
      while(size>8&&doc.heightOfString(text,{width})>height)doc.fontSize(--size);
      doc.text(text,x,y,{width,height,ellipsis:true,align});
    }
    doc.rect(0,0,680,356).fill(ink);
    doc.roundedRect(20,20,640,316,13).fill(paper);
    doc.roundedRect(20,20,640,48,12).fill(gold).rect(20,49,640,19).fill(gold);
    label('Triploom',40,34,180,20,ink,true);
    label('TEST TICKET    /    NO ADMISSION',355,40,282,10,ink,true,'right');
    label(t.title,41,83,390,24,ink,true,'left',55);
    label(t.venue,41,141,392,13,dim,false,'left',47);
    line(41,195,430,195);
    for(const [x,w,k,v] of [[41,146,'DATE',t.date],[191,120,'TIME',t.time],[316,122,'SEAT',t.seat]]){
      label(k,x,214,w,9,dim,true);label(v,x,233,w,k==='SEAT'&&v.length>7?10:14,ink,true);
    }
    doc.dash(4,{space:4});line(458,68,458,276);doc.undash();
    for(const x of [20,660])doc.circle(x,276,8).fill(ink);
    line(35,276,645,276);
    const qr=matrix(t),unit=124/qr.length;
    for(const [y,row] of qr.entries())for(let x=0;x<row.length;x++)if(row[x]==='1')
      doc.rect(497+unit*x,92+unit*y,unit+.08,unit+.08).fill(ink);
    label('BOOKING ID',470,230,178,9,dim,true,'center');
    label(t.ref,470,245,178,14,ink,true,'center');
    label('Razorpay test payment verified   /   ₹'+t.amount,41,298,366,11,ink,true);
    label('Simulated inventory. No real charge.',390,298,248,10,dim,false,'right');
    doc.end();
  });
}

const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function ticketEmail(t){
  const rows=[['Film',t.title],['Cinema',t.venue],['Show',t.date+' · '+t.time],['Seat',t.seat],
    ['Booking ID',t.ref],['Test payment','INR '+t.amount]];
  const notice='This is a test booking. No money was charged and this ticket does not grant cinema admission.';
  return {
    subject:'Your Triploom test ticket · '+t.ref,
    text:'Booking confirmed\n\n'+rows.map(([k,v])=>k+' — '+v).join('\n')+'\n\n'+notice,
    html:`<div style="background:#121318;padding:24px;font-family:Arial,sans-serif;color:#f9f9fa">
      <div style="max-width:530px;margin:auto"><strong style="font-size:22px;color:#ffce40">Triploom</strong>
      <h1 style="font-size:27px">Booking confirmed</h1><p>Your test ticket is attached as a PDF.</p>
      <table style="border-radius:14px;padding:15px;background:#fffdf6;color:#181920;width:100%">
      ${rows.map(([k,v])=>`<tr><td style="color:#626371;padding:9px">${k}</td><td style="padding:9px;font-weight:bold">${escape(v)}</td></tr>`).join('')}
      </table><p style="line-height:1.6;color:#c0c1ce">${notice}</p></div></div>`
  };
}
