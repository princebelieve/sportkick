import React, { useEffect, useMemo, useRef, useState } from "react";
import { Menu, X, ChevronDown, Coins, Hand, Trophy, Target, Zap, Copy, Check, Smartphone, Monitor, RotateCcw } from "lucide-react";

type Settings = {
  playerName: string;
  challengerName: string;
  stakeAmount: string;
  potAmount: string;
  yourScore: number;
  opponentScore: number;
  currentKick: number;
  primaryLabel: string;
  secondaryLabel: string;
  actionLabel: string;
  payoutAmount: string;
  winnerName: string;
};
const DEFAULTS: Settings = {
  playerName: "Alex",
  challengerName: "Riley",
  stakeAmount: "25",
  potAmount: "50",
  yourScore: 4,
  opponentScore: 3,
  currentKick: 5,
  primaryLabel: "KICK NOW",
  secondaryLabel: "CHALLENGE FRIEND",
  actionLabel: "PLACE KICK",
  payoutAmount: "48.50",
  winnerName: "Alex",
};
const ZONES = ["TOP LEFT","TOP CENTRE","TOP RIGHT","BOTTOM LEFT","BOTTOM CENTRE","BOTTOM RIGHT"];
const COLLECTION = "spotkick-settings";

async function api(action: string, args: Record<string, unknown>) {
  const res = await fetch("actions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, args }) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json?.error) throw new Error(json?.error?.message || json?.error || `Request failed (${res.status})`);
  return json.data;
}
function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "??";
  return ((parts[0][0] || "?") + (parts[1]?.[0] || parts[0][1] || "")).toUpperCase();
}
function num(v: string) { const n = Number(v); return Number.isFinite(n) ? n : 0; }

