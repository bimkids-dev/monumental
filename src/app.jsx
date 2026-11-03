import React from "react";
import ReactDOM from "react-dom/client";

const { useState, useMemo, useEffect } = React;

/* password input with show/hide toggle */
const PwInput = ({value, onChange, onKeyDown, placeholder}) => {
  const [show,setShow]=useState(false);
  return (
    <div className="pw-wrap">
      <input type={show?"text":"password"} value={value} onChange={onChange} onKeyDown={onKeyDown} placeholder={placeholder}/>
      <button type="button" className="pw-eye" tabIndex={-1} onClick={()=>setShow(v=>!v)} title={show?"Hide password":"Show password"}>{show?"🙈":"👁"}</button>
    </div>
  );
};

const Lightbox = ({src, onClose}) => src ? (
  <div className="lightbox" onClick={onClose}><img src={src} alt="" onClick={e=>e.stopPropagation()}/></div>
) : null;

/* ---------- ANALYTICS PING ----------
   Anonymous view tracking. A random id in localStorage identifies the browser;
   the server keeps one view per browser per day per target, so refreshes don't count. */
const getVid = () => {
  try {
    let v = localStorage.getItem("bk_vid");
    if (!v || !/^[a-f0-9]{16,48}$/.test(v)) {
      v = Array.from(crypto.getRandomValues(new Uint8Array(12))).map(b=>b.toString(16).padStart(2,"0")).join("");
      localStorage.setItem("bk_vid", v);
    }
    return v;
  } catch(e) { return null; }
};
const track = (events) => {
  const vid = getVid();
  if (!vid || !events.length) return;
  const payload = JSON.stringify({ vid, events });
  try {
    if (navigator.sendBeacon) navigator.sendBeacon("/api/track", new Blob([payload], {type:"application/json"}));
    else fetch("/api/track", {method:"POST", headers:{"Content-Type":"application/json"}, body:payload, keepalive:true});
  } catch(e){}
};

/* Same banned-word list as the server (word-boundary only — "pass" never trips "ass").
   Client side gives instant feedback with the word in red; the server enforces it. */
const BANNED_WORDS = ["arse","arsehole","ass","asses","asshole","assholes","bastard","bastards","bitch","bitches",
  "blowjob","bollocks","boner","boobs","clit","cock","cocks","coon","crap","cum","cunt","cunts","dick","dicks",
  "dildo","dyke","fag","faggot","fuck","fucked","fucker","fuckers","fucking","fucks","handjob","jackass","jizz",
  "kike","milf","motherfucker","nigga","niggas","nigger","niggers","penis","piss","pissed","porn","porno","prick",
  "pussies","pussy","rapist","retard","retarded","shit","shits","shitty","slut","sluts","spic","tits","titties",
  "twat","vagina","wank","wanker","whore","whores"];
const BANNED_RE = new RegExp("\\b(" + BANNED_WORDS.join("|") + ")\\b", "gi");
const findBanned = (...texts) => {
  const found = new Set();
  for (const t of texts) if (typeof t === "string" && t)
    for (const m of t.matchAll(BANNED_RE)) found.add(m[1].toLowerCase());
  return [...found];
};
// Error line with the flagged word(s) shown in red.
const BannedErr = ({words}) => (
  <span>The word{words.length>1?"s":""} {words.map((w,i)=>(
    <React.Fragment key={w}>{i>0 && ", "}<b style={{color:"#C0392B"}}>{w}</b></React.Fragment>
  ))} {words.length>1?"aren't":"isn't"} allowed on Bim Kids — please reword and try again.</span>
);

/* Open an auth-protected file (documents) in a new tab: plain links can't carry
   the login token, so we fetch it with the token and open the result. */
async function openProtectedFile(path){
  const tab=window.open("about:blank","_blank");
  if(tab) tab.opener=null;
  try {
    const t = session.get()?.token;
    const res = await fetch(API+"/api"+path, { headers: t?{Authorization:"Bearer "+t}:{} });
    if(!res.ok) throw new Error("Couldn't open that document.");
    const url=URL.createObjectURL(await res.blob());
    if(tab) tab.location.href=url; else throw new Error("Please allow a new tab to view the document.");
    setTimeout(()=>URL.revokeObjectURL(url),60000);
  } catch(e){if(tab)tab.close();throw e;}
}

/* URL helpers: camps get permanent shareable URLs */
const navTo = (path) => { if (window.location.pathname !== path) window.history.pushState({}, "", path); };

