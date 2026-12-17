/* GeoTop Maroc v2 */
const $=id=>document.getElementById(id);
/* Entry button is deliberately wired before any projection, storage, or map setup. */
const startButton=$('startWithCrs');
if(startButton) startButton.addEventListener('click',()=>{
 const startup=$('startupCrs'),crsSelect=$('crs'),gate=$('crsGate');
 if(!startup||!crsSelect||!gate){alert('تعذر فتح واجهة العمل: عناصر الصفحة غير مكتملة.');return}
 const selected=startup.value;
 if(!Array.from(crsSelect.options).some(o=>o.value===selected)){alert('اختر نظام إحداثيات صحيحاً');return}
 crsSelect.value=selected;
 try{localStorage.setItem('geotop-crs',selected)}catch(e){console.warn('Local storage unavailable',e)}
 gate.classList.add('hidden');
 if(window.geoTopMap)setTimeout(()=>window.geoTopMap.invalidateSize(),100);
});
const CRS={
 "EPSG:26191":"+proj=lcc +lat_1=33.3 +lat_0=33.3 +lon_0=-5.4 +k_0=0.999625769 +x_0=500000 +y_0=300000 +ellps=clrk80ign +towgs84=31,146,47,0,0,0,0 +units=m +no_defs +type=crs",
 "EPSG:26192":"+proj=lcc +lat_1=29.7 +lat_0=29.7 +lon_0=-5.4 +k_0=0.999615596 +x_0=500000 +y_0=300000 +ellps=clrk80ign +towgs84=31,146,47,0,0,0,0 +units=m +no_defs +type=crs",
 "EPSG:26194":"+proj=lcc +lat_1=26.1 +lat_0=26.1 +lon_0=-5.4 +k_0=0.999616304 +x_0=1200000 +y_0=400000 +ellps=clrk80ign +towgs84=31,146,47,0,0,0,0 +units=m +no_defs +type=crs",
 "EPSG:26195":"+proj=lcc +lat_1=22.5 +lat_0=22.5 +lon_0=-5.4 +k_0=0.999616437 +x_0=1500000 +y_0=400000 +ellps=clrk80ign +towgs84=31,146,47,0,0,0,0 +units=m +no_defs +type=crs"
};
Object.entries(CRS).forEach(([k,v])=>proj4.defs(k,v));
const savedCrs=localStorage.getItem('geotop-crs');if(savedCrs&&($('crs').querySelector('option[value="'+savedCrs+'"]'))) $('crs').value=savedCrs;
$('startupCrs').value=$('crs').value;

const map=window.geoTopMap=L.map('map').setView([30.4,-9.6],7);L.control.scale({metric:true,imperial:false,position:'bottomleft'}).addTo(map);
$('crs').onchange=()=>{localStorage.setItem('geotop-crs',$('crs').value);$('startupCrs').value=$('crs').value};
map.on('click',e=>{const [x,y]=fromWgs(e.latlng.lng,e.latlng.lat);$('mapCoordinates').textContent=currentCrs()==='EPSG:4326'?'Lat '+e.latlng.lat.toFixed(7)+' / Lon '+e.latlng.lng.toFixed(7):'X '+x.toFixed(3)+' / Y '+y.toFixed(3)+' · '+currentCrs()});
$('gotoLatLon').onclick=()=>{if($('coordLat').value.trim()===''||$('coordLon').value.trim()==='')return alert('أدخل Latitude وLongitude');const lat=+$('coordLat').value,lon=+$('coordLon').value;if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return alert('أدخل Latitude وLongitude صحيحين');map.setView([lat,lon],17);L.marker([lat,lon]).addTo(drawn).bindPopup('Lat '+lat+' / Lon '+lon).openPopup()};

const base={
 osm:L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:23,crossOrigin:true,attribution:'© OpenStreetMap'}),
 sat:L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:20,crossOrigin:true,attribution:'Tiles © Esri'})
};base.sat.addTo(map);$('basemap').value='sat';
$('basemap').onchange=()=>{Object.values(base).forEach(l=>map.removeLayer(l));base[$('basemap').value].addTo(map)};
const drawn=new L.FeatureGroup().addTo(map);
const geoTopDrawControl=window.geoTopDrawControl=new L.Control.Draw({edit:{featureGroup:drawn},draw:{circle:false,circlemarker:false,rectangle:false,polygon:true,polyline:true,marker:true}});map.addControl(geoTopDrawControl);
let pdfDoc=null,pdfCanvas=null,pdfOverlay=null,rawPdfCanvas=null,activePdfName='plan';
function status(id,msg){$(id).textContent=msg}
function currentCrs(){return $('crs').value}
function toWgs(x,y){if(currentCrs()==='EPSG:4326')return [x,y];return proj4(currentCrs(),'EPSG:4326',[x,y])}
function fromWgs(lon,lat){if(currentCrs()==='EPSG:4326')return [lon,lat];return proj4('EPSG:4326',currentCrs(),[lon,lat])}
function stats(){let a=0,p=0;drawn.eachLayer(l=>{if(l instanceof L.Polygon){const g=l.toGeoJSON();a+=turf.area(g);p+=turf.length(turf.polygonToLine(g),{units:'meters'})}});$('area').textContent=(a/10000).toFixed(4);$('perim').textContent=p.toFixed(2)}