export default function App() {
  const [s, setS] = useState<Settings>(DEFAULTS);
  const [mode, setMode] = useState<"mobile"|"desktop">("mobile");
  const [zone, setZone] = useState("TOP RIGHT");
  const [menuOpen, setMenuOpen] = useState(false);
  const [stakeOpen, setStakeOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [saveState, setSaveState] = useState("Loading saved kit…");
  const [recordId, setRecordId] = useState<string | null>(null);
  const loadedRef = useRef(false);
  const saveTimer = useRef<number | null>(null);
  const cssRef = useRef<HTMLTextAreaElement>(null);

  // Load saved kit
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const data = await api("records.list", { collection: COLLECTION, limit: 1 });
        if (!alive) return;
        const rec = data?.records?.[0];
        if (rec?.value && typeof rec.value === "object") {
          setS({ ...DEFAULTS, ...rec.value });
          setRecordId(rec.id);
          setSaveState("Loaded saved kit");
        } else setSaveState("New kit — edits will save");
      } catch { if (alive) setSaveState("Preview only — saves unavailable"); }
      loadedRef.current = true;
    })();
    return () => { alive = false; };
  }, []);

  // Persist edits (debounced) after initial load
  useEffect(() => {
    if (!loadedRef.current) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    setSaveState("Unsaved changes…");
    saveTimer.current = window.setTimeout(async () => {
      try {
        setSaveState("Saving…");
        if (recordId) {
          await api("records.replace", { collection: COLLECTION, id: recordId, value: s });
        } else {
          const created = await api("records.create", { collection: COLLECTION, value: s, idempotency_key: `spotkick-settings-${Date.now()}` });
          if (created?.id) setRecordId(created.id);
        }
        setSaveState("Saved");
      } catch { setSaveState("Couldn’t save — preview only"); }
    }, 800);
    return () => { if (saveTimer.current) window.clearTimeout(saveTimer.current); };
  }, [s, recordId]);

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS(prev => ({ ...prev, [k]: v }));
  const reset = () => { setS(DEFAULTS); setZone("TOP RIGHT"); setSaveState("Reset to defaults"); };
  const cssVars = useMemo(() => `:root {\n  --spotkick-navy: #0A1A2F;\n  --spotkick-lime: #BFFF00;\n  --spotkick-gold: #FFD23F;\n  --spotkick-white: #FFFFFF;\n  --spotkick-radius: 20px;\n  --spotkick-stake: $${num(s.stakeAmount).toFixed(2)};\n  --spotkick-pot: $${num(s.potAmount).toFixed(2)};\n  --spotkick-payout: $${num(s.payoutAmount).toFixed(2)};\n}\n\n/* Live values: ${s.playerName} ${s.yourScore} – ${s.opponentScore} ${s.challengerName} · Kick ${s.currentKick} of 10 */`, [s]);

  const copyCss = () => {
    const el = cssRef.current; if (!el) return;
    el.focus(); el.select();
    try { document.execCommand("copy"); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { setCopied(false); }
  };
  const wide = mode === "desktop";
  const player = s.playerName.trim() || "YOU";
  const challenger = s.challengerName.trim() || "CHALLENGER";
  const winner = s.winnerName.trim() || player;

  return (
    <div data-safe-area-inset-root style={{boxSizing:"border-box", paddingTop:"var(--safe-area-inset-top)", minHeight:"100vh", background:"var(--navy)"}} className="text-white overflow-x-clip">
      {/* Top bar */}
      <header className="max-w-[1480px] mx-auto px-4 sm:px-6 pt-4 pb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="mono text-[11px] tracking-[0.28em] lime-text font-bold">SPOTKICK • REUSABLE COMPONENT PACK</p>
          <h1 className="text-[clamp(28px,4vw,48px)] leading-[0.95] font-bold tracking-tight mt-2">Live UI kit.<br/><span className="text-white/60">No images. Every word edits.</span></h1>
          <p className="text-[#9FB0C6] text-sm mt-2 max-w-[620px]">Text is live — change it in controls, no image regeneration needed. Every number, name and button below is bound to the same settings.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex bg-[#0E2440] border border-white/15 rounded-full p-1" role="group" aria-label="Preview size">
            <button onClick={() => setMode("mobile")} className={`flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-bold ${mode==="mobile"?"bg-[var(--lime)] text-black":"text-white/80"}`}><Smartphone size={15}/> Mobile · 375px</button>
            <button onClick={() => setMode("desktop")} className={`flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-bold ${mode==="desktop"?"bg-[var(--lime)] text-black":"text-white/80"}`}><Monitor size={15}/> Desktop · 900px</button>
          </div>
          <button onClick={reset} className="flex items-center gap-1.5 px-3 py-2 rounded-full border border-white/20 text-xs font-bold hover:border-[var(--lime)]"><RotateCcw size={14}/> Reset</button>
        </div>
      </header>

      <main className="max-w-[1480px] mx-auto px-4 sm:px-6 pb-10 grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px] items-start">
        {/* PREVIEW */}
        <section aria-label="Live preview" className="min-w-0">
          <div className="flex items-center justify-between mb-2">
            <h2 className="mono text-[11px] tracking-[0.22em] text-[#9FB0C6]">LIVE PREVIEW — {wide ? "DESKTOP 900PX" : "PHONE 375PX"}</h2>
            <span className="text-[11px] px-2 py-1 rounded-full bg-white/10 border border-white/15">{saveState}</span>
          </div>

          <div className="mx-auto transition-all duration-300 overflow-x-clip" style={{ width: wide ? 900 : 375, maxWidth:"100%" }}>
            <div className="bg-[#06101F] border border-white/15 rounded-[28px] p-3 shadow-2xl">
              <div className="bg-[#0A1A2F] rounded-[20px] overflow-hidden">
                {/* 1 Header */}
                <div className="px-4 py-3 flex items-center justify-between border-b border-white/10">
                  <div className="text-[22px] font-bold tracking-tight leading-none"><span className="text-white">SPOT</span><span className="lime-text">KICK</span></div>
                  <button aria-label={menuOpen ? "Close menu" : "Open menu"} aria-expanded={menuOpen} onClick={() => setMenuOpen(v=>!v)} className="w-10 h-10 grid place-items-center rounded-full border border-white/20 hover:border-[var(--lime)]">{menuOpen ? <X size={19}/> : <Menu size={19}/>}</button>
                </div>
                {menuOpen && <div className="px-4 py-2 bg-[#0E2440] text-sm flex flex-wrap gap-x-4 gap-y-1 border-b border-white/10"><span>Play</span><span>Challenges</span><span>Leaderboard</span><span>Wallet</span></div>}

                <div className={`p-3 sm:p-4 space-y-3 ${wide ? "grid grid-cols-2 gap-3 space-y-0" : ""}`}>
                  {/* 13 Challenged */}
                  <div className="card p-4 col-span-full">
                    <p className="mono text-[10px] tracking-[0.22em] lime-text">NEW CHALLENGE</p>
                    <h3 className="text-xl font-bold mt-1">YOU’VE BEEN CHALLENGED</h3>
                    <p className="text-sm text-[#9FB0C6] mt-1"><span className="text-white font-semibold [overflow-wrap:anywhere]">{challenger}</span> wants a 10-kick shootout. Winner takes the pot.</p>
                    <div className="flex gap-2 mt-3"><button className="flex-1 bg-[var(--lime)] text-black font-bold py-2.5 rounded-xl text-sm">ACCEPT</button><button className="flex-1 border border-white/25 py-2.5 rounded-xl text-sm font-bold">DECLINE</button></div>
                  </div>

                  {/* 7 Challenger + 5 Stake + 6 Pot */}
                  <div className="card p-4 flex items-center gap-3">
                    <div className="w-12 h-12 shrink-0 rounded-full bg-[var(--lime)] text-black grid place-items-center font-bold">{initials(challenger)}</div>
                    <div className="min-w-0"><p className="mono text-[10px] tracking-[0.2em] text-[#9FB0C6]">FROM</p><p className="font-bold text-lg leading-tight [overflow-wrap:anywhere]">{challenger}</p><p className="text-xs text-[#9FB0C6]">Card-Challenger</p></div>
                    <span className="ml-auto text-[10px] px-2 py-1 rounded-full bg-white/10">VS {player.toUpperCase()}</span>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="card p-4 relative">
                      <p className="mono text-[10px] tracking-[0.18em] text-[#9FB0C6]">STAKE (EACH)</p>
                      <p className="text-[26px] font-bold mt-1">${num(s.stakeAmount).toFixed(2)}</p>
                      <button onClick={()=>setStakeOpen(v=>!v)} aria-expanded={stakeOpen} className="absolute top-3 right-3 w-7 h-7 grid place-items-center rounded-full border border-white/20">{<ChevronDown size={15} className={stakeOpen?"rotate-180":""}/>}</button>
                      {stakeOpen && <div className="mt-2 text-xs space-y-1 bg-[#06101F] border border-white/15 rounded-lg p-2"><p>$10 · Quick</p><p className="lime-text">$25 · Standard</p><p>$50 · High roller</p></div>}
                    </div>
                    <div className="card p-4">
                      <p className="mono text-[10px] tracking-[0.18em] text-[#9FB0C6]">POT (TOTAL)</p>
                      <p className="text-[26px] font-bold mt-1 flex items-center gap-1.5"><Coins className="gold-text" size={22}/> ${num(s.potAmount).toFixed(2)}</p>
                      <p className="text-[11px] text-[#9FB0C6] mt-1">2 × stake</p>
                    </div>
                  </div>

                  {/* 8 Scoreboard */}
                  <div className="card p-4 col-span-full">
                    <div className="flex items-center justify-between"><p className="mono text-[10px] tracking-[0.22em] lime-text">SCOREBOARD</p><p className="mono text-[11px] font-bold bg-[var(--lime)] text-black px-2 py-1 rounded-full">KICK {s.currentKick} OF 10</p></div>
                    <div className="grid grid-cols-3 items-center text-center mt-3">
                      <div><p className="text-[11px] text-[#9FB0C6]">YOU</p><p className="font-bold [overflow-wrap:anywhere]">{player}</p><p className="text-4xl font-bold mt-1">{s.yourScore}</p></div>
                      <div className="text-white/40 font-bold text-xl">VS</div>
                      <div><p className="text-[11px] text-[#9FB0C6]">OPPONENT</p><p className="font-bold [overflow-wrap:anywhere]">{challenger}</p><p className="text-4xl font-bold mt-1">{s.opponentScore}</p></div>
                    </div>
                    <div className="flex justify-between mt-4" aria-label={`${s.currentKick} of 10 kicks`}>{Array.from({length:10},(_,i)=><span key={i} className={`dot ${i < s.currentKick ? "dot-on" : ""} ${i===s.currentKick-1?"ring-2 ring-[var(--lime)] ring-offset-2 ring-offset-[#0E2440]":""}`}/>)}</div>
                    <div className="flex justify-between text-[10px] text-[#9FB0C6] mt-1.5"><span>KICK 1</span><span>CURRENT: {s.currentKick}</span><span>KICK 10</span></div>
                  </div>

                  {/* 9 ZoneSelector */}
                  <div className="card p-4 col-span-full">
                    <div className="flex items-center justify-between"><p className="mono text-[10px] tracking-[0.22em] lime-text flex items-center gap-1"><Target size={13}/> ZONE SELECTOR</p><span className="text-[11px] font-bold">{zone}</span></div>
                    <div className="relative mt-3 rounded-2xl border-[3px] border-white bg-white/5 overflow-hidden">
                      <div className="grid grid-cols-3 grid-rows-2 h-[210px]">
                        {ZONES.map(z => <button key={z} onClick={()=>setZone(z)} aria-pressed={zone===z} className={`zone-btn border border-white/25 text-[10px] sm:text-[11px] font-bold tracking-wide p-1 ${zone===z?"bg-[var(--lime)] text-black":"text-white/90"}`}>{z}</button>)}
                      </div>
                      {/* Goalkeeper silhouette */}
                      <div aria-hidden="true" className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none text-center">
                        <div className="w-9 h-9 mx-auto rounded-full bg-white/95" />
                        <div className="w-10 h-[52px] mx-auto mt-1 rounded-t-[18px] bg-white/95" />
                        <div className="flex justify-center gap-1 mt-[-4px]"><span className="w-3 h-6 bg-white/95 rounded-b-full"/><span className="w-3 h-6 bg-white/95 rounded-b-full"/></div>
                        <div className="text-[8px] font-bold text-black bg-[var(--lime)] rounded-full px-1.5 py-0.5 mt-1">GK</div>
                      </div>
                      <div className="absolute left-2 top-2 w-8 h-[3px] bg-white/70"/><div className="absolute right-2 top-2 w-8 h-[3px] bg-white/70"/>
                    </div>
                    <p className="text-center text-xs font-bold tracking-[0.18em] mt-3">TAP A ZONE TO KICK</p>
                    <p className="text-center text-[11px] text-[#9FB0C6] mt-1">Selected: <span className="lime-text font-bold">{zone}</span> · Ready when you are, {player}.</p>
                    <button className="w-full mt-3 bg-[var(--lime)] text-black font-bold py-3 rounded-xl flex items-center justify-center gap-2"><Zap size={17}/> {s.actionLabel || "PLACE KICK"}</button>
                  </div>

                  {/* Buttons */}
                  <div className="card p-4 space-y-2 col-span-full">
                    <p className="mono text-[10px] tracking-[0.22em] text-[#9FB0C6]">BUTTONS — LIVE LABELS</p>
                    <button className="w-full bg-[var(--lime)] text-black font-bold py-3 rounded-xl">{s.primaryLabel || "BUTTON"}</button>
                    <button className="w-full border-2 border-white/30 text-[var(--lime)] font-bold py-3 rounded-xl">{s.secondaryLabel || "BUTTON"}</button>
                    <button className="w-full bg-[#06101F] border border-white/25 text-[var(--lime)] font-bold py-3 rounded-xl flex items-center justify-center gap-2"><Hand size={18}/> {s.actionLabel || "BUTTON"}</button>
                  </div>

                  {/* 10 Result + 11 Win + 12 Payout */}
                  <div className="card p-4">
                    <p className="mono text-[10px] tracking-[0.22em] lime-text">CARD-RESULT</p><h3 className="font-bold mt-1">MATCH RESULT</h3><p className="text-[11px] text-[#9FB0C6]">FINAL SCORE</p>
                    <p className="text-2xl font-bold mt-2">{s.yourScore} — {s.opponentScore}</p><p className="text-xs text-[#9FB0C6] mt-1">{player} vs {challenger}</p>
                  </div>
                  <div className="rounded-[20px] p-4 bg-[var(--lime)] text-black">
                    <div className="flex items-center gap-2"><Trophy size={22}/><h3 className="font-bold text-xl">YOU WIN!</h3></div>
                    <p className="text-sm font-semibold mt-1 [overflow-wrap:anywhere]">{winner} takes the shootout.</p><p className="text-[11px] font-bold mt-1">BANNER-WIN · 🏆</p>
                  </div>
                  <div className="card p-4 col-span-full flex items-center justify-between gap-3">
                    <div><p className="mono text-[10px] tracking-[0.22em] text-[#9FB0C6]">CARD-PAYOUT</p><p className="font-bold mt-1">PAYOUT PENDING</p><p className="text-xs text-[#9FB0C6]">Sent to {player} after confirmation</p></div>
                    <p className="text-2xl font-bold flex items-center gap-1.5 whitespace-nowrap"><Coins className="gold-text" size={24}/> ${num(s.payoutAmount).toFixed(2)}</p>
                  </div>
                </div>
              </div>
            </div>
            <p className="text-center text-[11px] text-[#9FB0C6] mt-2">Preview is live HTML/CSS — not an image. Change any control on the right.</p>
          </div>
        </section>

        {/* CONTROLS */}
        <aside className="lg:sticky lg:top-4 space-y-4 min-w-0">
          <div className="card p-4 sm:p-5">
            <div className="flex items-center justify-between"><h2 className="font-bold text-lg">Controls</h2><span className="text-[11px] px-2 py-1 rounded-full bg-[var(--lime)] text-black font-bold">LIVE</span></div>
            <p className="text-xs text-[#9FB0C6] mt-1">Changing any input instantly updates ALL components that use it.</p>
            <div className="mt-4 space-y-3">
              <Field label="Player name"><input value={s.playerName} onChange={e=>set("playerName", e.target.value)} className="input" placeholder="Alex"/></Field>
              <Field label="Challenger name"><input value={s.challengerName} onChange={e=>set("challengerName", e.target.value)} className="input" placeholder="Riley"/></Field>
              <Field label="Winner name"><input value={s.winnerName} onChange={e=>set("winnerName", e.target.value)} className="input" placeholder="Alex"/></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Stake amount ($)"><input type="number" min="0" step="0.01" value={s.stakeAmount} onChange={e=>set("stakeAmount", e.target.value)} className="input"/></Field>
                <Field label="Pot amount ($)"><input type="number" min="0" step="0.01" value={s.potAmount} onChange={e=>set("potAmount", e.target.value)} className="input"/></Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Your score"><input type="number" min="0" max="10" value={s.yourScore} onChange={e=>set("yourScore", Math.max(0, Math.min(10, Number(e.target.value)||0)))} className="input"/></Field>
                <Field label="Opponent score"><input type="number" min="0" max="10" value={s.opponentScore} onChange={e=>set("opponentScore", Math.max(0, Math.min(10, Number(e.target.value)||0)))} className="input"/></Field>
              </div>
              <div>
                <div className="flex justify-between text-xs font-bold mb-1.5"><label htmlFor="kick">Current kick (1–10)</label><span className="lime-text">{s.currentKick} OF 10</span></div>
                <input id="kick" type="range" min="1" max="10" value={s.currentKick} onChange={e=>set("currentKick", Number(e.target.value))} className="range w-full"/>
                <div className="flex justify-between text-[10px] text-[#9FB0C6]"><span>1</span><span>5</span><span>10</span></div>
              </div>
              <Field label="ButtonPrimary label"><input value={s.primaryLabel} onChange={e=>set("primaryLabel", e.target.value)} className="input"/></Field>
              <Field label="ButtonSecondary label"><input value={s.secondaryLabel} onChange={e=>set("secondaryLabel", e.target.value)} className="input"/></Field>
              <Field label="ButtonAction label"><input value={s.actionLabel} onChange={e=>set("actionLabel", e.target.value)} className="input"/></Field>
              <Field label="Payout amount ($)"><input type="number" min="0" step="0.01" value={s.payoutAmount} onChange={e=>set("payoutAmount", e.target.value)} className="input"/></Field>
            </div>
            <div className="mt-4 bg-[#06101F] border border-white/10 rounded-xl p-3 text-xs leading-relaxed text-[#9FB0C6]">Live check: <span className="text-white font-bold">{player} {s.yourScore}–{s.opponentScore} {challenger}</span> · Stake ${num(s.stakeAmount).toFixed(2)} · Pot ${num(s.potAmount).toFixed(2)} · Payout ${num(s.payoutAmount).toFixed(2)} · Kick {s.currentKick}/10 · Zone {zone}</div>
          </div>

          <div className="card p-4 sm:p-5">
            <h2 className="font-bold">Copy CSS variables</h2><p className="text-xs text-[#9FB0C6] mt-1">Values update with your controls.</p>
            <textarea ref={cssRef} readOnly value={cssVars} rows={9} className="mono w-full mt-3 bg-[#06101F] border border-white/15 rounded-xl p-3 text-[11px] leading-relaxed text-[#C9D6E8] resize-y"/>
            <button onClick={copyCss} className="mt-3 w-full bg-[var(--lime)] text-black font-bold py-3 rounded-xl flex items-center justify-center gap-2">{copied ? <><Check size={17}/> Copied!</> : <><Copy size={17}/> Copy CSS variables</>}</button>
            {copied && <p className="text-center text-xs lime-text mt-2">CSS copied — paste it into your project.</p>}
          </div>
        </aside>
      </main>
      <style>{`.input{width:100%;background:#06101F;border:1px solid rgba(255,255,255,.18);border-radius:12px;padding:10px 12px;color:white;outline:none}.input:focus{border-color:var(--lime);box-shadow:0 0 0 3px rgba(191,255,0,.15)}`}</style>
    </div>
  );
}
function Field({label, children}:{label:string; children:React.ReactNode}) {
  return <label className="block"><span className="block text-xs font-bold mb-1.5">{label}</span>{children}</label>;
}
