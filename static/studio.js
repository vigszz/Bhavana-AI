(() => {
  const $ = id=>document.getElementById(id);
  const body=document.body, studio=$("studio");
  const choose=(buttons,active)=>Array.from(buttons).forEach((b,i)=>b.setAttribute("aria-pressed",String(active===i)));
  const samples=[
    ["I was nervous about presenting today, but I did it without looking at my notes!",
     ["Nervousness","Pride"],["nervous","without looking at my notes"],
     "You stood up there with those nerves and found you knew the material. That sounds like a win worth remembering.",
     "I felt nervous before presenting, and I’m proud that I managed it without my notes."],
    ["I waited an hour for my favourite pizza. They cancelled it. Perfect timing.",
     ["Disappointment","Irritation"],["cancelled","Perfect timing"],
     "After an hour of waiting, that cancellation sounds frustrating. The last line reads like sarcasm.",
     "My order was cancelled after an hour. Could you explain what happened?"],
    ["Interview se pehle darr lag raha tha. Ab ho gaya, finally thoda sukoon mila.",
     ["Fear","Relief"],["darr","sukoon"],
     "Interview se pehle kaafi tension thi. Ab woh khatam hua, toh thoda halka lag raha hai.",
     "Interview ke pehle ghabrahat thi. Ab interview ho gaya hai aur thoda sukoon hai."]
  ];
  let stage=0;
  function example(index){
    stage=index;
    const [text,arc,clues,reply,rewrite]=samples[Number($("sample").value)];
    say($("story"),text);
    const area=$("sampleBody");
    area.replaceChildren();
    if(stage===1){
      area.append(node("h3","",arc.join(" → ")));
      arc.forEach((name,i)=>area.append(node("p","",name+" · “"+clues[i]+"”")));
    }else area.append(node("h3","",stage?"A calmer version":"A moment for you"),node("p","",stage?rewrite:reply));
    choose($("steps").children,index);
    say($("advance"),["See the evidence →","Try a rewrite →","Start again"][index]);
  }
  ["Reflection","Evidence","Rewrite"].forEach((name,i)=>$("steps").append(btn(name,()=>example(i))));
  $("advance").onclick=()=>example((stage+1)%3);
  $("sample").onchange=()=>example(0);
  const pages=studio.querySelectorAll("section");
  function tab(i){
    pages.forEach((p,n)=>p.hidden=n!==i);
    choose($("tourTabs").children,i);
    studio.scrollTop=0;
  }
  Array.from($("tourTabs").children).forEach((b,i)=>b.onclick=()=>tab(i));
  const flow=$("flow").querySelectorAll("button");
  const descriptions=[
    "Type directly, or record up to 30 seconds. OpenAI transcribes submitted audio. The server estimates pitch, energy and pauses. These cannot prove how you feel.",
    "FastAPI receives your text, checks limits and routes the request. Review your transcript before submitting it.",
    "If you opt in, GPT considers the full passage and available measurements. LangChain and Pydantic structure the response. Bhavana checks quoted evidence against the input.",
    "The server uses a fine-tuned multilingual MiniLM with ONNX Runtime for six labels when GPT is off or unavailable. It may miss sarcasm or context.",
    "Only you decide what to save. Saved entries are encrypted on this browser with your passphrase. Switching browsers does not transfer them."
  ];
  flow.forEach((b,i)=>b.onclick=()=>{choose(flow,i);say($("explain"),descriptions[i])});
  flow[0].click();
  function openStudio(i){
    if(busy||listening) return;
    example(0);tab(i);studio.showModal();
  }
  $("tour").onclick=()=>openStudio(0);
  $("behind").onclick=()=>openStudio(1);
  const focus=on=>{
    body.classList.toggle("focused",on);
    $("exitFocus").hidden=!on;
    if(on){words.focus();window.scrollTo(0,0);document.documentElement.requestFullscreen?.().catch(()=>{})}
    else {if(document.fullscreenElement)document.exitFullscreen().catch(()=>{}); $("focusMode").focus()}
  };
  document.addEventListener("fullscreenchange",()=>{if(!document.fullscreenElement&&body.classList.contains("focused"))focus(false)});
  $("focusMode").onclick=()=>focus(true);
  $("exitFocus").onclick=()=>focus(false);
  document.addEventListener("keydown",e=>{
    if(e.key==="Escape"&&body.classList.contains("focused")&&!document.querySelector("dialog[open]")) focus(false);
  });
  const rest=$("rest");
  let timer;
  $("breathe").onclick=()=>{
    if(busy||listening)return;
    stopVoice();
    rest.showModal();
    let inhale=true;
    say($("cue"),"Breathe in");
    timer=setInterval(()=>{inhale=!inhale;say($("cue"),inhale?"Breathe in":"Breathe out")},4000);
  };
  rest.onclose=()=>clearInterval(timer);
  const hour=new Date().getHours();
  body.dataset.time = hour<5||hour>=20?"night":hour<12?"morning":hour<17?"day":"evening";
  const nameInput=$("nickname");
  const greeting=()=>{
    const name=nameInput.value.trim();
    const day=hour<5||hour>=17?"evening":hour<12?"morning":"afternoon";
    say(document.querySelector("#home>p"),name?"Good "+day+", "+name+". Take your time.":"Take your time. You can write or speak freely.");
  };
  try {
    nameInput.value=localStorage.getItem("bhavana-name")||"";
    $("theme").value=localStorage.getItem("bhavana-theme")==="light"?"light":"night";
  } catch {}
  greeting();
  $("saveName").onclick=()=>{
    const value=nameInput.value.trim();
    try{
      if(value)localStorage.setItem("bhavana-name",value);
      else localStorage.removeItem("bhavana-name");
      say($("nameStatus"),value?"Saved on this browser.":"Name removed.");
    }catch{ say($("nameStatus"),"Browser storage unavailable. Changed for this visit only.") }
    greeting();
  };
  body.dataset.theme=$("theme").value;
  $("theme").onchange=()=>{
    body.dataset.theme=$("theme").value;
    try{localStorage.setItem("bhavana-theme",$("theme").value)}catch{}
  };
  // Filtered noise, generated only after a user gesture. Never request microphone access here.
  let sound;
  function quiet(){
    sound?.close().catch(()=>{}); sound=null;
    $("sound").setAttribute("aria-pressed","false");
    say($("sound"),"Play soft rain");
  }
  $("sound").onclick=async()=>{
    if(sound)return quiet();
    if(busy||listening)return;
    stopVoice();
    try{
      const ac=sound=new AudioContext();
      await ac.resume();
      if(ac!==sound)return;
      const src=ac.createBufferSource(), filter=ac.createBiquadFilter(), gain=ac.createGain();
      src.buffer=ac.createBuffer(1,ac.sampleRate*5,ac.sampleRate);
      const data=src.buffer.getChannelData(0);
      for(let i=0;i<data.length;i++)data[i]=2*Math.random()-1;
      filter.type="lowpass";filter.frequency.value=1250;
      gain.gain.value=0;gain.gain.linearRampToValueAtTime(.085,ac.currentTime+1);
      src.loop=true;src.connect(filter).connect(gain).connect(ac.destination);src.start();
      $("sound").setAttribute("aria-pressed","true");say($("sound"),"Stop soft rain");
    }catch{quiet();say($("soundStatus"),"Sound unavailable on this device.")}
  };
  window.addEventListener("quiet-room",quiet);
  window.addEventListener("pagehide",quiet);
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden){quiet();if(rest.open)rest.close()}
  });
  const icon=document.querySelector("link[rel=icon]");
  const original=icon.href;
  let angle=0;
  setInterval(()=>{
    if(document.hidden)return;
    if(!listening||motion.checked||document.documentElement.classList.contains("still")){
      if(icon.href!==original)icon.href=original;
      return;
    }
    angle+=10;
    icon.href="data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#16132f"/><circle cx="16" cy="16" r="5" fill="#9ef1e3"/><ellipse cx="16" cy="16" rx="9" ry="14" fill="none" stroke="#d8baff" stroke-width="2" transform="rotate('+angle+' 16 16)"/></svg>');
  },350);
  let promptInstall;
  window.addEventListener("beforeinstallprompt",event=>{event.preventDefault();promptInstall=event});
  $("installApp").onclick=async()=>{
    if(promptInstall){
      const action=promptInstall;promptInstall=null;await action.prompt();
    }else say($("installHelp"),"If supported, use your browser’s Install app or Share → Add to Home Screen. Open the installed app once online. Analysis needs a connection.");
  };
  if("serviceWorker" in navigator)navigator.serviceWorker.register("/sw.js").catch(()=>{});
})();
