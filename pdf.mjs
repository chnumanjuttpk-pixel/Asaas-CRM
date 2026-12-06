import {jsPDF,autoTable,makeQr} from './documents-vendor.mjs';

export async function makePdf(title,company,rows,{logo,qr,pictures,signature}={}) {
  const doc=new jsPDF({compress:true,unit:'mm',format:'a4'});
  const margin=13;
  let qrImage;
  if (qr) qrImage=await makeQr(qr,{margin:1,width:180,errorCorrectionLevel:'M'});
  const body=rows.map(row=>[...(pictures?['']:[]),...row]);
  const pageWidth=doc.internal.pageSize.getWidth();
  const pageHeight=doc.internal.pageSize.getHeight();
  const drawHeader=()=>{
    doc.setTextColor(49,42,128);
    doc.setFont('helvetica','bold');
    doc.setFontSize(15);
    const cleanCompany=String(company).slice(0,95);
    const start=logo?30:margin;
    if (logo) doc.addImage(logo,'JPEG',margin,11,12,12);
    if (qrImage) doc.addImage(qrImage,'PNG',pageWidth-31,8,18,18);
    doc.text(cleanCompany,start,16,{maxWidth:qrImage?pageWidth-start-38:pageWidth-start-15});
    doc.setFontSize(10);
    doc.setFont('helvetica','normal');
    doc.text(String(title),start,23);
  };
  let headers;
  if (pictures && body.length) headers=[['Photo',...rows[0]]];
  else if (body.length && body[0].length>1 && body.every(row=>row.length===body[0].length)) headers=[body.shift()];
  autoTable(doc,{head:headers,body:pictures&&headers?body.slice(1):body,
    margin:{top:31,right:margin,bottom:16,left:margin},styles:{fontSize:8,overflow:'linebreak',cellPadding:2},
    headStyles:{fillColor:[67,56,161]},columnStyles:pictures?{0:{cellWidth:31}}:{},
    willDrawPage:drawHeader,
    didParseCell(data) {
      if(pictures&&data.section==='body'&&data.column.index===0&&pictures[data.row.index]) data.cell.styles.minCellHeight=22;
    },
    didDrawCell(data) {
      if(pictures&&data.section==='body'&&data.column.index===0&&pictures[data.row.index]) {
        doc.addImage(pictures[data.row.index],'JPEG',data.cell.x+2,data.cell.y+2,27,18,undefined,'FAST');
      }
    }
  });
  if (!doc.getNumberOfPages()) doc.addPage();
  if (signature) {
    let end=(doc.lastAutoTable?.finalY??32)+8;
    if(end>pageHeight-49){doc.addPage();drawHeader();end=34;}
    doc.text('Signature',margin,end);
    doc.addImage(signature,'PNG',margin,end+2,75,21);
  }
  const count=doc.getNumberOfPages();
  for(let page=1;page<=count;page++){
    doc.setPage(page);
    doc.setTextColor(85,86,103);
    doc.setFontSize(8);
    doc.text(new Date().toISOString().slice(0,10),margin,pageHeight-8);
    doc.text('Page '+page+' of '+count,pageWidth-margin,pageHeight-8,{align:'right'});
  }
  return doc.output('blob');
}

export function qrImage(value) {
  return makeQr(value,{width:260,margin:2,errorCorrectionLevel:'M'});
}
