(() => {
  const $ = (s, r=document) => r.querySelector(s);

  const fileInput = $("#fileInput");
  const notesEl = $("#notes");
  const statRows = $("#statRows");
  const statShown = $("#statShown");
  const browseMode = $("#browseMode");
  const browseSearch = $("#browseSearch");
  const browsePick = $("#browsePick");
  const browseDay = $("#browseDay");
  const browseTimeFrom = $("#browseTimeFrom");
  const browseTimeTo = $("#browseTimeTo");
  const btnBrowseApply = $("#btnBrowseApply");
  const browseTitle = $("#browseTitle");
  const browseList = $("#browseList");

  const DOW = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
  const pad2 = (n)=>String(n).padStart(2,"0");
  const toDOWIndex = (d)=>(d.getDay()+6)%7;
  const mins = (d)=>d.getHours()*60 + d.getMinutes();
  const timeLabel = (m)=>`${pad2(Math.floor(m/60))}:${pad2(m%60)}`;
  const dateKey = (d)=>`${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())}`;

  function escapeHtml(s){
    return String(s??"").replace(/[&<>"']/g,m=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[m]));
  }

  // delimiter detection + basic CSV/TSV parsing (supports quotes)
  function detectDelimiter(text){
    const lines=text.replace(/^\uFEFF/,"").split(/\r?\n/).filter(l=>l.trim().length);
    const first=lines[0]||"";
    const comma=(first.match(/,/g)||[]).length;
    const tab=(first.match(/\t/g)||[]).length;
    return tab>comma ? "\t" : ",";
  }
  function parseDelimited(text, delim){
    const rows=[];
    let i=0, field="", row=[], inQuotes=false;
    while(i<text.length){
      const ch=text[i];
      if(inQuotes){
        if(ch==='"'){
          const next=text[i+1];
          if(next==='"'){ field+='"'; i+=2; continue; }
          inQuotes=false; i++; continue;
        }
        field+=ch; i++; continue;
      } else {
        if(ch==='"'){ inQuotes=true; i++; continue; }
        if(ch===delim){ row.push(field); field=""; i++; continue; }
        if(ch==="\r"){ i++; continue; }
        if(ch==="\n"){ row.push(field); rows.push(row); field=""; row=[]; i++; continue; }
        field+=ch; i++;
      }
    }
    row.push(field); rows.push(row);
    while(rows.length && rows[rows.length-1].every(v=>v==="")) rows.pop();
    return rows;
  }
  function rowsToObjects(rows){
    const header=(rows[0]||[]).map(h=>(h??"").trim());
    const out=[];
    for(let r=1;r<rows.length;r++){
      const obj={};
      for(let c=0;c<header.length;c++) obj[header[c]]=rows[r][c]??"";
      out.push(obj);
    }
    return {header,out};
  }

  function parseDateOnly(v){
    const s=String(v??"").trim();
    if(!s) return null;
    const t=Date.parse(s);
    if(Number.isFinite(t)){
      const d=new Date(t);
      return new Date(d.getFullYear(),d.getMonth(),d.getDate(),0,0,0,0);
    }
    const ss=s.replace(/\./g,"/").replace(/-/g,"/");
    const m=ss.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if(m){
      const dd=+m[1], mm=+m[2];
      const yy=m[3].length===2?2000+ +m[3]:+m[3];
      return new Date(yy,mm-1,dd,0,0,0,0);
    }
    return null;
  }
  function parseTimeOnly(v){
    const s=String(v??"").trim();
    if(!s) return null;
    const m=s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if(!m) return null;
    const hh=+m[1], mm=+m[2], ss=+(m[3]??0);
    if(hh<0||hh>23||mm<0||mm>59||ss<0||ss>59) return null;
    return {hh,mm,ss};
  }
  function combineDateAndTime(dateVal,timeVal){
    const d=parseDateOnly(dateVal);
    const t=parseTimeOnly(timeVal);
    if(!d||!t) return null;
    return new Date(d.getFullYear(),d.getMonth(),d.getDate(),t.hh,t.mm,t.ss,0);
  }

  const REQUIRED=["Date","Start time","End time","Vehicle","Rider","Location","Zone"];

  let SHIFTS=[];
  let UNIQUE={rider:[],vehicle:[],location:[],zone:[]};

  function buildTimeDropdowns(){
    browseTimeFrom.innerHTML="";
    browseTimeTo.innerHTML="";
    for(let m=0;m<=24*60-15;m+=15){
      const o1=document.createElement("option");
      o1.value=String(m); o1.textContent=timeLabel(m);
      browseTimeFrom.appendChild(o1);

      const o2=document.createElement("option");
      o2.value=String(m); o2.textContent=timeLabel(m);
      browseTimeTo.appendChild(o2);
    }
    browseTimeFrom.value=String(7*60);
    browseTimeTo.value=String(23*60+30);
  }
  buildTimeDropdowns();

  function fillPick(mode){
    browsePick.innerHTML="";
    for(const v of (UNIQUE[mode]||[])){
      const o=document.createElement("option");
      o.value=v; o.textContent=v;
      browsePick.appendChild(o);
    }
    applySearchToPick();
  }

  function applySearchToPick(){
    const q=(browseSearch.value||"").trim().toLowerCase();
    for(const o of browsePick.options){
      o.hidden=!!q && !o.value.toLowerCase().includes(q);
    }
    if(browsePick.selectedOptions.length===0){
      const firstVisible=[...browsePick.options].find(o=>!o.hidden);
      if(firstVisible) firstVisible.selected=true;
    }
  }

  function getFilters(){
    const mode=browseMode.value;
    const pick=browsePick.value||"";
    const dayVal=browseDay.value;
    const tFrom=Number(browseTimeFrom.value);
    let tTo=Number(browseTimeTo.value);
    if(tTo<=tFrom) tTo=tFrom+15;
    return {mode,pick,dayVal,tFrom,tTo};
  }

  function filterShifts(f){
    if(!f.pick) return [];
    const arr=SHIFTS.filter(s=>s[f.mode]===f.pick);
    const dayArr=(f.dayVal==="all")?arr:arr.filter(s=>String(s.dayIndex)===f.dayVal);
    const timeArr=dayArr.filter(s=>Math.min(s.endMin,f.tTo)>Math.max(s.startMin,f.tFrom));
    timeArr.sort((a,b)=>a.dateKey.localeCompare(b.dateKey)||a.startMin-b.startMin);
    return timeArr;
  }

  function render(){
    if(!SHIFTS.length){ browseList.innerHTML=""; return; }
    const f=getFilters();
    const list=filterShifts(f);
    statShown.textContent=String(list.length);
    browseTitle.textContent=f.pick ? `${f.mode.toUpperCase()}: ${f.pick}` : "Shifts";
    if(!list.length){
      browseList.innerHTML=`<div class="muted" style="padding:10px 2px;">No shifts match.</div>`;
      return;
    }
    const groups=new Map();
    for(const s of list){
      if(!groups.has(s.dateKey)) groups.set(s.dateKey,[]);
      groups.get(s.dateKey).push(s);
    }
    let html="";
    for(const [dk, arr] of groups){
      const di=arr[0].dayIndex;
      const total=arr.reduce((a,s)=>a+(s.endMin-s.startMin),0);
      html += `<section class="dayGroup">
        <div class="dayHeader">
          <b>${escapeHtml(DOW[di])} · ${escapeHtml(dk)}</b>
          <span class="muted">${Math.round(total)} min</span>
        </div>`;
      for(const s of arr){
        const dur=s.endMin-s.startMin;
        html += `<div class="shiftCard">
          <div>
            <div class="timeBig">${escapeHtml(timeLabel(s.startMin))}</div>
            <div class="muted">${escapeHtml(timeLabel(s.endMin))}</div>
            <div class="metaLine">${Math.round(dur)} min</div>
          </div>
          <div>
            <div><b>${escapeHtml(s.vehicle)}</b> <span class="muted">· ${escapeHtml(s.rider)}</span></div>
            <div class="metaLine">${escapeHtml(s.location)} · ${escapeHtml(s.zone)}</div>
          </div>
        </div>`;
      }
      html += `</section>`;
    }
    browseList.innerHTML=html;
  }

  fileInput.addEventListener("change", async ()=>{
    const f=fileInput.files?.[0];
    if(!f) return;
    const text=await f.text();
    const delim=detectDelimiter(text);
    const table=parseDelimited(text, delim);
    const {header,out}=rowsToObjects(table);
    statRows.textContent=String(out.length);

    const set=new Set(header);
    const missing=REQUIRED.filter(h=>!set.has(h));
    if(missing.length){
      notesEl.innerHTML=`Header mismatch. Missing: ${missing.map(escapeHtml).join(", ")}<br/>Found: ${header.map(escapeHtml).join(" | ")}`;
      SHIFTS=[];
      render();
      return;
    }

    let bad=0;
    const shifts=[];
    for(let i=0;i<out.length;i++){
      const r=out[i];
      const d0=parseDateOnly(r["Date"]);
      const start=combineDateAndTime(r["Date"],r["Start time"]);
      const end=combineDateAndTime(r["Date"],r["End time"]);
      const vehicle=String(r["Vehicle"]||"").trim();
      const rider=String(r["Rider"]||"").trim()||"(blank)";
      const location=String(r["Location"]||"").trim()||"(blank)";
      const zone=String(r["Zone"]||"").trim()||"(blank)";
      if(!d0||!start||!end||!vehicle||end<=start){ bad++; continue; }
      shifts.push({
        id:`${dateKey(d0)}_${vehicle}_${rider}_${i}`,
        dateKey:dateKey(d0),
        dayIndex:toDOWIndex(d0),
        startMin:mins(start),
        endMin:mins(end),
        rider,vehicle,location,zone
      });
    }
    shifts.sort((a,b)=>a.dateKey.localeCompare(b.dateKey)||a.startMin-b.startMin);
    SHIFTS=shifts;

    const uniq=(k)=>Array.from(new Set(SHIFTS.map(s=>s[k]))).sort((a,b)=>a.localeCompare(b));
    UNIQUE={rider:uniq("rider"),vehicle:uniq("vehicle"),location:uniq("location"),zone:uniq("zone")};

    notesEl.innerHTML=`Loaded ${out.length} rows (${delim==="\t"?"TSV":"CSV"}). Valid shifts: ${SHIFTS.length}. Skipped: ${bad}.`;
    fillPick(browseMode.value);
    render();
  });

  browseMode.addEventListener("change", ()=>{ fillPick(browseMode.value); render(); });
  browseSearch.addEventListener("input", ()=>{ applySearchToPick(); render(); });
  browsePick.addEventListener("change", render);
  browseDay.addEventListener("change", render);
  browseTimeFrom.addEventListener("change", render);
  browseTimeTo.addEventListener("change", render);
  btnBrowseApply.addEventListener("click", render);
})();