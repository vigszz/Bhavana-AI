const examples = [
  "I’m happy my friends got internships. But sometimes I wonder when it’ll be my turn.",
  "I was nervous about presenting today, but I did it without looking at my notes!",
  "I ordered my favourite pizza, and I've been waiting for an hour. Now they're telling me the order has been cancelled. Seriously?",
];
let busy = false,
  typing = false,
  listening = false,
  analyser = null,
  freq,
  level = 0,
  mode = "listen",
  features = null,
  entry,
  writer,
  full = "",
  recorder,
  clock,
  ctx,
  player,
  cache = new Map(),
  serial = 0;
const publicDemo = document.documentElement.dataset.public === "true";
document.getElementById("privateSettings").hidden = publicDemo;
document.getElementById("demoHelp").hidden = !publicDemo;
const privacy = publicDemo
  ? "No sign-in needed · Select Use GPT for a personal reflection, or leave it off for MiniLM."
  :
  "Server-based MiniLM · Six emotions. For thoughtful responses, enter your code in Settings and enable GPT.";
note.textContent = privacy;
cloud.onchange = () => {
  say(
    note,
    cloud.checked
      ? "GPT · 24 emotions, neutral or uncertain. Responses are AI-generated."
      : privacy,
  );
};
prefs.onclose = () => {
  if (!result.hidden) return;
  cloud.onchange();
};

