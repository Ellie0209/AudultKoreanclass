(function(root){
"use strict";
const KEY="korean-app-assessment-v1", DB="korean-app-recordings-v1";
const norm=v=>String(v??"").normalize("NFC").trim().replace(/[.!?。！？]+$/u,"").trim();
function grade(items,answers){
  const complete=items.every((q,i)=>norm(answers[i]).length>0);
  const correct=items.map((q,i)=>norm(answers[i])!==""&&(q.type==="mcq"?answers[i]===q.answer:norm(answers[i])===norm(q.answer)));
  return {complete,correct,score:Math.round(correct.filter(Boolean).length/items.length*100)};
}
function read(store=root.localStorage){try{return JSON.parse(store.getItem(KEY))||{};}catch{return {};}}
function write(id,field,value,store=root.localStorage){try{const all=read(store);all[id]={...(all[id]||{}),[field]:value};store.setItem(KEY,JSON.stringify(all));return true;}catch{return false;}}
function saved(id,field){return read()[id]?.[field];}
function node(tag,label,parent){const e=document.createElement(tag);if(label!=null)e.textContent=label;if(parent)parent.append(e);return e;}
function button(parent,label,fn){const b=node("button",label,parent);b.type="button";b.className="btn";b.addEventListener("click",fn);return b;}
function status(parent){const s=node("p","",parent);s.setAttribute("role","status");return s;}
function speech(text,feedback){
  if(!root.speechSynthesis||!root.SpeechSynthesisUtterance){feedback.textContent="한국어 음성을 재생할 수 없습니다. Ask your teacher to read the script.";return false;}
  const u=new root.SpeechSynthesisUtterance(text);u.lang="ko-KR";u.rate=.85;
  const voices=root.speechSynthesis.getVoices();const ko=voices.find(v=>/^ko(?:-|_)/i.test(v.lang)||v.lang==="ko");
  if(voices.length&&!ko){feedback.textContent="한국어 음성이 설치되어 있지 않습니다. Ask your teacher to read the script.";return false;}
  if(ko)u.voice=ko;
  u.onerror=()=>{feedback.textContent="음성 재생 오류. Ask your teacher to read the script.";};
  root.speechSynthesis.cancel();root.speechSynthesis.speak(u);return true;
}
function objective(container,lesson,kind){
  const items=lesson[kind], previous=saved(lesson.id,kind), answers={...(previous?.answers||{})};
  const result=status(container);result.textContent=kind==="review"?"복습 / Recall without notes":"듣기 / Listen before answering. You can replay.";
  const feedback=[];
  items.forEach((q,i)=>{
    const box=node("section",null,container);box.className="quiz-question";
    node("h3",(i+1)+". "+q.question,box);
    if(q.audio){const msg=status(box);button(box,"듣기 / Listen",()=>speech(q.audio,msg));}
    q.options.forEach(opt=>{
      const label=node("label",null,box);label.className="quiz-option";
      const input=node("input",null,label);input.type="radio";input.name="assessment-"+kind+"-"+i;input.value=opt;input.checked=answers[i]===opt;
      node("span",opt,label);
      input.addEventListener("change",()=>{answers[i]=opt;feedback.forEach(f=>f.textContent="");result.textContent="다시 채점하세요 / Check again";});
    });
    feedback.push(status(box));
  });
  button(container,"채점 / Check answers",()=>{
    const g=grade(items,answers);
    if(!g.complete){result.textContent="모든 문항에 답하세요. / Answer all questions.";return;}
    const ok=write(lesson.id,kind,{answers:{...answers},score:g.score,at:new Date().toISOString()});
    result.textContent=g.score+"점 / 100"+(ok?" · 저장됨 / Saved":" · 저장 실패 / Not saved");
    items.forEach((q,i)=>feedback[i].textContent=(g.correct[i]?"정답 / Correct":"정답 / Answer: "+q.answer)+" — "+q.explanation+(q.audio?" | 대본 / Script: "+q.audio:""));
  });
}
function writing(container,lesson){
  node("p","자유 답안은 교사가 평가합니다. / Open responses require teacher review; models are examples, not the only correct answers.",container);
  const fields=lesson.writing.map((q,i)=>{
    const box=node("section",null,container);box.className="quiz-question";
    const label=node("label",(i+1)+". "+q.prompt,box);const id="write-"+lesson.id+"-"+i;label.htmlFor=id;
    const t=node("textarea",null,box);t.id=id;t.rows=3;t.value=saved(lesson.id,"writing")?.[i]||"";
    const d=node("details",null,box);node("summary","모범 답안 / Sample answer",d);node("p",q.model,d);node("p","확인 기준 / Check: "+q.criteria,d);
    return t;
  });
  const msg=status(container);
  const save=()=>{const values=fields.map(f=>f.value);msg.textContent=write(lesson.id,"writing",values)?"초안 저장 / Draft saved":"저장 실패 / Not saved";};
  fields.forEach(f=>f.addEventListener("input",save));
  button(container,"쓰기 저장 / Save writing",save);
}
function openDB(){return new Promise((resolve,reject)=>{if(!root.indexedDB)return reject(Error("IndexedDB unavailable"));const r=root.indexedDB.open(DB,1);r.onupgradeneeded=()=>r.result.createObjectStore("audio");r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function dbAction(mode,key,value){const db=await openDB();return new Promise((resolve,reject)=>{
  const tx=db.transaction("audio",mode==="get"?"readonly":"readwrite"),s=tx.objectStore("audio");
  const req=mode==="get"?s.get(key):mode==="delete"?s.delete(key):s.put(value,key);
  tx.oncomplete=()=>{db.close();resolve(req.result);};tx.onerror=tx.onabort=()=>{db.close();reject(tx.error||Error("Database transaction failed"));};
});}
const memory=new Map();let generation=0,active=null,url=null;
function stopSession(s){if(!s)return;clearTimeout(s.timer);if(s.rec&&s.rec.state!=="inactive"){try{s.rec.stop();}catch{}}s.stream?.getTracks().forEach(t=>t.stop());}
function leave(){if(active&&!root.confirm("진행 중인 녹음이 취소됩니다. 이동할까요? / Discard current recording?"))return false;generation++;if(active){active.discard=true;stopSession(active);active=null;}if(url){URL.revokeObjectURL(url);url=null;}root.speechSynthesis?.cancel();return true;}
function extension(mime){return /mp4|aac/i.test(mime)?"m4a":/ogg/i.test(mime)?"ogg":/wav/i.test(mime)?"wav":"webm";}
function speaking(container,lesson){
  const task=lesson.speaking, key="lesson-"+lesson.id, token=generation;
  node("p",task.prompt,container);node("p","목표 / Target: 약 "+task.seconds+"초 · "+task.criteria,container);
  node("p","마이크는 녹음 버튼을 누를 때만 사용합니다. 녹음은 이 기기에 저장되며 자동 전송되지 않습니다. / Audio stays on this device; download and share with your teacher yourself.",container);
  const msg=status(container),audio=node("audio",null,container);audio.controls=true;audio.hidden=true;
  let blob=null, busy=false, deleted=false;
  const dl=button(container,"녹음 다운로드 / Download",()=>{if(!blob)return;const a=document.createElement("a");a.href=url;a.download=key+"."+extension(blob.type);a.click();});dl.disabled=true;
  const del=button(container,"녹음 삭제 / Delete",async()=>{if(!root.confirm("녹음을 삭제할까요? / Delete recording?"))return;deleted=true;try{await dbAction("delete",key);memory.delete(key);if(token===generation){show(null);msg.textContent="삭제됨 / Deleted";}}catch{if(!root.indexedDB){memory.delete(key);show(null);msg.textContent="임시 녹음 삭제 / Temporary recording deleted";}else msg.textContent="삭제 실패 / Delete failed";}});del.disabled=true;
  function show(b){if(token!==generation)return;blob=b;if(url)URL.revokeObjectURL(url);url=b?URL.createObjectURL(b):null;if(url)audio.src=url;else audio.removeAttribute("src");audio.hidden=!b;dl.disabled=del.disabled=!b;}
  const start=button(container,"녹음 시작 / Record",async()=>{
    if(busy||active||token!==generation)return;
    if(!root.isSecureContext||!root.navigator?.mediaDevices?.getUserMedia||!root.MediaRecorder){msg.textContent="이 환경은 녹음을 지원하지 않습니다. HTTPS 또는 localhost에서 실행하거나 외부 녹음기를 사용하세요.";return;}
    busy=true;start.disabled=true;del.disabled=true;msg.textContent="마이크 권한 요청 / Requesting microphone";
    let stream;
    try{
      stream=await root.navigator.mediaDevices.getUserMedia({audio:true});
      if(token!==generation){stream.getTracks().forEach(t=>t.stop());return;}
      const rec=new root.MediaRecorder(stream),s={rec,stream,discard:false},chunks=[];active=s;
      rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
      rec.onerror=()=>{s.discard=true;stopSession(s);if(active===s)active=null;if(token===generation){busy=false;start.disabled=false;stop.disabled=true;del.disabled=!blob;msg.textContent="녹음 오류 / Recording error";}};
      rec.onstop=async()=>{
        clearTimeout(s.timer);stream.getTracks().forEach(t=>t.stop());if(active===s)active=null;
        if(s.discard||token!==generation)return;
        const b=new Blob(chunks,{type:rec.mimeType||chunks[0]?.type||"audio/webm"});
        if(!b.size){msg.textContent="빈 녹음 / Empty recording";}else{
          deleted=false;memory.set(key,b);show(b);
          try{await dbAction("put",key,b);if(token===generation)msg.textContent="기기에 저장됨 / Saved on device";}
          catch{if(token===generation)msg.textContent="영구 저장 실패. 지금 다운로드하세요. / Download now; persistent storage failed.";}
        }
        if(token===generation){busy=false;start.disabled=false;stop.disabled=true;del.disabled=!blob;}
      };
      rec.start();stop.disabled=false;msg.textContent="녹음 중 / Recording";
      s.timer=setTimeout(()=>stopSession(s),(task.seconds+30)*1000);
    }catch(e){stream?.getTracks().forEach(t=>t.stop());if(token===generation){active=null;}if(token===generation){busy=false;start.disabled=false;del.disabled=!blob;msg.textContent="마이크 권한 또는 녹음 오류 / Microphone permission or recording error";}}
  }); 
  const stop=button(container,"녹음 종료 / Stop",()=>{if(active){stop.disabled=true;msg.textContent="저장 중 / Saving";stopSession(active);}});stop.disabled=true;
  const d=node("details",null,container);node("summary","말하기 예시 / Sample response",d);node("p",task.model,d);
  node("p","교사 평가 / Teacher review: 과제 수행, 어휘·문법, 발음 명료도, 유창성, 공손한 표현. 각 0·2·4·6점 (총 30점). 자동 발음 점수는 제공하지 않습니다.",container);
  if(memory.has(key))show(memory.get(key));else dbAction("get",key).then(b=>{if(b&&!busy&&!deleted&&!memory.has(key))show(b);}).catch(()=>{});
}
function render(container,lesson,kind){
  if(kind==="review"||kind==="listening")objective(container,lesson,kind);
  else if(kind==="writing")writing(container,lesson);
  else if(kind==="speaking")speaking(container,lesson);
}
function reset(){try{root.localStorage.removeItem(KEY);return true;}catch{return false;}}
root.KoreanAssessment={render,leave,grade,norm,read,write,extension,reset};
})(typeof window!=="undefined"?window:globalThis);
