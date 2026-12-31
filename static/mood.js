// Dates are local calendar days. A missing day has no rating.
const Mood = (() => {
  const labels = ["Very low", "Low", "Okay", "Good", "Great"];
  const colors = ["#a6baff", "#c3aaff", "#ffd59e", "#a4ecda", "#ffaccd"];
  const dayKey = date => [date.getFullYear(), String(date.getMonth()+1).padStart(2,"0"),
    String(date.getDate()).padStart(2,"0")].join("-");
  function week(end, offset) {
    return Array.from({length:7}, (_, i) =>
      new Date(end.getFullYear(), end.getMonth(), end.getDate()-offset*7-6+i, 12));
  }
  function month(end, offset) {
    const year = end.getFullYear(), index = end.getMonth() - offset;
    const length = new Date(year, index + 1, 0, 12).getDate();
    return Array.from({length}, (_, i) => new Date(year, index, i + 1, 12));
  }
  const valid = r => r?.kind === "mood" && /^\d{4}-\d{2}-\d{2}$/.test(r.day) &&
    Number.isInteger(r.score) && r.score >= 1 && r.score <= 5;
  const update = (rows, day, score) => {
    const next = rows.filter(r => !(valid(r) && r.day === day));
    if (score) next.push({kind:"mood", day, score});
    return next;
  };
  const format = (d, options = {day:"numeric", month:"short"}) =>
    d.toLocaleDateString("en-GB", options);
  function face(i) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 40 40");
    svg.setAttribute("aria-hidden","true");
    const mouths = ["M13 28 Q20 17 27 28","M14 26 Q20 21 26 26","M15 25 H25",
      "M13 23 Q20 31 27 23","M12 22 Q20 35 28 22 Z"];
    svg.innerHTML = '<circle cx="20" cy="20" r="18" fill="currentColor" stroke="none"/>' +
      '<g stroke="#27213f" stroke-width="2.2">' +
      (i === 4 ? '<path d="M10 17q3-6 6 0m8 0q3-6 6 0"/>' :
      '<path d="M14 15v2m12-2v2"/>') + '<path d="'+mouths[i]+'"/></g>' +
      '<path stroke="#fff" opacity=".5" stroke-width="3" d="M8 21h3m18 0h3"/>';
    return svg;
  }

  function show(root, rows, save, position = {}) {
    const today = new Date();
    const ratings = new Map(rows.filter(valid).map(r => [r.day,r.score]));
    let monthly = position.monthly ?? true;
    let offset = position.offset ?? 0, selected = position.selected ?? today.getDate()-1, working = false;
    const lastDay = () => monthly ? (offset ? new Date(today.getFullYear(),today.getMonth()-offset+1,0).getDate() : today.getDate())-1 : 6;
    function navigate(delta) {
      offset += delta;
      selected = lastDay();
      draw();
    }
    function switchView(toMonth) {
      if (monthly === toMonth) return;
      const date = (monthly ? month : week)(today,offset)[selected];
      if (toMonth) {
        offset = (today.getFullYear()-date.getFullYear())*12 + today.getMonth()-date.getMonth();
        selected = date.getDate()-1;
      } else {
        const utcDay = d => Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()) / 86400000;
        const age = utcDay(today)-utcDay(date);
        offset = Math.floor(age/7);
        selected = 6-age%7;
      }
      monthly = toMonth;
      draw();
    }
    const make = (label, action, cls="") => {
      const b = btn(label, () => { if (!working) return action(); });
      b.className = cls;
      return b;
    };
    function draw(message="") {
      root.replaceChildren();
      const dates = (monthly ? month : week)(today,offset);
      const day = dayKey(dates[selected]);
      const current = ratings.get(day);
      const values = dates.map(d => ratings.get(dayKey(d)));
      const logged = values.filter(Boolean);
      const count = logged.length;
      let choice = current;
      const head = node("div","moodHead");
      const prev = make("‹",()=>navigate(1));
      const next = make("›",()=>navigate(-1));
      prev.setAttribute("aria-label",monthly ? "Previous month" : "Previous seven days");
      next.setAttribute("aria-label",monthly ? "Next month" : "Next seven days");
      next.disabled = !offset;
      const period = monthly ? format(dates[0],{month:"long",year:"numeric"}) :
        format(dates[0])+" – "+format(dates[6])+" "+dates[6].getFullYear();
      head.append(prev,node("span","periodLabel",period),next);
      const toggle = node("div","periodToggle");
      for (const name of ["Week","Month"]) {
        const button = make(name,()=>switchView(name==="Month"));
        button.setAttribute("aria-pressed", String(monthly === (name==="Month")));
        toggle.append(button);
      }
      head.append(toggle);
      const plot = node("div",monthly ? "moodPlot monthPlot" : "moodPlot");
      plot.style.setProperty("--days",String(dates.length));
      const scale = node("div","moodScale");
      for (let i=4;i>=0;i--) {
        const icon = face(i);
        icon.style.color=colors[i];
        scale.append(icon);
      }
      plot.append(scale);
      dates.forEach((d,i)=>{
        const score = values[i];
        const column = make("",()=>{selected=i;draw();root.querySelectorAll(".moodDay")[i].focus()},"moodDay");
        column.setAttribute("aria-pressed",String(i===selected));
        column.disabled = i > lastDay();
        column.title = format(d)+" · "+(column.disabled ? "Future date" : labels[score-1] || "No check-in");
        column.setAttribute("aria-label", column.title);
        if (!monthly) column.append(node("span","weekday",format(d,{weekday:"short"})));
        if (!monthly || i%7===0 && i < dates.length-3 || i===dates.length-1)
          column.append(node("span","dateNum",d.getDate()));
        if (score) {
          const point = node("span","moodPoint");
          point.style.top = (14+(5-score)*32)+"px";
          point.style.backgroundColor=colors[score-1];
          column.append(point);
          if (values[i+1]) {
            const line = document.createElementNS("http://www.w3.org/2000/svg","svg");
            line.setAttribute("viewBox","0 0 100 160");
            line.setAttribute("preserveAspectRatio","none");
            line.setAttribute("aria-hidden","true");
            line.innerHTML='<line x1="0" x2="100" y1="'+(14+(5-score)*32)+'" y2="'+
              (14+(5-values[i+1])*32)+'" stroke="#c5b2ff" stroke-width="2.5" vector-effect="non-scaling-stroke"/>';
            column.append(line);
          }
        }
        plot.append(column);
      });
      const summary = node("div","moodHead");
      const range = count ? labels[Math.min(...logged)-1] +
        (Math.min(...logged) === Math.max(...logged) ? "" : " to "+labels[Math.max(...logged)-1]) : "";
      summary.append(node("small","", count ?
        count+" of "+dates.length+" days logged · "+range :
        "Pick a day and a face to start your graph."));
      if(offset || day!==dayKey(today)) summary.append(make("Today",()=>{offset=0;selected=lastDay();draw()}));
      const title = node("div","datePicker");
      const picker = node("select","checkinDate");
      picker.setAttribute("aria-label","Choose check-in date");
      dates.slice(0,lastDay()+1).forEach((d,i)=>{
        const option = node("option","",format(d,{weekday:"short",day:"numeric",month:"short"})+
          (dayKey(d)===dayKey(today) ? " · Today" : "") + (values[i] ? " · "+labels[values[i]-1] : ""));
        option.value=String(i);
        option.selected=i===selected;
        picker.append(option);
      });
      picker.onchange=()=>{
        if(working) {picker.value=String(selected);return;}
        selected=Number(picker.value);
        draw();
        root.querySelector(".checkinDate").focus();
      };
      title.append(node("span","","How was your day?"),picker);
      const choices = node("div","moodChoices");
      const actions = node("div","moodActions");
      const status = node("small","",message);
      status.setAttribute("role","status");
      async function commit(score) {
        if (working) return;
        working=true;
        say(status,"Saving…");
        try {
          if (!await save(day,score,{offset,selected,monthly})) return;
          if (score) ratings.set(day,score);
          else ratings.delete(day);
          draw(score ? "Saved securely in this browser." : "Check-in removed.");
        } catch { say(status,"Could not save. Reopen the tracker and try again."); }
        finally { working=false; }
      }
      const submit = make(current ? "Update mood" : "Save mood",()=>commit(choice),"primary");
      submit.disabled=true;
      labels.forEach((label,i)=>{
        const b=make("",()=>{
          choice=i+1;
          Array.from(choices.children).forEach((el,j)=>el.setAttribute("aria-pressed",String(j===i)));
          submit.disabled=choice===current;
          say(status,"");
        });
        b.style.setProperty("--face",colors[i]);
        b.setAttribute("aria-pressed",String(choice===i+1));
        b.append(face(i),node("span","",label));
        choices.append(b);
      });
      actions.append(submit);
      if(current) actions.append(make("Remove",()=>{
        if(confirm("Remove the check-in for "+format(dates[selected])+"?")) return commit(null);
      }));
      root.append(head,plot,summary,title,choices,actions,status);
    }
    draw();
  }
  return {show, valid, update, week, month, dayKey};
})();
