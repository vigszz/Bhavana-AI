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
    if (welcome.checked) document.querySelector("#home>p").textContent =
      "Welcome back. Take your time, I’m listening.";
    welcome.onchange = () => {
      if (welcome.checked) localStorage.setItem(key,"yes");
      else localStorage.removeItem(key);
    };
  } catch { welcome.disabled = true; }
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
    const key = [w,h,emotion,listening].join("/");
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
    const radius=h*(.277+pulse*.077+breath*S(t*2)+beat);
    const scale = Math.min(devicePixelRatio||1,2);
    if(sky.width!==Math.round(w*scale)||sky.height!==Math.round(h*scale)){
      sky.width=Math.round(w*scale);sky.height=Math.round(h*scale);
    }
    c.setTransform(scale,0,0,scale,w*scale/2,(h/2-16)*scale);
    c.clearRect(-w/2,16-h/2,w,h);
    c.globalCompositeOperation="lighter";
    const glow=c.createRadialGradient(0,0,0,0,0,radius*1.85);
    glow.addColorStop(0,ink(.17));glow.addColorStop(.5,ink(.13));glow.addColorStop(1,ink(0));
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
      const orbit=radius*(1+2*(1-k));
      const x=S(i*513)*w*.5*(1-gathering)+C(a)*orbit*gathering;
      const y=drift*(1-gathering)+S(a)*orbit*gathering;
      c.fillStyle=ink(.34+.23*S(a)+gathering*.23);
      c.beginPath();c.arc(x,y,i%7? .85:1.55,0,tau);c.fill();
    }
    c.scale(radius,radius);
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