/* ---------- ICONS ---------- */
const Compass = ({size=26,color="currentColor",stroke=1.6}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="9.2"/>
    <path d="M15.6 8.4 L13 13 L8.4 15.6 L11 11 Z"/>
  </svg>
);
const Check = ({size=14,c="currentColor"}) => (<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"/></svg>);
const Star = ({size=14,fill="currentColor",stroke="none"}) => (<svg width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke={stroke} strokeWidth="1.5"><path d="M12 2.5l2.9 6.06 6.6.75-4.9 4.5 1.3 6.54L12 17.6l-5.9 3.25 1.3-6.54-4.9-4.5 6.6-.75z"/></svg>);
/* ---------- PARENT RECOMMENDED ----------
   A single positive signal: tap the star to add your recommendation, tap again
   to undo. One per network per camp, enforced server-side. Camps with none show
   nothing at all — a new listing shouldn't look condemned. */
const recMine = new Set();
let recLoaded = null;
const loadMyRecs = () => {
  if (recLoaded) return recLoaded;
  const vid = getVid();
  recLoaded = (vid ? api(`/recommendations/mine?vid=${encodeURIComponent(vid)}`) : Promise.resolve({campIds:[]}))
    .then(d => { (d.campIds||[]).forEach(id => recMine.add(id)); })
    .catch(()=>{});
  return recLoaded;
};

const RecommendStar = ({camp, size="md", onCount}) => {
  const [count,setCount]=useState(camp.recommendCount||0);
  const [mine,setMine]=useState(recMine.has(camp.id));
  const [busy,setBusy]=useState(false);
  const [msg,setMsg]=useState("");
  React.useEffect(()=>{ loadMyRecs().then(()=>setMine(recMine.has(camp.id))); },[camp.id]);
  React.useEffect(()=>{ setCount(camp.recommendCount||0); },[camp.id, camp.recommendCount]);
  const toggle = async (e) => {
    e.stopPropagation(); e.preventDefault();
    if(busy) return; setBusy(true); setMsg("");
    try{
      const vid = getVid();
      if(!vid){ setMsg("Enable browser storage to recommend."); setBusy(false); setTimeout(()=>setMsg(""),3000); return; }
      const r = await api(`/camps/${camp.id}/recommend`,{method:"POST",body:{vid}});
      setCount(r.count); setMine(r.recommended);
      if(r.recommended) recMine.add(camp.id); else recMine.delete(camp.id);
      onCount && onCount(r.count);
    }catch(err){ setMsg(err.message||"Couldn't save that."); setTimeout(()=>setMsg(""),3000); }
    setBusy(false);
  };
  const big = size==="lg";
  const label = mine ? "You recommend this camp" : "Recommend this camp";
  const countLine = count===1 ? "1 person recommends this camp" : `${count} people recommend this camp`;
  return (
    <span style={{display:"flex", flexDirection: big?"column":"row", flexWrap:"wrap",
                  alignItems: big?"flex-start":"center", gap: big?"7px":"5px 9px", position:"relative"}}>
      <button onClick={toggle} title={mine?"Tap to undo your recommendation":"Recommend this camp"}
        aria-pressed={mine}
        style={{display:"inline-flex",alignItems:"center",gap:big?8:6,cursor:"pointer",
                fontFamily:"'Plus Jakarta Sans',Inter,sans-serif",
                fontSize:big?14.5:12.5, fontWeight:700, whiteSpace:"nowrap",
                padding:big?"9px 16px":"6px 11px", borderRadius:999,
                background: mine ? "#FFF3E0" : "var(--pure)",
                border: `1.5px solid ${mine ? "#E8A020" : "var(--line)"}`,
                color: mine ? "#9A6207" : "var(--charcoal)",
                boxShadow: big ? "0 2px 8px -2px rgba(0,0,0,.14)" : "none",
                transition:"transform .12s ease, background .15s ease",
                transform: busy ? "scale(.96)" : "none"}}>
        <span style={{color: mine ? "#E8A020" : "#B9B3A9", lineHeight:0, display:"inline-flex"}}>
          <Star size={big?17:13} fill={mine?"currentColor":"none"} stroke="currentColor"/>
        </span>
        {mine && <span style={{color:"#E8A020"}}>✓</span>}
        {label}
      </button>
      {count>0 && (
        <span style={{fontSize:big?13.5:12, fontWeight:600,
                      color: big ? "rgba(255,255,255,.95)" : "var(--charcoal-soft)",
                      textShadow: big ? "0 1px 6px rgba(0,0,0,.25)" : "none"}}>
          <span style={{color:"#E8A020"}}>★</span> {countLine}
        </span>
      )}
      {msg && <span style={{position:"absolute",top:"100%",left:0,fontSize:11.5,color:"var(--terracotta-deep)",whiteSpace:"nowrap",zIndex:5}}>{msg}</span>}
    </span>
  );
};
const Pin = ({size=14,c="currentColor"}) => (<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="2.6"/></svg>);
const Cal = ({size=14,c="currentColor"}) => (<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4.5" width="18" height="17" rx="2.5"/><path d="M3 9h18M8 2.5v4M16 2.5v4"/></svg>);
const People = ({size=14,c="currentColor"}) => (<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M16 19v-1.5a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4V19"/><circle cx="9" cy="7" r="3.2"/><path d="M22 19v-1.5a4 4 0 0 0-3-3.85M16 3.3a4 4 0 0 1 0 7.4"/></svg>);
const Arrow = ({size=16,c="currentColor"}) => (<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>);
const Back = ({size=16,c="currentColor"}) => (<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>);
const X = ({size=18,c="currentColor"}) => (<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>);
const Lock = ({size=22,c="currentColor"}) => (<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="10.5" width="16" height="10" rx="2.5"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/></svg>);
const Edit = ({size=16,c="currentColor"}) => (<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>);
const Trash = ({size=16,c="currentColor"}) => (<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m2 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/></svg>);
const Plus = ({size=16,c="currentColor"}) => (<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.2" strokeLinecap="round"><path d="M12 5v14M5 12h14"/></svg>);

// activity glyphs
const G = {
  Marine:(p)=>(<svg {...p} viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M8 40c4 0 4-4 8-4s4 4 8 4 4-4 8-4 4 4 8 4 4-4 8-4 4 4 8 4"/><path d="M8 50c4 0 4-4 8-4s4 4 8 4 4-4 8-4 4 4 8 4 4-4 8-4 4 4 8 4"/><circle cx="40" cy="22" r="9"/><path d="M49 22l7-5v10z"/><circle cx="38" cy="20" r="1.6" fill="currentColor"/></svg>),
  Code:(p)=>(<svg {...p} viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><rect x="8" y="12" width="48" height="34" rx="4"/><path d="M24 26l-6 6 6 6M40 26l6 6-6 6M34 24l-4 16"/><path d="M22 54h20"/></svg>),
  Cricket:(p)=>(<svg {...p} viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M20 44L40 24"/><rect x="38" y="10" width="10" height="20" rx="5" transform="rotate(45 43 20)"/><circle cx="18" cy="46" r="5"/><path d="M14 54h36"/><path d="M44 54v-6M50 54v-6"/></svg>),
  Art:(p)=>(<svg {...p} viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M32 8a24 22 0 1 0 0 44c3 0 5-2 5-5 0-2-1-3-1-5 0-2 2-3 4-3h5a11 11 0 0 0 11-11C56 16 45 8 32 8Z"/><circle cx="22" cy="24" r="2.5" fill="currentColor" stroke="none"/><circle cx="32" cy="19" r="2.5" fill="currentColor" stroke="none"/><circle cx="43" cy="24" r="2.5" fill="currentColor" stroke="none"/></svg>),
  Sail:(p)=>(<svg {...p} viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M32 8v34M32 12l16 28H32zM30 16L16 40h14"/><path d="M10 46h44l-6 8H16z"/></svg>),
  Book:(p)=>(<svg {...p} viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M32 16C26 11 16 11 10 13v34c6-2 16-2 22 3 6-5 16-5 22-3V13c-6-2-16-2-22 3Z"/><path d="M32 16v36"/></svg>),
  Music:(p)=>(<svg {...p} viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M24 46V18l24-5v28"/><circle cx="18" cy="46" r="6"/><circle cx="42" cy="41" r="6"/></svg>),
  Nature:(p)=>(<svg {...p} viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M32 54V30"/><path d="M32 30c0-8-6-14-14-14 0 8 6 14 14 14ZM32 36c0-8 6-14 14-14 0 8-6 14-14 14Z"/></svg>),
  Tennis:(p)=>(<svg {...p} viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><ellipse cx="26" cy="26" rx="13" ry="16" transform="rotate(45 26 26)"/><path d="M36 36l14 14"/><path d="M18 18c6 6 6 14 0 20M34 18c-6 6-6 14 0 20"/></svg>),
  Guard:(p)=>(<svg {...p} viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><circle cx="32" cy="32" r="22"/><circle cx="32" cy="32" r="9"/><path d="M32 10v8M32 46v8M10 32h8M46 32h8"/></svg>),
};

/* ---------- DATA ---------- */
const ACTIVITIES = ["Multi-Activity","Sports","Watersports","Swimming & Safety","Academic","STEM & Coding","Performing Arts","Music","Arts & Creative","Outdoor & Nature","Teen & Skills"];
const PARISHES = ["Christ Church","St. Michael","St. James","St. Thomas","St. George","St. Philip","St. John","St. Joseph","St. Andrew","St. Peter","St. Lucy"];
const AGE_GROUPS = [{label:"3–5",min:3,max:5},{label:"6–8",min:6,max:8},{label:"9–11",min:9,max:11},{label:"12–15",min:12,max:15},{label:"16+",min:16,max:99}];

// gradient pairs per activity for placeholder imagery
const grad = {
  "Watersports":["#7A8B75","#A7B5A2"], "STEM & Coding":["#5E6E59","#7A8B75"],
  "Sports":["#C96B4A","#DACEB7"], "Arts & Creative":["#C96B4A","#A7B5A2"],
  "Academic":["#7A8B75","#E8DFCF"], "Music":["#5E6E59","#C96B4A"],
  "Performing Arts":["#C96B4A","#A7B5A2"],
  "Outdoor & Nature":["#5E6E59","#A7B5A2"], "Swimming & Safety":["#7A8B75","#5E6E59"],
  "Teen & Skills":["#2E2E2E","#5E6E59"], "Multi-Activity":["#7A8B75","#C96B4A"],
};
const glyphFor = (cat) => ({
  "Watersports":G.Sail,"STEM & Coding":G.Code,"Music":G.Music,"Performing Arts":G.Music,
  "Outdoor & Nature":G.Nature,"Academic":G.Book,"Swimming & Safety":G.Guard,
  "Sports":G.Cricket,"Teen & Skills":G.Book,"Multi-Activity":G.Art,
}[cat] || G.Art);

// Real Barbados kids-camp data, drawn from 2026 camp flyers.
// priceUnit: "week" | "programme" — null price means "pricing on request".
const seedCamps = []; // data now comes from the API

// price formatting helpers (handle null + per-week vs per-programme)
const priceMain = (c)=> c.price==null ? "Pricing on request" : `$${c.price}`;
const priceUnitLabel = (c)=> c.price==null ? "" : `/ ${c.priceUnit||"week"}`;

/* ---------- API CLIENT ---------- */
const API = ""; // same origin — the server serves both site and API
const session = {
  get(){ try{ const v=JSON.parse(localStorage.getItem("bk_session")||"null"); return (v && typeof v==="object") ? v : null; }catch(e){ return null; } },
  set(s){ if(s && typeof s==="object" && s.token){ localStorage.setItem("bk_session", JSON.stringify(s)); } },
  clear(){ localStorage.removeItem("bk_session"); },
};
async function api(path, {method="GET", body, token}={}){
  const t = token ?? session.get()?.token;
  let res;
  try{
    res = await fetch(API+"/api"+path, {
      method,
      headers: { "Content-Type":"application/json", ...(t?{Authorization:"Bearer "+t}:{}) },
      body: body!==undefined ? JSON.stringify(body) : undefined,
    });
  }catch(e){
    throw new Error("Couldn't reach the server. Check your connection and try again — if the file is an image, it may be too large.");
  }
  let data = null;
  try{ data = await res.json(); }catch(e){}
  if(!res.ok){
    const msg = data?.error || (res.status===413
      ? "That upload is too large. Please use a smaller image."
      : `Request failed (${res.status})`);
    if(res.status===401 && session.get()){session.clear();window.dispatchEvent(new Event("bk-auth-expired"));}
    throw new Error(msg);
  }
  if(data?.token && data?.user) session.set({token:data.token,user:data.user});
  return data;
}

const BADGE_DEFS = [
  {key:"contact", label:"Contact Verified", verified:true, note:"Bim Kids called this number and confirmed it belongs to the organizer named"},
  {key:"firstaid", label:"CPR Certificate Submitted", verified:false, note:"A CPR/First Aid certificate is on file and the name matches"},
];

/* ---------- SHARED BITS ---------- */
const CampImage = ({camp,h=58,glyphSize=44}) => {
  const [a,b] = grad[camp.category] || ["#7A8B75","#A7B5A2"];
  const Gl = glyphFor(camp.category);
  return (
    <div className="card-img" style={{height:h,background:`linear-gradient(135deg, ${a}, ${b})`}}>
      <div className="glyph" style={{color:"#fff",position:"absolute",right:h>100?"auto":(camp.featured||camp.ended?116:56),top:"50%",transform:"translateY(-50%)"}}><Gl width={glyphSize} height={glyphSize}/></div>
      <span className="pill">{camp.category}</span>
      {camp.featured && !camp.ended && <span className="feat-star"><Star size={12} fill="#fff"/> Featured</span>}
      {camp.ended && <span className="feat-star camp-ended">Ended</span>}
    </div>
  );
};

const CampCard = ({camp,onOpen}) => (
  <div className="card" onClick={()=>onOpen(camp.id)}>
    <CampImage camp={camp}/>
    <div className="card-body">
      <h3>{camp.name}</h3>
      <div className="card-org">{camp.subtitle}</div>
      <div style={{margin:"9px 0 2px"}} onClick={e=>e.stopPropagation()}>
        <RecommendStar camp={camp}/>
      </div>
      <div className="card-meta">
        <span className="chip sage"><People/> Ages {camp.age[0]}–{camp.age[1]}</span>
        {camp.parish && <span className="chip"><Pin/> {camp.parish}</span>}
      </div>
      <div className="card-foot">
        <div className="price">{priceMain(camp)} <span>{priceUnitLabel(camp)}</span></div>
        <span className="btn btn-ghost btn-sm">View <Arrow size={14}/></span>
      </div>
    </div>
  </div>
);

/* ---------- NAV ---------- */
const Nav = ({go, user}) => (
  <div className="nav">
    <div className="wrap nav-inner">
      <div className="logo" onClick={()=>go("home")} style={{cursor:"pointer"}}>
        <img src="/logomark.png" alt="Bim Kids" style={{height:40,width:"auto",display:"block"}}/>
      </div>
      <div className="nav-links">
        <a onClick={()=>go("browse")}>Browse Camps</a>
        <a onClick={()=>go("home","how")}>How It Works</a>
        <a onClick={()=>go("home","trust")}>Trust & Safety</a>
      </div>
      <div className="nav-cta">
        {user ? (
          <button className="btn btn-sage btn-sm" onClick={()=>go("account")}>
            {user.role==="admin" ? "Admin Console" : "My Dashboard"}
          </button>
        ):(
          <>
            <button className="btn btn-ghost btn-sm" onClick={()=>go("account")}>Organizer Sign In</button>
            <button className="btn btn-sage btn-sm" onClick={()=>go("account","",{mode:"register"})}>List Your Camp</button>
          </>
        )}
      </div>
    </div>
  </div>
);

/* ---------- HOME ---------- */
const Home = ({camps, go, openCamp, onAdvertise}) => {
  /* Same filter set as Browse, so the home card and /browse stay in step. */
  const [q,setQ]=useState("");
  const [ages,setAges]=useState([]); const [acts,setActs]=useState([]); const [pars,setPars]=useState([]);
  const [price,setPrice]=useState("");
  const [seasons,setSeasons]=useState([]);
  const [dFrom,setDFrom]=useState(""); const [dTo,setDTo]=useState("");
  const featured = camps.filter(c=>c.featured && !c.ended);
  const search = () => go("browse",null,{q,ages,acts,pars,price,seasons,dFrom,dTo});
  return (
    <div>
      <section className="hero">
        <div className="wrap hero-inner">
          <div>
            <div className="eyebrow">The trusted guide for Barbados parents</div>
            <h1>Find trusted kids camps <span className="accent">across Barbados.</span></h1>
            <p className="lead">Search by age, location, date and activity. See who runs each camp before you register interest — and request information directly through Bim Kids.</p>
            <div className="trust-row">
              <div className="ti"><Compass size={18} color="#fff"/> Clear, comparable listings</div>
              <div className="ti"><Check size={16} c="#fff"/> Organizer details on every camp</div>
              <div className="ti"><Pin size={16} c="#fff"/> Every parish covered</div>
            </div>
          </div>
          <div className="searchcard">
            <div className="searchcard-head"><img src="/icon.png" alt="" style={{height:20,width:"auto"}}/><h3>Find a camp</h3></div>
            <div className="sf">
              <div className="field full">
                <label>Search</label>
                <input placeholder="Camp or organizer name" value={q} onChange={e=>setQ(e.target.value)}
                  onKeyDown={e=>{ if(e.key==="Enter") search(); }}/>
              </div>
              <MultiSelect label="Child's age" anyLabel="Any age" options={AGE_GROUPS.map(g=>g.label)} values={ages} onChange={setAges}/>
              <MultiSelect label="Activity" anyLabel="Any activity" options={ACTIVITIES} values={acts} onChange={setActs}/>
              <div className="full">
                <MultiSelect label="Parish" anyLabel="Anywhere in Barbados" options={PARISHES} values={pars} onChange={setPars}/>
              </div>
              <div className="field full">
                <label>Max listed price</label>
                <select value={price} onChange={e=>setPrice(e.target.value)}>
                  <option value="">Any price</option>
                  <option value="200">Up to $200</option>
                  <option value="260">Up to $260</option>
                  <option value="320">Up to $320</option>
                </select>
              </div>
              <div className="field full">
                <label>Camp season</label>
                <div className="sf-checks">
                  {SEASONS.map(sn=>(
                    <label key={sn}>
                      <input type="checkbox" checked={seasons.includes(sn)}
                        onChange={()=>setSeasons(v=>v.includes(sn)?v.filter(x=>x!==sn):[...v,sn])}/>
                      {sn}
                    </label>
                  ))}
                </div>
              </div>
              <div className="field full">
                <label>Running between</label>
                <div className="sf-dates">
                  <input type="date" value={dFrom} max={dTo||undefined} onChange={e=>setDFrom(e.target.value)}/>
                  <span>and</span>
                  <input type="date" value={dTo} min={dFrom||undefined} onChange={e=>setDTo(e.target.value)}/>
                </div>
              </div>
              <div className="field full">
                <button className="btn btn-primary" style={{width:"100%",justifyContent:"center"}} onClick={search}>
                  Browse Kids Camps <Arrow/>
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* featured */}
      <section className="section wrap">
        <div className="section-head">
          <div>
            <div className="eyebrow">Hand-picked this season</div>
            <h2>Featured camps</h2>
            <p>A selection of well-documented programmes with strong organizer information.</p>
          </div>
          <button className="btn btn-ghost" onClick={()=>go("browse")}>See all camps <Arrow size={14}/></button>
        </div>
        <div className="grid">
          {featured.map(c=><CampCard key={c.id} camp={c} onOpen={openCamp}/>)}
        </div>
      </section>

      {/* how it works */}
      <section className="section" id="how" style={{background:"var(--sand)"}}>
        <div className="wrap">
          <div className="section-head"><div>
            <div className="eyebrow">Simple and transparent</div>
            <h2>How Bim Kids works</h2>
            <p>Instead of scattered flyers, WhatsApp messages and Instagram posts, compare programmes in one place.</p>
          </div></div>
          <div className="steps">
            <div className="step"><div className="num">1</div><h4>Search & filter</h4><p>Narrow camps by your child's age, the activity, parish, dates and price — and compare key details side by side.</p></div>
            <div className="step"><div className="num">2</div><h4>Check the organizer</h4><p>Every profile shows who runs the camp, what they've submitted, and which details Bim Kids has verified.</p></div>
            <div className="step"><div className="num">3</div><h4>Contact the organizer</h4><p>Send your questions through Bim Kids. We pass your enquiry to the organizer and keep a record for you.</p></div>
          </div>
        </div>
      </section>

      {/* trust */}
      <section className="section wrap" id="trust">
        <div className="section-head"><div>
          <div className="eyebrow">Honest by design</div>
          <h2>What our badges mean</h2>
          <p>We're careful with wording. "Verified" means a fact we've checked. "Submitted" means a document was provided but not independently verified.</p>
        </div></div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:"30px",alignItems:"start"}}>
          <div style={{display:"flex",flexDirection:"column",gap:"12px"}}>
            {BADGE_DEFS.map(b=>(
              <div key={b.key} style={{display:"flex",gap:"13px",alignItems:"center",background:"var(--pure)",border:"1px solid var(--line)",borderRadius:"14px",padding:"15px 17px"}}>
                <span className={"tp-ico "+(b.verified?"v":"s")} style={{width:30,height:30}}>
                  {b.verified? <Check size={15} c="#5E6E59"/> : <Compass size={15} color="#8a8780"/>}
                </span>
                <div>
                  <div style={{fontWeight:600,fontFamily:"Plus Jakarta Sans"}}>{b.label}</div>
                  <div style={{fontSize:13,color:"var(--charcoal-soft)"}}>{b.note}</div>
                </div>
              </div>
            ))}
          </div>
          <div style={{background:"var(--sage)",color:"#fff",borderRadius:"var(--r)",padding:"34px 32px"}}>
            <Compass size={30} color="#fff"/>
            <h3 style={{fontSize:22,fontWeight:700,margin:"16px 0 12px",letterSpacing:"-.01em"}}>Bim Kids does not approve or rank camps.</h3>
            <p style={{opacity:.94,lineHeight:1.65,fontSize:15}}>We help you access clearer information so you can decide. We don't guarantee the safety, quality or suitability of any camp. Always contact providers directly, ask questions, and make the choice that's right for your family.</p>
          </div>
        </div>
      </section>

      {/* sponsored slot */}
      <section><div className="wrap" style={{paddingTop:0,paddingBottom:34}}>
        <AdUnit zone="home" onAdvertise={onAdvertise}/>
      </div></section>

      {/* list your camp band */}
      <section className="band" id="list">
        <div className="wrap" style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:"30px",flexWrap:"wrap"}}>
          <div style={{maxWidth:560}}>
            <div className="eyebrow" style={{color:"rgba(255,255,255,.8)"}}>For camp organizers</div>
            <h2 style={{color:"#fff",fontSize:30,fontWeight:700,margin:"10px 0 12px",letterSpacing:"-.02em"}}>List your camp for free</h2>
            <p style={{opacity:.94,fontSize:16,lineHeight:1.55}}>Reach parents who are actively comparing camps across Barbados. Add your programme details and submit your documents — we'll handle the rest.</p>
            <div className="parishes">
              {PARISHES.map(p=><span key={p} className="parish-pill" onClick={()=>go("browse",null,{par:p})}>{p}</span>)}
            </div>
          </div>
          <button className="btn" style={{background:"#fff",color:"var(--sage-deep)"}} onClick={()=>go("account","",{mode:"register"})}>Submit a Camp <Arrow/></button>
        </div>
      </section>
    </div>
  );
};

/* A dropdown of checkboxes: pick several ages / parishes / seasons at once.
   Empty selection means "no filter" (show everything). */
const MultiSelect = ({label, options, values, onChange, anyLabel}) => {
  const [open,setOpen]=useState(false);
  const ref=React.useRef(null);
  React.useEffect(()=>{
    const close=(e)=>{ if(ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown",close);
    return ()=>document.removeEventListener("mousedown",close);
  },[]);
  const toggle=(v)=> onChange(values.includes(v) ? values.filter(x=>x!==v) : [...values,v]);
  const summary = values.length===0 ? anyLabel : values.length===1 ? values[0] : `${values.length} selected`;
  return (
    <div className="field" ref={ref} style={{position:"relative"}}>
      <label>{label}</label>
      <button type="button" className="ms-btn" onClick={()=>setOpen(o=>!o)}>
        <span style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{summary}</span>
        <span style={{fontSize:10,opacity:.6,marginLeft:6}}>▾</span>
      </button>
      {open && (
        <div className="ms-panel">
          {values.length>0 && <a className="ms-clear" onClick={()=>onChange([])}>Clear · show all</a>}
          {options.map(o=>(
            <label key={o} className="ms-opt">
              <input type="checkbox" checked={values.includes(o)} onChange={()=>toggle(o)}/>
              <span>{o}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
};

const SEASONS = ["Summer","Easter","Christmas"];

/* ---------- BROWSE ---------- */
const Browse = ({camps, openCamp, initial, onAdvertise, onFiltersChange}) => {
  const [q,setQ]=useState(initial?.q||"");
  const [ages,setAges]=useState(initial?.ages || (initial?.age ? [initial.age] : []));
  const [acts,setActs]=useState(initial?.acts || (initial?.act ? [initial.act] : []));
  const [pars,setPars]=useState(initial?.pars || (initial?.par ? [initial.par] : []));
  const [price,setPrice]=useState(initial?.price||"");
  const [seasons,setSeasons]=useState(initial?.seasons||[]); // none checked (or all) = every season
  const [dFrom,setDFrom]=useState(initial?.dFrom||""); const [dTo,setDTo]=useState(initial?.dTo||""); // date-range filter
  const [onlyCurrent,setOnlyCurrent]=useState(initial?.onlyCurrent !== false);

  useEffect(()=>{
    const state={q,ages,acts,pars,price,seasons,dFrom,dTo,onlyCurrent};
    if(onFiltersChange) onFiltersChange(state);
    if(window.location.pathname==="/browse") {
      window.history.replaceState({},"",browseUrl(state));
    }
  },[q,ages,acts,pars,price,seasons,dFrom,dTo,onlyCurrent,onFiltersChange]);
  const results = useMemo(()=>{
    let r = camps.filter(c=>{
      if(onlyCurrent && c.ended) return false;
      if(q && !(`${c.name} ${c.organizer} ${c.lead} ${c.desc}`.toLowerCase().includes(q.toLowerCase()))) return false;
      if(acts.length && !acts.includes(c.category)) return false;
      if(pars.length && !pars.includes(c.parish)) return false;
      if(price && (c.price==null || c.price>Number(price))) return false;
      if(ages.length){
        const hit = ages.some(a=>{ const g=AGE_GROUPS.find(x=>x.label===a); return g && c.age[0]<=g.max && c.age[1]>=g.min; });
        if(!hit) return false;
      }
      if(seasons.length && seasons.length<SEASONS.length){
        if(!seasons.map(x=>x.toLowerCase()).includes((c.season||"summer"))) return false;
      }
      if(dFrom || dTo){
        // Match camps whose run overlaps the chosen window. Camps without explicit
        // dates can't be range-matched, so they're excluded when a range is set.
        if(!c.startDate && !c.endDate) return false;
        const cs = c.startDate || c.endDate;      // fall back if only one is set
        const ce = c.endDate   || c.startDate;
        if(dTo && cs > dTo) return false;          // camp starts after window ends
        if(dFrom && ce < dFrom) return false;      // camp ended before window starts
      }
      return true;
    });
    const pv=(c)=> c.price==null ? Infinity : c.price; // "on request" sorts last within tier
    return r.sort((a,b)=> (b.featured&&!b.ended?1:0)-(a.featured&&!a.ended?1:0) || pv(a)-pv(b));
  },[camps,q,ages,acts,pars,price,seasons,dFrom,dTo,onlyCurrent]);

  const clear=()=>{setQ("");setAges([]);setActs([]);setPars([]);setPrice("");setSeasons([]);setDFrom("");setDTo("");setOnlyCurrent(true);};
  const active = q||ages.length||acts.length||pars.length||price||seasons.length||dFrom||dTo||!onlyCurrent;

  return (
    <div>
      <div className="browse-top">
        <div className="wrap">
          <div className="eyebrow">Browse all camps</div>
          <h2 style={{fontSize:30,fontWeight:700,letterSpacing:"-.02em",marginTop:6}}>Kids camps across Barbados</h2>
          <p style={{fontSize:12,color:"var(--charcoal-soft)",marginTop:6}}>Prices are per day, week or programme as shown on each listing.</p>
          <div className="filterbar">
            <div className="field">
              <label>Search</label>
              <input placeholder="Camp or organizer name" value={q} onChange={e=>setQ(e.target.value)}/>
            </div>
            <MultiSelect label="Age" anyLabel="Any age" options={AGE_GROUPS.map(g=>g.label)} values={ages} onChange={setAges}/>
            <MultiSelect label="Activity" anyLabel="Any activity" options={ACTIVITIES} values={acts} onChange={setActs}/>
            <MultiSelect label="Parish" anyLabel="Anywhere" options={PARISHES} values={pars} onChange={setPars}/>
            <div className="field">
              <label>Max listed price</label>
              <select value={price} onChange={e=>setPrice(e.target.value)}>
                <option value="">Any price</option>
                <option value="200">Up to $200</option>
                <option value="260">Up to $260</option>
                <option value="320">Up to $320</option>
              </select>
            </div>
          </div>
          <div style={{display:"flex",gap:18,alignItems:"center",marginTop:12,flexWrap:"wrap"}}>
            <span style={{fontSize:12,fontWeight:700,letterSpacing:".08em",textTransform:"uppercase",color:"var(--charcoal-soft)"}}>Camp season</span>
            {SEASONS.map(sn=>(
              <label key={sn} style={{display:"flex",alignItems:"center",gap:7,fontSize:14,cursor:"pointer"}}>
                <input type="checkbox" checked={seasons.includes(sn)}
                  onChange={()=>setSeasons(v=>v.includes(sn)?v.filter(x=>x!==sn):[...v,sn])}/>
                {sn}
              </label>
            ))}
            <span style={{fontSize:12,color:"var(--charcoal-soft)"}}>Leave unchecked to see every season</span>
          </div>
          <div style={{display:"flex",gap:12,alignItems:"center",marginTop:12,flexWrap:"wrap"}}>
            <span style={{fontSize:12,fontWeight:700,letterSpacing:".08em",textTransform:"uppercase",color:"var(--charcoal-soft)"}}>Running between</span>
            <input type="date" aria-label="Running between start date" value={dFrom} max={dTo||undefined} onChange={e=>setDFrom(e.target.value)}
              style={{padding:"8px 11px",borderRadius:9,border:"1px solid var(--line)",fontFamily:"Inter",fontSize:13.5}}/>
            <span style={{fontSize:13,color:"var(--charcoal-soft)"}}>and</span>
            <input type="date" aria-label="Running between end date" value={dTo} min={dFrom||undefined} onChange={e=>setDTo(e.target.value)}
              style={{padding:"8px 11px",borderRadius:9,border:"1px solid var(--line)",fontFamily:"Inter",fontSize:13.5}}/>
            {(dFrom||dTo) && <a onClick={()=>{setDFrom("");setDTo("");}} style={{fontSize:12.5,color:"var(--sage-deep)",fontWeight:600,cursor:"pointer"}}>clear dates</a>}
          </div>
          <div className="current-camps-filter">
            <label>
              <input type="checkbox" checked={onlyCurrent} onChange={e=>setOnlyCurrent(e.target.checked)} aria-describedby="current-camps-help"/>
              Only Show Current Camps
            </label>
            <span id="current-camps-help">Untick to include ended camps and search past dates.</span>
          </div>
        </div>
      </div>

      <div className="wrap">
        <div className="results-head">
          <div className="count">{results.length} camp{results.length!==1?"s":""} found</div>
          {active && <button className="btn btn-ghost btn-sm" onClick={clear}>Clear filters <X size={13}/></button>}
        </div>
        {results.length? (
          <div className="grid" style={{paddingBottom:60}}>
            {results.slice(0,6).map(c=><CampCard key={c.id} camp={c} onOpen={openCamp}/>)}
            <div style={{gridColumn:"1/-1"}}><AdUnit zone="search" onAdvertise={onAdvertise}/></div>
            {results.slice(6).map(c=><CampCard key={c.id} camp={c} onOpen={openCamp}/>)}
          </div>
        ):(
          <div className="empty" style={{paddingBottom:80}}>
            <Compass size={40} color="#A7B5A2"/>
            <h3 style={{margin:"14px 0 6px",fontWeight:700}}>No camps match those filters</h3>
            <p>Try widening your age range or choosing a different parish.</p>
            {onlyCurrent && <p>Looking for a past camp? Untick “Only Show Current Camps” to include ended listings.</p>}
            <button className="btn btn-sage btn-sm" style={{marginTop:18}} onClick={clear}>Reset filters</button>
          </div>
        )}
      </div>
    </div>
  );
};

/* ---------- CAMP PROFILE ---------- */
const ReviewsSection = ({camp}) => {
  const [data,setData]=useState(null);
  const [writing,setWriting]=useState(false);
  const [f,setF]=useState({displayName:"",email:"",body:""});
  const [busy,setBusy]=useState(false); const [err,setErr]=useState(""); const [sent,setSent]=useState(false);
  const [reported,setReported]=useState({});
  const [note,setNote]=useState("");
  const flash=(m)=>{ setNote(m); setTimeout(()=>setNote(""),3200); };
  const okEmail=(e)=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
  const load=()=>api(`/camps/${camp.id}/reviews`).then(setData).catch(()=>setData({count:0,average:null,reviews:[]}));
  React.useEffect(()=>{ load(); },[camp.id]);
  const setk=(k,v)=>{ setF(s=>({...s,[k]:v})); setErr(""); };
  const submit=async()=>{
    if(!f.displayName.trim()){ setErr("Please add a display name."); return; }
    if(!f.body.trim()){ setErr("Please write your review."); return; }
    if(!okEmail(f.email)){ setErr("Please enter a valid email address."); return; }
    setBusy(true); setErr("");
    try{ const r=await api(`/camps/${camp.id}/reviews`,{method:"POST",body:{displayName:f.displayName,email:f.email,rating:f.rating,body:f.body}});
      setSent(true); setWriting(false); flash&&flash(r.message);
    }catch(e){ setErr(e.message); }
    setBusy(false);
  };
  const report=async(id)=>{
    setReported(m=>({...m,[id]:true}));
    try{ await api(`/reviews/${id}/report`,{method:"POST",body:{}}); flash&&flash("Thanks — our team will take a look."); }catch(e){}
  };
  if(!data) return null;
  return (
    <div className="wrap" style={{paddingBottom:20}}>
      {note && <div style={{background:"var(--sage)",color:"#fff",borderRadius:10,padding:"10px 14px",marginBottom:14,fontSize:13.5}}>{note}</div>}
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:14,flexWrap:"wrap",marginBottom:16}}>
        <div>
          <h2 style={{fontFamily:"Plus Jakarta Sans",fontWeight:800,fontSize:24,letterSpacing:"-.02em"}}>Reviews</h2>
          {data.count>0
            ? <div style={{color:"var(--charcoal-soft)",fontSize:14,marginTop:6}}>{data.count} review{data.count!==1?"s":""} from parents</div>
            : <p style={{color:"var(--charcoal-soft)",fontSize:14,marginTop:6}}>No reviews yet — be the first to share your experience.</p>}
        </div>
        {!camp.reviewsOff && !writing && !sent &&
          <button className="btn btn-sage" onClick={()=>setWriting(true)}>Write a review</button>}
      </div>

      {sent && (
        <div style={{background:"var(--sand)",border:"1px solid var(--line)",borderRadius:12,padding:"14px 16px",marginBottom:18,fontSize:14}}>
          Thanks! Check your email and click the link to publish your review. It goes live as soon as you confirm.
        </div>
      )}

      {writing && (
        <div style={{background:"var(--pure)",border:"1px solid var(--line)",borderRadius:14,padding:"18px",marginBottom:20,maxWidth:560}}>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12,marginBottom:12}}>
            <div><label style={{fontSize:13,fontWeight:600,display:"block",marginBottom:5}}>Display name</label>
              <input value={f.displayName} onChange={e=>setk("displayName",e.target.value)} placeholder="e.g. Sarah M." maxLength={60}
                style={{width:"100%",padding:"9px 11px",borderRadius:9,border:"1px solid var(--line)",fontFamily:"Inter",fontSize:14}}/></div>
            <div><label style={{fontSize:13,fontWeight:600,display:"block",marginBottom:5}}>Email <span style={{fontWeight:400,color:"var(--charcoal-soft)"}}>(private)</span></label>
              <input type="email" value={f.email} onChange={e=>setk("email",e.target.value)} placeholder="you@email.com"
                style={{width:"100%",padding:"9px 11px",borderRadius:9,border:"1px solid var(--line)",fontFamily:"Inter",fontSize:14}}/></div>
          </div>
          <label style={{fontSize:13,fontWeight:600,display:"block",marginBottom:5}}>Your review</label>
          <textarea value={f.body} onChange={e=>setk("body",e.target.value)} rows={4} maxLength={2000} placeholder="What was your experience with this camp?"
            style={{width:"100%",padding:"10px 12px",borderRadius:9,border:"1px solid var(--line)",fontFamily:"Inter",fontSize:14,resize:"vertical"}}/>
          <div style={{fontSize:11.5,color:"var(--charcoal-soft)",margin:"8px 0 4px",lineHeight:1.5}}>
            Your email stays private — it's only used to confirm your review. Reviews reflect the personal opinions of individual reviewers. We verify each email but can't independently verify experiences.
          </div>
          {err && <div style={{color:"var(--terracotta-deep)",fontSize:13,margin:"6px 0"}}>{err}</div>}
          <div style={{display:"flex",gap:10,marginTop:10}}>
            <button className="btn btn-primary" onClick={submit} disabled={busy}>{busy?"Sending…":"Submit review"}</button>
            <button className="btn btn-ghost" onClick={()=>{setWriting(false);setErr("");}}>Cancel</button>
          </div>
        </div>
      )}

      {data.reviews.length>0 && (
        <div style={{display:"flex",flexDirection:"column",gap:14}}>
          {data.reviews.map(r=>(
            <div key={r.id} style={{background:"var(--pure)",border:"1px solid var(--line)",borderRadius:14,padding:"16px 18px"}}>
              <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:10,flexWrap:"wrap"}}>
                <div style={{display:"flex",alignItems:"center",gap:10}}>
                  <b style={{fontSize:14.5}}>{r.displayName}</b>
                  <span style={{fontSize:12.5,color:"var(--charcoal-soft)"}}>{new Date((r.createdAt||"").replace(" ","T")+"Z").toLocaleDateString()}</span>
                </div>
                {!reported[r.id]
                  ? <a onClick={()=>report(r.id)} style={{fontSize:12,color:"var(--charcoal-soft)",cursor:"pointer"}}>⚑ Report</a>
                  : <span style={{fontSize:12,color:"var(--charcoal-soft)"}}>Reported ✓</span>}
              </div>
              {r.body && <p style={{fontSize:14.5,lineHeight:1.6,marginTop:9,whiteSpace:"pre-wrap"}}>{r.body}</p>}
              {r.reply && (
                <div style={{marginTop:12,marginLeft:14,paddingLeft:14,borderLeft:"3px solid var(--sage)"}}>
                  <div style={{fontSize:12.5,fontWeight:700,color:"var(--sage-deep)",marginBottom:3}}>Organizer response</div>
                  <p style={{fontSize:13.5,lineHeight:1.55,whiteSpace:"pre-wrap"}}>{r.reply}</p>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

const CampProfile = ({camp, back, onRequest, onAdvertise, openOrganizer, openCamp}) => {
  const [a,b] = grad[camp.category]||["#7A8B75","#A7B5A2"];
  const Gl = glyphFor(camp.category);
  const initials = camp.lead.split(" ").map(w=>w[0]).slice(0,2).join("");
  const [claiming,setClaiming]=useState(false);
  const [reporting,setReporting]=useState(false);
  const [flagPhoto,setFlagPhoto]=useState(null);
  const [similar,setSimilar]=useState([]);
  React.useEffect(()=>{
    if(!camp?.id) return;
    track([{kind:"camp", target:String(camp.id)}]);
    window.scrollTo(0,0);
    let on=true;
    api(`/camps/${camp.id}/similar`).then(d=>{ if(on) setSimilar(d.camps||[]); }).catch(()=>{ if(on) setSimilar([]); });
    return ()=>{ on=false; };
  },[camp?.id]);
  const [lightbox,setLightbox]=useState(null);
  return (
    <div>
      <div className="profile-hero" style={{background:`linear-gradient(120deg, ${a}, ${b})`,color:"#fff"}}>
        <div className="glyph"><Gl width={260} height={260}/></div>
        <div className="wrap pinner" style={{paddingBottom:28}}>
          {camp.ended && <span className="ended-chip" style={{marginBottom:12}}>Camp ended</span>}
          {camp.featured && !camp.ended && <span className="feat-star" style={{position:"static",display:"inline-flex",marginBottom:12}}><Star size={12} fill="#fff"/> Featured camp</span>}
          <div style={{fontSize:13,fontWeight:600,opacity:.92,letterSpacing:".04em"}}>{camp.category.toUpperCase()}</div>
          <h1 style={{fontSize:38,fontWeight:800,letterSpacing:"-.025em",margin:"4px 0 6px"}}>{camp.name}</h1>
          <div style={{fontSize:16,opacity:.94}}>{camp.subtitle} · by {camp.organizer}</div>
          <div style={{marginTop:16}}>
            <RecommendStar camp={camp} size="lg"/>
          </div>
        </div>
      </div>
      <div className="wrap">
        {camp.ended && <p className="archive-notice">This camp has ended. Dates and prices are shown for reference.</p>}
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}>
          <a className="back-link" onClick={back}><Back size={15}/> Back to camps</a>
          <div style={{display:"flex",alignItems:"center",gap:18}}>
            <ShareButton camp={camp}/>
            <a onClick={()=>setReporting(true)} style={{fontSize:13,fontWeight:600,color:"var(--terracotta-deep)",cursor:"pointer",whiteSpace:"nowrap"}}>⚑ Report this listing</a>
          </div>
        </div>
        {camp.unclaimed && (
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:16,flexWrap:"wrap",
            background:"var(--sand)",border:"1px solid var(--line)",borderRadius:"var(--r-sm)",padding:"14px 18px",marginBottom:22}}>
            <div style={{fontSize:13.5,color:"var(--charcoal-soft)"}}><b style={{color:"var(--charcoal)"}}>Is this your camp?</b> This listing hasn't been claimed by its organizer yet. Claim it to edit details and receive enquiries directly.</div>
            <button className="btn btn-sage btn-sm" style={{flexShrink:0}} onClick={()=>setClaiming(true)}>Claim this listing</button>
          </div>
        )}
        <div className="profile-grid">
          {/* left */}
          <div>
            <div className="prose">
              <h2>About this camp</h2>
              <p>{camp.desc}</p>
              <div className="detail-grid">
                <div className="detail"><div className="k">Ages</div><div className="v">{camp.age[0]}–{camp.age[1]} years</div></div>
                <div className="detail"><div className="k">Location</div><div className="v">{[camp.area, camp.parish].filter(Boolean).join(", ") || "Not stated — please ask the organizer"}</div></div>
                <div className="detail"><div className="k">Dates</div><div className="v">{camp.dates}</div></div>
                <div className="detail"><div className="k">Format</div><div className="v">{camp.weeks}</div></div>
                <div className="detail"><div className="k">Group size</div><div className="v">{camp.group}</div></div>
                <div className="detail"><div className="k">Price</div><div className="v">{camp.price==null ? "On request" : `$${camp.price} BBD`}</div></div>
              </div>

              <h2>A typical day</h2>
              <p>{camp.day}</p>

              <h2>What to bring</h2>
              <p>{camp.bring}</p>

              {camp.flyer && (
                <>
                  <h2>Camp flyer</h2>
                  <FlaggablePhoto src={camp.flyer} alt={`${camp.name} flyer`} onOpen={()=>setLightbox(camp.flyer)} onFlag={setFlagPhoto}
                    style={{maxWidth:420,borderRadius:14,border:"1px solid var(--line)",marginBottom:8,overflow:"hidden"}}/>
                </>
              )}

              <h2>Who runs it</h2>
              <div className="organizer">
                {camp.ownerPhoto
                  ? <img className="av" src={camp.ownerPhoto} alt={camp.lead} style={{objectFit:"cover"}}/>
                  : <div className="av">{initials}</div>}
                <div>
                  <div style={{fontFamily:"Plus Jakarta Sans",fontWeight:700,fontSize:17}}>{camp.lead}</div>
                  <div style={{fontSize:13.5,color:"var(--charcoal-soft)",marginBottom:8}}>Lead organizer · {camp.organizer}</div>
                  <div style={{display:"flex",flexWrap:"wrap",gap:8}}>
                    {camp.badges.contact && <span className="tbadge verified"><Check c="#5E6E59"/> Contact Verified</span>}
                    {camp.badges.firstaid && <span className="tbadge submitted"><Compass size={12} color="#8a8780"/> CPR Certificate Submitted</span>}
                  </div>
                  {!camp.unclaimed && openOrganizer && (
                    <a onClick={()=>openOrganizer(camp.ownerId)} style={{display:"inline-block",marginTop:10,fontSize:13,fontWeight:600,color:"var(--sage-deep)",cursor:"pointer"}}>
                      View organizer profile & other camps →
                    </a>
                  )}
                </div>
              </div>

              {camp.address && (
                <>
                  <h2>Where it is</h2>
                  <p style={{marginBottom:10}}>{camp.address}</p>
                  <CampMap address={camp.address} name={camp.name}/>
                </>
              )}

              {/* CPR note lives in the main column so it's always visible,
                  not hidden behind the sticky sidebar's Trust panel on scroll. */}
              <div style={{marginTop:30,paddingTop:18,borderTop:"1px solid var(--line-soft)"}}>
                <div style={{fontSize:12,color:"var(--charcoal-soft)",lineHeight:1.6}}>
                  Bim Kids does not guarantee the safety, quality or suitability of any camp — please contact the provider directly and use your own judgment. Bim Kids is not responsible for verifying the validity or depth of training behind CPR certificates; that badge only means the organizer submitted a CPR certificate and the name matches.
                </div>
              </div>

              {camp.photos && camp.photos.length>0 && (
                <>
                  <h2>Photos</h2>
                  <div className="gal">
                    {camp.photos.map((p,i)=><FlaggablePhoto key={p} src={p} alt={`${camp.name} — photo ${i+1}`} onOpen={()=>setLightbox(p)} onFlag={setFlagPhoto}/>)}
                  </div>
                </>
              )}
              <div style={{marginTop:34,borderTop:"1px solid var(--line-soft)",paddingTop:22}}>
                <AdUnit zone="camp" onAdvertise={onAdvertise}/>
              </div>
            </div>
          </div>

          {/* right sticky */}
          <div className="profile-side">
            <div className="reqcard">
              <div className="reqcard-top">
                <div className="price-lg">{priceMain(camp)} <span>{camp.price==null ? "" : `BBD ${priceUnitLabel(camp)}`}</span></div>
                <div style={{fontSize:13.5,color:"var(--charcoal-soft)",marginTop:4}}>{camp.weeks} · {camp.dates}</div>
                {camp.requestsEnabled ? (
                  <>
                    <div style={{fontSize:12,color:"var(--charcoal-soft)",textAlign:"center",marginTop:16}}>
                      This Camp Organizer prefers to be contacted via:
                      <b style={{display:"block",marginTop:3,color:"var(--charcoal)",fontSize:12.5}}>
                        {camp.contactMethod==="whatsapp" ? "WhatsApp" : "✉ Email"}
                      </b>
                    </div>
                    <button className="btn btn-primary" style={{width:"100%",justifyContent:"center",marginTop:10,
                        ...(camp.contactMethod==="whatsapp"?{background:"#25D366",borderColor:"#25D366"}:{})}}
                      onClick={()=>onRequest(camp)}>
                      {camp.contactMethod==="whatsapp" ? "Message on WhatsApp" : "Contact Organizer"}
                    </button>
                    <div style={{fontSize:12,color:"var(--charcoal-soft)",textAlign:"center",marginTop:9,lineHeight:1.5}}>
                      Bim Kids won't reply to your enquiry — it goes straight to the camp organizer, who will contact you directly.
                    </div>
                  </>
                ) : (
                  <>
                    <button className="btn btn-primary" disabled style={{width:"100%",justifyContent:"center",marginTop:16,opacity:.45,cursor:"not-allowed"}}>
                      Contact Organizer
                    </button>
                    <div style={{fontSize:12,color:"var(--charcoal-soft)",textAlign:"center",marginTop:9,lineHeight:1.5}}>
                      No email address on file
                    </div>
                  </>
                )}
              </div>
              <div className="trust-panel">
                <div className="tp-head"><Compass size={14} color="#8a8780"/> Trust & documents</div>
                {BADGE_DEFS.map(b=>{
                  const has = camp.badges[b.key];
                  return (
                    <div className="tp-row" key={b.key} style={{opacity:has?1:.42}}>
                      <span className={"tp-ico "+(b.verified?"v":"s")}>
                        {has ? (b.verified? <Check size={12} c="#5E6E59"/> : <Compass size={12} color="#8a8780"/>) : <X size={11} c="#b6b4ad"/>}
                      </span>
                      <span className="tp-label"><b>{b.label}</b><small>{has? b.note : "Not provided"}</small></span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
      {claiming && <ClaimModal camp={camp} onClose={()=>setClaiming(false)}/>}
      <ReviewsSection camp={camp}/>
      {similar.length>0 && (
        <div className="wrap" style={{paddingBottom:64}}>
          <h2 style={{fontFamily:"Plus Jakarta Sans",fontWeight:800,fontSize:24,letterSpacing:"-.02em",marginBottom:6}}>Similar camps</h2>
          <p style={{fontSize:14,color:"var(--charcoal-soft)",marginBottom:20}}>More {camp.category} options on Bim Kids</p>
          <div className="cards-grid" style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(280px,1fr))",gap:20}}>
            {similar.map(c=><CampCard key={c.id} camp={c} onOpen={()=>openCamp&&openCamp(c)}/>)}
          </div>
        </div>
      )}
      {reporting && <ReportModal camp={camp} onClose={()=>setReporting(false)}/>}
      {flagPhoto && <PhotoFlagModal camp={camp} photo={flagPhoto} onClose={()=>setFlagPhoto(null)}/>}
      <Lightbox src={lightbox} onClose={()=>setLightbox(null)}/>
    </div>
  );
};

/* ---------- REQUEST INFO MODAL ---------- */
/* ---------- ADVERTISING ---------- */
/* 600x600 image ads. Two are shown per slot: side-by-side when the space is wide
   enough, otherwise stacked. Empty slots fall back to the "your ad could be here"
   default so the slot always looks intentional. */
const DEFAULT_AD = { id:null, imageUrl:"/assets/default-ad.jpg", altText:"Your ad could be here — advertise with Bim Kids", linkUrl:null, isDefault:true };

const AdCard = ({ad, onAdvertise}) => {
  const open=()=>{
    if(ad.isDefault || !ad.id){ onAdvertise(); return; }
    try{ fetch(`/api/ads/${ad.id}/click`,{method:"POST"}); }catch(e){}
    window.open(ad.linkUrl,"_blank","noopener");
  };
  return (
    <img src={ad.imageUrl} alt={ad.altText} onClick={open}
      style={{width:"100%",maxWidth:600,aspectRatio:"1 / 1",height:"auto",objectFit:"cover",
        borderRadius:16,border:"1px solid var(--line)",cursor:"pointer",display:"block"}}/>
  );
};

const AdUnit = ({zone, onAdvertise}) => {
  const [ads,setAds]=useState(null);
  React.useEffect(()=>{
    let on=true;
    api(`/ads/active?zone=${zone}`).then(d=>{ if(on) setAds(d.ads||[]); }).catch(()=>{ if(on) setAds([]); });
    return ()=>{ on=false; };
  },[zone]);
  if(ads===null) return null;
  // Always show two tiles; fill empties with the default advert.
  const shown = [ads[0]||DEFAULT_AD, ads[1]||DEFAULT_AD];
  return (
    <div style={{display:"flex",flexDirection:"column",alignItems:"center",gap:8,padding:"8px 0"}}>
      <div style={{fontSize:10,fontWeight:700,letterSpacing:"0.14em",color:"var(--charcoal-soft)",textTransform:"uppercase"}}>Sponsored</div>
      <div className="ad-two-up">
        {shown.map((a,i)=><AdCard key={i} ad={a} onAdvertise={onAdvertise}/>)}
      </div>
      <a onClick={onAdvertise} style={{fontSize:11.5,color:"var(--charcoal-soft)",cursor:"pointer"}}>Advertise with us →</a>
    </div>
  );
};

const AD_ZONE_LABELS = { home:"Homepage", search:"Camp search results", camp:"Camp profile pages" };

const AdvertiseModal = ({onClose}) => {
  const [f,setF]=useState({businessName:"",contactName:"",email:"",phone:"",linkUrl:"",altText:"",notes:""});
  const [zones,setZones]=useState({home:false,search:false,camp:false});
  const [exclusive,setExclusive]=useState(false);
  const [image,setImage]=useState(null);   // dataURL
  const [imgErr,setImgErr]=useState("");
  const [done,setDone]=useState(""); const [err,setErr]=useState(""); const [busy,setBusy]=useState(false);
  const set=(k,v)=>{ setF(s=>({...s,[k]:v})); setErr(""); };
  const zoneList = exclusive ? ["home","search","camp"] : Object.keys(zones).filter(z=>zones[z]);
  const valid = f.businessName && f.email && f.linkUrl && image && zoneList.length>0;

  const onFile=(e)=>{
    setImgErr(""); setImage(null);
    const file=e.target.files && e.target.files[0];
    if(!file) return;
    if(!file.type.startsWith("image/")){ setImgErr("Please upload an image."); return; }
    const reader=new FileReader();
    reader.onload=()=>{
      const url=reader.result;
      const im=new Image();
      im.onload=()=>{
        if(im.naturalWidth!==600 || im.naturalHeight!==600){
          setImgErr(`Artwork must be exactly 600×600 pixels (this file is ${im.naturalWidth}×${im.naturalHeight}).`);
          return;
        }
        // Re-encode through a canvas so we always send a clean, size-bounded image.
        try{
          const cv=document.createElement("canvas"); cv.width=600; cv.height=600;
          cv.getContext("2d").drawImage(im,0,0,600,600);
          let out=cv.toDataURL("image/jpeg",0.9);
          if(out.length > 1.9*1024*1024) out=cv.toDataURL("image/jpeg",0.75);
          setImage(out);
        }catch(e){ setImage(url); }
      };
      im.onerror=()=>setImgErr("That file couldn't be read as an image.");
      im.src=url;
    };
    reader.readAsDataURL(file);
  };
  const submit=async()=>{
    if(!valid||busy) return; setBusy(true); setErr("");
    try{
      const r=await api("/ads/submit",{method:"POST",body:{...f, zones:zoneList, exclusive, image}});
      setDone(r.message);
    }catch(e){ setErr(e.message); }
    setBusy(false);
  };
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={e=>e.stopPropagation()}>
        <button className="modal-close" onClick={onClose}><X/></button>
        {done ? (
          <div className="modal-body" style={{textAlign:"center",padding:"44px 30px"}}>
            <div style={{width:60,height:60,borderRadius:"50%",background:"rgba(122,139,117,.15)",display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 16px"}}><Check size={28} c="#5E6E59"/></div>
            <h3 style={{fontWeight:700,fontSize:20,marginBottom:8}}>Submitted for review</h3>
            <p style={{color:"var(--charcoal-soft)",fontSize:14.5,lineHeight:1.6,maxWidth:360,margin:"0 auto 22px"}}>{done}</p>
            <button className="btn btn-sage" onClick={onClose}>Done</button>
          </div>
        ):(
        <div className="modal-body">
          <h3 style={{fontWeight:800,fontSize:20,margin:"6px 0 2px"}}>Advertise with Bim Kids</h3>
          <p style={{fontSize:13.5,color:"var(--charcoal-soft)",marginBottom:18,lineHeight:1.55}}>
            Put your business in front of Barbados parents. Upload your ad artwork below — every ad is reviewed before it appears, and we'll contact you to confirm placement, duration and payment.
          </p>
          <div style={{display:"flex",flexDirection:"column",gap:12}}>
            <div className="form-row">
              <div className="fg"><label>Business name *</label><input value={f.businessName} onChange={e=>set("businessName",e.target.value)}/></div>
              <div className="fg"><label>Contact name</label><input value={f.contactName} onChange={e=>set("contactName",e.target.value)}/></div>
            </div>
            <div className="form-row">
              <div className="fg"><label>Email *</label><input type="email" value={f.email} onChange={e=>set("email",e.target.value)}/></div>
              <div className="fg"><label>Phone</label><input value={f.phone} onChange={e=>set("phone",e.target.value)}/></div>
            </div>
            <div className="fg"><label>Link to your website or page *</label><input value={f.linkUrl} onChange={e=>set("linkUrl",e.target.value)} placeholder="https://…"/></div>

            <div className="fg">
              <label>Ad artwork * · PNG or JPEG · exactly 600×600 px · under 1.5 MB</label>
              <input type="file" accept="image/png,image/jpeg" onChange={onFile} style={{padding:"10px 12px"}}/>
              {imgErr && <span style={{fontSize:12.5,color:"var(--terracotta-deep)"}}>{imgErr}</span>}
              {image && <div style={{marginTop:8,display:"flex",alignItems:"center",gap:12}}>
                <img src={image} alt="Ad preview" style={{width:75,height:150,borderRadius:8,border:"1px solid var(--line)"}}/>
                <span style={{fontSize:12.5,color:"var(--sage-deep)",fontWeight:600}}>✓ 600×600 — looks good</span>
              </div>}
            </div>

            <div className="fg"><label>Where would you like to appear? *</label>
              <div style={{display:"flex",flexDirection:"column",gap:8,marginTop:4}}>
                {Object.entries(AD_ZONE_LABELS).map(([z,label])=>(
                  <label key={z} style={{display:"flex",alignItems:"center",gap:9,fontSize:13.5,fontWeight:500,background:(zones[z]&&!exclusive)?"rgba(122,139,117,.12)":"var(--pure)",border:"1px solid var(--line)",padding:"9px 12px",borderRadius:10,cursor:exclusive?"not-allowed":"pointer",opacity:exclusive?.55:1}}>
                    <input type="checkbox" disabled={exclusive} checked={exclusive||zones[z]} onChange={e=>setZones(s=>({...s,[z]:e.target.checked}))}/>
                    {label}
                  </label>
                ))}
                <label style={{display:"flex",alignItems:"center",gap:9,fontSize:13.5,fontWeight:600,background:exclusive?"rgba(201,107,74,.10)":"var(--sand)",border:"1px solid var(--line)",padding:"9px 12px",borderRadius:10,cursor:"pointer"}}>
                  <input type="checkbox" checked={exclusive} onChange={e=>setExclusive(e.target.checked)}/>
                  Exclusive — your ad in every slot, site-wide
                </label>
              </div>
            </div>

            <div className="fg"><label>Short description of the ad · used for accessibility</label><input maxLength={120} value={f.altText} onChange={e=>set("altText",e.target.value)} placeholder="e.g. Chefette kids meals special"/></div>
            <div className="fg"><label>Anything else we should know?</label><textarea rows={2} value={f.notes} onChange={e=>set("notes",e.target.value)}/></div>
            {err && <div style={{fontSize:13,color:"var(--terracotta-deep)",background:"rgba(201,107,74,.09)",border:"1px solid rgba(201,107,74,.25)",padding:"9px 12px",borderRadius:10}}>{err}</div>}
          </div>
          <button className="btn btn-primary" style={{width:"100%",justifyContent:"center",marginTop:16,opacity:(valid&&!busy)?1:.55}} onClick={submit}>{busy?"Submitting…":"Submit for review"}</button>
          <p style={{fontSize:11.5,color:"var(--charcoal-soft)",marginTop:12,textAlign:"center"}}>Ads are clearly labelled "Sponsored" and shown alongside — never inside — camp listings.</p>
        </div>
        )}
      </div>
    </div>
  );
};

/* ---------- SHARE ----------
   Native share sheet where available (most phones); otherwise a tiny popover
   with WhatsApp and Copy link. The message leads with the camp, not the tech. */
const ShareButton = ({camp}) => {
  const [open,setOpen]=useState(false);
  const [copied,setCopied]=useState(false);
  const ref=React.useRef(null);
  React.useEffect(()=>{
    const close=(e)=>{ if(ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown",close);
    return ()=>document.removeEventListener("mousedown",close);
  },[]);
  const url = `${window.location.origin}/camps/${camp.slug}`;
  const text = `${camp.name}${camp.dates?` — ${camp.dates}`:""}${camp.parish?` · ${camp.parish}`:""}. See details & contact the organizer on Bim Kids:`;
  const logShare = () => {
    track([{kind:"share", target:String(camp.id)}]);
    try{ if(typeof gtag==="function") gtag("event","share",{content_type:"camp", item_id:String(camp.id), camp_name:camp.name}); }catch(e){}
  };
  const doShare = async () => {
    if (navigator.share) {
      // Only count when the share sheet completes — cancelling rejects.
      try { await navigator.share({ title: camp.name, text, url }); logShare(); } catch(e){}
      return;
    }
    setOpen(o=>!o);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); logShare(); setCopied(true); setTimeout(()=>{setCopied(false); setOpen(false);}, 1400); }
    catch(e){ window.prompt("Copy this link:", url); setOpen(false); }
  };
  return (
    <span ref={ref} style={{position:"relative",display:"inline-flex"}}>
      <a onClick={doShare} style={{fontSize:13,fontWeight:600,color:"var(--sage-deep)",cursor:"pointer",whiteSpace:"nowrap"}}>↗ Share</a>
      {open && (
        <div style={{position:"absolute",top:"calc(100% + 8px)",right:0,background:"var(--pure)",border:"1px solid var(--line)",borderRadius:12,boxShadow:"var(--shadow-lg)",padding:8,zIndex:50,minWidth:170}}>
          <a href={`https://wa.me/?text=${encodeURIComponent(text+" "+url)}`} target="_blank" rel="noreferrer"
            onClick={()=>{logShare(); setOpen(false);}}
            style={{display:"block",padding:"9px 11px",borderRadius:8,fontSize:13.5,color:"var(--charcoal)",fontWeight:600}}>
            Share on WhatsApp
          </a>
          <a onClick={copy} style={{display:"block",padding:"9px 11px",borderRadius:8,fontSize:13.5,color:copied?"var(--sage-deep)":"var(--charcoal)",fontWeight:600,cursor:"pointer"}}>
            {copied ? "Copied ✓" : "Copy link"}
          </a>
        </div>
      )}
    </span>
  );
};

/* ---------- CAMP MAP ----------
   A clean map with ONLY the camp's pin. The old Google iframe drew every nearby
   business icon and couldn't be styled, so this uses Leaflet + Carto's minimal
   "Positron" tiles (streets and place names, no business icons). The address is
   geocoded once via Nominatim and cached in the browser. */
let leafletLoading = null;
const loadLeaflet = () => {
  if (window.L) return Promise.resolve(window.L);
  if (leafletLoading) return leafletLoading;
  leafletLoading = new Promise((resolve, reject) => {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css";
    document.head.appendChild(css);
    const js = document.createElement("script");
    js.src = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js";
    js.onload = () => resolve(window.L);
    js.onerror = reject;
    document.head.appendChild(js);
  });
  return leafletLoading;
};

const CampMap = ({address, name}) => {
  const holder = React.useRef(null);
  const mapRef = React.useRef(null);
  const [state,setState]=useState("loading"); // loading | ok | failed
  React.useEffect(()=>{
    let alive = true;
    const q = /barbados/i.test(address) ? address : `${address}, Barbados`;
    const cacheKey = "bimkids_geo_" + q.toLowerCase().replace(/\s+/g," ").trim();
    const geocode = async () => {
      try { const hit = localStorage.getItem(cacheKey); if (hit) return JSON.parse(hit); } catch(e){}
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=bb&q=${encodeURIComponent(q)}`);
      const d = await r.json();
      if (!d || !d.length) return null;
      const pt = { lat: Number(d[0].lat), lon: Number(d[0].lon) };
      try { localStorage.setItem(cacheKey, JSON.stringify(pt)); } catch(e){}
      return pt;
    };
    (async ()=>{
      try {
        const [L, pt] = await Promise.all([loadLeaflet(), geocode()]);
        if (!alive) return;
        if (!pt || !holder.current) { setState("failed"); return; }
        setState("ok");
        const map = L.map(holder.current, { scrollWheelZoom:false, attributionControl:true }).setView([pt.lat, pt.lon], 16);
        mapRef.current = map;
        L.tileLayer("https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png", {
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
          maxZoom: 19,
        }).addTo(map);
        const pin = L.divIcon({
          className: "",
          html: '<div style="width:30px;height:30px;background:#C96B4A;border:3px solid #fff;border-radius:50% 50% 50% 0;transform:rotate(-45deg);box-shadow:0 3px 10px rgba(0,0,0,.35)"></div>',
          iconSize: [30,30], iconAnchor: [15,30],
        });
        L.marker([pt.lat, pt.lon], { icon: pin }).addTo(map).bindPopup(`<b>${String(name||"").replace(/[<>&]/g,"")}</b>`);
      } catch(e) { if (alive) setState("failed"); }
    })();
    return ()=>{ alive=false; if (mapRef.current) { mapRef.current.remove(); mapRef.current=null; } };
  },[address]);
  if (state==="failed") return (
    <div style={{background:"var(--sand)",border:"1px solid var(--line)",borderRadius:14,padding:"14px 16px",fontSize:13.5,color:"var(--charcoal-soft)"}}>
      Map unavailable for this address — please use the address above to find it.
    </div>
  );
  return <div ref={holder} style={{height:300,borderRadius:14,overflow:"hidden",border:"1px solid var(--line)",background:"var(--sand)"}}/>;
};

/* Small flag button overlaid on every submitted photo — anyone can report a photo
   as inappropriate; it lands in the admin Reports tab with the photo attached. */
const FlaggablePhoto = ({src, alt, onOpen, onFlag, style, className}) => (
  <div className={"pf-wrap"+(className?" "+className:"")} style={{position:"relative",...style}}>
    <img src={src} alt={alt||""} onClick={onOpen} style={{width:"100%",height:"100%",objectFit:"cover",display:"block",cursor:"pointer",borderRadius:"inherit"}}/>
    <button className="pf-flag" title="Report this photo" onClick={(e)=>{e.stopPropagation(); onFlag(src);}}>⚑</button>
  </div>
);

const PhotoFlagModal = ({camp, photo, onClose}) => {
  const [done,setDone]=useState(""); const [err,setErr]=useState(""); const [busy,setBusy]=useState(false);
  const submit=async()=>{
    if(busy) return; setBusy(true); setErr("");
    try{ const r=await api("/reports",{method:"POST",body:{campId:camp.id, reason:"Photo reported as inappropriate", photo}});
      setDone(r.message); }
    catch(e){ setErr(e.message); }
    setBusy(false);
  };
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" style={{maxWidth:400}} onClick={e=>e.stopPropagation()}>
        <button className="modal-close" onClick={onClose}><X/></button>
        <div className="modal-body" style={{textAlign:"center"}}>
          {done ? (
            <>
              <div style={{width:52,height:52,borderRadius:"50%",background:"rgba(122,139,117,.15)",display:"flex",alignItems:"center",justifyContent:"center",margin:"6px auto 12px"}}><Check size={24} c="#5E6E59"/></div>
              <h3 style={{fontWeight:700,fontSize:18,marginBottom:8}}>Report received</h3>
              <p style={{color:"var(--charcoal-soft)",fontSize:13.5,lineHeight:1.6,marginBottom:18}}>{done}</p>
              <button className="btn btn-sage" onClick={onClose}>Done</button>
            </>
          ):(
            <>
              <img src={photo} alt="" style={{width:130,height:130,objectFit:"cover",borderRadius:12,border:"1px solid var(--line)",margin:"6px auto 14px",display:"block"}}/>
              <h3 style={{fontWeight:700,fontSize:18,marginBottom:14}}>Report this photo as inappropriate?</h3>
              {err && <div style={{fontSize:13,color:"var(--terracotta-deep)",background:"rgba(201,107,74,.09)",border:"1px solid rgba(201,107,74,.25)",padding:"9px 12px",borderRadius:10,marginBottom:12}}>{err}</div>}
              <div style={{display:"flex",gap:10,justifyContent:"center"}}>
                <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
                <button className="btn btn-primary" onClick={submit}>{busy?"Sending…":"Report this photo as inappropriate"}</button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

const ReportModal = ({camp, onClose}) => {
  const [reason,setReason]=useState(""); const [email,setEmail]=useState("");
  const [done,setDone]=useState(""); const [err,setErr]=useState(""); const [busy,setBusy]=useState(false);
  const submit=async()=>{
    if(!reason.trim()||busy) return;
    const bad=findBanned(reason);
    if(bad.length){ setErr(<BannedErr words={bad}/>); return; }
    setBusy(true); setErr("");
    try{ const r=await api("/reports",{method:"POST",body:{campId:camp.id, reason, email}}); setDone(r.message); }
    catch(e){ setErr(e.message); }
    setBusy(false);
  };
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" style={{maxWidth:460}} onClick={e=>e.stopPropagation()}>
        <button className="modal-close" onClick={onClose}><X/></button>
        {done ? (
          <div className="modal-body" style={{textAlign:"center",padding:"40px 28px"}}>
            <div style={{width:56,height:56,borderRadius:"50%",background:"rgba(122,139,117,.15)",display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 14px"}}><Check size={26} c="#5E6E59"/></div>
            <h3 style={{fontWeight:700,fontSize:19,marginBottom:8}}>Report received</h3>
            <p style={{color:"var(--charcoal-soft)",fontSize:14,lineHeight:1.6,marginBottom:20}}>{done}</p>
            <button className="btn btn-sage" onClick={onClose}>Done</button>
          </div>
        ):(
        <div className="modal-body">
          <h3 style={{fontWeight:800,fontSize:19,margin:"6px 0 2px"}}>Report "{camp.name}"</h3>
          <p style={{fontSize:13,color:"var(--charcoal-soft)",marginBottom:16,lineHeight:1.55}}>Tell us what's wrong — outdated details, wrong contact info, or anything concerning. The Bim Kids team reviews every report.</p>
          <div style={{display:"flex",flexDirection:"column",gap:12}}>
            <div className="fg"><label>What's the problem? *</label>
              <textarea rows={4} maxLength={500} value={reason} onChange={e=>{setReason(e.target.value.slice(0,500));setErr("");}} placeholder="e.g. This camp's dates are wrong / the phone number doesn't work"/>
              <div style={{fontSize:11.5,textAlign:"right",marginTop:4,color:500-reason.length<50?"var(--terracotta-deep)":"var(--charcoal-soft)"}}>{500-reason.length} characters left</div>
            </div>
            <div className="fg"><label>Your email (optional, if we may follow up)</label><input type="email" value={email} onChange={e=>{setEmail(e.target.value);setErr("");}}/></div>
            {err && <div style={{fontSize:13,color:"var(--terracotta-deep)",background:"rgba(201,107,74,.09)",border:"1px solid rgba(201,107,74,.25)",padding:"9px 12px",borderRadius:10}}>{err}</div>}
          </div>
          <button className="btn btn-primary" style={{width:"100%",justifyContent:"center",marginTop:16,opacity:(reason.trim()&&!busy)?1:.55}} onClick={submit}>{busy?"Sending…":"Send report"}</button>
        </div>
        )}
      </div>
    </div>
  );
};

const ClaimModal = ({camp, onClose}) => {
  const [f,setF]=useState({name:"",email:"",phone:"",message:""});
  const [done,setDone]=useState(""); const [err,setErr]=useState(""); const [busy,setBusy]=useState(false);
  const set=(k,v)=>{ setF(s=>({...s,[k]:v})); setErr(""); };
  const valid = f.name && f.email;
  const submit=async()=>{
    if(!valid||busy) return; setBusy(true); setErr("");
    try{ const r=await api("/claims",{method:"POST",body:{...f, campId:camp.id}}); setDone(r.message); }
    catch(e){ setErr(e.message); }
    setBusy(false);
  };
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={e=>e.stopPropagation()}>
        <button className="modal-close" onClick={onClose}><X/></button>
        {done ? (
          <div className="modal-body" style={{textAlign:"center",padding:"44px 30px"}}>
            <div style={{width:60,height:60,borderRadius:"50%",background:"rgba(122,139,117,.15)",display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 16px"}}><Check size={28} c="#5E6E59"/></div>
            <h3 style={{fontWeight:700,fontSize:20,marginBottom:8}}>Request sent</h3>
            <p style={{color:"var(--charcoal-soft)",fontSize:14.5,lineHeight:1.6,maxWidth:340,margin:"0 auto 22px"}}>{done}</p>
            <button className="btn btn-sage" onClick={onClose}>Done</button>
          </div>
        ):(
        <div className="modal-body">
          <h3 style={{fontWeight:800,fontSize:20,margin:"6px 0 2px"}}>Claim "{camp.name}"</h3>
          <p style={{fontSize:13.5,color:"var(--charcoal-soft)",marginBottom:18,lineHeight:1.55}}>
            Tell us how you're connected to this camp. Our team reviews every request personally, then emails you a secure link to set a password and take control of the listing.
          </p>
          <div style={{display:"flex",flexDirection:"column",gap:12}}>
            <div className="fg"><label>Your name *</label><input value={f.name} onChange={e=>set("name",e.target.value)}/></div>
            <div className="form-row">
              <div className="fg"><label>Email *</label><input type="email" value={f.email} onChange={e=>set("email",e.target.value)}/></div>
              <div className="fg"><label>Phone</label><input value={f.phone} onChange={e=>set("phone",e.target.value)}/></div>
            </div>
            <div className="fg"><label>How are you connected to this camp?</label><textarea rows={3} value={f.message} onChange={e=>set("message",e.target.value)} placeholder="e.g. I'm the camp director / owner / coordinator"/></div>
            {err && <div style={{fontSize:13,color:"var(--terracotta-deep)",background:"rgba(201,107,74,.09)",border:"1px solid rgba(201,107,74,.25)",padding:"9px 12px",borderRadius:10}}>{err}</div>}
          </div>
          <button className="btn btn-primary" style={{width:"100%",justifyContent:"center",marginTop:16,opacity:(valid&&!busy)?1:.55}} onClick={submit}>{busy?"Sending…":"Send claim request"}</button>
        </div>
        )}
      </div>
    </div>
  );
};

const RequestModal = ({camp, onClose}) => {
  const [f,setF]=useState({name:"",email:"",phone:"",message:""});
  const [childrenCount,setChildrenCount]=useState("1");
  const [ages,setAges]=useState([""]);
  const [done,setDone]=useState(false);
  const [waLink,setWaLink]=useState(null);
  const [delivery,setDelivery]=useState("sent");
  const [busy,setBusy]=useState(false);
  const [err,setErr]=useState("");
  const isWa = camp.contactMethod==="whatsapp";
  const set=(k,v)=>{ setF(s=>({...s,[k]:v})); setErr(""); };
  const setCount=(v)=>{
    setChildrenCount(v); setErr("");
    const n = v==="5+" ? 5 : Number(v);
    setAges(prev=>{ const next=prev.slice(0,n); while(next.length<n) next.push(""); return next; });
  };
  const setAge=(i,v)=>{ setAges(prev=>{ const next=[...prev]; next[i]=v; return next; }); setErr(""); };
  const valid = f.name && f.email && ages.every(a=>a!=="");
  const submit=async()=>{
    if(!valid||busy) return;
    setBusy(true); setErr("");
    try{
      const r = await api("/leads",{method:"POST",body:{
        name:f.name, email:f.email, phone:f.phone, message:f.message,
        childrenCount, ages: ages.map(Number), campId:camp.id }});
      setDelivery(r.delivery||"sent");
      if(r.whatsapp){
        const link = `https://wa.me/${r.whatsapp.number}?text=${encodeURIComponent(r.whatsapp.text)}`;
        setWaLink(link);
        window.open(link, "_blank", "noopener");
      }
      try{ if(typeof gtag==="function") gtag("event","generate_lead",{camp_name:camp.name, method:r.whatsapp?"whatsapp":"email"}); }catch(e){}
      setDone(true);
    }catch(e){ setErr(e.message); }
    setBusy(false);
  };
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={e=>e.stopPropagation()}>
        {!done ? (
          <>
            <div className="modal-head">
              <div>
                <h3>Contact the organizer</h3>
                <p>About <b>{camp.name}</b> · {camp.organizer}</p>
              </div>
              <button className="xbtn" onClick={onClose}><X/></button>
            </div>
            <div className="modal-body">
              <div className="form-row">
                <div className="fg"><label>Your name *</label><input value={f.name} onChange={e=>set("name",e.target.value)} placeholder="Full name"/></div>
                <div className="fg"><label>Number of children *</label>
                  <select value={childrenCount} onChange={e=>setCount(e.target.value)}>
                    {["1","2","3","4","5+"].map(n=><option key={n} value={n}>{n}</option>)}
                  </select>
                </div>
              </div>
              <div className="fg"><label>{ages.length>1?"Ages of children *":"Child's age *"}</label>
                <div style={{display:"grid",gridTemplateColumns:`repeat(${Math.min(ages.length,5)},minmax(0,1fr))`,gap:8}}>
                  {ages.map((a,i)=>(
                    <select key={i} value={a} onChange={e=>setAge(i,e.target.value)}>
                      <option value="">Age</option>
                      {Array.from({length:20},(_,n)=>n).map(n=><option key={n} value={n}>{n}</option>)}
                    </select>
                  ))}
                </div>
                {childrenCount==="5+" && <div style={{fontSize:12,color:"var(--charcoal-soft)",marginTop:6}}>For more than 5 children, add the first five here and mention the rest in your question below.</div>}
              </div>
              <div className="form-row">
                <div className="fg"><label>Email *</label><input value={f.email} onChange={e=>set("email",e.target.value)} placeholder="you@email.com" type="email"/></div>
                <div className="fg"><label>Phone</label><input value={f.phone} onChange={e=>set("phone",e.target.value)} placeholder="(246) 000-0000"/></div>
              </div>
              <div className="fg"><label>Your question (optional)</label>
                <textarea value={f.message} onChange={e=>set("message",e.target.value)} placeholder="e.g. Do you offer early drop-off? Is there sibling pricing?"/></div>
              <p className="consent">By sending this, you agree that Bim Kids may share your enquiry with this camp organizer so they can respond. We keep a record of your request.</p>
              {err && <div style={{fontSize:13,color:"var(--terracotta-deep)",background:"rgba(201,107,74,.09)",border:"1px solid rgba(201,107,74,.25)",padding:"9px 12px",borderRadius:10,marginBottom:10}}>{err}</div>}
              <button className="btn btn-primary" style={{width:"100%",justifyContent:"center",marginTop:6,opacity:(valid&&!busy)?1:.55,
                  ...(isWa?{background:"#25D366",borderColor:"#25D366"}:{})}} onClick={submit}>{busy?"Preparing…":(isWa?"Send via WhatsApp":"Send request")}</button>
            </div>
          </>
        ):(
          <div className="success">
            <div className="circle"><Check size={28} c="#5E6E59"/></div>
            <h3 style={{fontSize:22,fontWeight:700,marginBottom:8}}>{waLink ? "Almost there — press send in WhatsApp" : delivery==="sent" ? "Request sent" : "Request saved"}</h3>
            <p style={{color:"var(--charcoal-soft)",maxWidth:340,margin:"0 auto 22px",lineHeight:1.6}}>
              {waLink ? <>WhatsApp should have opened with your message to <b>{camp.name}</b> ready to go — just press send there. Nothing sends until you do.</>
                : <>Your enquiry about <b>{camp.name}</b> has been recorded. {delivery==="sent" ? "The organizer typically replies within a few days." : "Email delivery is delayed. Your request is saved for the Bim Kids team to follow up."}</>}
            </p>
            {waLink && <a href={waLink} target="_blank" rel="noreferrer" style={{display:"block",fontSize:13,color:"var(--sage-deep)",fontWeight:600,marginBottom:16}}>WhatsApp didn't open? Tap here</a>}
            <button className="btn btn-sage" onClick={onClose}>Done</button>
          </div>
        )}
      </div>
    </div>
  );
};

/* ---------- ADMIN ---------- */
const emptyCamp = ()=>({ id:null, featured:false, name:"", category:ACTIVITIES[0], subtitle:"",
  organizer:"", lead:"", age:[5,12], parish:PARISHES[0], area:"", price:200, priceUnit:"week",
  dates:"", startDate:null, endDate:null, weeks:"Weekly · 9:00am–3:00pm", group:"Limited spaces",
  desc:"", day:"", bring:"", address:"", season:"summer", preferredContact:"email", photos:[], flyer:null, banner:null,
  badges:{contact:false,firstaid:false} });

const AuthGate = ({onAuth, initialMode="login", goHome}) => {
  const [mode,setMode]=useState(initialMode); // login | register | registered | forgot | forgotSent
  const [f,setF]=useState({email:"",password:"",organizerName:"",contactName:"",phone:""});
  const [err,setErr]=useState(""); const [busy,setBusy]=useState(false);
  const [needsVerify,setNeedsVerify]=useState(false);
  const [notice,setNotice]=useState("");
  const set=(k,v)=>{ setF(s=>({...s,[k]:v})); setErr(""); };
  const switchTo=(m)=>{ setMode(m); setErr(""); setNotice(""); setNeedsVerify(false); };

  const submit=async()=>{
    if(busy) return;
    setBusy(true); setErr(""); setNotice("");
    try{
      if(mode==="login"){
        const data = await api("/auth/login",{method:"POST",body:{email:f.email,password:f.password}});
        session.set(data); onAuth(data.user);
      } else if(mode==="register"){
        await api("/auth/register",{method:"POST",body:f});
        setMode("registered");
      } else if(mode==="forgot"){
        await api("/auth/forgot-password",{method:"POST",body:{email:f.email}});
        setMode("forgotSent");
      }
    }catch(e){
      setErr(e.message);
      setNeedsVerify(/verify your email/i.test(e.message));
    }
    setBusy(false);
  };
  const resend=async()=>{
    if(busy) return; setBusy(true);
    try{ const r=await api("/auth/resend-verification",{method:"POST",body:{email:f.email}});
      setErr(""); setNotice(r.message); }catch(e){ setErr(e.message); }
    setBusy(false);
  };
  const onKey=(e)=>e.key==="Enter"&&submit();

  if(mode==="registered" || mode==="forgotSent"){
    return (
      <div className="admin-gate"><div className="gate-card">
        <div style={{width:56,height:56,borderRadius:"50%",background:"rgba(122,139,117,.14)",display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 18px",color:"#5E6E59"}}><Check size={26} c="#5E6E59"/></div>
        <h3 style={{fontWeight:700,fontSize:19,marginBottom:8}}>{mode==="registered"?"Check your email":"Reset link sent"}</h3>
        <p style={{fontSize:14,color:"var(--charcoal-soft)",lineHeight:1.6,marginBottom:20}}>
          {mode==="registered"
            ? <>We've sent a verification link to <b>{f.email}</b>. Click it to activate your account, then sign in. The link is valid for 24 hours.</>
            : <>If an account exists for <b>{f.email}</b>, a password reset link is on its way. It's valid for 1 hour.</>}
        </p>
        <button className="btn btn-sage" style={{width:"100%",justifyContent:"center"}} onClick={()=>switchTo("login")}>Back to sign in</button>
        {mode==="registered" && <p style={{fontSize:13,color:"var(--charcoal-soft)",marginTop:14}}>Nothing arrived? Check spam, or <a style={{color:"var(--sage-deep)",fontWeight:600,cursor:"pointer"}} onClick={resend}>resend the email</a>.</p>}
        {notice && <p style={{fontSize:13,color:"var(--sage-deep)",marginTop:10}}>{notice}</p>}
      </div></div>
    );
  }

  return (
    <div className="admin-gate">
      <div className="gate-card" style={{maxWidth: mode==="register"?460:380,position:"relative"}}>
        {goHome && <button className="modal-close" style={{position:"absolute",top:12,right:12}} onClick={goHome} title="Back to Bim Kids"><X/></button>}
        <div style={{width:56,height:56,borderRadius:16,background:"rgba(122,139,117,.14)",display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 18px",color:"#5E6E59"}}><Lock/></div>
        <div className="logo" style={{justifyContent:"center",marginBottom:6}}><Compass color="#5E6E59" size={22}/> Bim<b style={{color:"#5E6E59"}}>Kids</b></div>
        <h3 style={{fontWeight:700,fontSize:19,marginBottom:6}}>{mode==="login"?"Organizer sign in": mode==="register"?"Register your organization":"Forgot your password?"}</h3>
        <p style={{fontSize:14,color:"var(--charcoal-soft)",marginBottom:20}}>
          {mode==="login" ? "Manage your camp listings and see parent enquiries."
           : mode==="register" ? "Create a free account to list and manage your camps on Bim Kids."
           : "Enter your account email and we'll send you a reset link."}
        </p>
        <div style={{textAlign:"left",display:"flex",flexDirection:"column",gap:12}}>
          {mode==="register" && (
            <>
              <div className="fg"><label>Organization / camp name</label><input value={f.organizerName} onChange={e=>set("organizerName",e.target.value)} onKeyDown={onKey}/></div>
              <div className="form-row">
                <div className="fg"><label>Contact name</label><input value={f.contactName} onChange={e=>set("contactName",e.target.value)} onKeyDown={onKey}/></div>
                <div className="fg"><label>Phone</label><input value={f.phone} onChange={e=>set("phone",e.target.value)} onKeyDown={onKey}/></div>
              </div>
            </>
          )}
          <div className="fg"><label>Email</label><input type="email" value={f.email} onChange={e=>set("email",e.target.value)} onKeyDown={onKey}/></div>
          {mode!=="forgot" && (
            <div className="fg"><label>Password{mode==="register" && <span style={{fontWeight:400,textTransform:"none",letterSpacing:0}}> · at least 10 characters</span>}</label>
              <PwInput value={f.password} onChange={e=>set("password",e.target.value)} onKeyDown={onKey}/></div>
          )}
          {err && <div style={{fontSize:13,color:"var(--terracotta-deep)",background:"rgba(201,107,74,.09)",border:"1px solid rgba(201,107,74,.25)",padding:"9px 12px",borderRadius:10}}>
            {err}{needsVerify && <> — <a style={{fontWeight:600,cursor:"pointer",textDecoration:"underline"}} onClick={resend}>resend the verification email</a></>}
          </div>}
          {notice && <div style={{fontSize:13,color:"var(--sage-deep)",background:"rgba(122,139,117,.12)",padding:"9px 12px",borderRadius:10}}>{notice}</div>}
        </div>
        <button className="btn btn-sage" style={{width:"100%",justifyContent:"center",marginTop:16,opacity:busy?.6:1}} onClick={submit}>
          {busy? "One moment…" : (mode==="login"?"Sign in": mode==="register"?"Create account":"Send reset link")}
        </button>
        <p style={{fontSize:13,color:"var(--charcoal-soft)",marginTop:16,lineHeight:1.7}}>
          {goHome && <><a style={{color:"var(--charcoal-soft)",cursor:"pointer"}} onClick={goHome}>← Back to Bim Kids</a><br/></>}
          {mode==="login" && <>New to Bim Kids? <a style={{color:"var(--sage-deep)",fontWeight:600,cursor:"pointer"}} onClick={()=>switchTo("register")}>Register your camp</a><br/>
            <a style={{color:"var(--sage-deep)",fontWeight:600,cursor:"pointer"}} onClick={()=>switchTo("forgot")}>Forgot your password?</a></>}
          {mode==="register" && <>Already have an account? <a style={{color:"var(--sage-deep)",fontWeight:600,cursor:"pointer"}} onClick={()=>switchTo("login")}>Sign in</a></>}
          {mode==="forgot" && <><a style={{color:"var(--sage-deep)",fontWeight:600,cursor:"pointer"}} onClick={()=>switchTo("login")}>Back to sign in</a></>}
        </p>
      </div>
    </div>
  );
};

/* ---------- EMAIL-LINK SCREENS (routed by path) ---------- */
const VerifyEmailScreen = () => {
  const [state,setState]=useState({busy:true,ok:false,msg:"Verifying your email…"});
  React.useEffect(()=>{
    const token = new URLSearchParams(window.location.search).get("token")||"";
    api("/auth/verify-email?token="+encodeURIComponent(token))
      .then(r=>setState({busy:false,ok:true,msg:r.message}))
      .catch(e=>setState({busy:false,ok:false,msg:e.message}));
  },[]);
  return (
    <div className="admin-gate"><div className="gate-card">
      <div style={{width:56,height:56,borderRadius:"50%",background:state.ok?"rgba(122,139,117,.14)":"rgba(201,107,74,.12)",display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 18px"}}>
        {state.busy? <Compass size={24} color="#5E6E59"/> : state.ok? <Check size={26} c="#5E6E59"/> : <X size={24} c="#B0512F"/>}
      </div>
      <h3 style={{fontWeight:700,fontSize:19,marginBottom:8}}>{state.busy?"One moment":state.ok?"Email verified":"Link problem"}</h3>
      <p style={{fontSize:14,color:"var(--charcoal-soft)",lineHeight:1.6,marginBottom:20}}>{state.msg}</p>
      {!state.busy && <button className="btn btn-sage" style={{width:"100%",justifyContent:"center"}} onClick={()=>{window.location.href="/";}}>
        {state.ok? "Go to sign in" : "Back to Bim Kids"}</button>}
    </div></div>
  );
};

const ResetPasswordScreen = () => {
  const [p1,setP1]=useState(""); const [p2,setP2]=useState("");
  const [busy,setBusy]=useState(false); const [err,setErr]=useState(""); const [done,setDone]=useState(false);
  const submit=async()=>{
    if(busy) return;
    if(p1.length<10){ setErr("Password must be at least 10 characters."); return; }
    if(p1!==p2){ setErr("Passwords don't match."); return; }
    setBusy(true); setErr("");
    const token = new URLSearchParams(window.location.search).get("token")||"";
    try{ await api("/auth/reset-password",{method:"POST",body:{token,newPassword:p1}}); setDone(true); }
    catch(e){ setErr(e.message); }
    setBusy(false);
  };
  if(done) return (
    <div className="admin-gate"><div className="gate-card">
      <div style={{width:56,height:56,borderRadius:"50%",background:"rgba(122,139,117,.14)",display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 18px"}}><Check size={26} c="#5E6E59"/></div>
      <h3 style={{fontWeight:700,fontSize:19,marginBottom:8}}>Password updated</h3>
      <p style={{fontSize:14,color:"var(--charcoal-soft)",lineHeight:1.6,marginBottom:20}}>Your new password is set. Sign in to get back to your dashboard.</p>
      <button className="btn btn-sage" style={{width:"100%",justifyContent:"center"}} onClick={()=>{window.location.href="/";}}>Go to sign in</button>
    </div></div>
  );
  return (
    <div className="admin-gate"><div className="gate-card">
      <div style={{width:56,height:56,borderRadius:16,background:"rgba(122,139,117,.14)",display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 18px",color:"#5E6E59"}}><Lock/></div>
      <h3 style={{fontWeight:700,fontSize:19,marginBottom:6}}>Choose a new password</h3>
      <p style={{fontSize:14,color:"var(--charcoal-soft)",marginBottom:20}}>Make it at least 10 characters — longer is stronger.</p>
      <div style={{textAlign:"left",display:"flex",flexDirection:"column",gap:12}}>
        <div className="fg"><label>New password</label><PwInput value={p1} onChange={e=>{setP1(e.target.value);setErr("");}}/></div>
        <div className="fg"><label>Repeat new password</label><PwInput value={p2} onChange={e=>{setP2(e.target.value);setErr("");}} onKeyDown={e=>e.key==="Enter"&&submit()}/></div>
        {err && <div style={{fontSize:13,color:"var(--terracotta-deep)",background:"rgba(201,107,74,.09)",border:"1px solid rgba(201,107,74,.25)",padding:"9px 12px",borderRadius:10}}>{err}</div>}
      </div>
      <button className="btn btn-sage" style={{width:"100%",justifyContent:"center",marginTop:16,opacity:busy?.6:1}} onClick={submit}>{busy?"Saving…":"Set new password"}</button>
    </div></div>
  );
};

const ClaimAccountScreen = () => {
  const [p1,setP1]=useState(""); const [p2,setP2]=useState("");
  const [busy,setBusy]=useState(false); const [err,setErr]=useState(""); const [done,setDone]=useState(false);
  const submit=async()=>{
    if(busy) return;
    if(p1.length<10){ setErr("Password must be at least 10 characters."); return; }
    if(p1!==p2){ setErr("Passwords don't match."); return; }
    setBusy(true); setErr("");
    const token = new URLSearchParams(window.location.search).get("token")||"";
    try{ await api("/auth/claim-password",{method:"POST",body:{token,newPassword:p1}}); setDone(true); }
    catch(e){ setErr(e.message); }
    setBusy(false);
  };
  if(done) return (
    <div className="admin-gate"><div className="gate-card">
      <div style={{width:56,height:56,borderRadius:"50%",background:"rgba(122,139,117,.14)",display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 18px"}}><Check size={26} c="#5E6E59"/></div>
      <h3 style={{fontWeight:700,fontSize:19,marginBottom:8}}>Listing claimed</h3>
      <p style={{fontSize:14,color:"var(--charcoal-soft)",lineHeight:1.6,marginBottom:20}}>Your account is set up and the listing is now yours to manage. Sign in to get started.</p>
      <button className="btn btn-sage" style={{width:"100%",justifyContent:"center"}} onClick={()=>{window.location.href="/";}}>Go to sign in</button>
    </div></div>
  );
  return (
    <div className="admin-gate"><div className="gate-card">
      <div style={{width:56,height:56,borderRadius:16,background:"rgba(122,139,117,.14)",display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 18px",color:"#5E6E59"}}><Lock/></div>
      <h3 style={{fontWeight:700,fontSize:19,marginBottom:6}}>Set up your account</h3>
      <p style={{fontSize:14,color:"var(--charcoal-soft)",marginBottom:20}}>Choose a password to take control of your listing — at least 10 characters.</p>
      <div style={{textAlign:"left",display:"flex",flexDirection:"column",gap:12}}>
        <div className="fg"><label>Password</label><PwInput value={p1} onChange={e=>{setP1(e.target.value);setErr("");}}/></div>
        <div className="fg"><label>Repeat password</label><PwInput value={p2} onChange={e=>{setP2(e.target.value);setErr("");}} onKeyDown={e=>e.key==="Enter"&&submit()}/></div>
        {err && <div style={{fontSize:13,color:"var(--terracotta-deep)",background:"rgba(201,107,74,.09)",border:"1px solid rgba(201,107,74,.25)",padding:"9px 12px",borderRadius:10}}>{err}</div>}
      </div>
      <button className="btn btn-sage" style={{width:"100%",justifyContent:"center",marginTop:16,opacity:busy?.6:1}} onClick={submit}>{busy?"Saving…":"Claim my listing"}</button>
    </div></div>
  );
};

const fileToDataURL = (file) => new Promise((resolve,reject)=>{
  const r=new FileReader(); r.onload=()=>resolve(r.result); r.onerror=()=>reject(new Error("Couldn't read that file.")); r.readAsDataURL(file);
});

/* Resize + re-encode any image client-side before upload. Keeps big phone-camera
   photos well under the server limits, saves disk space, and means users never
   see a "too large" rejection for a normal photo. */
const resizeImage = (file, maxDim, quality=0.85) => new Promise((resolve,reject)=>{
  const url=URL.createObjectURL(file);
  const img=new Image();
  img.onload=()=>{
    URL.revokeObjectURL(url);
    try{
      const scale=Math.min(1, maxDim/Math.max(img.naturalWidth, img.naturalHeight));
      const w=Math.max(1, Math.round(img.naturalWidth*scale));
      const h=Math.max(1, Math.round(img.naturalHeight*scale));
      const cv=document.createElement("canvas"); cv.width=w; cv.height=h;
      cv.getContext("2d").drawImage(img,0,0,w,h);
      resolve(cv.toDataURL("image/jpeg", quality));
    }catch(e){ reject(new Error("Couldn't process that image.")); }
  };
  img.onerror=()=>{ URL.revokeObjectURL(url); reject(new Error("That file couldn't be read as an image — try a JPEG or PNG.")); };
  img.src=url;
});

/* photo grid + flyer + banner manager — only usable once the camp exists (has an id) */
const MediaManager = ({camp, onChange}) => {
  const [busy,setBusy]=useState("");
  const [err,setErr]=useState("");
  const photos = camp.photos||[];
  const addPhoto=async(e)=>{
    const file=e.target.files && e.target.files[0]; e.target.value="";
    if(!file) return; setErr("");
    if(photos.length>=10){ setErr("You already have 10 photos — remove one first."); return; }
    setBusy("photo");
    try{ const image=await resizeImage(file, 1600, 0.82); // auto-compress: big camera photos just work
      const r=await api(`/my/camps/${camp.id}/media`,{method:"POST",body:{kind:"photo",image}}); onChange(r.camp); }
    catch(e){ setErr(e.message); }
    setBusy("");
  };
  const setSingle=async(kind,file)=>{
    if(!file) return; setErr("");
    setBusy(kind);
    try{ const image=await resizeImage(file, kind==="flyer"?2000:1920, kind==="flyer"?0.88:0.82);
      const r=await api(`/my/camps/${camp.id}/media`,{method:"POST",body:{kind,image}}); onChange(r.camp); }
    catch(e){ setErr(e.message); }
    setBusy("");
  };
  const del=async(kind,file)=>{
    setBusy(kind+(file||"")); setErr("");
    try{ const q=`kind=${kind}`+(file?`&file=${encodeURIComponent(file.replace(/^\/uploads\//,""))}`:"");
      const r=await api(`/my/camps/${camp.id}/media?${q}`,{method:"DELETE"}); onChange(r.camp); }
    catch(e){ setErr(e.message); }
    setBusy("");
  };
  const move=async(i,dir)=>{
    const j=i+dir; if(j<0||j>=photos.length) return;
    const next=[...photos]; [next[i],next[j]]=[next[j],next[i]];
    setBusy("order");
    try{ const r=await api(`/my/camps/${camp.id}/photo-order`,{method:"PUT",body:{photos:next}}); onChange(r.camp); }
    catch(e){ setErr(e.message); }
    setBusy("");
  };
  return (
    <div style={{border:"1px solid var(--line)",borderRadius:14,padding:"16px 16px 6px",margin:"6px 0 18px",background:"var(--pure)"}}>
      <div style={{fontFamily:"Plus Jakarta Sans",fontWeight:700,fontSize:15,marginBottom:4}}>Photos & flyer</div>
      <div style={{fontSize:12.5,color:"var(--charcoal-soft)",lineHeight:1.55,marginBottom:10}}>
        Optional — photos do not affect whether a published listing is visible. But listings with a flyer and a few photos stand out in search results and look far better when parents share them, so we recommend adding at least 3 photos and your flyer.
      </div>
      <div style={{fontSize:12.5,color:"var(--charcoal-soft)",marginBottom:12,lineHeight:1.5}}>
        We recommend 3 photos and a flyer. You can add up to 10 photos (2 MB each). Use the arrows to change their order. The first photo is your cover.
      </div>
      <div className="gal">
        {photos.map((p,i)=>(
          <div key={p} style={{position:"relative"}}>
            <img src={p} alt="" style={{width:"100%",aspectRatio:"4/3",objectFit:"cover",borderRadius:10,border:"1px solid var(--line)"}}/>
            <div style={{position:"absolute",top:4,left:4,display:"flex",gap:3}}>
              <button className="mm-btn" disabled={i===0||!!busy} onClick={()=>move(i,-1)} title="Move left">↑</button>
              <button className="mm-btn" disabled={i===photos.length-1||!!busy} onClick={()=>move(i,1)} title="Move right">↓</button>
            </div>
            <button className="mm-btn mm-del" disabled={!!busy} onClick={()=>del("photo",p)} title="Remove">✕</button>
            {i===0 && <span style={{position:"absolute",bottom:4,left:4,background:"rgba(46,46,46,.75)",color:"#fff",fontSize:10,fontWeight:600,padding:"2px 6px",borderRadius:6}}>Cover</span>}
          </div>
        ))}
        {photos.length<10 && (
          <label className="mm-add">
            <input type="file" accept="image/*" style={{display:"none"}} onChange={addPhoto}/>
            {busy==="photo"?"…":<span>+ Photo</span>}
          </label>
        )}
      </div>
      <div style={{fontSize:12,color:photos.length>=3?"var(--sage-deep)":"var(--terracotta-deep)",margin:"8px 0 14px",fontWeight:600}}>
        {photos.length}/10 photos · 3 recommended {photos.length>=3?"✓":""}
      </div>
      <div className="form-row" style={{marginBottom:6}}>
        <div className="fg"><label>Flyer {camp.flyer && "✓"}</label>
          {camp.flyer && <img src={camp.flyer} alt="flyer" style={{width:"100%",maxWidth:150,borderRadius:8,border:"1px solid var(--line)",marginBottom:6,display:"block"}}/>}
          <div style={{display:"flex",gap:8}}>
            <label className="btn btn-ghost btn-sm" style={{cursor:"pointer"}}>
              <input type="file" accept="image/*" style={{display:"none"}} onChange={e=>{setSingle("flyer",e.target.files[0]);e.target.value="";}}/>
              {busy==="flyer"?"…":(camp.flyer?"Replace":"Upload")} flyer
            </label>
            {camp.flyer && <button className="btn btn-ghost btn-sm" disabled={!!busy} onClick={()=>del("flyer")}>Remove</button>}
          </div>
        </div>

      </div>
      {err && <div style={{fontSize:12.5,color:"var(--terracotta-deep)",marginTop:6}}>{err}</div>}
    </div>
  );
};

const CampEditor = ({initial, onSave, onCancel, isAdmin, onMediaChange, user}) => {
  const [c,setC]=useState(initial);
  const [busy,setBusy]=useState(false);
  const [err,setErr]=useState("");
  const set=(k,v)=>setC(s=>({...s,[k]:v}));
  const setBadge=(k,v)=>setC(s=>({...s,badges:{...s.badges,[k]:v}}));
  const today=new Date().toISOString().slice(0,10);
  const backwards = c.startDate && c.endDate && c.endDate < c.startDate;
  const pastEnd = c.endDate && c.endDate < today && c.endDate!==(initial.endDate||"");
  const dateOk = !backwards && !pastEnd;
  const doSave=async()=>{ if(!c.name||busy) return;
    if(!dateOk){ setErr(backwards ? "The end date can't be before the start date." : "That end date is in the past — please choose an upcoming date."); return; }
    const bad=findBanned(c.name,c.subtitle,c.desc,c.day,c.bring,c.area,c.address,c.dates,c.weeks,c.organizer,c.lead);
    if(bad.length){ setErr(<BannedErr words={bad}/>); return; }
    setBusy(true); setErr("");
    try{ await onSave(c); }catch(e){ setErr(e.message); setBusy(false); } };
  return (
    <div className="overlay" onClick={onCancel}>
      <div className="modal" style={{maxWidth:640}} onClick={e=>e.stopPropagation()}>
        <div className="modal-head">
          <div><h3>{c.id?"Edit camp":"Add new camp"}</h3><p>Save your changes, then use Publish when the listing is ready.</p></div>
          <button className="xbtn" onClick={onCancel}><X/></button>
        </div>
        <div className="modal-body">
          <div className="form-row">
            <div className="fg"><label>Camp name</label><input value={c.name} onChange={e=>set("name",e.target.value)}/></div>
            <div className="fg"><label>Short subtitle</label><input value={c.subtitle} onChange={e=>set("subtitle",e.target.value)} placeholder="e.g. Snorkelling & marine science"/></div>
          </div>
          <div className="form-row">
            {isAdmin && <div className="fg"><label>Organizer / business</label><input value={c.organizer} onChange={e=>set("organizer",e.target.value)}/></div>}
            {isAdmin && <div className="fg"><label>Lead organizer name</label><input value={c.lead} onChange={e=>set("lead",e.target.value)}/></div>}
          </div>
          <div className="form-row">
            <div className="fg"><label>Activity</label>
              <select value={c.category} onChange={e=>set("category",e.target.value)}>{ACTIVITIES.map(a=><option key={a}>{a}</option>)}</select></div>
            <div className="fg"><label>Camp season</label>
              <select value={c.season||"summer"} onChange={e=>set("season",e.target.value)}>
                <option value="summer">Summer</option><option value="easter">Easter</option><option value="christmas">Christmas</option>
              </select></div>
            <div className="fg"><label>Preferred contact method · how parents reach you</label>
              <div style={{display:"flex",gap:18,alignItems:"center",flexWrap:"wrap",padding:"4px 2px"}}>
                <label style={{display:"flex",alignItems:"center",gap:7,fontSize:14,cursor:"pointer"}}>
                  <input type="radio" name="prefContact" checked={(c.preferredContact||"email")==="email"} onChange={()=>set("preferredContact","email")}/>
                  ✉ Email
                </label>
                <label style={{display:"flex",alignItems:"center",gap:7,fontSize:14,cursor:user&&!user.phoneVerified?"not-allowed":"pointer",opacity:user&&!user.phoneVerified?.5:1}}>
                  <input type="radio" name="prefContact" disabled={user&&!user.phoneVerified} checked={c.preferredContact==="whatsapp"} onChange={()=>set("preferredContact","whatsapp")}/>
                  WhatsApp
                </label>
                {user&&!user.phoneVerified && <span style={{fontSize:12,color:"var(--charcoal-soft)"}}>Verify your phone number (Account tab) to enable WhatsApp</span>}
              </div>
            </div>
            <div className="fg"><label>Parish</label>
              <select value={c.parish} onChange={e=>set("parish",e.target.value)}>{PARISHES.map(p=><option key={p}>{p}</option>)}</select></div>
          </div>
          <div className="form-row">
            <div className="fg"><label>Age from</label>
              <select value={c.age[0]} onChange={e=>set("age",[Number(e.target.value),c.age[1]])}>{Array.from({length:19},(_,i)=>i+1).map(n=><option key={n}>{n}</option>)}</select></div>
            <div className="fg"><label>Age to</label>
              <select value={c.age[1]} onChange={e=>set("age",[c.age[0],Number(e.target.value)])}>{Array.from({length:19},(_,i)=>i+1).map(n=><option key={n}>{n}</option>)}</select></div>
          </div>
          <div className="fg"><label>Full address · shows a map on the listing (leave blank for no map)</label>
            <input value={c.address||""} onChange={e=>set("address",e.target.value)} placeholder="e.g. Garrison Savannah, St. Michael, Barbados"/></div>
          <div className="form-row">
            <div className="fg"><label>Area / venue</label><input value={c.area} onChange={e=>set("area",e.target.value)}/></div>
            <div className="fg"><label>Price (BBD) · blank = on request</label>
              <div style={{display:"flex",gap:8}}>
                <input type="number" style={{flex:1}} value={c.price==null?"":c.price} onChange={e=>set("price",e.target.value===""?null:Number(e.target.value))}/>
                <select style={{width:130}} value={c.priceUnit||"week"} onChange={e=>set("priceUnit",e.target.value)}>
                  <option value="week">per week</option>
                  <option value="day">per day</option>
                  <option value="programme">per programme</option>
                </select>
              </div>
            </div>
          </div>
          <div className="form-row">
            <div className="fg"><label>Start date</label><input type="date" min={new Date().toISOString().slice(0,10)} value={c.startDate||""} onChange={e=>set("startDate",e.target.value||null)}/></div>
            <div className="fg"><label>End date</label><input type="date" min={c.startDate||new Date().toISOString().slice(0,10)} value={c.endDate||""} onChange={e=>set("endDate",e.target.value||null)}/></div>
          </div>
          {c.startDate && c.endDate && c.endDate < c.startDate &&
            <div style={{fontSize:12.5,color:"var(--terracotta-deep)",marginTop:-6,marginBottom:10}}>The end date can't be before the start date.</div>}
          {c.endDate && c.endDate < new Date().toISOString().slice(0,10) && c.endDate!==(initial.endDate||"") &&
            <div style={{fontSize:12.5,color:"var(--terracotta-deep)",marginTop:-6,marginBottom:10}}>That end date is in the past — please choose an upcoming date.</div>}
          <div className="form-row">
            <div className="fg"><label>Dates label (shown to parents)</label><input value={c.dates} onChange={e=>set("dates",e.target.value)} placeholder="e.g. Jul 7 – Aug 1, 2026"/></div>
            <div className="fg"><label>Format</label><input value={c.weeks} onChange={e=>set("weeks",e.target.value)}/></div>
          </div>
          <div className="fg"><label>Description</label><textarea value={c.desc} onChange={e=>set("desc",e.target.value)}/></div>
          <div className="form-row">
            <div className="fg"><label>A typical day</label><textarea value={c.day} onChange={e=>set("day",e.target.value)} placeholder="e.g. 9am drop-off & free play, 10am first activity, lunch at noon…"/></div>
            <div className="fg"><label>What to bring</label><textarea value={c.bring} onChange={e=>set("bring",e.target.value)} placeholder="e.g. Swimsuit, towel, water bottle, sunscreen, packed lunch"/></div>
          </div>
          {c.id
            ? <MediaManager camp={c} onChange={(updated)=>{ setC(updated); onMediaChange && onMediaChange(updated); }}/>
            : <div style={{background:"var(--sand)",borderRadius:12,padding:"13px 15px",fontSize:13,color:"var(--charcoal-soft)",margin:"6px 0 16px",lineHeight:1.55}}>
                Save the camp first, then reopen it to add photos and a flyer.
              </div>}

          {isAdmin ? (
            <>
              <div className="fg"><label>Trust badges (set by Bim Kids only)</label>
                <div style={{display:"flex",flexWrap:"wrap",gap:10,marginTop:4}}>
                  {BADGE_DEFS.map(b=>(
                    <label key={b.key} style={{display:"flex",alignItems:"center",gap:7,fontSize:13.5,fontWeight:500,background:c.badges[b.key]?"rgba(122,139,117,.12)":"var(--pure)",border:"1px solid var(--line)",padding:"8px 12px",borderRadius:10,cursor:"pointer"}}>
                      <input type="checkbox" checked={!!c.badges[b.key]} onChange={e=>setBadge(b.key,e.target.checked)}/>
                      {b.label}
                    </label>
                  ))}
                </div>
              </div>
              <label style={{display:"flex",alignItems:"center",gap:10,fontWeight:600,fontFamily:"Plus Jakarta Sans",background:"var(--sand)",padding:"13px 15px",borderRadius:12,margin:"6px 0 18px",cursor:"pointer"}}>
                <input type="checkbox" checked={!!c.featured} onChange={e=>set("featured",e.target.checked)}/>
                <Star size={15} fill={c.featured?"var(--terracotta)":"#bbb"}/> Mark as Featured (appears on homepage & top of results)
              </label>
            </>
          ):(
            <div style={{background:"var(--sand)",borderRadius:12,padding:"13px 15px",fontSize:13.5,color:"var(--charcoal-soft)",margin:"6px 0 18px",lineHeight:1.55}}>
              <b style={{color:"var(--charcoal)"}}>Trust badges & Featured status</b> are set by the Bim Kids team after reviewing your documents — they can't be self-assigned. Contact us to start verification.
            </div>
          )}
          {err && <div style={{fontSize:13,color:"var(--terracotta-deep)",background:"rgba(201,107,74,.09)",border:"1px solid rgba(201,107,74,.25)",padding:"9px 12px",borderRadius:10,marginBottom:12}}>{err}</div>}
          <div style={{display:"flex",gap:12}}>
            <button className="btn btn-ghost" style={{flex:1,justifyContent:"center"}} onClick={onCancel}>Cancel</button>
            <button className="btn btn-sage" style={{flex:1,justifyContent:"center",opacity:(c.name&&dateOk&&!busy)?1:.5}} onClick={doSave}>{busy?"Saving…":"Save camp"}</button>
          </div>
        </div>
      </div>
    </div>
  );
};

const AccountPanel = ({user, setUser, onSignOut, flash}) => {
  const isAdmin = user.role==="admin";
  const [pw,setPw]=useState({currentPassword:"",newPassword:""});
  const [pwMsg,setPwMsg]=useState(null);
  const [name,setName]=useState({organizerName:user.organizerName||"",contactName:user.contactName||"",phone:user.phone||"",about:user.about||""});
  const [email,setEmail]=useState({password:"",newEmail:""});
  const [emailMsg,setEmailMsg]=useState(null);
  const [photoBusy,setPhotoBusy]=useState(false);
  const [docs,setDocs]=useState(null);
  const [docLabel,setDocLabel]=useState("");
  const [docBusy,setDocBusy]=useState(false);
  const [delForm,setDelForm]=useState({password:"",confirm:""});
  const [delMsg,setDelMsg]=useState(null);
  const [busy,setBusy]=useState("");

  useEffect(()=>{ if(!isAdmin) api("/me/documents").then(d=>setDocs(d.documents)).catch(()=>setDocs([])); },[]);

  const changePw=async()=>{
    setPwMsg(null);
    try{ await api("/me/password",{method:"PUT",body:pw}); setPwMsg({ok:true,text:"Password updated."}); setPw({currentPassword:"",newPassword:""}); }
    catch(e){ setPwMsg({ok:false,text:e.message}); }
  };
  const savePhoto=async(e)=>{
    const file=e.target.files && e.target.files[0]; e.target.value="";
    if(!file) return;
    setPhotoBusy(true);
    try{ const image=await resizeImage(file, 512, 0.85); // any size photo works — we shrink it here
      const r=await api("/me/photo",{method:"POST",body:{image}});
      setUser(r.user); session.set({...session.get(), user:r.user}); flash("Profile photo updated."); }
    catch(e){ flash(e.message); }
    setPhotoBusy(false);
  };
  const saveName=async()=>{
    setBusy("name");
    try{ const r=await api("/me",{method:"PUT",body:name});
      setUser(r.user); session.set({...session.get(), user:r.user});
      flash(r.nameChanged ? "Name updated — any Business Verified badge was cleared." : "Details updated."); }
    catch(e){ flash(e.message); }
    setBusy("");
  };
  const changeEmail=async()=>{
    setEmailMsg(null);
    try{ const r=await api("/me/change-email",{method:"POST",body:email});
      setEmailMsg({ok:true,text:r.message}); setEmail({password:"",newEmail:""}); }
    catch(e){ setEmailMsg({ok:false,text:e.message}); }
  };
  const [docMsg,setDocMsg]=useState(null);
  const addDoc=async(e)=>{
    const file=e.target.files && e.target.files[0]; e.target.value="";
    if(!file) return;
    setDocMsg(null);
    if(!docLabel.trim()){ setDocMsg({ok:false,text:"Add a short label first (e.g. CPR certificate)."}); return; }
    if(!["application/pdf","image/png","image/jpeg"].includes(file.type)){ setDocMsg({ok:false,text:"Documents must be PDF, PNG or JPEG."}); return; }
    if(file.size>5*1024*1024){ setDocMsg({ok:false,text:"Keep documents under 5 MB."}); return; }
    setDocBusy(true);
    try{ const fileData=await fileToDataURL(file);
      const r=await api("/me/documents",{method:"POST",body:{label:docLabel.trim(),file:fileData,filename:file.name}});
      const d=await api("/me/documents"); setDocs(d.documents); setDocLabel("");
      setDocMsg({ok:true,text:r.message||"Uploaded — it's now on file, pending review."}); }
    catch(e){ setDocMsg({ok:false,text:e.message}); }
    setDocBusy(false);
  };
  const [phoneMsg,setPhoneMsg]=useState(null);
  const requestPhoneVerify=async()=>{
    setPhoneMsg(null);
    try{ const r=await api("/me/request-phone-verification",{method:"POST",body:{}});
      setPhoneMsg({ok:true,text:r.message}); }
    catch(e){ setPhoneMsg({ok:false,text:e.message}); }
  };
  const delDoc=async(id)=>{
    try{ await api(`/me/documents/${id}`,{method:"DELETE"}); setDocs(ds=>ds.filter(x=>x.id!==id)); flash("Document removed."); }
    catch(e){ flash(e.message); }
  };
  const requestDelete=async()=>{
    setDelMsg(null);
    try{ const r=await api("/me/request-delete",{method:"POST",body:delForm});
      setDelMsg({ok:true,text:r.message}); setDelForm({password:"",confirm:""}); }
    catch(e){ setDelMsg({ok:false,text:e.message}); }
  };

  const card={background:"var(--pure)",border:"1px solid var(--line)",borderRadius:"var(--r)",padding:"22px 24px",marginBottom:18};
  const h={fontWeight:700,fontSize:17,marginBottom:4,fontFamily:"Plus Jakarta Sans"};

  return (
    <div style={{maxWidth:560}}>
      {!isAdmin && (
        <div style={card}>
          <h3 style={h}>Profile photo {!user.profilePhoto && <span style={{fontSize:12.5,color:"var(--charcoal-soft)",fontWeight:500}}>· optional, but it makes your profile look more complete</span>}</h3>
          <div style={{display:"flex",alignItems:"center",gap:16,marginTop:12}}>
            {user.profilePhoto
              ? <img src={user.profilePhoto} alt="" style={{width:64,height:64,borderRadius:"50%",objectFit:"cover",border:"1px solid var(--line)"}}/>
              : <div style={{width:64,height:64,borderRadius:"50%",background:"var(--sand)",display:"flex",alignItems:"center",justifyContent:"center",color:"var(--charcoal-soft)",fontSize:22,fontWeight:700}}>{(user.organizerName||"?")[0]}</div>}
            <label className="btn btn-sage btn-sm" style={{cursor:"pointer"}}>
              <input type="file" accept="image/*" style={{display:"none"}} onChange={savePhoto}/>
              {photoBusy?"Uploading…":(user.profilePhoto?"Replace photo":"Upload photo")}
            </label>
          </div>
        </div>
      )}

      {!isAdmin && (
        <div style={card}>
          <h3 style={h}>Organization details</h3>
          <p style={{fontSize:12.5,color:"var(--charcoal-soft)",marginBottom:14}}>Changing your organization name removes any Business Verified badge and you'll need to request verification again.</p>
          <div style={{display:"flex",flexDirection:"column",gap:12}}>
            <div className="fg"><label>Organization / business name</label><input value={name.organizerName} onChange={e=>setName(s=>({...s,organizerName:e.target.value}))}/></div>
            <div className="form-row">
              <div className="fg"><label>Contact name</label><input value={name.contactName} onChange={e=>setName(s=>({...s,contactName:e.target.value}))}/></div>
              <div className="fg"><label>Phone</label><input value={name.phone} onChange={e=>setName(s=>({...s,phone:e.target.value}))}/></div>
            </div>
            <div className="fg">
              <label>About you <span style={{fontWeight:500,textTransform:"none",letterSpacing:0,color:"var(--charcoal-soft)"}}>· shown on your public organizer profile</span></label>
              <textarea rows={6} maxLength={1500} value={name.about}
                placeholder="Tell parents who you are — your experience, training, qualifications, how long you've been running camps, and what your approach is. No links, please."
                onChange={e=>setName(s=>({...s,about:e.target.value}))}
                style={{width:"100%",resize:"vertical",lineHeight:1.6}}/>
              <div style={{fontSize:12,color:"var(--charcoal-soft)",marginTop:4}}>{(name.about||"").length}/1500</div>
            </div>
            <button className="btn btn-sage btn-sm" style={{alignSelf:"flex-start",opacity:busy==="name"?.6:1}} onClick={saveName}>Save details</button>
          </div>
        </div>
      )}

      <div style={card}>
        <h3 style={h}>Change password</h3>
        <p style={{fontSize:13.5,color:"var(--charcoal-soft)",marginBottom:16}}>Signed in as <b>{user.email}</b></p>
        <div style={{display:"flex",flexDirection:"column",gap:12}}>
          <div className="fg"><label>Current password</label><PwInput value={pw.currentPassword} onChange={e=>setPw(s=>({...s,currentPassword:e.target.value}))}/></div>
          <div className="fg"><label>New password · at least 10 characters</label><PwInput value={pw.newPassword} onChange={e=>setPw(s=>({...s,newPassword:e.target.value}))}/></div>
          {pwMsg && <div style={{fontSize:13,padding:"9px 12px",borderRadius:10,color:pwMsg.ok?"var(--sage-deep)":"var(--terracotta-deep)",background:pwMsg.ok?"rgba(122,139,117,.12)":"rgba(201,107,74,.09)"}}>{pwMsg.text}</div>}
          <button className="btn btn-sage btn-sm" style={{alignSelf:"flex-start"}} onClick={changePw}>Update password</button>
        </div>
      </div>

      {!isAdmin && (
        <div style={card}>
          <h3 style={h}>Change login email</h3>
          <p style={{fontSize:13.5,color:"var(--charcoal-soft)",marginBottom:14}}>We'll send a confirmation link to the new address. Your email changes only after you click it.</p>
          <div style={{display:"flex",flexDirection:"column",gap:12}}>
            <div className="fg"><label>New email</label><input type="email" value={email.newEmail} onChange={e=>setEmail(s=>({...s,newEmail:e.target.value}))}/></div>
            <div className="fg"><label>Current password</label><PwInput value={email.password} onChange={e=>setEmail(s=>({...s,password:e.target.value}))}/></div>
            {emailMsg && <div style={{fontSize:13,padding:"9px 12px",borderRadius:10,color:emailMsg.ok?"var(--sage-deep)":"var(--terracotta-deep)",background:emailMsg.ok?"rgba(122,139,117,.12)":"rgba(201,107,74,.09)"}}>{emailMsg.text}</div>}
            <button className="btn btn-sage btn-sm" style={{alignSelf:"flex-start"}} onClick={changeEmail}>Send confirmation link</button>
          </div>
        </div>
      )}

      {!isAdmin && (
        <div style={card}>
          <h3 style={h}>Contact Verified badge</h3>
          <p style={{fontSize:13.5,color:"var(--charcoal-soft)",marginBottom:6,lineHeight:1.6}}>
            {user.phoneVerified
              ? <>Your phone number <b>{user.phone}</b> is verified — the Contact Verified badge shows on your listings. Changing your number removes it.</>
              : <>Verify that <b>{user.phone||"your phone number"}</b> really belongs to you. We'll email three words to your address; when the Bim Kids team calls your listed number, read them out. Once confirmed, the Contact Verified badge appears on your listings.</>}
          </p>
          {phoneMsg && <div style={{fontSize:13,padding:"9px 12px",borderRadius:10,margin:"8px 0",color:phoneMsg.ok?"var(--sage-deep)":"var(--terracotta-deep)",background:phoneMsg.ok?"rgba(122,139,117,.12)":"rgba(201,107,74,.09)"}}>{phoneMsg.text}</div>}
          <div style={{display:"flex",alignItems:"center",gap:12,flexWrap:"wrap"}}>
            <button className="btn btn-sage btn-sm" disabled={user.phoneVerified}
              style={user.phoneVerified?{opacity:.45,cursor:"not-allowed"}:{}}
              onClick={()=>{ if(!user.phoneVerified) requestPhoneVerify(); }}>
              Request phone verification
            </button>
            {user.phoneVerified && <span style={{fontSize:13,fontWeight:700,color:"var(--sage-deep)"}}>✓ Contact Verified — no request needed</span>}
          </div>
        </div>
      )}

      {!isAdmin && (
        <div style={card}>
          <h3 style={h}>Documents & CPR badge</h3>
          <p style={{fontSize:13.5,color:"var(--charcoal-soft)",marginBottom:8,lineHeight:1.6}}>
            Upload a CPR/First Aid certificate to earn the CPR badge once the Bim Kids team confirms the name matches. Documents are kept privately on file — never shown publicly.
          </p>
          <p style={{fontSize:12,color:"var(--charcoal-soft)",marginBottom:14,lineHeight:1.55,fontStyle:"italic"}}>
            Bim Kids is not responsible for verifying the validity or depth of training behind CPR certificates — the badge simply means a certificate was submitted and the name matches.
          </p>
          {docs && docs.length>0 && (
            <div style={{marginBottom:14}}>
              {docs.map(d=>(
                <div key={d.id} style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:10,padding:"9px 0",borderBottom:"1px solid var(--line-soft)",flexWrap:"wrap"}}>
                  <div style={{fontSize:13.5}}>
                    <a onClick={()=>openProtectedFile(`/me/documents/${d.id}/file`).catch(e=>flash(e.message))} style={{color:"var(--sage-deep)",fontWeight:600,cursor:"pointer"}}>{d.label}</a>
                    {d.verified
                      ? <span style={{marginLeft:8,fontSize:10.5,fontWeight:700,color:"var(--sage-deep)",background:"rgba(122,139,117,.14)",padding:"2px 8px",borderRadius:99}}>VERIFIED</span>
                      : <span style={{marginLeft:8,fontSize:10.5,fontWeight:700,color:"var(--charcoal-soft)",background:"var(--sand)",padding:"2px 8px",borderRadius:99}}>UNVERIFIED</span>}
                    <div style={{fontSize:12,color:"var(--charcoal-soft)",marginTop:2}}>{d.originalName||""} · sent {new Date(d.createdAt+"Z").toLocaleDateString()}</div>
                  </div>
                  <button className="icon-btn danger" title={d.verified?"Remove (loses the verified label)":"Remove"} onClick={()=>delDoc(d.id)}><Trash/></button>
                </div>
              ))}
            </div>
          )}
          <div className="fg"><label>Document label</label><input value={docLabel} onChange={e=>{setDocLabel(e.target.value);setDocMsg(null);}} placeholder="e.g. CPR certificate"/></div>
          {docMsg && <div style={{fontSize:13,padding:"9px 12px",borderRadius:10,marginTop:10,color:docMsg.ok?"var(--sage-deep)":"var(--terracotta-deep)",background:docMsg.ok?"rgba(122,139,117,.12)":"rgba(201,107,74,.09)"}}>{docMsg.text}</div>}
          <div style={{display:"flex",gap:10,marginTop:10,flexWrap:"wrap"}}>
            <label className="btn btn-ghost btn-sm" style={{cursor:"pointer"}}>
              <input type="file" accept="application/pdf,image/png,image/jpeg" style={{display:"none"}} onChange={addDoc}/>
              {docBusy?"Uploading…":"Upload document"}
            </label>
          </div>
        </div>
      )}

      {!isAdmin && (
        <div style={{...card,border:"1px solid rgba(201,107,74,.35)"}}>
          <h3 style={{...h,color:"var(--terracotta-deep)"}}>Delete account</h3>
          <p style={{fontSize:13.5,color:"var(--charcoal-soft)",marginBottom:14}}>This permanently removes your account and all your listings. Enter your password and type <b>DELETE</b>, then confirm via the emailed link.</p>
          <div style={{display:"flex",flexDirection:"column",gap:12}}>
            <div className="fg"><label>Password</label><PwInput value={delForm.password} onChange={e=>setDelForm(s=>({...s,password:e.target.value}))}/></div>
            <div className="fg"><label>Type DELETE to confirm</label><input value={delForm.confirm} onChange={e=>setDelForm(s=>({...s,confirm:e.target.value}))} placeholder="DELETE"/></div>
            {delMsg && <div style={{fontSize:13,padding:"9px 12px",borderRadius:10,color:delMsg.ok?"var(--sage-deep)":"var(--terracotta-deep)",background:delMsg.ok?"rgba(122,139,117,.12)":"rgba(201,107,74,.09)"}}>{delMsg.text}</div>}
            <button className="btn btn-sm" style={{alignSelf:"flex-start",background:"var(--terracotta)",color:"#fff",opacity:(delForm.password&&delForm.confirm==="DELETE")?1:.5}} disabled={!(delForm.password&&delForm.confirm==="DELETE")} onClick={requestDelete}>Request account deletion</button>
          </div>
        </div>
      )}
    </div>
  );
};

const DeliveryInbox = () => {
  const [data,setData]=useState(null),[error,setError]=useState("");
  const load=async()=>{try{const [contacts,delivery]=await Promise.all([api("/admin/contact-messages"),api("/admin/email-delivery")]);setData({contacts:contacts.messages,emails:delivery.emails});setError("");}catch(e){setError(e.message);}};
  useEffect(()=>{load();},[]);
  return <section style={{marginTop:28}}><h3>Contact form and email delivery</h3>
    <button className="btn btn-ghost btn-sm" onClick={load}>Refresh</button>{error&&<p>{error}</p>}
    {data&&<><h4 style={{marginTop:16}}>Contact messages</h4>{data.contacts.length===0&&<p>No contact messages yet.</p>}
    {data.contacts.map(c=><div key={c.id} style={{padding:14,borderBottom:"1px solid var(--line)"}}><b>{c.name}</b> · <a href={"mailto:"+c.email}>{c.email}</a><p style={{whiteSpace:"pre-wrap"}}>{c.message}</p></div>)}
    <h4 style={{marginTop:20}}>Recent email delivery</h4>{data.emails.map(e=><div key={e.id} style={{padding:10,borderBottom:"1px solid var(--line)"}}><b>{e.subject}</b><div>{e.recipient} · {e.status}</div>{e.lastError&&<small>{e.lastError}</small>}{e.status!=="sent"&&<button className="btn btn-ghost btn-sm" onClick={async()=>{try{const r=await api(`/admin/email-delivery/${e.id}/retry`,{method:"POST"});await load();if(r.message)setError(r.message);}catch(err){setError(err.message);}}}>Retry delivery</button>}</div>)}</>}
  </section>;
};
const Dashboard = ({user, setUser, onExit, onSignOut, refreshPublic}) => {
  const isAdmin = user.role==="admin";
  const [tab,setTab]=useState(()=>{
    const requested=new URLSearchParams(window.location.search).get("tab");
    const allowed=isAdmin?["camps","leads","accounts","ads","claims","analytics","reviews","messages","reports","log","account"]:["camps","leads","reviews","adminmsgs","account"];
    return allowed.includes(requested)?requested:"camps";
  });
  const [camps,setCamps]=useState(null);   // null = loading
  const [leads,setLeads]=useState(null);
  const [accounts,setAccounts]=useState(null);
  const [adsList,setAdsList]=useState(null);
  const [adPool,setAdPool]=useState(null);
  const [claimsList,setClaimsList]=useState(null);
  const [reportsList,setReportsList]=useState(null);
  const [leadOrg,setLeadOrg]=useState("all");
  const [adminMsgs,setAdminMsgs]=useState(null);   // admin: all threads | organizer: own threads
  const [msgTo,setMsgTo]=useState(null);           // admin: account being messaged
  const [msgBody,setMsgBody]=useState("");
  const [reactivating,setReactivating]=useState(null); // admin: message id being reactivated
  const [reactBody,setReactBody]=useState("");
  const [anRange,setAnRange]=useState("7");            // today | 7 | 30 | custom
  const [anFrom,setAnFrom]=useState(""); const [anTo,setAnTo]=useState("");
  const [anCamp,setAnCamp]=useState("");               // chart filter: "" = all camps
  const [anData,setAnData]=useState(null);
  const [featReqs,setFeatReqs]=useState([]);       // organizer: own; admin: all
  const [myReviews,setMyReviews]=useState([]);     // organizer: reviews on their camps
  const [adminReviews,setAdminReviews]=useState(null);
  const [reviewBans,setReviewBans]=useState([]);
  const [replyDraft,setReplyDraft]=useState({});   // {reviewId: text}
  const [editing,setEditing]=useState(null);
  const [confirmDel,setConfirmDel]=useState(null);
  const [confirmDelAcc,setConfirmDelAcc]=useState(null);
  const [pw,setPw]=useState({currentPassword:"",newPassword:""});
  const [pwMsg,setPwMsg]=useState(null);
  const [toast,setToast]=useState("");
  const [adDays,setAdDays]=useState({});
  const today=new Date().toISOString().slice(0,10);
  const [logRange,setLogRange]=useState({from:today,to:today});
  const [logRows,setLogRows]=useState(null);

  const load=async()=>{
    try{
      const [c,l]=await Promise.all([api("/my/camps"), api("/my/leads")]);
      setCamps(c.camps); setLeads(l.leads);
      if(isAdmin){
        const [a,adz,cl,rp,am]=await Promise.all([api("/admin/accounts"), api("/admin/ads"), api("/admin/claims"), api("/admin/reports"), api("/admin/messages")]);
        setAccounts(a.accounts); setAdsList(adz.ads); setAdPool(adz.pool); setClaimsList(cl.claims); setReportsList(rp.reports); setAdminMsgs(am.messages);
      } else {
        api("/my/admin-messages").then(m=>setAdminMsgs(m.messages)).catch(()=>{});
      }
      api("/my/featured-requests").then(f=>setFeatReqs(f.requests)).catch(()=>{});
      api("/my/reviews").then(r=>setMyReviews(r.reviews)).catch(()=>{});
    }catch(e){ setToast(e.message); }
  };
  React.useEffect(()=>{ load(); },[]);

  const loadLog=async(range)=>{
    const r=range||logRange;
    try{ const d=await api(`/admin/log?from=${r.from}&to=${r.to}`); setLogRows(d.log); }
    catch(e){ flash(e.message); }
  };

  const flash=(m)=>{ setToast(m); setTimeout(()=>setToast(""),2600); };

  const bbToday=()=> new Date(Date.now()-4*3600*1000).toISOString().slice(0,10);
  const anDates=()=>{
    const to=bbToday();
    if(anRange==="today") return {from:to,to};
    if(anRange==="7")  return {from:new Date(Date.parse(to)-6*86400000).toISOString().slice(0,10), to};
    if(anRange==="30") return {from:new Date(Date.parse(to)-29*86400000).toISOString().slice(0,10), to};
    return {from:anFrom||to, to:anTo||to};
  };
  const loadAnalytics=async()=>{
    const {from,to}=anDates();
    try{ const d=await api(`/admin/analytics?from=${from}&to=${to}${anCamp?`&campId=${anCamp}`:""}`); setAnData(d); }
    catch(e){ flash(e.message); }
  };
  React.useEffect(()=>{ if(isAdmin && tab==="analytics") loadAnalytics(); },[tab,anRange,anFrom,anTo,anCamp]);
  const loadAdminReviews=()=>api("/admin/reviews").then(d=>{ setAdminReviews(d.reviews); setReviewBans(d.bans); }).catch(()=>{});
  React.useEffect(()=>{ if(isAdmin && tab==="reviews" && adminReviews===null) loadAdminReviews(); },[tab]);
  const submitReply=async(id)=>{
    const reply=(replyDraft[id]||"").trim(); if(!reply) return;
    try{ await api(`/my/reviews/${id}/reply`,{method:"POST",body:{reply}});
      setReplyDraft(d=>({...d,[id]:undefined}));
      const r=await api("/my/reviews"); setMyReviews(r.reviews);
      flash("Reply posted.");
    }catch(e){ flash(e.message); }
  };
  const modReview=async(id,action)=>{
    try{ await api(`/admin/reviews/${id}`,{method:"PATCH",body:{action}}); loadAdminReviews(); }catch(e){ flash(e.message); }
  };
  const banEmail=async(email)=>{
    try{ await api("/admin/review-bans",{method:"POST",body:{email}}); loadAdminReviews(); flash("Email banned from reviews."); }catch(e){ flash(e.message); }
  };
  const unbanEmail=async(email)=>{
    try{ await api(`/admin/review-bans/${encodeURIComponent(email)}`,{method:"DELETE"}); loadAdminReviews(); }catch(e){ flash(e.message); }
  };
  const requestFeatured=async(c)=>{
    try{ const r=await api(`/my/camps/${c.id}/request-featured`,{method:"POST",body:{}});
      flash(r.message);
      const f=await api("/my/featured-requests"); setFeatReqs(f.requests);
    }catch(e){ flash(e.message); }
  };
  const handleFeatReq=async(fr)=>{
    try{ await api(`/admin/featured-requests/${fr.id}`,{method:"PATCH",body:{}});
      const f=await api("/my/featured-requests"); setFeatReqs(f.requests);
    }catch(e){ flash(e.message); }
  };
  const sendAdminMsg=async()=>{
    if(!msgBody.trim()||!msgTo) return;
    try{ await api("/admin/messages",{method:"POST",body:{userId:msgTo.id, body:msgBody}});
      const am=await api("/admin/messages"); setAdminMsgs(am.messages);
      setMsgTo(null); setMsgBody(""); flash("Message sent to "+(msgTo.organizerName||msgTo.email)+".");
    }catch(e){ flash(e.message); }
  };
  const adminMsgAction=async(m,action,body)=>{
    try{ await api(`/admin/messages/${m.id}`,{method:"PATCH",body:{action,body}});
      const am=await api("/admin/messages"); setAdminMsgs(am.messages);
      setReactivating(null); setReactBody("");
    }catch(e){ flash(e.message); }
  };
  const resolveMyMsg=async(m)=>{
    try{ await api(`/my/admin-messages/${m.id}`,{method:"PATCH",body:{action:"resolve"}});
      const am=await api("/my/admin-messages"); setAdminMsgs(am.messages);
      flash("Marked as resolved — the Bim Kids team has been notified.");
    }catch(e){ flash(e.message); }
  };
  const reportAction=async(rep,action)=>{
    try{ await api(`/admin/reports/${rep.id}`,{method:"PATCH",body:{action}});
      const rp=await api("/admin/reports"); setReportsList(rp.reports);
      flash(action==="delete-photo" ? "Photo deleted and the organizer has been emailed."
        : action==="resolve" ? "Report resolved." : "Report reopened.");
    }catch(e){ flash(e.message); }
  };
  const setPhoneVerified=async(a,val)=>{
    try{ const r=await api(`/admin/accounts/${a.id}`,{method:"PATCH",body:{phoneVerified:val}});
      setAccounts(as=>as.map(x=>x.id===a.id?{...x,...r.account,phoneVerifyCode:null,verificationRequested:false}:x));
      refreshPublic();
      flash(val?"Contact Verified granted — the badge now shows on their listings.":"Contact Verified revoked.");
    }catch(e){ flash(e.message); }
  };
  const setDocVerified=async(doc,val)=>{
    try{ await api(`/admin/documents/${doc.id}`,{method:"PATCH",body:{verified:val}});
      setDocsView(dv=>dv?{...dv,docs:dv.docs.map(d=>d.id===doc.id?{...d,verified:val?1:0}:d)}:dv);
      refreshPublic();
      flash(val?"Document verified — CPR badge applies to their listings.":"Document un-verified.");
    }catch(e){ flash(e.message); }
  };
  const claimAction=async(claim,action)=>{
    try{
      await api(`/admin/claims/${claim.id}`,{method:"PATCH",body:{action}});
      const cl=await api("/admin/claims"); setClaimsList(cl.claims);
      if(action==="approve"){ load(); refreshPublic(); }
      flash(action==="approve"?"Claim approved — an email has been sent.":"Claim rejected.");
    }catch(e){ flash(e.message); }
  };

  const adAction=async(ad,action)=>{
    try{
      const body={action}; if(action==="activate") body.days=Number(adDays[ad.id]||30);
      await api(`/admin/ads/${ad.id}`,{method:"PATCH",body});
      const adz=await api("/admin/ads"); setAdsList(adz.ads); setAdPool(adz.pool);
      refreshPublic();
      flash(action==="activate"?"Ad is now live.":action==="reject"?"Ad rejected.":"Ad ended.");
    }catch(e){ flash(e.message); }
  };
  const adDelete=async(ad)=>{
    try{ await api(`/admin/ads/${ad.id}`,{method:"DELETE"});
      setAdsList(as=>as.filter(x=>x.id!==ad.id)); flash("Ad deleted.");
    }catch(e){ flash(e.message); }
  };

  const toggleLeadDone=async(l)=>{
    const done=!l.doneAt;
    setLeads(ls=>ls.map(x=>x.id===l.id?{...x,doneAt:done?new Date().toISOString():null}:x));
    try{ await api(`/my/leads/${l.id}`,{method:"PATCH",body:{done}}); }
    catch(e){ flash(e.message); setLeads(ls=>ls.map(x=>x.id===l.id?{...x,doneAt:l.doneAt}:x)); }
  };
  const markAllLeadsDone=async()=>{
    const now=new Date().toISOString();
    setLeads(ls=>ls.map(x=>x.doneAt?x:{...x,doneAt:now}));
    try{ await api("/my/leads/mark-all-done",{method:"POST",body:{}}); }
    catch(e){ flash(e.message); }
  };
  const togglePublish=async(c)=>{
    try{ const r=await api(`/my/camps/${c.id}`,{method:"PUT",body:{published:!c.published}});
      setCamps(cs=>cs.map(x=>x.id===c.id?r.camp:x)); refreshPublic();
      flash(r.camp.published ? "Published — the listing is now live." : "Unpublished — the listing is now a draft only you can see.");
    }catch(e){ flash(e.message); }
  };
  const toggleFeat=async(c)=>{
    try{
      const r=await api(`/admin/camps/${c.id}/featured`,{method:"PATCH",body:{featured:!c.featured}});
      setCamps(cs=>cs.map(x=>x.id===c.id?r.camp:x)); refreshPublic();
    }catch(e){ flash(e.message); }
  };
  const save=async(c)=>{
    const r = c.id
      ? await api(`/my/camps/${c.id}`,{method:"PUT",body:c})
      : await api(`/my/camps`,{method:"POST",body:c});
    setCamps(cs=> c.id ? cs.map(x=>x.id===c.id?r.camp:x) : [...cs, r.camp]);
    setEditing(null); refreshPublic(); flash(c.id?"Camp updated.":"Camp added.");
  };
  const del=async(c)=>{
    try{ await api(`/my/camps/${c.id}`,{method:"DELETE"});
      setCamps(cs=>cs.filter(x=>x.id!==c.id)); setConfirmDel(null); refreshPublic(); flash("Listing deleted.");
    }catch(e){ flash(e.message); }
  };
  const setDisabled=async(a,disabled,reason)=>{
    try{ const r=await api(`/admin/accounts/${a.id}`,{method:"PATCH",body:{disabled,reason}});
      setAccounts(as=>as.map(x=>x.id===a.id?{...x,...r.account}:x)); refreshPublic();
      flash(disabled?"Account disabled — they've been emailed & their listings are hidden.":"Account re-enabled.");
    }catch(e){ flash(e.message); }
  };
  const promptDisable=(a)=>{
    if(a.disabled){ setDisabled(a,false); return; }
    const reason=window.prompt(`Disable ${a.organizerName||a.email}?\n\nOptionally give a reason (included in the email to them):`, "");
    if(reason===null) return; // cancelled
    setDisabled(a,true,reason.trim());
  };
  const [docsView,setDocsView]=useState(null); // {account, docs}
  const viewDocs=async(a)=>{
    try{ const d=await api(`/admin/accounts/${a.id}/documents`); setDocsView({account:a, docs:d.documents}); }
    catch(e){ flash(e.message); }
  };
  const delAccount=async(a)=>{
    try{ await api(`/admin/accounts/${a.id}`,{method:"DELETE"});
      setAccounts(as=>as.filter(x=>x.id!==a.id)); setConfirmDelAcc(null); load(); refreshPublic();
      flash("Account and its listings deleted.");
    }catch(e){ flash(e.message); setConfirmDelAcc(null); }
  };
  const changePw=async()=>{
    setPwMsg(null);
    try{ await api("/me/password",{method:"PUT",body:pw});
      setPw({currentPassword:"",newPassword:""}); setPwMsg({ok:true,text:"Password updated."});
    }catch(e){ setPwMsg({ok:false,text:e.message}); }
  };

  const empty=()=>({ ...emptyCamp(), organizer:user.organizerName, lead:user.contactName||user.organizerName });

  return (
    <div className="admin-shell">
      <div className="admin-bar">
        <div className="wrap">
          <div className="logo"><img src="/apple-touch-icon.png" alt="" style={{height:26,width:"auto",borderRadius:6,display:"block"}}/> Bim<b>Kids</b> <span className="abar-email" style={{fontSize:12,fontWeight:500,opacity:.6,marginLeft:8,fontFamily:"Inter"}}>{isAdmin?"Admin Console":"Organizer Dashboard"}</span></div>
          <div style={{display:"flex",gap:10,alignItems:"center"}}>
            <span className="abar-email" style={{fontSize:12.5,opacity:.65}}>{user.email}</span>
            <button className="btn btn-sm" style={{background:"rgba(255,255,255,.12)",color:"#fff"}} onClick={onExit}>View live site</button>
            <button className="btn btn-sm" style={{background:"rgba(255,255,255,.12)",color:"#fff"}} onClick={onSignOut}>Sign out</button>
          </div>
        </div>
      </div>
      <div className="wrap" style={{paddingBottom:60}}>
        <div className="stat-row" style={{marginTop:30}}>
          <div className="stat"><div className="n">{camps? camps.length : "–"}</div><div className="l">{isAdmin?"Total listings":"Your listings"}</div></div>
          <div className="stat"><div className="n" style={{color:"var(--terracotta)"}}>{camps? camps.filter(c=>c.featured).length : "–"}</div><div className="l">Featured</div></div>
          <div className="stat"><div className="n">{leads? leads.length : "–"}</div><div className="l">Enquiries</div></div>
          {isAdmin
            ? <div className="stat"><div className="n">{accounts? accounts.length : "–"}</div><div className="l">Accounts</div></div>
            : <div className="stat"><div className="n">{camps? new Set(camps.map(c=>c.parish)).size : "–"}</div><div className="l">Parishes covered</div></div>}
        </div>

        <div className="admin-tabs">
          <button className={"admin-tab"+(tab==="camps"?" on":"")} onClick={()=>setTab("camps")}>{isAdmin?"All Listings":"My Listings"}</button>
          <button className={"admin-tab"+(tab==="leads"?" on":"")} onClick={()=>setTab("leads")}>Enquiries{leads&&leads.filter(l=>!l.doneAt).length>0 && <span style={{marginLeft:5,background:"var(--terracotta)",color:"#fff",borderRadius:99,padding:"1px 7px",fontSize:11}}>{leads.filter(l=>!l.doneAt).length}</span>}</button>
          {isAdmin && <button className={"admin-tab"+(tab==="accounts"?" on":"")} onClick={()=>setTab("accounts")}>Accounts{accounts&&accounts.filter(a=>a.phoneVerifyCode&&!a.phoneVerified).length>0 && <span style={{marginLeft:5,background:"var(--terracotta)",color:"#fff",borderRadius:99,padding:"1px 7px",fontSize:11}}>☎ {accounts.filter(a=>a.phoneVerifyCode&&!a.phoneVerified).length}</span>}</button>}
          {isAdmin && <button className={"admin-tab"+(tab==="ads"?" on":"")} onClick={()=>setTab("ads")}>Ads{(()=>{const n=(adsList?adsList.filter(a=>a.status==="pending").length:0)+featReqs.filter(f=>f.status==="pending").length; return n>0 && <span style={{marginLeft:5,background:"var(--terracotta)",color:"#fff",borderRadius:99,padding:"1px 7px",fontSize:11}}>{n}</span>;})()}</button>}
          {isAdmin && <button className={"admin-tab"+(tab==="claims"?" on":"")} onClick={()=>setTab("claims")}>Claims{claimsList&&claimsList.filter(c=>c.status==="pending").length>0 && <span style={{marginLeft:5,background:"var(--terracotta)",color:"#fff",borderRadius:99,padding:"1px 7px",fontSize:11}}>{claimsList.filter(c=>c.status==="pending").length}</span>}</button>}
          {!isAdmin && myReviews.length>0 && (
            <button className={"admin-tab"+(tab==="reviews"?" on":"")} onClick={()=>setTab("reviews")}>Reviews{myReviews.filter(r=>!r.reply).length>0 && <span style={{marginLeft:5,background:"var(--sage-deep)",color:"#fff",borderRadius:99,padding:"1px 7px",fontSize:11}}>{myReviews.filter(r=>!r.reply).length}</span>}</button>
          )}
          {!isAdmin && adminMsgs && adminMsgs.length>0 && (
            <button className={"admin-tab"+(tab==="adminmsgs"?" on":"")} onClick={()=>setTab("adminmsgs")}>Admin Messages{adminMsgs.filter(m=>m.status==="open").length>0 && <span style={{marginLeft:5,background:"var(--terracotta)",color:"#fff",borderRadius:99,padding:"1px 7px",fontSize:11}}>{adminMsgs.filter(m=>m.status==="open").length}</span>}</button>
          )}
          {isAdmin && <button className={"admin-tab"+(tab==="analytics"?" on":"")} onClick={()=>setTab("analytics")}>Analytics</button>}
          {isAdmin && <button className={"admin-tab"+(tab==="reviews"?" on":"")} onClick={()=>setTab("reviews")}>Reviews{adminReviews&&adminReviews.filter(r=>r.reportCount>0).length>0 && <span style={{marginLeft:5,background:"var(--terracotta)",color:"#fff",borderRadius:99,padding:"1px 7px",fontSize:11}}>⚑ {adminReviews.filter(r=>r.reportCount>0).length}</span>}</button>}
          {isAdmin && <button className={"admin-tab"+(tab==="messages"?" on":"")} onClick={()=>setTab("messages")}>Messages{adminMsgs&&adminMsgs.filter(m=>m.status==="resolved"&&!m.resolvedSeen).length>0 && <span style={{marginLeft:5,background:"var(--sage-deep)",color:"#fff",borderRadius:99,padding:"1px 7px",fontSize:11}}>{adminMsgs.filter(m=>m.status==="resolved"&&!m.resolvedSeen).length} ✓</span>}</button>}
          {isAdmin && <button className={"admin-tab"+(tab==="reports"?" on":"")} onClick={()=>setTab("reports")}>Reports{reportsList&&reportsList.filter(r=>r.status==="open").length>0 && <span style={{marginLeft:5,background:"var(--terracotta)",color:"#fff",borderRadius:99,padding:"1px 7px",fontSize:11}}>{reportsList.filter(r=>r.status==="open").length}</span>}</button>}
          {isAdmin && <button className={"admin-tab"+(tab==="log"?" on":"")} onClick={()=>{setTab("log"); if(logRows===null) loadLog();}}>Log</button>}
          <button className={"admin-tab"+(tab==="account"?" on":"")} onClick={()=>setTab("account")}>My Account</button>
        </div>

        {toast && <div style={{background:"var(--sage)",color:"#fff",padding:"11px 16px",borderRadius:12,marginBottom:16,fontSize:14,fontWeight:500}}>{toast}</div>}

        {tab==="camps" && (
          camps===null ? <div className="empty">Loading listings…</div> :
          <>
            <div style={{display:"flex",justifyContent:"flex-end",marginBottom:16}}>
              <button className="btn btn-sage btn-sm" onClick={()=>setEditing(empty())}><Plus size={15}/> Add new camp</button>
            </div>
            {camps.length===0 ? (
              <div className="empty"><Compass size={38} color="#A7B5A2"/><h3 style={{margin:"14px 0 6px",fontWeight:700}}>No listings yet</h3><p>Add your first camp — it appears on the live site as soon as you save.</p></div>
            ):(
            <div className="atable">
              <table>
                <thead><tr>{isAdmin && <th style={{width:50}}>Feat.</th>}<th>Camp</th><th className="hide-m">Activity</th><th className="hide-m">Parish</th><th className="hide-m">Ages</th><th className="hide-m">Price</th><th>Status</th><th style={{width:130}}>Actions</th></tr></thead>
                <tbody>
                  {camps.map(c=>(
                    <tr key={c.id}>
                      {isAdmin && (
                        <td>
                          <button className="star-toggle" onClick={()=>toggleFeat(c)} title={c.featured?"Unfeature":"Mark featured"}>
                            <Star size={18} fill={c.featured?"var(--terracotta)":"none"} stroke={c.featured?"none":"#bbb"}/>
                          </button>
                        </td>
                      )}
                      <td><div style={{fontWeight:600,fontFamily:"Plus Jakarta Sans"}}>{c.name}</div><div className="hide-m" style={{fontSize:12.5,color:"var(--charcoal-soft)"}}>{c.organizer}</div></td>
                      <td className="hide-m">{c.category}</td>
                      <td className="hide-m">{c.parish}</td>
                      <td className="hide-m">{c.age[0]}–{c.age[1]}</td>
                      <td className="hide-m">{c.price==null ? "On request" : `$${c.price}`}</td>
                      <td>
                        {!c.published ? <span style={{fontSize:11.5,fontWeight:700,letterSpacing:".05em",textTransform:"uppercase",padding:"3px 9px",borderRadius:99,background:"var(--sand)",color:"var(--charcoal-soft)"}}>Draft</span>
                          : c.ended ? <span className="ended-chip" style={{fontSize:9.5}}>Ended</span>
                          : <span style={{fontSize:11.5,fontWeight:700,letterSpacing:".05em",textTransform:"uppercase",padding:"3px 9px",borderRadius:99,background:"rgba(122,139,117,.15)",color:"var(--sage-deep)"}}>Live</span>}
                        {c.published && (!c.photos||c.photos.length===0) && !c.flyer && <div style={{fontSize:11,color:"var(--charcoal-soft)",marginTop:3}}>no images yet — recommended</div>}
                      </td>
                      <td>
                        <div style={{display:"flex",gap:4,alignItems:"center",flexWrap:"wrap"}}>
                          <button className="btn btn-ghost btn-sm" style={{padding:"6px 10px",fontSize:12}} onClick={()=>togglePublish(c)}>{c.published?"Unpublish":"Publish"}</button>
                          {isAdmin && (
                            <button className="btn btn-ghost btn-sm" style={{padding:"6px 10px",fontSize:12}}
                              onClick={async()=>{ try{ const r=await api(`/admin/camps/${c.id}/reviews-toggle`,{method:"PATCH",body:{off:!c.reviewsOff}}); flash(r.reviewsOff?"Reviews turned OFF for this camp.":"Reviews turned ON."); load(); }catch(e){ flash(e.message); } }}>
                              {c.reviewsOff?"Enable reviews":"Disable reviews"}
                            </button>
                          )}
                          {!isAdmin && !c.featured && (
                            featReqs.some(f=>f.campId===c.id&&f.status==="pending")
                              ? <span style={{fontSize:12,color:"var(--sage-deep)",fontWeight:600,alignSelf:"center"}}>★ Request sent ✓</span>
                              : <button className="btn btn-ghost btn-sm" style={{padding:"6px 10px",fontSize:12}} onClick={()=>requestFeatured(c)}>★ Request Featured</button>
                          )}
                          <button className="icon-btn" onClick={()=>setEditing(c)} title="Edit"><Edit/></button>
                          <button className="icon-btn danger" onClick={()=>setConfirmDel(c)} title="Delete"><Trash/></button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            )}
          </>
        )}

        {tab==="leads" && (
          leads===null ? <div className="empty">Loading enquiries…</div> :
          (()=>{
            const organizers = isAdmin ? [...new Set(leads.map(l=>l.campOrganizer).filter(Boolean))].sort() : [];
            let view = leads;
            if(isAdmin && leadOrg!=="all") view = view.filter(l=>l.campOrganizer===leadOrg);
            const newCount = leads.filter(l=>!l.doneAt).length;
            return (
            <div>
              <div style={{display:"flex",flexWrap:"wrap",gap:10,alignItems:"center",marginBottom:16,justifyContent:"space-between"}}>
                <div style={{fontSize:13.5,color:"var(--charcoal-soft)"}}>{newCount} new · {leads.length} total</div>
                <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}>
                  {isAdmin && organizers.length>0 && (
                    <select value={leadOrg} onChange={e=>setLeadOrg(e.target.value)} style={{padding:"8px 12px",borderRadius:10,border:"1px solid var(--line)",fontSize:13.5,fontFamily:"Inter",background:"var(--pure)"}}>
                      <option value="all">All organizers</option>
                      {organizers.map(o=><option key={o} value={o}>{o}</option>)}
                    </select>
                  )}
                  {newCount>0 && <button className="btn btn-ghost btn-sm" onClick={markAllLeadsDone}>Mark all as done</button>}
                </div>
              </div>
              {view.length? view.map((l)=>(
                <div className="lead-card" key={l.id} style={{opacity:l.doneAt?.6:1}}>
                  <div className="lh">
                    <div>
                      <div style={{fontWeight:700,fontFamily:"Plus Jakarta Sans",fontSize:16}}>
                        {!l.doneAt && <span className="badge-dot"></span>}{l.name}
                        {l.doneAt && <span style={{marginLeft:8,fontSize:11,fontWeight:700,color:"var(--sage-deep)",background:"rgba(122,139,117,.14)",padding:"2px 8px",borderRadius:99}}>DONE</span>}
                      </div>
                      <div style={{fontSize:13,color:"var(--charcoal-soft)",marginTop:3}}>Enquiry about <b>{l.campName}</b>{isAdmin && l.campOrganizer?` · ${l.campOrganizer}`:""}</div>
                    </div>
                    <div style={{fontSize:12.5,color:"var(--charcoal-soft)",textAlign:"right"}}>{new Date(l.createdAt+"Z").toLocaleDateString()}<br/>{new Date(l.createdAt+"Z").toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}</div>
                  </div>
                  <div style={{display:"flex",flexWrap:"wrap",gap:"6px 18px",fontSize:13.5,margin:"8px 0"}}>
                    <span><b style={{color:"var(--charcoal-soft)",fontWeight:500}}>Email:</b> {l.email}</span>
                    {l.phone && <span><b style={{color:"var(--charcoal-soft)",fontWeight:500}}>Phone:</b> {l.phone}</span>}
                    <span><b style={{color:"var(--charcoal-soft)",fontWeight:500}}>Child age:</b> {l.childAge}</span>
                  </div>
                  {l.message && <div style={{background:"var(--white)",border:"1px solid var(--line-soft)",borderRadius:10,padding:"11px 13px",fontSize:13.5,color:"var(--charcoal-soft)",lineHeight:1.5}}>"{l.message}"</div>}
                  <div style={{marginTop:10}}>
                    <button className="btn btn-ghost btn-sm" onClick={()=>toggleLeadDone(l)}>{l.doneAt?"Mark as not done":"Mark as done ✓"}</button>
                  </div>
                </div>
              )):(
                <div className="empty"><Compass size={38} color="#A7B5A2"/><h3 style={{margin:"14px 0 6px",fontWeight:700}}>No enquiries{isAdmin&&leadOrg!=="all"?" for this organizer":" yet"}</h3><p>When a parent requests information about {isAdmin?"a camp":"one of your camps"}, it appears here.</p></div>
              )}
            </div>
            );
          })()
        )}

        {isAdmin && tab==="accounts" && (
          accounts===null ? <div className="empty">Loading accounts…</div> :
          <div className="atable">
            <table>
              <thead><tr><th>Organization</th><th>Verified</th><th>Registered</th><th>Listings</th><th>Docs</th><th>Status</th><th style={{width:170}}>Actions</th></tr></thead>
              <tbody>
                {accounts.map(a=>(
                  <tr key={a.id} style={{opacity:a.disabled?.55:1}}>
                    <td><div style={{fontWeight:600,fontFamily:"Plus Jakarta Sans"}}>{a.organizerName||"—"}</div><div style={{fontSize:12.5,color:"var(--charcoal-soft)"}}>{a.email}</div><div style={{fontSize:12,color:"var(--charcoal-soft)"}}>{a.contactName}{a.phone?` · ${a.phone}`:""}</div></td>
                    <td>
                      {a.role==="admin" ? <span style={{fontWeight:600,color:"var(--sage-deep)"}}>Admin</span>
                        : a.verified ? <span style={{color:"var(--sage-deep)",fontWeight:600}}>✓ Email</span>
                        : <span style={{color:"var(--terracotta-deep)",fontWeight:600}}>Unverified</span>}
                      {a.role!=="admin" && a.phoneVerified && (
                        <div style={{fontSize:12,color:"var(--sage-deep)",fontWeight:600,marginTop:3}}>✓ Phone
                          <a style={{marginLeft:6,fontSize:11,color:"var(--charcoal-soft)",cursor:"pointer",fontWeight:500}} onClick={()=>setPhoneVerified(a,false)}>revoke</a>
                        </div>
                      )}
                      {a.role!=="admin" && !a.phoneVerified && a.phoneVerifyCode && (
                        <div style={{marginTop:5,background:"rgba(201,107,74,.08)",border:"1px solid rgba(201,107,74,.25)",borderRadius:8,padding:"6px 8px"}}>
                          <div style={{fontSize:11,color:"var(--terracotta-deep)",fontWeight:700}}>☎ CALL TO VERIFY</div>
                          <div style={{fontSize:12,marginTop:2}}>{a.phone||"no phone!"}</div>
                          <div style={{fontSize:12,fontWeight:700,marginTop:2}}>code: {a.phoneVerifyCode}</div>
                          <button className="btn btn-sage btn-sm" style={{marginTop:5,padding:"5px 9px",fontSize:11.5}} onClick={()=>setPhoneVerified(a,true)}>They said the words ✓</button>
                        </div>
                      )}
                    </td>
                    <td style={{fontSize:12.5,color:"var(--charcoal-soft)",whiteSpace:"nowrap"}}>{a.createdAt ? new Date(a.createdAt+"Z").toLocaleString(undefined,{year:"numeric",month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"}) : "—"}</td>
                    <td style={{fontSize:12.5}}>
                      {a.camps && a.camps.length
                        ? a.camps.map(c=><div key={c.id} style={{whiteSpace:"nowrap",maxWidth:180,overflow:"hidden",textOverflow:"ellipsis"}}>{c.name}</div>)
                        : <span style={{color:"var(--charcoal-soft)"}}>—</span>}
                    </td>
                    <td>{a.docCount>0 ? <button className="btn btn-ghost btn-sm" onClick={()=>viewDocs(a)}>{a.docCount} doc{a.docCount===1?"":"s"}</button> : <span style={{color:"var(--charcoal-soft)"}}>—</span>}</td>
                    <td>{a.disabled? <span style={{color:"var(--terracotta-deep)",fontWeight:600}}>Disabled</span> : <span style={{color:"var(--sage-deep)",fontWeight:600}}>Active</span>}</td>
                    <td>
                      {a.id!==user.id ? (
                        <div style={{display:"flex",gap:6}}>
                          <button className="btn btn-ghost btn-sm" onClick={()=>promptDisable(a)}>{a.disabled?"Enable":"Disable"}</button>
                          {a.role!=="admin" && <button className="icon-btn" title="Send a private admin message" onClick={()=>{setMsgTo(a);setMsgBody("");}}>✉</button>}
                          <button className="icon-btn danger" title="Delete account" onClick={()=>setConfirmDelAcc(a)}><Trash/></button>
                        </div>
                      ):(<span style={{fontSize:12.5,color:"var(--charcoal-soft)"}}>You</span>)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!isAdmin && tab==="adminmsgs" && (
          adminMsgs===null ? <div className="empty">Loading…</div> :
          <div>
            <p style={{fontSize:13.5,color:"var(--charcoal-soft)",marginBottom:16,lineHeight:1.6}}>
              Notes from the Bim Kids team about your account or listings. Once you've made the requested change, mark the message as resolved — the team will be notified and will check it. You can't reply here; if you need to reach us, use the Contact Us page.
            </p>
            {adminMsgs.map(m=>(
              <div key={m.id} className="lead-card" style={{opacity:m.status==="resolved"?.6:1}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap",marginBottom:8}}>
                  <b style={{fontFamily:"Plus Jakarta Sans",fontSize:15}}>Message from the Bim Kids team</b>
                  {m.status==="resolved"
                    ? <span style={{fontSize:11,fontWeight:700,color:"var(--sage-deep)",background:"rgba(122,139,117,.14)",padding:"2px 9px",borderRadius:99}}>RESOLVED</span>
                    : <span style={{fontSize:11,fontWeight:700,color:"var(--terracotta-deep)",background:"rgba(201,107,74,.1)",padding:"2px 9px",borderRadius:99}}>NEEDS ATTENTION</span>}
                </div>
                {m.history.map((h,i)=>(
                  <div key={i} style={{background:"var(--white)",border:"1px solid var(--line-soft)",borderRadius:10,padding:"11px 13px",fontSize:13.5,lineHeight:1.55,marginBottom:8}}>
                    <div style={{fontSize:11.5,color:"var(--charcoal-soft)",marginBottom:4}}>{new Date(h.at).toLocaleDateString()} · {new Date(h.at).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}</div>
                    {h.body}
                  </div>
                ))}
                {m.status==="open" && <button className="btn btn-sage btn-sm" onClick={()=>resolveMyMsg(m)}>Mark as resolved ✓</button>}
              </div>
            ))}
          </div>
        )}

        {isAdmin && tab==="analytics" && (
          anData===null ? <div className="empty">Loading analytics…</div> :
          (()=>{
            const maxDay = Math.max(1, ...anData.daily.map(d=>d.views));
            const conv=(c)=> c.views ? Math.round(100*c.enquiries/c.views) : 0;
            const delta=(c)=>{
              if(c.prevViews===0 && c.views===0) return <span style={{color:"var(--charcoal-soft)"}}>—</span>;
              if(c.views>=c.prevViews) return <span style={{color:"var(--sage-deep)",fontWeight:700}}>▲ {c.views-c.prevViews}</span>;
              return <span style={{color:"var(--terracotta-deep)",fontWeight:700}}>▼ {c.prevViews-c.views}</span>;
            };
            return (
            <div>
              <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap",marginBottom:6}}>
                {[["today","Today"],["7","7 days"],["30","30 days"],["custom","Custom"]].map(([v,l])=>(
                  <button key={v} className={"btn btn-sm "+(anRange===v?"btn-sage":"btn-ghost")} onClick={()=>setAnRange(v)}>{l}</button>
                ))}
                {anRange==="custom" && <>
                  <input type="date" value={anFrom} onChange={e=>setAnFrom(e.target.value)} style={{padding:"7px 10px",borderRadius:9,border:"1px solid var(--line)",fontFamily:"Inter",fontSize:13}}/>
                  <span style={{color:"var(--charcoal-soft)"}}>to</span>
                  <input type="date" value={anTo} onChange={e=>setAnTo(e.target.value)} style={{padding:"7px 10px",borderRadius:9,border:"1px solid var(--line)",fontFamily:"Inter",fontSize:13}}/>
                </>}
                <span style={{fontSize:12,color:"var(--charcoal-soft)",marginLeft:"auto"}}>{anData.from} → {anData.to} · unique visitors per day · Barbados time</span>
              </div>

              <div style={{background:"var(--pure)",border:"1px solid var(--line)",borderRadius:14,padding:"16px 18px",margin:"12px 0 18px"}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap",marginBottom:10}}>
                  <b style={{fontFamily:"Plus Jakarta Sans",fontSize:15}}>Daily views {anCamp ? "· "+(anData.camps.find(c=>String(c.id)===anCamp)?.name||"") : "· all camps"}</b>
                  <select value={anCamp} onChange={e=>setAnCamp(e.target.value)} style={{padding:"7px 11px",borderRadius:9,border:"1px solid var(--line)",fontFamily:"Inter",fontSize:13,maxWidth:260}}>
                    <option value="">All camps</option>
                    {anData.camps.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                {anData.daily.length===0 ? <div style={{fontSize:13.5,color:"var(--charcoal-soft)",padding:"14px 0"}}>No views recorded in this period yet.</div> : (
                  <div style={{display:"flex",alignItems:"flex-end",gap:3,height:120,overflowX:"auto",paddingTop:6}}>
                    {anData.daily.map(d=>(
                      <div key={d.day} title={`${d.day}: ${d.views}`} style={{flex:"1 0 14px",minWidth:10,display:"flex",flexDirection:"column",alignItems:"center",gap:4}}>
                        <div style={{fontSize:10,color:"var(--charcoal-soft)"}}>{d.views}</div>
                        <div style={{width:"100%",borderRadius:"4px 4px 0 0",background:"var(--sage)",height:Math.max(4,Math.round(100*d.views/maxDay))}}></div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div style={{overflowX:"auto"}}>
              <table className="admin-table">
                <thead><tr><th>Camp</th><th>Views</th><th>vs prev period</th><th>Shares</th><th>Enquiries</th><th>Conversion</th></tr></thead>
                <tbody>
                  {anData.camps.map(c=>(
                    <tr key={c.id}>
                      <td><a href={`/camps/${c.slug}`} target="_blank" rel="noreferrer" style={{color:"var(--sage-deep)",fontWeight:600}}>{c.name}</a></td>
                      <td style={{fontWeight:700}}>{c.views}</td>
                      <td>{delta(c)}</td>
                      <td>{c.shares||0}</td>
                      <td>{c.enquiries}</td>
                      <td>{c.views?conv(c)+"%":"—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>

              <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(240px,1fr))",gap:14,marginTop:18}}>
                <div style={{background:"var(--pure)",border:"1px solid var(--line)",borderRadius:14,padding:"14px 16px"}}>
                  <b style={{fontFamily:"Plus Jakarta Sans",fontSize:14}}>Pages</b>
                  {anData.pages.length===0 ? <div style={{fontSize:13,color:"var(--charcoal-soft)",marginTop:8}}>Nothing yet.</div> :
                    anData.pages.map(p=>(
                      <div key={p.page} style={{display:"flex",justifyContent:"space-between",fontSize:13.5,padding:"6px 0",borderBottom:"1px solid var(--line-soft)"}}>
                        <span style={{textTransform:"capitalize"}}>{p.page}</span><b>{p.views}</b>
                      </div>
                    ))}
                </div>
                <div style={{background:"var(--pure)",border:"1px solid var(--line)",borderRadius:14,padding:"14px 16px"}}>
                  <b style={{fontFamily:"Plus Jakarta Sans",fontSize:14}}>Visitors came from</b>
                  {anData.refs.length===0 ? <div style={{fontSize:13,color:"var(--charcoal-soft)",marginTop:8}}>Nothing yet.</div> :
                    anData.refs.map(r=>(
                      <div key={r.ref} style={{display:"flex",justifyContent:"space-between",fontSize:13.5,padding:"6px 0",borderBottom:"1px solid var(--line-soft)"}}>
                        <span>{r.ref}</span><b>{r.views}</b>
                      </div>
                    ))}
                </div>
              </div>
            </div>
            );
          })()
        )}

        {isAdmin && tab==="messages" && (
          adminMsgs===null ? <div className="empty">Loading…</div> :
          adminMsgs.length===0 ? (
            <div className="empty"><Compass size={38} color="#A7B5A2"/><h3 style={{margin:"14px 0 6px",fontWeight:700}}>No messages yet</h3><p>Send an organizer a private note from the ✉ button on their row in Accounts.</p></div>
          ):(
          <div>
            {adminMsgs.map(m=>(
              <div key={m.id} className="lead-card" style={m.status==="resolved"&&!m.resolvedSeen ? {border:"1px solid var(--sage)",background:"rgba(122,139,117,.06)"} : (m.status==="resolved"?{opacity:.6}:{})}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap",marginBottom:8}}>
                  <div>
                    <b style={{fontFamily:"Plus Jakarta Sans",fontSize:15}}>{m.organizerName||m.email}</b>
                    <span style={{fontSize:12.5,color:"var(--charcoal-soft)",marginLeft:8}}>{m.email}</span>
                  </div>
                  {m.status==="resolved"&&!m.resolvedSeen ? <span style={{fontSize:11,fontWeight:700,color:"#fff",background:"var(--sage-deep)",padding:"2px 9px",borderRadius:99}}>RESOLVED BY ORGANIZER — CHECK IT</span>
                    : m.status==="resolved" ? <span style={{fontSize:11,fontWeight:700,color:"var(--sage-deep)",background:"rgba(122,139,117,.14)",padding:"2px 9px",borderRadius:99}}>RESOLVED</span>
                    : <span style={{fontSize:11,fontWeight:700,color:"var(--terracotta-deep)",background:"rgba(201,107,74,.1)",padding:"2px 9px",borderRadius:99}}>OPEN</span>}
                </div>
                {m.history.map((h,i)=>(
                  <div key={i} style={{background:"var(--white)",border:"1px solid var(--line-soft)",borderRadius:10,padding:"10px 13px",fontSize:13.5,lineHeight:1.55,marginBottom:8}}>
                    <div style={{fontSize:11.5,color:"var(--charcoal-soft)",marginBottom:3}}>{new Date(h.at).toLocaleDateString()} · {new Date(h.at).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}</div>
                    {h.body}
                  </div>
                ))}
                <div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:4}}>
                  {m.status==="resolved"&&!m.resolvedSeen && <button className="btn btn-sage btn-sm" onClick={()=>adminMsgAction(m,"ack")}>Acknowledge ✓</button>}
                  {m.status==="open" && <button className="btn btn-ghost btn-sm" onClick={()=>adminMsgAction(m,"resolve")}>Resolve</button>}
                  {m.status==="resolved" && (reactivating===m.id ? null : <button className="btn btn-ghost btn-sm" onClick={()=>{setReactivating(m.id);setReactBody("");}}>Reactivate…</button>)}
                </div>
                {reactivating===m.id && (
                  <div style={{marginTop:10}}>
                    <textarea rows={2} value={reactBody} onChange={e=>setReactBody(e.target.value.slice(0,2000))} placeholder="What still needs attention?" style={{width:"100%"}}/>
                    <div style={{display:"flex",gap:8,marginTop:6}}>
                      <button className="btn btn-sage btn-sm" style={{opacity:reactBody.trim()?1:.5}} onClick={()=>reactBody.trim()&&adminMsgAction(m,"reactivate",reactBody)}>Reactivate & send</button>
                      <button className="btn btn-ghost btn-sm" onClick={()=>setReactivating(null)}>Cancel</button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
          )
        )}

        {isAdmin && tab==="reports" && (
          reportsList===null ? <div className="empty">Loading reports…</div> :
          reportsList.length===0 ? (
            <div className="empty"><Compass size={38} color="#A7B5A2"/><h3 style={{margin:"14px 0 6px",fontWeight:700}}>No reports</h3><p>When someone reports a listing, it appears here with their reason.</p></div>
          ):(
          <div className="atable">
            <table>
              <thead><tr><th style={{width:110}}>Date</th><th>Camp</th><th>Reason</th><th className="hide-m">Reporter</th><th style={{width:120}}>Status</th></tr></thead>
              <tbody>
                {reportsList.map(r=>(
                  <tr key={r.id} style={{opacity:r.status==="resolved"?.55:1}}>
                    <td style={{fontSize:12.5,whiteSpace:"nowrap"}}>{new Date(r.createdAt+"Z").toLocaleDateString()}</td>
                    <td><a href={`/camps/${r.campSlug}`} target="_blank" rel="noreferrer" style={{color:"var(--sage-deep)",fontWeight:600}}>{r.campName} ↗</a></td>
                    <td style={{fontSize:13.5,lineHeight:1.5}}>
                      {r.reason}
                      {r.photo && <a href={r.photo} target="_blank" rel="noreferrer" style={{display:"block",marginTop:6}}>
                        <img src={r.photo} alt="reported photo" style={{width:72,height:54,objectFit:"cover",borderRadius:8,border:"2px solid var(--terracotta)"}}/>
                      </a>}
                    </td>
                    <td className="hide-m" style={{fontSize:12.5,color:"var(--charcoal-soft)"}}>{r.email||"—"}</td>
                    <td>
                      <div style={{display:"flex",flexDirection:"column",gap:6}}>
                        {r.status==="open" && r.photo && (
                          <button className="btn btn-primary btn-sm" onClick={()=>{ if(window.confirm("Delete this photo from the listing and email the organizer?")) reportAction(r,"delete-photo"); }}>Delete photo</button>
                        )}
                        {r.status==="open"
                          ? <button className="btn btn-ghost btn-sm" onClick={()=>reportAction(r,"resolve")}>Resolve</button>
                          : <button className="btn btn-ghost btn-sm" onClick={()=>reportAction(r,"reopen")}>Reopen</button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )
        )}

        {isAdmin && tab==="log" && (
          <div>
            <div style={{display:"flex",gap:12,alignItems:"flex-end",flexWrap:"wrap",marginBottom:18}}>
              <div className="fg" style={{margin:0}}><label>From</label><input type="date" value={logRange.from} onChange={e=>setLogRange(r=>({...r,from:e.target.value}))}/></div>
              <div className="fg" style={{margin:0}}><label>To</label><input type="date" value={logRange.to} onChange={e=>setLogRange(r=>({...r,to:e.target.value}))}/></div>
              <button className="btn btn-sage btn-sm" onClick={()=>loadLog()}>View log</button>
            </div>
            {logRows===null ? <div className="empty">Choose a date range and press View log.</div> :
             logRows.length===0 ? <div className="empty">No activity recorded in this range.</div> :
             <div style={{border:"1px solid var(--line)",borderRadius:12,overflow:"hidden",fontFamily:"ui-monospace,Menlo,monospace",fontSize:12.5}}>
               {logRows.map(r=>(
                 <div key={r.id} style={{display:"flex",gap:12,padding:"9px 14px",borderBottom:"1px solid var(--line-soft)"}}>
                   <span style={{color:"var(--charcoal-soft)",whiteSpace:"nowrap"}}>{new Date(r.createdAt+"Z").toLocaleString(undefined,{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit"})}</span>
                   <span style={{fontWeight:700,color:r.role==="admin"?"var(--sage-deep)":"var(--charcoal)",whiteSpace:"nowrap"}}>{r.userName}</span>
                   <span style={{color:"var(--charcoal-soft)",whiteSpace:"nowrap"}}>{r.action}</span>
                   <span style={{flex:1}}>{r.details}</span>
                 </div>
               ))}
             </div>}
          </div>
        )}

        {isAdmin && tab==="ads" && featReqs.length>0 && (
          <div style={{background:"var(--pure)",border:"1px solid var(--line)",borderRadius:14,padding:"16px 18px",marginBottom:18}}>
            <b style={{fontFamily:"Plus Jakarta Sans",fontSize:15}}>Featured listing requests</b>
            {featReqs.map(fr=>(
              <div key={fr.id} style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap",padding:"10px 0",borderBottom:"1px solid var(--line-soft)",opacity:fr.status==="handled"?.55:1}}>
                <div style={{fontSize:13.5,lineHeight:1.5}}>
                  <b>{fr.campName}</b> · {fr.organizerName||fr.email}
                  <div style={{fontSize:12.5,color:"var(--charcoal-soft)"}}>{fr.email}{fr.phone?` · ${fr.phone}`:""} · {new Date(fr.createdAt+"Z").toLocaleDateString()}</div>
                </div>
                {fr.status==="pending"
                  ? <button className="btn btn-sage btn-sm" onClick={()=>handleFeatReq(fr)}>Mark handled ✓</button>
                  : <span style={{fontSize:12,fontWeight:700,color:"var(--sage-deep)"}}>HANDLED</span>}
              </div>
            ))}
          </div>
        )}
        {isAdmin && tab==="ads" && (
          adsList===null ? <div className="empty">Loading ads…</div> :
          <div>
            {adPool && (
              <div style={{display:"flex",flexWrap:"wrap",gap:10,marginBottom:16,fontSize:13,color:"var(--charcoal-soft)"}}>
                {["home","search","camp"].map(z=>(
                  <span key={z} style={{background:"var(--pure)",border:"1px solid var(--line)",borderRadius:99,padding:"6px 13px"}}>
                    <b style={{color:"var(--charcoal)"}}>{({home:"Homepage",search:"Search",camp:"Camp pages"})[z]}</b> {adPool[z]}/{adPool.cap} slots used
                  </span>
                ))}
                {adPool.exclusive && <span style={{background:"rgba(201,107,74,.10)",border:"1px solid rgba(201,107,74,.3)",color:"var(--terracotta-deep)",fontWeight:600,borderRadius:99,padding:"6px 13px"}}>Exclusive ad live — all zones taken over</span>}
              </div>
            )}
            {adsList.length===0 ? (
              <div className="empty"><Compass size={38} color="#A7B5A2"/><h3 style={{margin:"14px 0 6px",fontWeight:700}}>No ad submissions yet</h3><p>When a business submits an ad via "Advertise with us", it lands here for your review.</p></div>
            ):(
            <div>
              <p style={{fontSize:13.5,color:"var(--charcoal-soft)",marginBottom:16,lineHeight:1.6}}>
                Review each submission, arrange payment with the advertiser directly, then activate with a duration. Each zone rotates up to 5 active ads; an <b>exclusive</b> ad needs every slot free and takes over all zones.
              </p>
              {adsList.map(ad=>(
                <div className="lead-card" key={ad.id}>
                  <div style={{display:"flex",gap:16,alignItems:"flex-start"}}>
                    <img src={ad.imageUrl} alt="" style={{width:80,height:160,borderRadius:8,border:"1px solid var(--line)",flexShrink:0,objectFit:"cover"}}/>
                    <div style={{flex:1,minWidth:0}}>
                      <div className="lh" style={{marginBottom:0}}>
                        <div style={{minWidth:0}}>
                          <div style={{fontWeight:700,fontFamily:"Plus Jakarta Sans",fontSize:16}}>
                            {ad.businessName}
                            <span style={{marginLeft:10,fontSize:11.5,fontWeight:700,letterSpacing:".06em",textTransform:"uppercase",padding:"3px 9px",borderRadius:99,
                              background: ad.status==="pending"?"rgba(201,107,74,.12)": ad.status==="active"?"rgba(122,139,117,.15)":"var(--sand)",
                              color: ad.status==="pending"?"var(--terracotta-deep)": ad.status==="active"?"var(--sage-deep)":"var(--charcoal-soft)"}}>{ad.status}</span>
                            {ad.exclusive && <span style={{marginLeft:6,fontSize:11.5,fontWeight:700,letterSpacing:".06em",textTransform:"uppercase",padding:"3px 9px",borderRadius:99,background:"rgba(201,107,74,.10)",color:"var(--terracotta-deep)"}}>Exclusive</span>}
                          </div>
                          <div style={{fontSize:13,color:"var(--charcoal-soft)",marginTop:3}}>{ad.contactName||"—"} · {ad.email}{ad.phone?` · ${ad.phone}`:""}</div>
                          <div style={{fontSize:12.5,color:"var(--charcoal-soft)",marginTop:4}}>
                            Zones: {ad.exclusive? "All (exclusive)" : ad.zones.map(z=>({home:"Homepage",search:"Search",camp:"Camp pages"})[z]).join(" · ")}
                          </div>
                          <a href={ad.linkUrl} target="_blank" rel="noopener noreferrer" style={{fontSize:12.5,color:"var(--sage-deep)",wordBreak:"break-all"}}>{ad.linkUrl}</a>
                        </div>
                        <div style={{fontSize:12.5,color:"var(--charcoal-soft)",textAlign:"right",flexShrink:0}}>
                          {ad.status==="active" && ad.endDate ? <>ends {new Date(ad.endDate+"Z").toLocaleDateString()}<br/></> : null}
                          {ad.clicks} click{ad.clicks!==1?"s":""}
                        </div>
                      </div>
                      {ad.notes && <div style={{fontSize:13,color:"var(--charcoal-soft)",margin:"8px 0 2px"}}><b style={{fontWeight:600}}>Notes:</b> {ad.notes}</div>}
                      <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap",marginTop:10}}>
                        {ad.status==="pending" && (
                          <>
                            <select value={adDays[ad.id]||30} onChange={e=>setAdDays(s=>({...s,[ad.id]:e.target.value}))}
                              style={{padding:"8px 12px",borderRadius:10,border:"1px solid var(--line)",fontSize:13.5,fontFamily:"Inter"}}>
                              <option value={30}>30 days</option><option value={60}>60 days</option><option value={90}>90 days</option>
                            </select>
                            <button className="btn btn-sage btn-sm" onClick={()=>adAction(ad,"activate")}>Approve & activate</button>
                            <button className="btn btn-ghost btn-sm" onClick={()=>adAction(ad,"reject")}>Reject</button>
                          </>
                        )}
                        {ad.status==="active" && <button className="btn btn-ghost btn-sm" onClick={()=>adAction(ad,"end")}>End now</button>}
                        {(ad.status==="rejected"||ad.status==="ended") && <>
                          <button className="btn btn-ghost btn-sm" onClick={()=>adAction(ad,"activate")}>Re-activate</button>
                          <button className="icon-btn danger" title="Delete permanently" onClick={()=>adDelete(ad)}><Trash/></button>
                        </>}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            )}
          </div>
        )}

        {isAdmin && tab==="claims" && (
          claimsList===null ? <div className="empty">Loading claims…</div> :
          claimsList.length===0 ? (
            <div className="empty"><Compass size={38} color="#A7B5A2"/><h3 style={{margin:"14px 0 6px",fontWeight:700}}>No claim requests yet</h3><p>When an organizer claims one of your seeded listings, it appears here for review.</p></div>
          ):(
          <div>
            <p style={{fontSize:13.5,color:"var(--charcoal-soft)",marginBottom:16,lineHeight:1.6}}>
              Approve only if you can reasonably confirm this person runs the camp. Approving sends them a secure email link — the listing only transfers once they click it and set a password.
            </p>
            {claimsList.map(cl=>(
              <div className="lead-card" key={cl.id}>
                <div className="lh">
                  <div>
                    <div style={{fontWeight:700,fontFamily:"Plus Jakarta Sans",fontSize:16}}>
                      {cl.name}
                      <span style={{marginLeft:10,fontSize:11.5,fontWeight:700,letterSpacing:".06em",textTransform:"uppercase",padding:"3px 9px",borderRadius:99,
                        background: cl.status==="pending"?"rgba(201,107,74,.12)": cl.status==="completed"?"rgba(122,139,117,.15)":"var(--sand)",
                        color: cl.status==="pending"?"var(--terracotta-deep)": cl.status==="completed"?"var(--sage-deep)":"var(--charcoal-soft)"}}>{cl.status}</span>
                    </div>
                    <div style={{fontSize:13,color:"var(--charcoal-soft)",marginTop:3}}>
                      Claiming <a href={`/camps/${cl.campSlug}`} target="_blank" rel="noreferrer" style={{color:"var(--sage-deep)",fontWeight:600}}>{cl.campName} ↗</a>
                    </div>
                    <div style={{fontSize:13,color:"var(--charcoal-soft)",marginTop:4,display:"flex",alignItems:"center",gap:7,flexWrap:"wrap"}}>
                      <span>Claimant email: <b style={{color:"var(--charcoal)"}}>{cl.email}</b>{cl.phone?` · ${cl.phone}`:""}</span>
                      {cl.emailMatch===true && <span style={{color:"var(--sage-deep)",fontWeight:700}}>✓ matches listing</span>}
                      {cl.emailMatch===false && <span style={{color:"var(--terracotta-deep)",fontWeight:700}}>✗ no match in listing</span>}
                      {cl.emailMatch===null && <span style={{color:"var(--charcoal-soft)"}}>— no email in listing to compare</span>}
                    </div>
                    {cl.listingEmails && cl.listingEmails.length>0 && <div style={{fontSize:12,color:"var(--charcoal-soft)",marginTop:2}}>Listing email(s): {cl.listingEmails.join(", ")}</div>}
                  </div>
                  <div style={{fontSize:12.5,color:"var(--charcoal-soft)",textAlign:"right"}}>{new Date(cl.createdAt+"Z").toLocaleDateString()}</div>
                </div>
                {cl.message && <div style={{background:"var(--white)",border:"1px solid var(--line-soft)",borderRadius:10,padding:"11px 13px",fontSize:13.5,color:"var(--charcoal-soft)",lineHeight:1.5,margin:"8px 0"}}>"{cl.message}"</div>}
                {cl.status==="pending" && (
                  <div style={{display:"flex",gap:8,marginTop:10}}>
                    <button className="btn btn-sage btn-sm" onClick={()=>claimAction(cl,"approve")}>Approve & email link</button>
                    <button className="btn btn-ghost btn-sm" onClick={()=>claimAction(cl,"reject")}>Reject</button>
                  </div>
                )}
                {cl.status==="approved" && <div style={{fontSize:12.5,color:"var(--charcoal-soft)",marginTop:8}}>Waiting for them to click the emailed link and set a password.</div>}
              </div>
            ))}
          </div>
          )
        )}

        {!isAdmin && tab==="reviews" && (
          <div>
            <h3 style={{fontFamily:"Plus Jakarta Sans",fontWeight:700,fontSize:18,marginBottom:4}}>Reviews of your camps</h3>
            <p style={{fontSize:13.5,color:"var(--charcoal-soft)",marginBottom:16}}>You can publicly reply once to each review. Replies show under the review on your listing.</p>
            {myReviews.length===0 ? <div className="empty">No reviews yet.</div> :
              myReviews.map(r=>(
                <div key={r.id} style={{background:"var(--pure)",border:"1px solid var(--line)",borderRadius:14,padding:"16px 18px",marginBottom:14}}>
                  <div style={{display:"flex",alignItems:"center",gap:9,flexWrap:"wrap"}}>
                    <b>{r.displayName}</b>
                    <span style={{fontSize:12.5,color:"var(--charcoal-soft)"}}>· {r.campName} · {new Date((r.createdAt||"").replace(" ","T")+"Z").toLocaleDateString()}</span>
                  </div>
                  {r.body && <p style={{fontSize:14,lineHeight:1.6,marginTop:8,whiteSpace:"pre-wrap"}}>{r.body}</p>}
                  {r.reply ? (
                    <div style={{marginTop:12,marginLeft:14,paddingLeft:14,borderLeft:"3px solid var(--sage)"}}>
                      <div style={{fontSize:12.5,fontWeight:700,color:"var(--sage-deep)",marginBottom:3}}>Your response</div>
                      <p style={{fontSize:13.5,lineHeight:1.55,whiteSpace:"pre-wrap"}}>{r.reply}</p>
                      <a onClick={()=>setReplyDraft(d=>({...d,[r.id]:r.reply}))} style={{fontSize:12,color:"var(--sage-deep)",cursor:"pointer"}}>Edit reply</a>
                    </div>
                  ) : null}
                  {(!r.reply || replyDraft[r.id]!==undefined) && (
                    <div style={{marginTop:10}}>
                      <textarea value={replyDraft[r.id]||""} onChange={e=>setReplyDraft(d=>({...d,[r.id]:e.target.value}))}
                        rows={2} placeholder="Write a public reply…" maxLength={1000}
                        style={{width:"100%",padding:"9px 11px",borderRadius:9,border:"1px solid var(--line)",fontFamily:"Inter",fontSize:13.5,resize:"vertical"}}/>
                      <button className="btn btn-sage btn-sm" style={{marginTop:6}} onClick={()=>submitReply(r.id)}>{r.reply?"Update reply":"Post reply"}</button>
                    </div>
                  )}
                </div>
              ))}
          </div>
        )}

        {isAdmin && tab==="reviews" && (
          adminReviews===null ? <div className="empty">Loading reviews…</div> : (
            <div>
              <div style={{background:"var(--pure)",border:"1px solid var(--line)",borderRadius:14,padding:"14px 16px",marginBottom:18}}>
                <b style={{fontFamily:"Plus Jakarta Sans",fontSize:14}}>Ban an email from reviewing</b>
                <div style={{display:"flex",gap:8,marginTop:8,flexWrap:"wrap"}}>
                  <input id="banEmailInput" type="email" placeholder="email@example.com"
                    style={{flex:1,minWidth:200,padding:"8px 11px",borderRadius:9,border:"1px solid var(--line)",fontFamily:"Inter",fontSize:13.5}}/>
                  <button className="btn btn-ghost btn-sm" onClick={()=>{const el=document.getElementById("banEmailInput"); if(el.value){banEmail(el.value); el.value="";}}}>Ban email</button>
                </div>
                {reviewBans.length>0 && (
                  <div style={{marginTop:10,display:"flex",flexWrap:"wrap",gap:6}}>
                    {reviewBans.map(b=>(
                      <span key={b.email} style={{fontSize:12,background:"var(--sand)",borderRadius:99,padding:"3px 10px",display:"inline-flex",alignItems:"center",gap:6}}>
                        {b.email} <a onClick={()=>unbanEmail(b.email)} style={{cursor:"pointer",color:"var(--terracotta-deep)",fontWeight:700}}>×</a>
                      </span>
                    ))}
                  </div>
                )}
              </div>
              {adminReviews.length===0 ? <div className="empty">No reviews yet.</div> :
                adminReviews.map(r=>(
                  <div key={r.id} style={{background:"var(--pure)",border:"1px solid var(--line)",borderRadius:14,padding:"14px 16px",marginBottom:12,opacity:r.status==="removed"?.55:1}}>
                    <div style={{display:"flex",alignItems:"center",gap:9,flexWrap:"wrap"}}>
                      <b>{r.displayName}</b>
                      <span style={{fontSize:12,color:"var(--charcoal-soft)"}}>· {r.campName}</span>
                      <span style={{fontSize:12,color:"var(--charcoal-soft)"}}>· {r.email}</span>
                      {r.reportCount>0 && <span style={{fontSize:11.5,fontWeight:700,color:"var(--terracotta-deep)"}}>⚑ {r.reportCount} report{r.reportCount!==1?"s":""}</span>}
                      {r.status==="removed" && <span style={{fontSize:11.5,fontWeight:700,color:"var(--charcoal-soft)"}}>REMOVED</span>}
                    </div>
                    {r.body && <p style={{fontSize:13.5,lineHeight:1.55,marginTop:7,whiteSpace:"pre-wrap"}}>{r.body}</p>}
                    {r.reply && <div style={{marginTop:8,marginLeft:12,paddingLeft:12,borderLeft:"3px solid var(--sage)",fontSize:13,color:"var(--charcoal-soft)"}}><b style={{color:"var(--sage-deep)"}}>Reply:</b> {r.reply}</div>}
                    <div style={{display:"flex",gap:8,marginTop:10,flexWrap:"wrap"}}>
                      {r.status==="published"
                        ? <button className="btn btn-ghost btn-sm" onClick={()=>modReview(r.id,"remove")}>Remove</button>
                        : <button className="btn btn-ghost btn-sm" onClick={()=>modReview(r.id,"restore")}>Restore</button>}
                      {r.reportCount>0 && <button className="btn btn-ghost btn-sm" onClick={()=>modReview(r.id,"clearReports")}>Clear reports</button>}
                      <button className="btn btn-ghost btn-sm" onClick={()=>banEmail(r.email)}>Ban this email</button>
                    </div>
                  </div>
                ))}
            </div>
          )
        )}

        {isAdmin && tab==="messages" && <DeliveryInbox/>}
        {tab==="account" && <AccountPanel user={user} setUser={setUser} onSignOut={onSignOut} flash={flash}/>}
      </div>

      {docsView && (
        <div className="overlay" onClick={()=>setDocsView(null)}>
          <div className="modal" onClick={e=>e.stopPropagation()}>
            <div className="modal-head">
              <div><h3>Documents</h3><p>{docsView.account.organizerName||docsView.account.email}</p></div>
              <button className="xbtn" onClick={()=>setDocsView(null)}><X/></button>
            </div>
            <div className="modal-body">
              {docsView.docs.length===0 ? <p style={{color:"var(--charcoal-soft)"}}>No documents on file.</p> :
                docsView.docs.map(d=>(
                  <div key={d.id} style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:10,padding:"10px 0",borderBottom:"1px solid var(--line-soft)",flexWrap:"wrap"}}>
                    <div style={{fontSize:14}}>
                      <b>{d.label}</b>
                      {d.verified ? <span style={{marginLeft:8,fontSize:11,fontWeight:700,color:"var(--sage-deep)",background:"rgba(122,139,117,.14)",padding:"2px 8px",borderRadius:99}}>VERIFIED</span>
                        : <span style={{marginLeft:8,fontSize:11,fontWeight:700,color:"var(--charcoal-soft)",background:"var(--sand)",padding:"2px 8px",borderRadius:99}}>UNVERIFIED</span>}
                      <div style={{fontSize:12,color:"var(--charcoal-soft)"}}>{d.originalName||d.mime} · {new Date(d.createdAt+"Z").toLocaleDateString()}</div>
                    </div>
                    <div style={{display:"flex",gap:6}}>
                      <button className="btn btn-ghost btn-sm" onClick={()=>openProtectedFile(`/admin/documents/${d.id}/file`).catch(e=>flash(e.message))}>View</button>
                      {d.verified
                        ? <button className="btn btn-ghost btn-sm" onClick={()=>setDocVerified(d,false)}>Un-verify</button>
                        : <button className="btn btn-sage btn-sm" onClick={()=>setDocVerified(d,true)}>Verify ✓</button>}
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {msgTo && (
        <div className="overlay" onClick={()=>setMsgTo(null)}>
          <div className="modal" style={{maxWidth:480}} onClick={e=>e.stopPropagation()}>
            <button className="modal-close" onClick={()=>setMsgTo(null)}><X/></button>
            <div className="modal-body">
              <h3 style={{fontWeight:800,fontSize:19,margin:"6px 0 4px"}}>Message {msgTo.organizerName||msgTo.email}</h3>
              <p style={{fontSize:13,color:"var(--charcoal-soft)",marginBottom:14,lineHeight:1.5}}>A private note in their console under "Admin Messages". They can only mark it resolved — they can't reply.</p>
              <textarea rows={5} maxLength={2000} value={msgBody} onChange={e=>setMsgBody(e.target.value.slice(0,2000))} placeholder="e.g. Please update your camp's dates — the flyer says July but the listing says June." style={{width:"100%"}}/>
              <div style={{fontSize:11.5,textAlign:"right",marginTop:4,color:"var(--charcoal-soft)"}}>{2000-msgBody.length} characters left</div>
              <button className="btn btn-sage" style={{width:"100%",justifyContent:"center",marginTop:12,opacity:msgBody.trim()?1:.5}} onClick={sendAdminMsg}>Send message</button>
            </div>
          </div>
        </div>
      )}
      {editing && <CampEditor user={user} initial={editing} isAdmin={isAdmin} onSave={save} onCancel={()=>setEditing(null)}
        onMediaChange={(updated)=>{ setEditing(updated); setCamps(cs=>cs.map(x=>x.id===updated.id?updated:x)); refreshPublic(); }}/>}
      {confirmDel && (
        <div className="overlay" onClick={()=>setConfirmDel(null)}>
          <div className="modal" style={{maxWidth:400}} onClick={e=>e.stopPropagation()}>
            <div className="modal-body" style={{paddingTop:28}}>
              <h3 style={{fontWeight:700,fontSize:19,marginBottom:8}}>Delete this listing?</h3>
              <p style={{color:"var(--charcoal-soft)",marginBottom:20,fontSize:14.5}}><b>{confirmDel.name}</b> will be removed from the live site. This can't be undone.</p>
              <div style={{display:"flex",gap:10}}>
                <button className="btn btn-ghost" style={{flex:1,justifyContent:"center"}} onClick={()=>setConfirmDel(null)}>Cancel</button>
                <button className="btn btn-primary" style={{flex:1,justifyContent:"center"}} onClick={()=>del(confirmDel)}>Delete</button>
              </div>
            </div>
          </div>
        </div>
      )}
      {confirmDelAcc && (
        <div className="overlay" onClick={()=>setConfirmDelAcc(null)}>
          <div className="modal" style={{maxWidth:420}} onClick={e=>e.stopPropagation()}>
            <div className="modal-body" style={{paddingTop:28}}>
              <h3 style={{fontWeight:700,fontSize:19,marginBottom:8}}>Delete this account?</h3>
              <p style={{color:"var(--charcoal-soft)",marginBottom:20,fontSize:14.5}}><b>{confirmDelAcc.organizerName||confirmDelAcc.email}</b> and all {confirmDelAcc.campCount} of their listing{confirmDelAcc.campCount===1?"":"s"} will be permanently removed. If you just want them off the live site, use <b>Disable</b> instead.</p>
              <div style={{display:"flex",gap:10}}>
                <button className="btn btn-ghost" style={{flex:1,justifyContent:"center"}} onClick={()=>setConfirmDelAcc(null)}>Cancel</button>
                <button className="btn btn-primary" style={{flex:1,justifyContent:"center"}} onClick={()=>delAccount(confirmDelAcc)}>Delete permanently</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ---------- STATIC PAGES + ORGANIZER PROFILE ---------- */
const FAQ_ITEMS = [
["What is Bim Kids?","Bim Kids is a guide to kids camps and children\u2019s activities across Barbados. We bring important information into one place so parents can discover programmes, compare options, learn more about organizers, and request further information."],
["Who is Bim Kids for?","Bim Kids is for parents and guardians looking for activities for children in Barbados. Whether you have lived here all your life, recently moved to the island, or are visiting for part of the year, the platform makes it easier to see what is available. The website is free for everyone to browse and use."],
["Is Bim Kids free to use?","Yes. Bim Kids is free for parents, guardians, visitors, and camp organizers. Parents can browse listings, compare camps, and submit inquiries at no charge. Camp organizers can also claim or register their camp listing and manage the information displayed on their profile for free. Any camp fees, deposits, or registration costs are set and collected directly by the individual camp operator."],
["Who can create an account?","Only camp organizers and their authorized representatives need to register for an account. An organizer account allows the camp operator to claim, add, or manage a camp listing, update programme details, and receive inquiries submitted through Bim Kids. Parents do not need to create an account to browse listings or request information."],
["Are there any paid listing options?","Standard camp listings are free. Camp organizers may choose to purchase a Featured Listing, which gives their camp greater visibility and places it nearer the top of relevant search results. Featured placement does not mean that Bim Kids recommends, approves, or guarantees the camp. It is a paid promotional option only. Camp organizers may contact Bim Kids for current Featured Listing rates and availability."],
["Does Bim Kids operate the camps shown on the website?","No. Bim Kids does not own, manage, or operate the camps listed on the platform. Each camp is independently operated and is responsible for its own programme, staff, facilities, pricing, registration, safety procedures, and communication with parents."],
["How can I find a suitable camp for my child?","You can browse and filter camps using details such as: your child\u2019s age, camp dates, location, price, activity type, and full-day or half-day options. Each profile may also include information about the camp organizer, experience, qualifications, facilities, and programme."],
["How do I contact or register with a camp?","Select Contact Organizer on the camp\u2019s profile and complete the short inquiry form. Your request will be recorded by Bim Kids and sent to the selected camp operator. The operator can then contact you directly to answer questions, confirm availability, and explain its registration process. Submitting an inquiry through Bim Kids does not automatically secure a place at the camp."],
["How does Bim Kids verify camps and organizers?","Where a verification label appears, it means that Bim Kids has reviewed the specific information described by that label. This may include: contact details, business information, website or social-media accounts, organizer identity, and submitted qualifications or certifications. A verification label applies only to the particular information stated. Some camps may be listed without completing every available verification step. A listing or verification label does not guarantee the safety, quality, suitability, or performance of a camp."],
["How do I know that the camp information is current?","Camp information is provided by camp organizers or gathered from information they have published. Organizers who claim their listings can update the information directly. We encourage all organizers to keep their profiles current, but dates, prices, availability, locations, and programme details may change. Parents should confirm all important details directly with the camp before making a payment or completing registration. Outdated or incorrect information can be reported to Bim Kids for review."],
];
const FAQPage = () => (
  <div className="wrap" style={{maxWidth:760,padding:"46px 22px 70px"}}>
    <h1 style={{fontFamily:"Plus Jakarta Sans",fontWeight:800,fontSize:30,marginBottom:8}}>Frequently Asked Questions</h1>
    <p style={{color:"var(--charcoal-soft)",marginBottom:28}}>Answers to the questions parents and organizers ask most.</p>
    {FAQ_ITEMS.map(([q,a],i)=>(
      <div key={i} style={{borderTop:"1px solid var(--line-soft)",padding:"20px 0"}}>
        <h3 style={{fontFamily:"Plus Jakarta Sans",fontWeight:700,fontSize:16.5,marginBottom:8}}>{i+1}. {q}</h3>
        <p style={{fontSize:14.5,color:"var(--charcoal-soft)",lineHeight:1.7}}>{a}</p>
      </div>
    ))}
  </div>
);


/* ---------- CONTACT US ---------- */
const ContactPage = () => {
  const [f,setF]=useState({name:"",email:"",message:""});
  const [done,setDone]=useState(""); const [err,setErr]=useState(null); const [busy,setBusy]=useState(false);
  const set=(k,v)=>{ setF(s=>({...s,[k]:v})); setErr(null); };
  const submit=async()=>{
    if(busy) return;
    if(!f.name.trim() || !f.email.trim() || !f.message.trim()){ setErr("Please fill in your name, email and message."); return; }
    if(/\bhttps?:\/\/|\bwww\./i.test(f.message+" "+f.name)){ setErr("Links aren't allowed in the contact form — please describe your question in plain text."); return; }
    const bad=findBanned(f.name,f.message);
    if(bad.length){ setErr(<BannedErr words={bad}/>); return; }
    setBusy(true);
    try{ const r=await api("/contact",{method:"POST",body:f}); setDone(r.message);
      try{ if(typeof gtag==="function") gtag("event","contact"); }catch(e){} }
    catch(e){ setErr(e.message); }
    setBusy(false);
  };
  return (
    <div className="wrap" style={{maxWidth:560,padding:"46px 22px 80px"}}>
      <h1 style={{fontFamily:"Plus Jakarta Sans",fontWeight:800,fontSize:30,letterSpacing:"-.02em",marginBottom:8}}>Contact us</h1>
      {done ? (
        <div style={{background:"var(--pure)",border:"1px solid var(--line)",borderRadius:"var(--r)",padding:"34px 26px",textAlign:"center",marginTop:18}}>
          <div style={{width:54,height:54,borderRadius:"50%",background:"rgba(122,139,117,.15)",display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 14px"}}><Check size={25} c="#5E6E59"/></div>
          <h3 style={{fontWeight:700,fontSize:19,marginBottom:8}}>Message sent</h3>
          <p style={{color:"var(--charcoal-soft)",fontSize:14.5,lineHeight:1.6}}>{done}</p>
        </div>
      ):(
        <>
          <p style={{fontSize:15,color:"var(--charcoal-soft)",lineHeight:1.65,marginBottom:22}}>
            Questions, corrections, or anything else — send us a note and we'll reply by email. A copy goes to your inbox too.
          </p>
          <div style={{display:"flex",flexDirection:"column",gap:14}}>
            <div className="fg"><label>Your name *</label><input value={f.name} onChange={e=>set("name",e.target.value.slice(0,200))}/></div>
            <div className="fg"><label>Your email *</label><input type="email" value={f.email} onChange={e=>set("email",e.target.value.slice(0,200))}/></div>
            <div className="fg"><label>Message *</label>
              <textarea rows={6} maxLength={2000} value={f.message} onChange={e=>set("message",e.target.value.slice(0,2000))} placeholder="How can we help? (no links, please)"/>
              <div style={{fontSize:11.5,textAlign:"right",marginTop:4,color:2000-f.message.length<100?"var(--terracotta-deep)":"var(--charcoal-soft)"}}>{2000-f.message.length} characters left</div>
            </div>
            {err && <div style={{fontSize:13,color:"var(--terracotta-deep)",background:"rgba(201,107,74,.09)",border:"1px solid rgba(201,107,74,.25)",padding:"10px 13px",borderRadius:10}}>{err}</div>}
            <button className="btn btn-primary" style={{justifyContent:"center",opacity:(f.name&&f.email&&f.message&&!busy)?1:.55}} onClick={submit}>{busy?"Sending…":"Send message"}</button>
          </div>
        </>
      )}
    </div>
  );
};

/* ---------- LEGAL PAGES (Terms of Use, Privacy Policy) ---------- */
const LegalPage = ({doc}) => (
  <div className="wrap" style={{maxWidth:820,padding:"46px 22px 80px"}}>
    <h1 style={{fontFamily:"Plus Jakarta Sans",fontWeight:800,fontSize:30,letterSpacing:"-.02em",marginBottom:6}}>{doc.title}</h1>
    <div style={{fontSize:13.5,color:"var(--charcoal-soft)",marginBottom:26}}>Effective Date: {doc.effective} · Last Updated: {doc.updated}</div>
    {doc.intro && doc.intro.map((p,i)=><p key={"i"+i} style={{fontSize:15,color:"var(--charcoal-soft)",lineHeight:1.7,marginBottom:14}}>{p}</p>)}
    {doc.sections.map((sec,i)=>(
      <div key={i} style={{marginTop:24}}>
        <h2 style={{fontFamily:"Plus Jakarta Sans",fontWeight:700,fontSize:18,marginBottom:10}}>{sec.h}</h2>
        {sec.p && sec.p.map((p,j)=><p key={j} style={{fontSize:14.5,color:"var(--charcoal-soft)",lineHeight:1.7,marginBottom:10}}>{p}</p>)}
        {sec.list && <ul style={{margin:"2px 0 12px 20px",padding:0}}>{sec.list.map((li,j)=><li key={j} style={{fontSize:14.5,color:"var(--charcoal-soft)",lineHeight:1.6,marginBottom:5}}>{li}</li>)}</ul>}
      </div>
    ))}
  </div>
);

const TERMS_DOC = {
  title:"Terms of Use", effective:"13 July 2026", updated:"13 July 2026",
  intro:[
    'Welcome to Bim Kids ("Bim Kids", "we", "our", or "us"). These Terms of Use govern your access to and use of www.bimkids.net and any related services provided through the website.',
    "By accessing or using Bim Kids, you agree to be bound by these Terms of Use. If you do not agree, please do not use the website."
  ],
  sections:[
    {h:"1. About Bim Kids", p:[
      "Bim Kids is an online platform that helps users discover, compare, and connect with summer camps and children's activities across Barbados.",
      "Bim Kids is an information and lead-generation platform only. We do not own, operate, supervise, or manage the camps or activity providers listed on the website."]},
    {h:"2. Eligibility", p:["You must be at least 18 years of age to:"], list:[
      "Submit enquiries","Create an account","Register or manage a camp listing","Submit content to the website"],
      },
    {h:"", p:["Parents and guardians may use the website to search for activities on behalf of children."]},
    {h:"3. Accounts", p:["Camp organizers may create an account to claim or manage their listings.","You agree to:"], list:[
      "Provide accurate information","Keep your login details secure","Notify us of any unauthorized access","Keep your listing information up to date"]},
    {h:"", p:["You are responsible for all activity carried out under your account."]},
    {h:"4. Camp Listings", p:[
      "Camp organizers are responsible for ensuring that all information published on their listings is accurate, complete, and up to date.",
      "This includes, but is not limited to:"], list:[
      "Dates","Prices","Locations","Age ranges","Programme descriptions","Contact information","Qualifications","Certifications","Images","Registration requirements"]},
    {h:"", p:["Bim Kids reserves the right to edit, suspend, reject, or remove listings that are inaccurate, misleading, offensive, unlawful, or inconsistent with the purpose of the platform."]},
    {h:"5. Featured Listings", p:[
      "Standard listings are currently provided free of charge.",
      "Camp organizers may purchase Featured Listings or other promotional opportunities offered by Bim Kids.",
      "Featured Listings are paid advertisements that increase visibility within search results or other promotional areas.",
      "A Featured Listing does not indicate endorsement, recommendation, accreditation, or approval by Bim Kids."]},
    {h:"6. Requesting Information", p:["Users may submit enquiries through Bim Kids.","By submitting an enquiry you authorize Bim Kids to:"], list:[
      "Record the enquiry","Forward the enquiry to the selected camp","Contact you regarding your enquiry if necessary"]},
    {h:"", p:["Submitting an enquiry does not:"], list:[
      "Reserve a place","Confirm availability","Create a contract with a camp","Guarantee admission"]},
    {h:"", p:["Any agreement relating to attendance or payment is solely between the user and the camp operator."]},
    {h:"7. Verification", p:["Where verification badges appear, they indicate that Bim Kids has reviewed the specific information described by the badge.","Verification does not guarantee:"], list:[
      "Safety","Suitability","Staff qualifications","Programme quality","Insurance","Licensing","Regulatory compliance"]},
    {h:"", p:["Users remain responsible for making their own enquiries before enrolling a child."]},
    {h:"8. No Endorsement", p:[
      "The inclusion of a camp or activity provider on Bim Kids, its position within search results, or the presence of a verification badge should not be interpreted as a recommendation, endorsement, approval, accreditation, or guarantee by Bim Kids.",
      "Users are encouraged to make their own enquiries, ask questions, review policies, and determine whether a programme is appropriate for their child before registering or making any payment."]},
    {h:"9. User Conduct", p:["You agree not to:"], list:[
      "Submit false information","Impersonate another person","Upload malicious software","Attempt unauthorized access","Scrape or copy large portions of the website","Use automated bots without permission","Interfere with the operation of the website","Publish unlawful, defamatory, abusive, discriminatory, or offensive content"]},
    {h:"10. Intellectual Property", p:["Unless otherwise stated, all content on Bim Kids, including:"], list:[
      "Branding","Logos","Website design","Layout","Graphics","Text","Icons","Software","Databases"]},
    {h:"", p:[
      "is owned by or licensed to Bim Kids and is protected by applicable intellectual property laws.",
      "Camp operators retain ownership of content they submit but grant Bim Kids a non-exclusive, worldwide, royalty-free licence to display, reproduce, adapt, and promote that content in connection with operating and marketing the platform."]},
    {h:"11. Reviews and User Content", p:["Where reviews or comments are permitted, users agree that submissions will be:"], list:[
      "Honest","Respectful","Based on genuine experiences"]},
    {h:"", p:["Bim Kids reserves the right to moderate, edit, or remove content that breaches these Terms or applicable law."]},
    {h:"12. Third-Party Links", p:[
      "The website may contain links to third-party websites and social media pages.",
      "Bim Kids is not responsible for the content, availability, privacy practices, or services provided by third parties."]},
    {h:"13. Disclaimer", p:[
      "While we aim to provide accurate and current information, Bim Kids cannot guarantee that all listings are complete, accurate, or up to date.",
      "Camp information may change without notice.",
      "Users should independently confirm:"], list:[
      "Availability","Prices","Dates","Programme details","Facilities","Policies"]},
    {h:"", p:["before making any booking or payment."]},
    {h:"14. Limitation of Liability", p:["To the fullest extent permitted by law, Bim Kids shall not be liable for any direct, indirect, incidental, consequential, or special loss arising from:"], list:[
      "Attendance at a camp","Injuries","Illness","Property damage","Cancellation","Programme changes","Financial loss","Acts or omissions of camp operators","Reliance on information published by third parties"]},
    {h:"", p:["Participation in any programme is entirely at the user's own discretion and risk."]},
    {h:"15. No Agency Relationship", p:[
      "Bim Kids acts solely as an independent information and lead-generation platform.",
      "Nothing on this website creates any agency, partnership, joint venture, employment, franchise, or representative relationship between Bim Kids and any camp, activity provider, organizer, user, or other person.",
      "Camp operators remain solely responsible for the operation of their programmes, including registration, staffing, supervision, safeguarding, health and safety, insurance, facilities, communications, payments, cancellations, and compliance with all applicable laws and regulations.",
      "Users enter into any agreement for attendance or payment directly with the camp operator. Bim Kids is not a party to those agreements and accepts no responsibility for their performance."]},
    {h:"16. Indemnity", p:["You agree to indemnify and hold harmless Bim Kids, its owners, employees, contractors, and affiliates against claims, damages, liabilities, expenses, and legal costs arising from:"], list:[
      "Your use of the website","Your submitted content","Your breach of these Terms","Your violation of applicable laws"]},
    {h:"17. Suspension or Termination", p:["Bim Kids may suspend or terminate access to the website or remove listings where a user:"], list:[
      "Breaches these Terms","Provides false information","Misuses the platform","Engages in fraudulent activity","Risks harm to users or the platform"]},
    {h:"18. Privacy", p:["Your use of Bim Kids is also governed by our Privacy Policy.","Please read the Privacy Policy to understand how personal information is collected and used."]},
    {h:"19. Availability", p:["We aim to keep the website available at all times but do not guarantee uninterrupted access.","We may suspend the website for:"], list:[
      "Maintenance","Security updates","Technical issues","Improvements"]},
    {h:"", p:["without prior notice."]},
    {h:"20. Changes to These Terms", p:[
      "We may update these Terms from time to time.",
      "Updated versions will be published on this page with a revised effective date.",
      "Continued use of the website after changes have been published constitutes acceptance of the revised Terms."]},
    {h:"21. Governing Law", p:[
      "These Terms shall be governed by and interpreted in accordance with the laws of Barbados.",
      "Any dispute arising from these Terms or the use of Bim Kids shall be subject to the exclusive jurisdiction of the courts of Barbados."]},
    {h:"22. Contact Us", p:["Bim Kids","Website: www.bimkids.net","Email: hello@bimkids.net"]},
    {h:"23. Acceptance", p:["By accessing or using Bim Kids, you acknowledge that you have read, understood, and agree to be bound by these Terms of Use."]}
  ]
};

const PRIVACY_DOC = {
  title:"Privacy Policy", effective:"13 July 2026", updated:"13 July 2026",
  intro:[],
  sections:[
    {h:"1. Overview", p:["Bim Kids ('we', 'our', 'us') respects your privacy. This Privacy Policy explains how we collect, use, store and protect personal information when you use www.bimkids.net."]},
    {h:"2. Information We Collect", p:["We may collect your name, email address, telephone number, enquiry details, information relating to a camp enquiry, newsletter subscriptions, organizer information, and technical information such as IP address, browser type and website usage."]},
    {h:"3. Children's Information", p:["Bim Kids is designed for adults. We only collect limited information about children where provided by a parent or guardian, such as age or age range, to help process enquiries. Please do not submit sensitive information about a child."]},
    {h:"4. How We Use Information", p:["We use your information to operate the website, respond to enquiries, send enquiries to selected camp organizers, improve the platform, provide newsletters where requested, verify organizer information and comply with legal obligations."]},
    {h:"5. Sharing Information", p:["When you submit an enquiry, the information you provide will be shared with the selected camp organizer. We may also share information with trusted service providers who help operate the website. We do not sell your personal information."]},
    {h:"6. Verification", p:["Verification badges indicate only that specific information has been submitted or reviewed. They are not a recommendation, endorsement or guarantee of any camp or organizer."]},
    {h:"7. Cookies", p:["We use cookies and similar technologies to improve website functionality, remember preferences and measure website performance. You can manage cookies through your browser settings."]},
    {h:"8. Security", p:["We use reasonable technical and organisational measures to protect your personal information. However, no online service can guarantee absolute security."]},
    {h:"9. Data Retention", p:["We retain information only for as long as reasonably necessary to operate the platform, comply with legal obligations and resolve disputes."]},
    {h:"10. Your Rights", p:["Subject to applicable law, you may request access to, correction of or deletion of your personal information, withdraw consent where applicable, or contact us with any privacy concerns."]},
    {h:"11. Third-Party Links", p:["Bim Kids may link to third-party websites. We are not responsible for their content or privacy practices."]},
    {h:"12. Changes", p:["We may update this Privacy Policy from time to time. The latest version will always be published on this page with the updated date."]}
  ]
};

const AboutPage = () => (
  <div className="wrap" style={{maxWidth:720,padding:"46px 22px 70px"}}>
    <h1 style={{fontFamily:"Plus Jakarta Sans",fontWeight:800,fontSize:30,marginBottom:20}}>About Bim Kids</h1>
    {["Bim Kids was created by Tiffany and Adam Taylor, local parents of two young children in Barbados, who understood how difficult it can be to find reliable information about kids camps and children\u2019s activities.",
      "Details are often scattered across social media, WhatsApp, flyers, and word of mouth, making it hard for parents to compare options or know who is behind each programme. For families who are new to Barbados or spending part of the year here, finding that information can be even more difficult.",
      "We built Bim Kids to make the process easier for families across the island.",
      "Our goal is to give parents one trusted place to discover camps, compare important information, learn more about organizers, and request details directly through the platform.",
      "Bim Kids is designed around trust, convenience, and informed choice, helping both long-established local families and those getting to know Barbados feel more confident about the opportunities they select for their children."
    ].map((p,i)=><p key={i} style={{fontSize:15.5,color:"var(--charcoal-soft)",lineHeight:1.75,marginBottom:16}}>{p}</p>)}
  </div>
);

const OrganizerProfile = ({orgId, openCamp, back}) => {
  const [data,setData]=useState(null); const [err,setErr]=useState("");
  useEffect(()=>{ setData(null); setErr("");
    api(`/organizers/${orgId}`).then(setData).catch(e=>setErr(e.message)); },[orgId]);
  if(err) return <div className="empty" style={{padding:"110px 20px"}}><h3 style={{fontWeight:700}}>Organizer not found</h3><button className="btn btn-sage" style={{marginTop:14}} onClick={back}>Browse camps</button></div>;
  if(!data) return <div className="empty" style={{padding:"110px 20px"}}>Loading…</div>;
  const o=data.organizer;
  const who=o.contactName||o.organizerName;
  const initials=(who||"?").split(" ").filter(Boolean).map(w=>w[0]).slice(0,2).join("").toUpperCase();
  return (
    <div className="wrap" style={{maxWidth:900,padding:"42px 22px 70px"}}>
      <a className="back-link" onClick={back}><Back size={15}/> Back to camps</a>
      <div style={{display:"flex",gap:20,alignItems:"center",flexWrap:"wrap",margin:"18px 0 8px"}}>
        {o.profilePhoto
          ? <img src={o.profilePhoto} alt={who} style={{width:96,height:96,borderRadius:"50%",objectFit:"cover",border:"1px solid var(--line)"}}/>
          : <div style={{width:96,height:96,borderRadius:"50%",background:"var(--sage)",color:"#fff",display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"Plus Jakarta Sans",fontWeight:800,fontSize:30}}>{initials}</div>}
        <div>
          <h1 style={{fontFamily:"Plus Jakarta Sans",fontWeight:800,fontSize:27}}>{who}</h1>
          <div style={{fontSize:14.5,color:"var(--charcoal-soft)",marginTop:4}}>
            Lead organizer{o.organizerName && o.organizerName!==who ? <> · {o.organizerName}</> : null}
          </div>
          <div style={{fontSize:13.5,color:"var(--charcoal-soft)",marginTop:2}}>
            On Bim Kids since {new Date(o.memberSince+"Z").toLocaleDateString(undefined,{month:"long",year:"numeric"})}
          </div>
          {o.badges && (o.badges.contact||o.badges.firstaid) && (
            <div style={{display:"flex",flexWrap:"wrap",gap:8,marginTop:10}}>
              {o.badges.contact && <span className="tbadge verified"><Check c="#5E6E59"/> Contact Verified</span>}
              {o.badges.firstaid && <span className="tbadge submitted"><Compass size={12} color="#8a8780"/> CPR Certificate Submitted</span>}
            </div>
          )}
        </div>
      </div>
      {o.about && (
        <>
          <h2 style={{fontFamily:"Plus Jakarta Sans",fontWeight:700,fontSize:19,margin:"26px 0 10px"}}>About {who}</h2>
          {o.about.split(/\n+/).map(s=>s.trim()).filter(Boolean).map((p,i)=>(
            <p key={i} style={{fontSize:15.5,color:"var(--charcoal-soft)",lineHeight:1.75,marginBottom:12}}>{p}</p>
          ))}
        </>
      )}
      <h2 style={{fontFamily:"Plus Jakarta Sans",fontWeight:700,fontSize:19,margin:"26px 0 14px"}}>Camps by {o.organizerName||who}</h2>
      {data.camps.length
        ? <div className="grid">{data.camps.map(c=><CampCard key={c.id} camp={c} onOpen={openCamp}/>)}</div>
        : <p style={{color:"var(--charcoal-soft)"}}>No published listings right now.</p>}
    </div>
  );
};

/* ---------- FOOTER ---------- */
const Footer = ({go}) => (
  <footer>
    <div className="wrap">
      <div className="foot-grid">
        <div>
          <div className="logo"><Compass color="#A7B5A2"/> Bim<b>Kids</b></div>
          <p className="disclaimer">Bim Kids helps parents in Barbados find clearer, comparable information about camps and children's activities. We don't guarantee the safety, quality or suitability of any provider — always contact organizers directly and use your own judgment.</p>
        </div>
        <div><h5>Explore</h5><ul>
          <li><a onClick={()=>go("browse")}>Browse camps</a></li>
          <li><a onClick={()=>go("home","how")}>How it works</a></li>
          <li><a onClick={()=>go("home","trust")}>Trust & safety</a></li>
        </ul></div>
        <div><h5>Organizers</h5><ul>
          <li><a onClick={()=>go("account","",{mode:"register"})}>List your camp</a></li>
          <li><a onClick={()=>go("account")}>Organizer sign in</a></li>
          <li><a onClick={()=>go("home","trust")}>Verification</a></li>
        </ul></div>
        <div><h5>Bim Kids</h5><ul>
          <li><a onClick={()=>go("home")}>Home</a></li>
          <li><a onClick={()=>go("about")}>About Bim Kids</a></li>
          <li><a onClick={()=>go("faq")}>FAQ</a></li>
          <li><a onClick={()=>go("advertise")}>Advertise with us</a></li>
          <li><a onClick={()=>go("contact")}>Contact Us</a></li>
          <li><a onClick={()=>go("terms")}>Terms of Use</a></li>
          <li><a onClick={()=>go("privacy")}>Privacy Policy</a></li>
        </ul></div>
      </div>
      <div className="foot-bottom">
        <span>© 2026 Bim Kids · Barbados</span>
        <span>Discover. Compare. Choose with confidence.</span>
      </div>
    </div>
  </footer>
);

/* ---------- APP ---------- */
const browseUrl = (state) => {
  const params=new URLSearchParams();
  for(const [k,v] of Object.entries(state)) {
    if(k==="onlyCurrent") { if(v===false) params.set(k,"false"); }
    else if(Array.isArray(v)?v.length:v) params.set(k,Array.isArray(v)?v.join("|"):v);
  }
  return "/browse"+(params.size?"?"+params.toString():"");
};
const readBrowseState = () => {
  const p=new URLSearchParams(window.location.search), state={};
  for(const k of ["q","price","dFrom","dTo"]) if(p.get(k)) state[k]=p.get(k);
  for(const k of ["ages","acts","pars","seasons"]) if(p.get(k)) state[k]=p.get(k).split("|");
  state.onlyCurrent=p.get("onlyCurrent")!=="false";
  return state;
};
function App(){
  /* URL → initial view: /camps/<slug>, /organizers/<id>, /faq, /about, /browse */
  const parsePath = (p) => {
    if (p.startsWith("/camps/")) return { view:"camp", slug:p.slice(7).replace(/\/+$/,"") };
    if (p.startsWith("/organizers/")) return { view:"organizer", orgId:Number(p.slice(12)) };
    if (p === "/browse") {
      const q = new URLSearchParams(window.location.search).get("q") || "";
      return q ? { view:"browse", browseQ:q } : { view:"browse" };
    }
    if (p === "/faq") return { view:"faq" };
    if (p === "/about") return { view:"about" };
    if (p === "/terms") return { view:"terms" };
    if (p === "/contact") return { view:"contact" };
    if (p === "/privacy") return { view:"privacy" };
    if (p === "/account") return { view:"account" };
    return { view:p==="/"?"home":"notfound" };
  };
  const init = parsePath(window.location.pathname);
  const [view,setView]=useState(init.view);
  // Analytics: page views (deduped per day server-side) + the arrival referrer once.
  React.useEffect(()=>{
    if(["home","browse","faq","about","contact","terms","privacy","account"].includes(view)) track([{kind:"page", target:view}]);
  },[view]);
  React.useEffect(()=>{
    let ref="direct";
    try{ if(document.referrer){ const u=new URL(document.referrer); if(u.host && u.host!==window.location.host) ref=u.host.replace(/^www\./,""); else return; } }catch(e){}
    track([{kind:"ref", target:ref}]);
  },[]);
  const [selected,setSelected]=useState(null);      // camp id
  const [pendingSlug,setPendingSlug]=useState(init.slug||null);

  const [orgId,setOrgId]=useState(init.orgId||null);
  const [browseInit,setBrowseInit]=useState(window.location.pathname==="/browse" ? readBrowseState() : null);
  const [browseVersion,setBrowseVersion]=useState(0);
  const [reauth,setReauth]=useState(false);
  const [authMode,setAuthMode]=useState("login");
  const [camps,setCamps]=useState(null);
  const [loadErr,setLoadErr]=useState("");
  const [campErr,setCampErr]=useState("");
  const [reqCamp,setReqCamp]=useState(null);
  const [showAdvertise,setShowAdvertise]=useState(false);
  const [user,setUser]=useState(session.get()?.user || null);

  const loadCamps=async()=>{
    try{ const d=await api("/camps?includeEnded=1"); setCamps(d.camps); setLoadErr(""); return d.camps; }
    catch(e){ setCamps([]); setLoadErr("We couldn't load camps right now. Please refresh to try again."); return []; }
  };
  useEffect(()=>{
    loadCamps().then(list=>{
      if(pendingSlug){
        const c = list.find(x=>x.slug===pendingSlug);
        if(c) setSelected(c.id);
        else setCampErr("That camp couldn't be found — it may have been unpublished or removed.");
        setPendingSlug(null);
      }
    });
    if(session.get()) api("/me").then(d=>setUser(d.user)).catch(()=>{ session.clear(); setUser(null); });
    const onPop=()=>{
      const p = parsePath(window.location.pathname);
      setCampErr("");
      if(p.view==="camp"){ setPendingSlug(null);
        setCamps(cs=>{ const c=(cs||[]).find(x=>x.slug===p.slug); if(c){setSelected(c.id);setView("camp");} else {setPendingSlug(p.slug);setView("camp");} return cs; });
      } else { if(p.view==="organizer") setOrgId(p.orgId); if(p.view==="browse"){setBrowseInit(readBrowseState());setBrowseVersion(v=>v+1);} setView(p.view); }
    };
    const expired=()=>setReauth(true);
    window.addEventListener("bk-auth-expired",expired);
    window.addEventListener("popstate", onPop);
    return ()=>{window.removeEventListener("popstate", onPop);window.removeEventListener("bk-auth-expired",expired);};
  },[]);
  /* resolve a slug that arrived before camps loaded (e.g. back-button) */
  useEffect(()=>{
    if(pendingSlug && camps){ const c=camps.find(x=>x.slug===pendingSlug);
      if(c){ setSelected(c.id); setCampErr(""); } else setCampErr("That camp couldn't be found — it may have been unpublished or removed.");
      setPendingSlug(null); }
  },[camps,pendingSlug]);

  const go=(v,anchor,initArg)=>{
    if(v==="advertise"){ setShowAdvertise(true); return; }
    if(initArg?.mode) setAuthMode(initArg.mode);
    else if(v==="account") setAuthMode("login");
    if(initArg && !initArg.mode) setBrowseInit(initArg);
    setCampErr("");
    navTo(v==="home" ? "/" : "/"+v);
    setView(v); window.scrollTo(0,0);
    if(anchor) setTimeout(()=>{const el=document.getElementById(anchor); if(el) el.scrollIntoView({behavior:"smooth"});},60);
  };
  const openCamp=(id)=>{
    const c=(camps||[]).find(x=>x.id===id);
    if(c) navTo(`/camps/${c.slug}`);
    setSelected(id); setCampErr(""); setView("camp"); window.scrollTo(0,0);
  };
  const openOrganizer=(id)=>{ setOrgId(id); navTo(`/organizers/${id}`); setView("organizer"); window.scrollTo(0,0); };
  const signOut=()=>{ session.clear(); setUser(null); setReauth(false); go("home"); };

  if(view==="account"){
    if(!user) return <AuthGate initialMode={authMode} onAuth={(u)=>setUser(u)} goHome={()=>go("home")}/>;
    return <><Dashboard user={user} setUser={setUser} onExit={()=>go("home")} onSignOut={signOut} refreshPublic={loadCamps}/>
      {reauth && <div className="overlay" style={{zIndex:200}}><AuthGate initialMode="login" onAuth={u=>{if(u.id!==user.id){window.location.reload();return;}setUser(u);setReauth(false);}} goHome={signOut}/></div>}</>;
  }

  const list = camps||[];
  const camp = list.find(c=>c.id===selected);

  return (
    <div>
      <Nav go={go} user={user}/>
      {loadErr && <div className="wrap" style={{paddingTop:14}}><div style={{background:"rgba(201,107,74,.09)",border:"1px solid rgba(201,107,74,.25)",color:"var(--terracotta-deep)",padding:"11px 15px",borderRadius:12,fontSize:14}}>{loadErr}</div></div>}
      {view==="home" && <Home camps={list} go={go} openCamp={openCamp} onAdvertise={()=>setShowAdvertise(true)}/>}
      {view==="browse" && (camps===null
        ? <div className="empty" style={{padding:"110px 20px"}}><Compass size={40} color="#A7B5A2"/><h3 style={{margin:"14px 0 6px",fontWeight:700}}>Loading camps…</h3></div>
        : <Browse key={browseVersion} camps={list} openCamp={openCamp} initial={browseInit} onFiltersChange={setBrowseInit} onAdvertise={()=>setShowAdvertise(true)}/>)}
      {view==="camp" && camp && <CampProfile camp={camp} back={()=>go("browse")} onRequest={setReqCamp} onAdvertise={()=>setShowAdvertise(true)} openOrganizer={openOrganizer} openCamp={openCamp}/>}
      {view==="camp" && !camp && (
        <div className="empty" style={{padding:"110px 20px"}}><Compass size={40} color="#A7B5A2"/>
          <h3 style={{margin:"14px 0 6px",fontWeight:700}}>{campErr ? "Camp not found" : "Loading camp…"}</h3>
          {campErr && <><p>{campErr}</p><button className="btn btn-sage" style={{marginTop:14}} onClick={()=>go("browse")}>Browse all camps</button></>}
        </div>
      )}
      {view==="organizer" && <OrganizerProfile orgId={orgId} openCamp={openCamp} back={()=>go("browse")}/>}
      {view==="notfound" && <div className="empty"><h2>Page not found</h2><p>This page may have moved or been removed.</p><button className="btn btn-sage" onClick={()=>go("browse")}>Browse camps</button></div>}
      {view==="faq" && <FAQPage/>}
      {view==="about" && <AboutPage/>}
      {view==="terms" && <LegalPage doc={TERMS_DOC}/>}
      {view==="contact" && <ContactPage/>}
      {view==="privacy" && <LegalPage doc={PRIVACY_DOC}/>}
      <Footer go={go}/>
      {reqCamp && <RequestModal camp={reqCamp} onClose={()=>setReqCamp(null)}/>}
      {showAdvertise && <AdvertiseModal onClose={()=>setShowAdvertise(false)}/>}
    </div>
  );
}

const TokenActionScreen = ({title, endpoint, successTitle, buttonLabel}) => {
  const [state,setState]=useState({busy:false,done:false,msg:""});
  const run=async()=>{
    setState({busy:true,done:false,msg:""});
    const token = new URLSearchParams(window.location.search).get("token")||"";
    try{ const r=await api(endpoint,{method:"POST",body:{token}}); setState({busy:false,done:true,msg:r.message}); }
    catch(e){ setState({busy:false,done:false,msg:e.message}); }
  };
  return (
    <div className="admin-gate"><div className="gate-card">
      <div style={{width:56,height:56,borderRadius:16,background:"rgba(122,139,117,.14)",display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 18px",color:"#5E6E59"}}>{state.done?<Check size={26} c="#5E6E59"/>:<Lock/>}</div>
      <h3 style={{fontWeight:700,fontSize:19,marginBottom:8}}>{state.done?successTitle:title}</h3>
      {state.msg && <p style={{fontSize:14,color:state.done?"var(--charcoal-soft)":"var(--terracotta-deep)",lineHeight:1.6,marginBottom:18}}>{state.msg}</p>}
      {!state.done
        ? <button className="btn btn-primary" style={{width:"100%",justifyContent:"center",opacity:state.busy?.6:1}} onClick={run}>{state.busy?"One moment…":buttonLabel}</button>
        : <button className="btn btn-sage" style={{width:"100%",justifyContent:"center"}} onClick={()=>{window.location.href="/";}}>Back to Bim Kids</button>}
      {!state.done && <p style={{fontSize:12.5,color:"var(--charcoal-soft)",marginTop:14}}><a style={{cursor:"pointer",color:"var(--sage-deep)"}} onClick={()=>{window.location.href="/";}}>Cancel — back to Bim Kids</a></p>}
    </div></div>
  );
};
const ConfirmEmailScreen = () => <TokenActionScreen title="Confirm your new email" endpoint="/auth/confirm-email-change" successTitle="Email updated" buttonLabel="Confirm email change"/>;
const ConfirmDeleteScreen = () => <TokenActionScreen title="Permanently delete your account?" endpoint="/auth/confirm-delete" successTitle="Account deleted" buttonLabel="Yes — delete my account forever"/>;

const routePath = window.location.pathname;
const Root = routePath==="/verify-email" ? VerifyEmailScreen
           : routePath==="/reset-password" ? ResetPasswordScreen
           : routePath==="/claim-account" ? ClaimAccountScreen
           : routePath==="/confirm-email" ? ConfirmEmailScreen
           : routePath==="/confirm-delete" ? ConfirmDeleteScreen
           : App;
ReactDOM.createRoot(document.getElementById("root")).render(<Root/>);