let imageExportSelecting=false;
map.on(L.Draw.Event.CREATED,e=>{
 if(imageExportSelecting&&e.layer instanceof L.Rectangle){
  imageExportSelecting=false;
  const bounds=e.layer.getBounds();map.removeLayer(e.layer);
  exportSelectedAerial(bounds);
  return;
 }
 drawn.addLayer(e.layer);stats()
});
map.on(L.Draw.Event.EDITED,stats);map.on(L.Draw.Event.DELETED,stats);
function exportSelectedAerial(bounds){
 const btn=$('topImageExport');
 const originalLabel=btn.textContent;
 btn.disabled=true;
 const tileSize=256, requestedZoom=20;
 // Choose the highest cached imagery level that fits the complete selection
 // within conservative browser-memory limits.
 const maxSide=6000, maxPixels=16000000, maxTiles=512;
 const project=(ll,z)=>{
  const n=Math.pow(2,z);
  return {
   x:(ll.lng+180)/360*n*tileSize,
   y:(1-Math.asinh(Math.tan(ll.lat*Math.PI/180))/Math.PI)/2*n*tileSize
  };
 };
 const clean=v=>Number(v).toFixed(2).replace(/-/g,'m').replace('.','_');
 const finish=()=>{btn.disabled=false;btn.textContent=originalLabel};
 const loadOneTile=({x,y,z,ctx,left,top})=>new Promise(resolve=>{
  let attempts=0,settled=false,timer=null;
  const img=new Image();
  img.crossOrigin='anonymous';
  const done=ok=>{
   if(settled)return;
   settled=true;
   if(timer)clearTimeout(timer);
   img.onload=null;img.onerror=null;
   resolve(ok);
  };
  const retry=()=>{
   if(settled)return;
   if(timer)clearTimeout(timer);
   if(attempts<2){
    attempts++;
    timer=setTimeout(()=>{img.src='https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/'+z+'/'+y+'/'+x+'?retry='+attempts},250*attempts);
   }else done(false);
  };
  img.onload=()=>{
   try{ctx.drawImage(img,x*tileSize-left,y*tileSize-top);done(true)}
   catch(err){done(false)}
  };
  img.onerror=retry;
  timer=setTimeout(retry,12000);
  img.src='https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/'+z+'/'+y+'/'+x;
 });
 (async()=>{
  let result=null,lastError='';
  for(let zoom=requestedZoom;zoom>=10;zoom--){
   btn.textContent='جاري تجهيز مستوى '+zoom;
   const nw=project(bounds.getNorthWest(),zoom),se=project(bounds.getSouthEast(),zoom);
   const left=Math.floor(nw.x),top=Math.floor(nw.y),right=Math.ceil(se.x),bottom=Math.ceil(se.y);
   const width=right-left,height=bottom-top;
   if(width<1||height<1)throw Error('المساحة المحددة غير صالحة');
   const x0=Math.floor(left/tileSize),x1=Math.floor((right-1)/tileSize);
   const y0=Math.floor(top/tileSize),y1=Math.floor((bottom-1)/tileSize);
   const count=(x1-x0+1)*(y1-y0+1);
   if(width>maxSide||height>maxSide||width*height>maxPixels||count>maxTiles)continue;
   const canvas=document.createElement('canvas');
   canvas.width=width;canvas.height=height;
   const ctx=canvas.getContext('2d');
   if(!ctx)throw Error('تعذر إنشاء مساحة الصورة على هذا الجهاز');
   const jobs=[];
   for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)jobs.push({x,y,z:zoom,ctx,left,top});
   let loaded=0;
   for(let i=0;i<jobs.length;i+=4){
    const batch=await Promise.all(jobs.slice(i,i+4).map(loadOneTile));
    loaded+=batch.filter(Boolean).length;
    btn.textContent='تحميل الصور '+Math.round(loaded/jobs.length*100)+'%';
   }
   if(loaded===jobs.length){result={canvas,zoom,width,height};break}
   lastError='تعذر تحميل بعض أجزاء الصور الجوية عند مستوى '+zoom;
  }
  if(!result)throw Error(lastError||'المساحة أكبر من قدرة الجهاز على إنشاء ملف واحد. قلّص المنطقة أو استخرجها على أجزاء.');
  const sw=bounds.getSouthWest(),ne=bounds.getNorthEast(),center=bounds.getCenter();
  const bl=fromWgs(sw.lng,sw.lat),tr=fromWgs(ne.lng,ne.lat);
  const groundResolution=156543.03392804097*Math.cos(center.lat*Math.PI/180)/Math.pow(2,result.zoom);
  const filename='GeoTop_'+currentCrs().replace(':','-')+'_BL_'+clean(bl[0])+'_'+clean(bl[1])+'_TR_'+clean(tr[0])+'_'+clean(tr[1])+'.jpg';
  // Include required imagery attribution on the exported image.
  const ctx=result.canvas.getContext('2d');
  ctx.save();
  ctx.font='12px Arial';
  const credit='Imagery © Esri, Vantor, Earthstar Geographics, GIS User Community';
  const pad=6, boxWidth=ctx.measureText(credit).width+pad*2;
  ctx.fillStyle='rgba(255,255,255,0.82)';
  ctx.fillRect(Math.max(0,result.width-boxWidth),Math.max(0,result.height-25),boxWidth,25);
  ctx.fillStyle='#222';
  ctx.fillText(credit,Math.max(4,result.width-boxWidth+pad),Math.max(14,result.height-8));
  ctx.restore();
  result.canvas.toBlob(blob=>{
   finish();
   if(!blob){alert('تعذر إنشاء ملف JPG. حاول تحديد مساحة أصغر.');return}
   const oldDialog=document.getElementById('imageExportConfirm');
   if(oldDialog)oldDialog.remove();
   const previewUrl=URL.createObjectURL(blob);
   const dialog=document.createElement('div');
   dialog.id='imageExportConfirm';
   dialog.style.cssText='position:fixed;inset:0;z-index:5000;background:#102536bb;display:grid;place-items:center;padding:14px;direction:rtl';
   dialog.innerHTML='<div style="width:min(560px,100%);max-height:92dvh;overflow:auto;background:#fff;border:1px solid #b9c5cc;padding:14px;box-shadow:0 8px 30px #0005;font-family:Arial,Tahoma,sans-serif;color:#263746"><h3 style="margin:0 0 10px;font-size:17px">مراجعة الصورة قبل التحميل</h3><img id="imageExportPreview" alt="معاينة الصورة الجوية" style="display:block;width:100%;max-height:48vh;object-fit:contain;background:#e8edf0;border:1px solid #d9e0e6"><div style="font-size:12px;line-height:1.9;margin:10px 0;overflow-wrap:anywhere">الملف: '+filename+'<br>الأبعاد: '+result.width+' × '+result.height+' بكسل<br>مستوى الصور: '+result.zoom+'<br>حجم البكسل الأرضي التقريبي: '+groundResolution.toFixed(2)+' متر/بكسل<br><span style="color:#687984">هذه قيمة تقريبية لمقياس البلاطات؛ التفاصيل الأصلية تختلف حسب تغطية الصور في الموقع.</span></div><div style="display:flex;gap:8px"><button id="confirmImageDownload" type="button" style="flex:1;padding:11px;border:0;background:#287eaa;color:white;font-weight:bold">الموافقة على التحميل</button><button id="cancelImageDownload" type="button" style="padding:11px 18px;border:1px solid #cbd4db;background:#f4f6f7;color:#344b59">إلغاء</button></div></div>';
   document.body.appendChild(dialog);
   dialog.querySelector('#imageExportPreview').src=previewUrl;
   const closeDialog=()=>{URL.revokeObjectURL(previewUrl);dialog.remove()};
   dialog.querySelector('#confirmImageDownload').onclick=()=>{dl(filename,blob,'image/jpeg');closeDialog()};
   dialog.querySelector('#cancelImageDownload').onclick=closeDialog;
   dialog.addEventListener('click',e=>{if(e.target===dialog)closeDialog()});
   document.addEventListener('keydown',function esc(e){if(e.key==='Escape'&&document.getElementById('imageExportConfirm')){closeDialog();document.removeEventListener('keydown',esc)}});
  },'image/jpeg',0.96);
 })().catch(err=>{finish();alert('تعذر استخراج الصورة: '+err.message)});
}
function dl(name,data,type){const blob=data instanceof Blob?data:new Blob([data],{type});const u=URL.createObjectURL(blob);const a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1500)}
function gj(){return drawn.toGeoJSON()}
function saved(){localStorage.setItem('geotop-project-v2',JSON.stringify(gj()))}
$('save').onclick=()=>{saved();alert('تم حفظ المشروع محلياً على هذا الجهاز')};
try{const s=localStorage.getItem('geotop-project-v2')||localStorage.getItem('geotop-project');if(s)L.geoJSON(JSON.parse(s),{onEachFeature:(f,l)=>drawn.addLayer(l)});stats()}catch(e){}
$('clear').onclick=()=>{if(confirm('مسح جميع الرسومات؟')){drawn.clearLayers();stats()}};
$('gotoXY').onclick=()=>{if($('coordX').value.trim()===''||$('coordY').value.trim()==='')return alert('أدخل X وY');const x=+$('coordX').value,y=+$('coordY').value;if(!Number.isFinite(x)||!Number.isFinite(y))return alert('أدخل X وY صحيحين');try{const [lon,lat]=toWgs(x,y);map.setView([lat,lon],17);L.marker([lat,lon]).addTo(drawn).bindPopup('X '+x+' / Y '+y).openPopup()}catch(e){alert('تعذر تحويل الإحداثيات؛ تحقق من CRS')}}; 
window.geoTopLocate=()=>{if(!navigator.geolocation)return alert('GPS غير مدعوم');navigator.geolocation.getCurrentPosition(p=>{const {latitude,longitude,accuracy}=p.coords;map.setView([latitude,longitude],17);L.marker([latitude,longitude]).addTo(drawn).bindPopup('GPS').openPopup();$('coords').textContent='Lat '+latitude.toFixed(7)+' / Lon '+longitude.toFixed(7)+' / accuracy '+accuracy.toFixed(1)+'m'},e=>alert(e.message),{enableHighAccuracy:true})};$('gps').onclick=window.geoTopLocate;
function addGeoJSON(data){L.geoJSON(data,{pointToLayer:(f,ll)=>L.marker(ll),onEachFeature:(f,l)=>drawn.addLayer(l)});stats();map.fitBounds(drawn.getBounds(),{maxZoom:17})}
function parseDxf(text){
 const lines=text.replace(/\r/g,'').split('\n');
 if(lines.length<4)throw Error('ملف DXF فارغ أو غير صالح');
 const pairs=[];for(let i=0;i+1<lines.length;i+=2)pairs.push([lines[i].trim(),lines[i+1].trim()]);
 let inEntities=false,records=[],entity=null;
 for(const [code,value] of pairs){
  if(code==='2'&&value==='ENTITIES'){inEntities=true;continue}
  if(!inEntities)continue;
  if(code==='0'&&value==='ENDSEC'){if(entity)records.push(entity);break}
  if(code==='0'){if(entity)records.push(entity);entity={type:value,groups:[]};continue}
  if(entity)entity.groups.push([code,value]);
 }
 let points=0,linesCount=0,polygons=0,skipped=0;
 const xy=(groups,xCode,yCode)=>{const x=groups.find(g=>g[0]===xCode),y=groups.find(g=>g[0]===yCode);if(!x||!y)return null;const X=Number(x[1]),Y=Number(y[1]);return Number.isFinite(X)&&Number.isFinite(Y)?[X,Y]:null};
 for(const rec of records){
  if(rec.type==='POINT'){
   const p=xy(rec.groups,'10','20');if(!p){skipped++;continue}
   const [lon,lat]=toWgs(p[0],p[1]);drawn.addLayer(L.marker([lat,lon]));points++;
  }else if(rec.type==='LINE'){
   const a=xy(rec.groups,'10','20'),b=xy(rec.groups,'11','21');if(!a||!b){skipped++;continue}
   const A=toWgs(a[0],a[1]),B=toWgs(b[0],b[1]);drawn.addLayer(L.polyline([[A[1],A[0]],[B[1],B[0]]]));linesCount++;
  }else if(rec.type==='LWPOLYLINE'){
   const verts=[];let pending=null;
   for(const [code,value] of rec.groups){
    if(code==='10'){if(pending)verts.push(pending);pending={x:Number(value),y:null}}
    else if(code==='20'&&pending){pending.y=Number(value);verts.push(pending);pending=null}
   }
   if(pending)verts.push(pending);
   const valid=verts.filter(p=>Number.isFinite(p.x)&&Number.isFinite(p.y));
   if(valid.length<2){skipped++;continue}
   const ll=valid.map(p=>{const q=toWgs(p.x,p.y);return [q[1],q[0]]});
   const flag=rec.groups.find(g=>g[0]==='70'),closed=flag?((Number(flag[1])&1)===1):false;
   if(closed&&ll.length>=3){drawn.addLayer(L.polygon(ll));polygons++}
   else{drawn.addLayer(L.polyline(ll));linesCount++}
  }else if(!['SECTION','ENDSEC','EOF'].includes(rec.type))skipped++;
 }
 stats();
 if(points+linesCount+polygons)map.fitBounds(drawn.getBounds(),{maxZoom:17});
 if(points+linesCount+polygons===0)throw Error('لم يتم العثور على كيانات مدعومة. يدعم هذا الإصدار POINT وLINE وLWPOLYLINE فقط.');
 return {points,lines:linesCount,polygons,skipped};
}
async function importFile(f){
 const ext=f.name.split('.').pop().toLowerCase();status('importStatus','جارٍ قراءة '+f.name+' ...');
 try{
 if(ext==='pdf'){pdfDoc=await pdfjsLib.getDocument({data:await f.arrayBuffer()}).promise;activePdfName=f.name.replace(/\.pdf$/i,'');$('pdfTools').classList.remove('hidden');await renderPdf();status('importStatus','تم فتح PDF: '+pdfDoc.numPages+' صفحة. عالج الخلفية ثم أدخل إحداثيات BL وTR للمعايرة.')}
 else if(ext==='dxf'){const r=parseDxf(await f.text());status('importStatus','اكتمل استيراد DXF: '+r.points+' نقطة، '+r.lines+' خط، '+r.polygons+' مضلع. كيانات غير مدعومة أو غير صالحة: '+r.skipped+'. تُفسّر الإحداثيات وفق CRS المختار؛ تحقق من وحدات الملف ونظامه قبل الاعتماد المساحي.')}
 else if(ext==='kml'){const xml=new DOMParser().parseFromString(await f.text(),'text/xml');const feats=[];xml.querySelectorAll('Placemark').forEach(pm=>{const poly=pm.querySelector('Polygon coordinates'),line=pm.querySelector('LineString coordinates'),point=pm.querySelector('Point coordinates'),el=poly||line||point;if(!el)return;const coords=el.textContent.trim().split(/\s+/).map(s=>s.split(',').slice(0,2).map(Number)).filter(c=>c.length===2&&c.every(Number.isFinite));if(poly&&coords.length>=3)feats.push({type:'Feature',properties:{name:pm.querySelector('name')?.textContent||''},geometry:{type:'Polygon',coordinates:[coords]}});else if(line&&coords.length>1)feats.push({type:'Feature',properties:{},geometry:{type:'LineString',coordinates:coords}});else if(coords[0])feats.push({type:'Feature',properties:{},geometry:{type:'Point',coordinates:coords[0]}})});addGeoJSON({type:'FeatureCollection',features:feats});status('importStatus','تم استيراد KML.')}
 else if(ext==='kmz'){const z=await JSZip.loadAsync(f);const k=Object.keys(z.files).find(n=>n.toLowerCase().endsWith('.kml'));if(!k)throw Error('لا يوجد KML داخل KMZ');const t=await z.file(k).async('text');const temp=new File([t],'inside.kml');await importFile(temp)}
 else if(ext==='geojson'||ext==='json'){addGeoJSON(JSON.parse(await f.text()));status('importStatus','تم استيراد GeoJSON.')}
 else if(ext==='csv'||ext==='txt'){const rows=(await f.text()).trim().split(/\r?\n/);let n=0;rows.forEach((r,i)=>{if(i===0&&/[a-zA-Z]/.test(r))return;const c=r.split(/[;,\t ]+/).map(Number);if(c.length>=2&&c.every(Number.isFinite)){let lon,lat;if(currentCrs()==='EPSG:4326'){lon=c[0];lat=c[1]}else [lon,lat]=toWgs(c[0],c[1]);drawn.addLayer(L.marker([lat,lon]));n++}});stats();status('importStatus','تم استيراد '+n+' نقطة CSV وفق CRS المختار.')}
 else throw Error('صيغة غير مدعومة');
 }catch(e){status('importStatus','تعذر الاستيراد: '+e.message)}
}
window.geoTopImportFile=importFile;
$('file').onchange=e=>{const f=e.target.files[0];if(f)importFile(f)};
async function renderPdf(){
 if(!pdfDoc)return;const page=await pdfDoc.getPage(Math.max(1,Math.min(pdfDoc.numPages,+$('pdfPage').value||1)));const vp=page.getViewport({scale:2});const c=document.createElement('canvas');c.width=vp.width;c.height=vp.height;await page.render({canvasContext:c.getContext('2d'),viewport:vp}).promise;rawPdfCanvas=c;removeWhite();status('pdfStatus','تم عرض الصفحة. غيّر التسامح ثم اضغط معاينة، وبعدها أدخل إحداثيات الزوايا للمعايرة.');
}
function removeWhite(){
 if(!rawPdfCanvas)return;const c=document.createElement('canvas');c.width=rawPdfCanvas.width;c.height=rawPdfCanvas.height;const x=c.getContext('2d');x.drawImage(rawPdfCanvas,0,0);const im=x.getImageData(0,0,c.width,c.height),d=im.data,t=+$('whiteTol').value;
 for(let i=0;i<d.length;i+=4){const min=Math.min(d[i],d[i+1],d[i+2]),max=Math.max(d[i],d[i+1],d[i+2]);if(min>=255-t&&max-min<22)d[i+3]=0}
 x.putImageData(im,0,0);pdfCanvas=c;$('pdfCanvas').width=c.width;$('pdfCanvas').height=c.height;$('pdfCanvas').getContext('2d').drawImage(c,0,0);
}
$('pdfPreview').onclick=()=>{removeWhite();status('pdfStatus','معاينة معالجة الخلفية البيضاء جاهزة. اضغط معايرة وإظهار بعد إدخال BL وTR.')};
$('pdfPage').onchange=renderPdf;$('whiteTol').oninput=removeWhite;
$('opacity').oninput=()=>{if(pdfOverlay)pdfOverlay.setOpacity(+$('opacity').value/100)};
$('pdfPlace').onclick=()=>{
 if(!pdfCanvas)return status('pdfStatus','ارفع PDF أولاً');
 const vals=['blX','blY','trX','trY'].map(id=>+$(id).value);if(vals.some(v=>!Number.isFinite(v)))return status('pdfStatus','أدخل إحداثيات BL وTR الأربعة.');
 try{const [blon,bllat]=toWgs(vals[0],vals[1]),[tron,trlat]=toWgs(vals[2],vals[3]);if(pdfOverlay)map.removeLayer(pdfOverlay);const url=pdfCanvas.toDataURL('image/png');pdfOverlay=L.imageOverlay(url,[[bllat,blon],[trlat,tron]],{opacity:+$('opacity').value/100,interactive:true}).addTo(map);map.fitBounds([[bllat,blon],[trlat,tron]]);status('pdfStatus','تم وضع المخطط على الخريطة باستخدام زاويتين متقابلتين. هذه معايرة مستطيلة؛ إذا كان المخطط مدوّراً أو مشوهاً فستحتاج 3 نقاط أو أكثر وتصحيحاً هندسياً.')}catch(e){status('pdfStatus','خطأ في الإحداثيات: '+e.message)}
};
$('pdfDownload').onclick=()=>{if(!pdfCanvas)return;pdfCanvas.toBlob(b=>dl(activePdfName+'-transparent.png',b,'image/png'))};

