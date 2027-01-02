// Use the existing audio graph. No extra microphone stream or network calls.
(() => {
  const sky = document.getElementById("sky"), c = sky.getContext("2d");
  const wave = document.getElementById("voiceWave"), pen = wave.getContext("2d");
  const preference = matchMedia("(prefers-reduced-motion: reduce)");
  const tau = 2*Math.PI, S = Math.sin, C = Math.cos;
  const samples = new Uint8Array(256);
  const violet = [163,134,255], colour = violet.slice();
  let last = -100, t = 0, phase = 0, pulse = 0, gathering = 0, previous = "", stillKey;
  let target = violet, feeling = "", visible = true;
  const sync = () => {
    document.documentElement.classList.toggle("still", motion.checked || preference.matches);
    stillKey = null;
  };
  motion.checked = preference.matches;
  preference.addEventListener("change", sync);
  motion.addEventListener("change", sync);
  sync();
  // Only remember a visit when the visitor opts in. Never store a feeling here.
  const welcome = document.getElementById("welcome");
  const key = "bhavana-welcome";
  try {
    welcome.checked = localStorage.getItem(key) === "yes";
    if (welcome.checked) document.getElementById("greeting").textContent = "Welcome back";
    welcome.onchange = () => {
      if (welcome.checked) localStorage.setItem(key,"yes");
      else localStorage.removeItem(key);
    };
  } catch { welcome.disabled = true; }
  // The greeting shares the heading footprint, never blocks input or replays on reset.
  const greeting = document.getElementById("greeting");
  const intro = greeting.parentElement;
  function dismissIntro() {
    intro.classList.remove("arriving");
    document.removeEventListener("pointerdown", dismissIntro);
    document.removeEventListener("keydown", dismissIntro);
  }
  if (!motion.checked && !preference.matches) {
    intro.classList.add("arriving");
    document.addEventListener("pointerdown", dismissIntro);
    document.addEventListener("keydown", dismissIntro);
    setTimeout(dismissIntro, 2500);
  }
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(entries => {
      visible = entries.some(e => e.isIntersecting);
    }).observe(sky);
  }
  function waveform() {
    analyser.getByteTimeDomainData(samples);
    pen.clearRect(0,0,960,80);
    pen.beginPath();
    for (let i=0; i<samples.length; i++)
      pen.lineTo(i*960/255,40+Math.max(-38,Math.min(38,(samples[i]-128)*1.25)));
    pen.strokeStyle = "#a6eae0";
    pen.lineWidth = 3;
    pen.stroke();
  }
  // Paint a deterministic skyline only when its size changes.
  const horizon = document.getElementById("horizon");
  function landscape() {
    const w=horizon.clientWidth,h=horizon.clientHeight;
    if(!w || !h) return;
    const scale=Math.min(1.5,1800/Math.max(w,h),devicePixelRatio||1);
    horizon.width=Math.round(w*scale);
    horizon.height=Math.round(h*scale);
    const p=horizon.getContext("2d");
    p.scale(scale,scale);
    let seed=763;
    const random=()=> (seed=seed*16807%2147483647)/2147483647;
    for(let i=0;i<w*h/4500;i++){
      const x=random()*w,y=random()*h*.67,r=random()**3*1.2+.35;
      p.fillStyle="rgba(228,234,255,"+(.16+random()*.63)+")";
      p.beginPath();p.arc(x,y,r,0,tau);p.fill();
      if(r>1.4){
        const glow=p.createRadialGradient(x,y,0,x,y,10);
        glow.addColorStop(0,"#a2dbff70");glow.addColorStop(1,"#9bdfff00");
        p.fillStyle=glow;p.fillRect(x-10,y-10,20,20);
        p.fillRect(x-5,y-.4,10,.8);p.fillRect(x-.4,y-5,.8,10);
      }
    }
    const haze=p.createLinearGradient(0,h*.38,0,h*.84);
    haze.addColorStop(0,"#9582ff00");haze.addColorStop(.6,"#f1a6cb88");haze.addColorStop(1,"#745f9800");
    p.fillStyle=haze;p.fillRect(0,0,w,h);
    const layers=["#61568f99","#413f76ce","#292954","#191d40","#10142f","#090c20"];
    layers.forEach((colour,i)=>{
      p.beginPath();p.moveTo(0,h);
      for(let x=0;x<=w+1;x+=1){
        const z=x/w, u=z*12+i*17;
        const ridge=.043*S(u)+.022*C(2.4*u)+.009*S(u*6)+.004*C(13*u)+.002*S(u*29);
        const edge = w < 600 ? .17*Math.pow(Math.abs(2*z-1),3) : 0;
        const y=.555+i*.067+.15*S(z*Math.PI)+ridge-edge;
        p.lineTo(x,h*y);
      }
      p.lineTo(w,h);p.fillStyle=colour;p.fill();
    });
    const shade=p.createRadialGradient(w/2,h*.56,0,w/2,h*.56,Math.max(w*.51,300));
    shade.addColorStop(0,"#090b20e8");shade.addColorStop(.45,"#090b20a3");shade.addColorStop(1,"#090b2000");
    p.fillStyle=shade;p.fillRect(0,0,w,h);
  }
  landscape();
  new ResizeObserver(landscape).observe(horizon);
  let aimX=0, aimY=0, dx=0, dy=0;
  window.addEventListener("pointermove", e=>{
    if(e.pointerType!=="mouse") return;
    const bounds=sky.getBoundingClientRect();
    const x=e.clientX-bounds.width/2,y=e.clientY-bounds.top-bounds.height/2;
    const factor=Math.max(0,1-Math.hypot(x,y)/320);
    aimX=x*.18*factor; aimY=y*.1*factor;
  },{passive:true});
  document.documentElement.addEventListener("pointerleave",()=>{aimX=aimY=0});
  const birth=performance.now();
  function draw(now) {
    requestAnimationFrame(draw);
    if (document.hidden || now-last<32) return;
    const dt = Math.min(65,now-last)/1000;
    last = now;
    const still = motion.checked || preference.matches;
    if (document.documentElement.classList.contains("still") !== still) sync();
    if (wave.hidden !== (!listening || still)) wave.hidden = !listening || still;
    mic.classList.toggle("recording",listening);
    if (!visible && !listening) return;
    const w=sky.clientWidth,h=sky.clientHeight;
    const emotion = result.hidden ? "" : sky.dataset.emotion || "neutral";
    if (emotion!==previous) {
      previous = emotion;
      const group = themes.find(a=>a[0].split(" ").includes(emotion));
      feeling = group?.[0].split(" ")[0] || "";
      target = group ? group[1].slice(1).match(/../g).map(hex=>parseInt(hex,16)) : violet;
      phase = 0;
    }
    const key = [w,h,emotion,listening,document.body.dataset.theme].join("/");
    if (still && key===stillKey) return;
    stillKey = still ? key : null;
    const thinking = busy && !listening;
    if (analyser && !still) {
      analyser.getByteFrequencyData(freq);
      let energy=0;
      for(let i=1;i<45;i++) energy+=freq[i];
      level = energy/11220;
      if (listening) waveform();
    } else level *= still ? 0 : .88;
    const speed = ({joy:1.18,sadness:.52,anger:.6,fear:.68,love:.78})[feeling] || 1;
    if (!still) {
      phase += dt;
      t += dt*(thinking?1.35:typing ? .93:.54*speed);
    }
    pulse += ((still?0:level)-pulse)*(still?1:.45);
    gathering += ((thinking&&!still?1:0)-gathering)*(still?1:.15);
    const goal = listening ? [118,237,211] : target;
    colour.forEach((v,i)=>colour[i]+=(goal[i]-v)*(still?1:dt*3.6));
    const rgb = colour.map(Math.round).join(",");
    const ink = a => 'rgba('+rgb+','+a+')';
    const beat = feeling==="love" ? .024*Math.pow(Math.max(0,S(t*5)),6) : 0;
    const breath = feeling==="fear" ? .023 : .011;
    const opening = still || listening || busy ? 0 : Math.max(0,1-(now-birth)/1700)**2;
    const radius=(1-.72*opening)*h*(.277+pulse*.077+breath*S(t*2)+beat);
    const scale = Math.min(devicePixelRatio||1,2);
    if(sky.width!==Math.round(w*scale)||sky.height!==Math.round(h*scale)){
      sky.width=Math.round(w*scale);sky.height=Math.round(h*scale);
    }
    c.setTransform(scale,0,0,scale,w*scale/2,(h/2-16)*scale);
    c.clearRect(-w/2,16-h/2,w,h);
    c.globalCompositeOperation=document.body.dataset.theme==="light"?"source-over":"lighter";
    const glow=c.createRadialGradient(0,0,0,0,0,radius*1.85);
    glow.addColorStop(0,ink(.17+pulse*.34));glow.addColorStop(.5,ink(.13));glow.addColorStop(1,ink(0));
    c.fillStyle=glow;c.fillRect(-w/2,-h/2,w,h);
    const amplitude = feeling==="anger" ? .55+.65*Math.exp(-phase) : 1;
    c.lineWidth=1;
    for(let j=0;j<38;j++){
      const a=j/37;
      c.beginPath();
      for(let x=-w/2;x<=w/2;x+=5){
        const y=20*S(x/113+t*.6+a*2)+13*S(x/66-a*2+t*.5)+(a-.5)*55*C(x/157+t*.3);
        c.lineTo(x,10+y*amplitude*(1+.7*pulse));
      }
      c.strokeStyle=ink(.105);c.stroke();
    }
    for(let i=1;i<(w<600?82:164);i++){
      const a=i*2.4+t, k=(i*.618+t*.24)%1;
      const drift=feeling==="joy"?((i*.73+phase*.08)%1-.5)*h*.85:S(i*72)*h*.41+4*S(a);
      const pull=Math.max(gathering,opening);
      const orbit=radius*(1+2*(1-k));
      const x=S(i*513)*w*.5*(1-pull)+C(a)*orbit*pull;
      const y=drift*(1-pull)+S(a)*orbit*pull;
      c.fillStyle=ink(.34+.23*S(a)+pull*.23);
      c.beginPath();c.arc(x,y,i%7? .85:1.55,0,tau);c.fill();
    }
    dx = still?0:dx+(aimX-dx)*.09;
    dy = still?0:dy+(aimY-dy)*.09;
    c.translate(dx,dy);
    c.scale(radius*(1-gathering*.1),radius*(1-gathering*.1));
    if(typing && !still){
      for(let n=0;n<2;n++){
        const u=(t*.6+n*.5)%1;
        c.strokeStyle=ink(.34*(1-u));c.lineWidth=.013;
        c.beginPath();c.arc(0,0,1+u*.56,0,tau);c.stroke();
      }
    }
    if(feeling==="surprise"&&!still&&phase<2.6){
      c.strokeStyle=ink(.52*(1-phase/2.6));c.lineWidth=.014;
      c.beginPath();c.arc(0,0,1+.29*phase,0,tau);c.stroke();
    }
    const count=w<600?80:116;
    for(let j=0;j<count;j++){
      const a=j/count;
      c.beginPath();
      for(let i=0;i<=112;i++){
        const q=i*tau/112;
        const v=.77+.18*C(q*2+a*4+t)+.09*S(q*3-a*5+t*.7)+.05*C(q*4+a*3+t);
        c.lineTo(v*C(q),v*S(q)+.16*S(a*5+q+t));
      }
      c.lineWidth=.008;
      c.strokeStyle=j%3===0?ink(.34):a<.42?"rgba(85,224,255,.19)":a<.76?"rgba(146,100,255,.24)":"rgba(255,157,221,.19)";
      c.stroke();
    }
  }
  requestAnimationFrame(draw);
})();