const say = (el, text) => (el.textContent = text);
const btn = (title, action) => {
  let b = document.createElement("button");
  say(b, title);
  b.onclick = action;
  return b;
};
function lock(v) {
  busy = v;
  words.disabled = submitBtn.disabled = mic.disabled = cloud.disabled = v;
  document
    .querySelectorAll("#examples button,#modes button")
    .forEach((b) => (b.disabled = v));
}
modes.onclick = (e) => {
  if (!e.target.dataset.mode) return;
  mode = e.target.dataset.mode;
  for (let b of modes.children) b.classList.toggle("chosen", b === e.target);
};
function pick(i) {
  words.value = examples[i];
  clearClip();
  words.focus();
}
function clearClip() {
  features = null;
  clipInfo.replaceChildren();
}
words.oninput = () => {
  level = motion.checked ? 0 : 0.45;
  if (features) clearClip();
};
async function request(path, obj) {
  let form = obj instanceof FormData;
  if (path === "analyze" && !obj.cloud)
    return fetch("/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(obj),
    }).then(async (r) => {
      if (!r.ok) throw Error((await r.json()).detail || "Model unavailable");
      return r;
    });
  let res = await fetch("/" + path, {
    method: obj ? "POST" : "GET",
    headers: {
      ...(publicDemo ? {} : { "X-Demo-Code": code.value.trim() }),
      ...(!form && obj ? { "Content-Type": "application/json" } : {}),
    },
    body: obj ? (form ? obj : JSON.stringify(obj)) : undefined,
    signal: AbortSignal.timeout(95000),
  });
  if (publicDemo && obj) void usage();
  if (!res.ok) {
    let err = await res.json().catch(() => ({}));
    throw Error(
      typeof err.detail === "string"
        ? err.detail
        : "Request failed. Check settings or input length.",
    );
  }
  return res;
}
let usageVersion = 0;
async function usage() {
  const version = ++usageVersion;
  try {
    let a = await (await request("usage")).json();
    if (version !== usageVersion) return;
    if (a.public) {
      const {used, limit} = a.features.analysis;
      say(allowance, (!a.configured ? "Cloud offline · MiniLM available" :
        a.network_limit_reached ? "Network limit reached · MiniLM available" :
        a.shared_limit_reached || a.analysis_budget_low ? "Shared GPT limit reached · MiniLM available" :
        a.retry_after ? "Network busy · Try again in a minute" :
        used >= limit ? "GPT allowance used · MiniLM available" :
        "GPT · " + (limit - used) + " of " + limit + " left") +
        " · Resets 05:30 IST · View limits");
      const lines = Object.entries({
        analysis: "GPT analyses", audio: "Recordings", speech: "AI playbacks", rewrite: "Rewrites"
      }).map(([key, label]) => {
        const {used, limit} = a.features[key];
        return label + "   " + used + " / " + limit;
      });
      if (!a.configured) lines.unshift("MiniLM only · Cloud features are offline.");
      else if (a.network_limit_reached) lines.unshift("Network allowance used · MiniLM is available.");
      else if (a.shared_limit_reached) lines.unshift("Shared allowance used · MiniLM is available.");
      else if (a.analysis_budget_low) lines.unshift("Shared GPT budget used · MiniLM is available.");
      else if (a.retry_after) lines.unshift("Network busy · Try again in a minute.");
      lines.push("Daily limits reset at 05:30 IST.");
      meter.replaceChildren();
      for (const line of lines) {
        const [name, count] = line.split("   ");
        const row = node("span", "usageLine", name);
        if (count) row.append(node("span", "usageCount", count));
        meter.append(row);
      }
      return;
    }
    say(meter,[
      `GPT analyses  ${a.analyses} / ${a.analysis_limit} · ${a.analyses_left} left`,
      `All API attempts  ${a.calls} / ${a.daily_limit}`,
      `Recordings  ${a.audio_attempts} · Playback  ${a.speech_attempts} · Rewrites  ${a.rewrites}`,
      `Tokens  ${a.input_tokens} in · ${a.output_tokens} out`,
      "Both daily limits reset at 05:30 IST."
    ].join("\n"));
  } catch (e) {
    if (version !== usageVersion) return;
    if (publicDemo) say(allowance, "Usage unavailable · Check again");
    say(meter, e.message);
  }
}
function checkCode() {
  if (publicDemo) return true;
  if (code.value.trim().length >= 12) return true;
  say(meter, "Enter your private access code first.");
  prefs.showModal();
  return false;
}
async function reflect() {
  if (busy || listening) return;
  let text = words.value.trim();
  if (!text) return say(note, "Type a thought or choose an example.");
  if (cloud.checked && !checkCode()) return;
  lock(true);
  document.body.classList.add("reflecting");
  say(note, "Taking a moment to understand…");
  try {
    let r = await (
      await request("analyze", {
        text,
        mode,
        language: language.value,
        cloud: cloud.checked,
        features:
          features?.quality === "usable"
            ? Object.fromEntries(
                Object.entries(features).filter(
                  ([k, v]) => typeof v === "number",
                ),
              )
            : null,
      })
    ).json();
    render({ text, r, features, mode, day: Mood.dayKey(new Date()), date: new Date().toLocaleString() });
  } catch (e) {
    say(note, e.message);
  } finally {
    document.body.classList.remove("reflecting");
    lock(false);
  }
}
const themes = [
  ["joy excitement pride", "#ffcf81", 145],
  ["love gratitude admiration compassion", "#f1accc", 63],
  ["relief", "#91e1c0", -95],
  ["sadness loneliness grief disappointment", "#93c5ff", -24],
  ["anger frustration irritation resentment", "#ffab9f", 105],
  ["fear nervousness anxiety insecurity", "#b9baff", -12],
  ["surprise", "#85e6f3", -55],
  ["neutral uncertain", "#c3c9dd", 0],
];
function tint(e) {
  let [, accent] = themes.find((x) => x[0].split(" ").includes(e)) || [
    "",
    "#ccb6ff",
    0,
  ];
  document.body.style.setProperty("--accent", accent);
  sky.dataset.emotion = e;
  document.body.dataset.scene = themes.find(x=>x[0].split(" ").includes(e))?.[0].split(" ")[0] || "neutral";
  document.body.style.backgroundColor = accent + "10";
  document.documentElement.style.background = "#080917";
}
function render(obj) {
  entry = obj;
  if (document.body.classList.contains("focused") && document.fullscreenElement) document.exitFullscreen().catch(()=>{});
  document.body.classList.remove("focused");
  document.getElementById("exitFocus").hidden = true;
  home.hidden = true;
  result.hidden = false;
  stopVoice();
  let { r } = obj,
    g = r.reading,
    b = r.result,
    s = r.source === "support",
    name =
      g?.primary ||
      (r.uncertain ? "uncertain" : b?.predicted_emotion) ||
      "neutral";
  tint(name);
  say(
    sourceName,
    s ? "Support" : g ? "Bhavana · GPT reflection" : "MiniLM · Server estimate",
  );
  const banner = document.getElementById("localNotice");
  banner.hidden = !b;
  say(banner, b ? (r.notice || "MiniLM selected. Enable Use GPT on the home screen for a personal response.") : "");
  say(
    label,
    s
      ? "Your safety comes first"
      : g
        ? "A reflection for you"
        : name.toUpperCase(),
  );
  full = s
    ? r.response
    : g
      ? g.response
      : r.uncertain
        ? "I’m not sure one emotion captures what you meant. If you’d like, you can name it in your own words below."
        : "One feeling that might fit is " +
          name +
          ". Only you can say how well it fits.";
  more.hidden = feedback.hidden = rewritePanel.hidden = s;
  const journeyPanel=document.getElementById("journey");
  journeyPanel.hidden = !g?.trajectory?.length || s;
  journeyPanel.open = !journeyPanel.hidden && obj.mode === "understand";
  more.open = !s && obj.mode !== "listen";
  feedback.open = rewritePanel.open = voicePanel.open = false;
  voicePanel.hidden = !obj.features || s;
  if (obj.features) {
    stats(obj.features, voiceStats);
    if (g?.voice_note && !/cannot|do not|does not|establish/i.test(g.voice_note))
      voiceStats.append(document.createElement("br"), g.voice_note);
  }
  say(
    note,
    (s
        ? "Bhavana is an AI and cannot provide emergency assistance."
        : g
          ? "An AI interpretation, open to correction."
          : "Feedback stays in this tab unless saved."),
  );
  chart.replaceChildren();
  moments.replaceChildren();
  quote.replaceChildren();
  say(why, "");
  say(rewritten, "");
  say(applied, obj.feedback || "");
  correction.value = "";
  fit.value = "Yes";
  say(analysis, "");
  if (g) {
    breakdown(g);
    let tr = g.trajectory;
    if(tr.length){
      const selectMoment=plot(chart,"Intensity by passage",tr.map(x=>x.intensity),"/10",0,tr);
      tr.forEach((m, i) => {
        let el = btn(
          m.segment + " · " + m.emotion + " " + m.intensity + "/10",
          () => {
            selectMoment(i);
            for (let z of moments.children)
              z.classList.toggle("chosen", z === el);
            let t = r.segments[m.segment - 1],
              start = t.indexOf(m.quote),
              mark = document.createElement("mark");
            say(mark, m.quote);
            quote.replaceChildren(
              t.slice(0, start),
              mark,
              t.slice(start + m.quote.length),
            );
            say(why, m.reason);
            tint(m.emotion);
          },
        );
        moments.append(el);
      });
      moments.lastChild.click();
      tint(name);
    } else say(why, "No exact supporting excerpts were verified.");
  } else if (b) {
    say(
      analysis,
      "These scores compare six possible labels. A high score can still miss your meaning. " +
        (b.truncated ? "Only the first 96 tokens were considered." : r.context_warning ? "Contrast or negation makes the result less reliable." : ""),
    );
    for (let [k, v] of Object.entries(b.all_probabilites).sort(
      (a, b) => b[1] - a[1],
    )) {
      let row = document.createElement("div"),
        track = node("div", "scoreTrack"), fill = node("div", "scoreFill");
      row.className="scoreRow";
      fill.style.width = Math.min(100, Math.max(0, v * 100)) + "%";
      track.append(fill);
      row.append(node("span","",k), track, node("span","",(v * 100).toFixed(1) + "%"));
      chart.append(row);
    }
  }
  say(
    voiceNotice,
    "AI voice sends this reply to OpenAI when you press Listen. Change voice in Settings.",
  );
  clearTimeout(writer);
  say(answer, "");
  typing = true;
  answer.classList.add("typing");
  skip.hidden = false;
  play.hidden = true;
  let tokens = full.match(/\S+\s*/gu) || [],
    i = 0;
  function tick() {
    if (i >= tokens.length || motion.checked || matchMedia("(prefers-reduced-motion: reduce)").matches || s) return finish();
    let word = tokens[i++];
    answer.append(word);
    writer = setTimeout(
      tick,
      /[.!?।]/.test(word) ? 300 : /,/.test(word) ? 145 : 66,
    );
  }
  tick();
  window.scrollTo(0, 0);
}
function finish() {
  clearTimeout(writer);
  typing = false;
  answer.classList.remove("typing");
  say(answer, full);
  skip.hidden = true;
  play.hidden = false;
}
function node(kind,cls,text){
  const el=document.createElement(kind);
  el.className=cls;
  if(text!=null) el.textContent=text;
  return el;
}
function tiles(el,pairs){
  const grid=node("div","metrics");
  for(const [title,value] of pairs){
    const card=node("div","metric");
    card.append(node("span","",title),node("div","",value));
    grid.append(card);
  }
  el.append(grid);
}
function breakdown(g){
  tiles(analysis,[["Primary emotion",g.primary],["Also present",g.secondary.join(" · ")||"—"],["Intensity",g.intensity+" / 10"],["Sentiment",g.sentiment],["Sarcasm",g.sarcasm],["Emotional tone",g.valence],["Activation",g.arousal]]);
  const bar=node("div","gauge");
  bar.style.setProperty("--fill",g.intensity*10+"%");
  analysis.querySelectorAll(".metric")[2].append(bar);
  analysis.append(node("small","gloss","Tone describes how pleasant the feeling seems. Activation describes how calm or energised it seems."),node("p","reason",g.explanation));
}
function plot(el,title,values,unit,start=0,tr=null){
  if(!values?.length)return;
  const block=node("section","plot"), head=node("div","plothead");
  const read=node("output","reading");
  head.append(node("h3","",title),read);
  const hz=unit==="Hz",points=values.filter(v=>!hz||v>0);
  if(!points.length)return;
  const low=tr?0:Math.floor(Math.min(...points)/10)*10-5;
  const high=tr?10:Math.ceil(Math.max(...points)/10)*10+5;
  const axis=node("div","axis");
  const area=node("div","trace");
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
  svg.setAttribute("viewBox","0 0 500 120");
  svg.setAttribute("preserveAspectRatio","none");
  const path=document.createElementNS(svg.namespaceURI,"path");
  const n=values.length;
  const x=i=>n===1?.5:i/(n-1),y=v=>(high-v)/(high-low);
  const tick=i=>tr?"#"+tr[i].segment:(start+i*.08).toFixed(2)+"s";
  const cursor=node("div","cursor");
  const marker=node("span","dot");
  cursor.append(marker);
  area.append(svg,cursor);
  function select(i){
    const v=values[i], silent=hz&&!v;
    read.textContent=tick(i)+" · "+(tr?tr[i].emotion+" · ":"")+(silent?"unvoiced":v+" "+unit);
    cursor.style.left=100*x(i)+"%";
    marker.hidden=silent;
    marker.style.top=100*y(v)+"%";
    area.setAttribute("aria-valuenow",i+1);
    area.setAttribute("aria-valuetext",read.textContent);
  }
  let d="",move=true;
  values.forEach((v,i)=>{
    if(hz&&!v){move=true;return}
    d+=(move?"M":"L")+500*x(i)+" "+120*y(v)+" ";
    move=false;
    if(tr){
      const dot=node("span","dot");
      dot.style.cssText="top:"+100*y(v)+"%;left:"+100*x(i)+"%";
      area.append(dot);
    }
  });
  path.setAttribute("d",d);
  path.setAttribute("vector-effect","non-scaling-stroke");
  svg.append(path);
  area.tabIndex=0;
  area.setAttribute("role","slider");
  area.setAttribute("aria-label",title);
  area.setAttribute("aria-valuemin",1);
  area.setAttribute("aria-valuemax",n);
  const pickPoint=e=>{const r=area.getBoundingClientRect();return Math.max(0,Math.min(n-1,Math.round((e.clientX-r.left)/r.width*(n-1))))};
  area.onpointermove=e=>select(pickPoint(e));
  area.onclick=e=>{let i=pickPoint(e);select(i);if(tr)moments.children[i].click()};
  area.onkeydown=e=>{
    if(!["ArrowLeft","ArrowRight","Enter"].includes(e.key))return;
    e.preventDefault();
    let i=Number(area.getAttribute("aria-valuenow"))-1;
    if(e.key==="Enter"){if(tr)moments.children[i].click();return}
    select(Math.max(0,Math.min(n-1,i+(e.key==="ArrowLeft"?-1:1))));
  };
  for(let i=0;i<3;i++)axis.append(node("span","",high-i*(high-low)/2));
  const ticks=node("div","ticks");
  for(let i of new Set([0,Math.floor((n-1)/2),n-1]))ticks.append(node("span","",tick(i)));
  block.append(head,axis,area,ticks);
  el.append(block);
  select(tr?n-1:Math.floor(n/2));
  return select;
}
function stats(a,el){
  el.replaceChildren(node("p","reason","Recording quality · "+a.quality));
  if(!a.seconds)return;
  let items=[["Duration",a.seconds+" s"],["Speaking rate",a.wpm+" words/min"],["Energy",a.energy_dbfs+" dBFS"],["Quiet time",a.silence_pct+"%"],["Average gap",a.pause_s+" s"]];
  if(a.pitch_hz)items.push(["Median pitch",a.pitch_hz+" Hz"],["Pitch range (5–95%)",a.range_hz.join("–")+" Hz"],["Variation",a.variation_st+" semitones"]);
  if(a.jitter_pct!=null)items.push(["Jitter",a.jitter_pct+"%"],["Shimmer",a.shimmer_pct+"%"]);
  tiles(el,items);
  if(a.pitch_hz)plot(el,"Pitch · Hz",a.contour,"Hz",a.pitch_start||0);
  plot(el,"Energy · dBFS",a.energy,"dBFS");
  el.append(node("small","gloss","Gaps in pitch indicate unvoiced frames. Energy closer to 0 dBFS means a stronger recorded signal. These estimates cannot establish how you feel."));
}
function reset() {
  window.dispatchEvent(new Event("reflection-reset"));
  finish();
  answer.replaceChildren();
  analysis.replaceChildren();
  quote.replaceChildren();
  rewritten.replaceChildren();
  stopVoice();
  for (let url of cache.values()) URL.revokeObjectURL(url);
  cache.clear();
  entry = null;
  words.value = "";
  clearClip();
  home.hidden = false;
  result.hidden = true;
  tint("neutral");
  say(note, privacy);
}
async function rewriteText() {
  if (!checkCode()) return;
  let target = entry;
  rewriteBtn.disabled = true;
  rewritten.classList.add("pending");
  say(rewritten, "Rewriting…");
  try {
    let res = await request("rewrite", { text: entry.text, tone: tone.value }),
      raw = "",
      buffer = "",
      done = false;
    let reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    while (true) {
      let chunk = await reader.read();
      if (chunk.done) break;
      buffer += chunk.value;
      let lines = buffer.split("\n");
      buffer = lines.pop();
      for (let line of lines) {
        if (!line) continue;
        let m = JSON.parse(line);
        raw += m.delta || "";
        done = m.done || false;
        if (entry === target) say(rewritten, raw);
      }
    }
    if (!done) throw Error("Rewrite incomplete. Please try again.");
  } catch (e) {
    if (entry === target) say(rewritten, e.message);
  } finally {
    rewritten.classList.remove("pending");
    rewriteBtn.disabled = false;
  }
}
function correct() {
  entry.feedback = fit.value + " " + correction.value.trim();
  say(
    applied,
    "Your feedback · " +
      entry.feedback +
      ". Only stored if you save this reflection.",
  );
}
function reportText() {
  return [
    entry.date,
    entry.text,
    full,
    entry.r.reading ? [entry.r.reading.primary,...entry.r.reading.secondary,entry.r.reading.explanation].join(" · ") : analysis.textContent,
    entry.r.reading?.trajectory
      .map((m) => m.emotion + " " + m.intensity + "/10 — " + m.quote)
      .join(" → "),
    entry.feedback,
    rewritten.textContent,
  ]
    .filter(Boolean)
    .join("\n\n");
}
async function copyReport() {
  try {
    await navigator.clipboard.writeText(reportText());
    say(note, "Copied");
  } catch {
    say(note, "Clipboard unavailable. Select the text to copy.");
  }
}
function download() {
  let can = document.createElement("canvas"),
    pen = can.getContext("2d"),
    lines = [];
  pen.font = "24px sans-serif";
  for (let p of reportText().split("\n")) {
    let l = "";
    for (let char of p) {
      if (pen.measureText(l + char).width > 930) {
        lines.push(l);
        l = "";
      }
      l += char;
    }
    lines.push(l);
  }
  can.width = 1040;
  can.height = 150 + 36 * lines.length;
  pen.fillStyle = "#141428";
  pen.fillRect(0, 0, 1040, can.height);
  pen.fillStyle = "#c8b5ff";
  pen.font = "36px Georgia";
  pen.fillText("Bhavana", 50, 60);
  pen.fillStyle = "white";
  pen.font = "24px sans-serif";
  lines.forEach((l, i) => pen.fillText(l, 50, 120 + i * 36));
  let link = document.createElement("a");
  link.href = can.toDataURL();
  link.download = "Bhavana.png";
  link.click();
}
function connectAudio() {
  if (!ctx) ctx = new AudioContext();
  ctx.resume();
  analyser = ctx.createAnalyser();
  analyser.fftSize = 256;
  freq = new Uint8Array(analyser.frequencyBinCount);
}
function cancelRecording() {
  if (recorder?.state === "recording") {
    recorder.discard = true;
    recorder.stop();
  }
}
async function recordAudio() {
  if (listening) {
    if (recorder.state === "recording") recorder.stop();
    return;
  }
  if (
    busy ||
    !checkCode() ||
    !confirm(
      "Stop & send or 30 seconds will send audio to OpenAI for transcription and replace your draft. Discard cancels before upload. Acoustic measurements run on your server. Continue?",
    )
  )
    return;
  window.dispatchEvent(new Event("quiet-room"));
  stopVoice();
  lock(true);
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    connectAudio();
    ctx.createMediaStreamSource(stream).connect(analyser);
    let clips = [],
      r = new MediaRecorder(stream, { audioBitsPerSecond: 64000 });
    recorder = r;
    r.ondataavailable = (e) => {
      if (e.data.size) clips.push(e.data);
    };
    r.onstop = async () => {
      clearInterval(clock);
      stream.getTracks().forEach((t) => t.stop());
      listening = false;
      analyser = null;
      cancelRec.hidden = true;
      say(recLabel, "Record voice");
      mic.disabled = true;
      try {
        if (r.discard) return say(note, "Recording discarded.");
        say(note, "Transcribing and measuring your recording…");
        let fd = new FormData();
        fd.append(
          "file",
          new Blob(clips, { type: r.mimeType.split(";")[0] }),
          "clip",
        );
        let x = await (await request("transcribe", fd)).json();
        if (x.text.length > 2000)
          throw Error(
            "Transcript exceeds 2,000 characters. Try a shorter clip.",
          );
        words.value = x.text;
        features = x.features;
        stats(features, clipInfo);
        say(
          note,
          "Review the transcript. Editing removes the voice measurements from analysis.",
        );
      } catch (e) {
        say(note, e.message);
      } finally {
        lock(false);
      }
    };
    r.start();
    listening = true;
    let left = 30;
    mic.disabled = false;
    cancelRec.hidden = false;
    say(recLabel, "Stop & send");
    say(note, "Listening · 30 seconds remaining");
    clock = setInterval(() => {
      say(note, "Listening · " + --left + " seconds remaining");
      if (!left && r.state === "recording") r.stop();
    }, 1000);
  } catch {
    stream?.getTracks().forEach((t) => t.stop());
    lock(false);
    listening = false;
    say(
      note,
      "Microphone unavailable. Check browser permission and use localhost or HTTPS.",
    );
  }
}
window.addEventListener("pagehide", cancelRecording);
function stopVoice() {
  serial++;
  if (player) {
    player.pause();
    player = null;
  }
  window.speechSynthesis?.cancel();
  pauseBtn.hidden = stopBtn.hidden = true;
  play.disabled = false;
  say(play,"▷ Listen");
  if (!listening) analyser = null;
  say(pauseBtn, "Pause");
}
function pauseVoice() {
  if (player) {
    if (player.paused) {
      player.play();
      say(pauseBtn, "Pause");
    } else {
      player.pause();
      say(pauseBtn, "Resume");
    }
  } else if (window.speechSynthesis) {
    if (speechSynthesis.paused) {
      speechSynthesis.resume();
      say(pauseBtn, "Pause");
    } else {
      speechSynthesis.pause();
      say(pauseBtn, "Resume");
    }
  }
}
speed.onchange = () => {
  if (player) player.playbackRate = Number(speed.value);
};
function previewVoice() {
  speak("Take your time. You can share as much or as little as you like.");
}
async function speak(preview) {
  if (listening || busy) return;
  window.dispatchEvent(new Event("quiet-room"));
  const text = preview || full,
    voice = voiceChoice.value,
    output = preview ? meter : voiceNotice;
  if (!publicDemo && voice !== "device" && code.value.trim().length < 12) {
    if (
      !preview &&
      confirm(
        "No demo code. Use browser speech instead? Your device provider may process the text.",
      )
    ) {
      voiceChoice.value = "device";
      return speak();
    }
    checkCode();
    return;
  }
  stopVoice();
  let id = serial;
  play.disabled = true;
  say(play,"Voice active");
  stopBtn.hidden = false;
  const end = () => {
    if (serial === id) stopVoice();
  };
  function device() {
    if (!window.speechSynthesis) {
      say(output, "No browser voice available.");
      end();
      return;
    }
    let u = new SpeechSynthesisUtterance(text);
    u.rate = 0.95 * Number(speed.value);
    u.lang =
      language.value === "Marathi"
        ? "mr-IN"
        : language.value === "Hindi" || /[ऀ-ॿ]/.test(text)
          ? "hi-IN"
          : "en-IN";
    u.onend = end;
    u.onerror = end;
    pauseBtn.hidden = false;
    say(output, "Playing synthetic browser voice.");
    speechSynthesis.speak(u);
  }
  if (voice === "device") return device();
  try {
    connectAudio();
    let k = voice + text;
    if (!cache.has(k)) {
      say(output, "Preparing AI voice…");
      let blob = await (
        await request("speak", {
          text,
          voice,
          emotion: entry?.r.reading?.primary || "neutral",
        })
      ).blob();
      if (id !== serial) return;
      cache.set(k, URL.createObjectURL(blob));
    }
    let a = new Audio(cache.get(k));
    player = a;
    ctx.createMediaElementSource(a).connect(analyser);
    analyser.connect(ctx.destination);
    a.playbackRate = Number(speed.value);
    a.onended = end;
    pauseBtn.hidden = false;
    say(output, "AI-generated voice · replay is cached for this reflection.");
    await a.play();
  } catch (e) {
    if (id === serial) {
      say(output, e.message);
      if (
        confirm(
          "OpenAI playback unavailable. Try your browser’s synthetic voice instead?",
        )
      )
        device();
      else end();
    }
  }
}


if (publicDemo) {
  allowance.hidden = false;
  void usage();
  window.addEventListener("focus", () => { if (!busy) void usage(); });
}