$('topImageExport').onclick=()=>{
 if(imageExportSelecting)return;
 imageExportSelecting=true;
 $('topImageExport').textContent='▣';
 const handler=new L.Draw.Rectangle(map,{shapeOptions:{color:'#ff8a00',weight:2,fillOpacity:0.12}});
 handler.enable();
 $('mapCoordinates').textContent='ارسم مستطيلاً حول المنطقة المطلوب استخراج صورتها الجوية';
 const cancel=()=>{if(imageExportSelecting){imageExportSelecting=false;handler.disable();$('topImageExport').textContent='▧'}};
 map.once('draw:drawstop',()=>{if(imageExportSelecting)cancel()});
};

function dxfOut(){
 const out=['0','SECTION','2','HEADER','9','$INSUNITS','70','6','0','ENDSEC','0','SECTION','2','ENTITIES'];
 drawn.eachLayer(l=>{let geom=l.toGeoJSON().geometry;if(geom.type==='Point'){const [x,y]=fromWgs(geom.coordinates[0],geom.coordinates[1]);out.push('0','POINT','8','GEOTOP','10',x,'20',y,'30','0')}
 else{let rings=geom.type==='Polygon'?geom.coordinates:[geom.coordinates];rings.forEach(r=>{if(r.length<2)return;const isPoly=geom.type==='Polygon'||l instanceof L.Polygon;out.push('0',isPoly?'LWPOLYLINE':'LWPOLYLINE','8','GEOTOP','90',String(r.length),'70',isPoly?'1':'0');r.forEach(c=>{const [x,y]=fromWgs(c[0],c[1]);out.push('10',x.toFixed(3),'20',y.toFixed(3))})})}});
 out.push('0','ENDSEC','0','EOF');return out.join('\r\n');
}
$('exportDxf').onclick=()=>dl('GeoTop-Maroc.dxf',dxfOut(),'application/dxf');
$('exportXyz').onclick=()=>{const rows=['X Y Z'];drawn.eachLayer(l=>{const g=l.toGeoJSON().geometry;const add=c=>{const [x,y]=fromWgs(c[0],c[1]);rows.push(x.toFixed(3)+' '+y.toFixed(3)+' 0.000')};if(g.type==='Point')add(g.coordinates);else (g.type==='Polygon'?g.coordinates.flat():g.coordinates).forEach(add)});dl('GeoTop-coordinates.xyz',rows.join('\n'),'text/plain')};
$('exportKmz').onclick=async()=>{const g=gj();const p=g.features.map(f=>{const z=f.geometry;if(z.type==='Point')return '<Placemark><Point><coordinates>'+z.coordinates.join(',')+'</coordinates></Point></Placemark>';if(z.type==='LineString')return '<Placemark><LineString><coordinates>'+z.coordinates.map(c=>c.join(',')).join(' ')+'</coordinates></LineString></Placemark>';if(z.type==='Polygon')return '<Placemark><Polygon><outerBoundaryIs><LinearRing><coordinates>'+z.coordinates[0].map(c=>c.join(',')).join(' ')+'</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>';return ''}).join('');const kml='<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>'+p+'</Document></kml>';const zip=new JSZip();zip.file('doc.kml',kml);dl('GeoTop-Maroc.kmz',await zip.generateAsync({type:'blob'}),'application/vnd.google-earth.kmz')};
$('exportPdf').onclick=()=>{const rows=[];drawn.eachLayer(l=>{const g=l.toGeoJSON().geometry;const add=c=>{const [x,y]=fromWgs(c[0],c[1]);rows.push('<tr><td>'+x.toFixed(3)+'</td><td>'+y.toFixed(3)+'</td><td>—</td></tr>')};if(g.type==='Point')add(g.coordinates);else (g.type==='Polygon'?g.coordinates.flat():g.coordinates).forEach(add)});const w=window.open('','_blank');if(!w)return alert('اسمح بالنوافذ المنبثقة لإعداد تقرير PDF');w.document.write('<html dir="rtl"><meta charset="utf-8"><title>GeoTop Maroc</title><style>body{font-family:Arial;padding:24px}table{width:100%;border-collapse:collapse}td,th{border:1px solid #aaa;padding:6px;text-align:center}h2{color:#164d40}</style><h2>GeoTop Maroc — تقرير الإحداثيات</h2><p>CRS: '+currentCrs()+'</p><p>المساحة: '+$('area').textContent+' ha — المحيط: '+$('perim').textContent+' m</p><table><thead><tr><th>X</th><th>Y</th><th>Z</th></tr></thead><tbody>'+rows.join('')+'</tbody></table><script>window.onload=()=>window.print()<\/script></html>');w.document.close()};
$('exportGeo').onclick=()=>dl('GeoTop-Maroc.geojson',JSON.stringify(gj(),null,2),'application/geo+json');
$('exportCsv').onclick=()=>{const rows=['X,Y,Z'];drawn.eachLayer(l=>{const g=l.toGeoJSON().geometry;const add=c=>{const [x,y]=fromWgs(c[0],c[1]);rows.push(x.toFixed(3)+','+y.toFixed(3)+',')};if(g.type==='Point')add(g.coordinates);else (g.type==='Polygon'?g.coordinates.flat():g.coordinates).forEach(add)});dl('GeoTop-coordinates.csv',rows.join('\n'),'text/csv')};
$('exportKml').onclick=()=>{const g=gj();const p=g.features.map(f=>{const z=f.geometry;if(z.type==='Point')return '<Placemark><Point><coordinates>'+z.coordinates.join(',')+'</coordinates></Point></Placemark>';if(z.type==='LineString')return '<Placemark><LineString><coordinates>'+z.coordinates.map(c=>c.join(',')).join(' ')+'</coordinates></LineString></Placemark>';if(z.type==='Polygon')return '<Placemark><Polygon><outerBoundaryIs><LinearRing><coordinates>'+z.coordinates[0].map(c=>c.join(',')).join(' ')+'</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>';return ''}).join('');dl('GeoTop-Maroc.kml','<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>'+p+'</Document></kml>','application/vnd.google-earth.kml+xml')};
async function elevations(coords){const loc=coords.map(c=>c[1]+','+c[0]).join('|');const url='https://api.opentopodata.org/v1/srtm90m?locations='+encodeURIComponent(loc);const r=await fetch(url);if(!r.ok)throw Error('خدمة الارتفاعات غير متاحة');const j=await r.json();if(j.status!=='OK')throw Error(j.error||'فشل طلب DEM');return j.results}
$('elevate').onclick=async()=>{const pts=[];drawn.eachLayer(l=>{const g=l.toGeoJSON().geometry;if(g.type==='Point')pts.push(g.coordinates);else if(g.type==='LineString')pts.push(...g.coordinates);else if(g.type==='Polygon')pts.push(...g.coordinates[0])});if(!pts.length)return status('elevStatus','أضف نقاطاً أو خطاً أو مضلعاً أولاً');try{const res=await elevations(pts.slice(0,100));status('elevStatus',res.map((p,i)=>(i+1)+': '+(p.elevation??'لا توجد قيمة')+' m').join('\n')+'\nالمصدر: SRTM 90m عبر OpenTopoData.')}catch(e){status('elevStatus','تعذر جلب الارتفاعات: '+e.message)}};
$('profile').onclick=async()=>{let line=null;drawn.eachLayer(l=>{if(!line&&l instanceof L.Polyline&&!(l instanceof L.Polygon))line=l});if(!line)return status('elevStatus','ارسم خطاً واحداً على الأقل لحساب المقطع');const latlngs=line.getLatLngs(),a=latlngs[0],b=latlngs[latlngs.length-1],dist=map.distance(a,b),step=Math.max(5,+$('spacing').value||20),n=Math.min(100,Math.max(2,Math.ceil(dist/step)+1)),pts=[];for(let i=0;i<n;i++){const t=i/(n-1);pts.push([a.lng+(b.lng-a.lng)*t,a.lat+(b.lat-a.lat)*t])}try{const res=await elevations(pts);const rows=res.map((v,i)=>((dist*i/(n-1)).toFixed(1)+'m : '+(v.elevation??'—')+'m'));status('elevStatus','مقطع طولي تقريبي\n'+rows.join('\n')+'\nالمسافة '+dist.toFixed(1)+'m. دقة مصدر الارتفاع نحو 90م؛ التباعد الحسابي لا يزيد دقة DEM.')}catch(e){status('elevStatus','تعذر حساب المقطع: '+e.message)}};
$('sections').onclick=async()=>{let line=null;drawn.eachLayer(l=>{if(!line&&l instanceof L.Polyline&&!(l instanceof L.Polygon))line=l});if(!line)return status('elevStatus','ارسم خط محور أولاً لإنشاء المقاطع العرضية.');const pts=line.getLatLngs(),coords=pts.map(p=>[p.lng,p.lat]);if(coords.length<2)return;const total=turf.length(turf.lineString(coords),{units:'meters'}),step=20,width=40,stations=Math.min(20,Math.max(2,Math.floor(total/step)+1)),samples=[],lines=[];if(window.sectionLayer)map.removeLayer(window.sectionLayer);window.sectionLayer=L.layerGroup().addTo(map);for(let i=0;i<stations;i++){const d=Math.min(total,i*step),center=turf.along(turf.lineString(coords),d,{units:'meters'}),before=turf.along(turf.lineString(coords),Math.max(0,d-2),{units:'meters'}),after=turf.along(turf.lineString(coords),Math.min(total,d+2),{units:'meters'}),bearing=turf.bearing(before,after);const ends=[-width/2,-width/4,0,width/4,width/2].map(off=>turf.destination(center,Math.abs(off),bearing+(off<0?90:-90),{units:'meters'}));const ll=ends.map(p=>[p.geometry.coordinates[1],p.geometry.coordinates[0]]);L.polyline(ll,{color:'#e06b2d',weight:2,dashArray:'4 4'}).addTo(window.sectionLayer);ends.forEach((p,j)=>samples.push({station:d,offset:(j-2)*width/4,coord:p.geometry.coordinates}))}try{const vals=[];for(let k=0;k<samples.length;k+=100){const r=await elevations(samples.slice(k,k+100).map(s=>s.coord));vals.push(...r)}const report=[];for(let i=0;i<stations;i++){const ss=samples.slice(i*5,i*5+5),rr=vals.slice(i*5,i*5+5);report.push('PK '+ss[0].station.toFixed(0)+'m | '+rr.map((v,j)=>ss[j].offset+'m: '+(v.elevation??'—')+'m').join(' / '))}status('elevStatus','تم رسم المقاطع العرضية كل 20م بعرض 40م.\n'+report.join('\n')+'\nحد أقصى 20 مقطع في الطلب الواحد. المصدر SRTM 90m؛ الخطوط توضح مواقع المقاطع فقط، والدقة لا تكفي لأعمال التنفيذ.')}catch(e){status('elevStatus','تعذر جلب مناسيب المقاطع: '+e.message)}};
if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
