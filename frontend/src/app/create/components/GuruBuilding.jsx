import { useState, useEffect, useRef } from "react";

const BUILD_STEPS = [
  { id: 0, label: "Analyzing project structure",      icon: "⬡", dur: 1800 },
  { id: 1, label: "Resolving dependencies",           icon: "⬡", dur: 2200 },
  { id: 2, label: "Compiling source files",           icon: "⬡", dur: 2600 },
  { id: 3, label: "Optimizing bundles",               icon: "⬡", dur: 2000 },
  { id: 4, label: "Running type checks",              icon: "⬡", dur: 1600 },
  { id: 5, label: "Generating assets",                icon: "⬡", dur: 2400 },
  { id: 6, label: "Finalizing build",                 icon: "⬡", dur: 1400 },
];

const LOG_LINES = [
  "> scanning workspace...",
  "> found 247 source files",
  "> resolving node_modules graph",
  "> tree-shaking unused exports",
  "> minify: main.bundle.js → 48kb",
  "> minify: vendor.bundle.js → 182kb",
  "> emitting output files",
  "> build hash: a3f92b1c",
];

const BAR_COLS = 28;

export default function GuruBuilding() {
  const [stepIndex, setStepIndex]   = useState(0);
  const [doneSet, setDoneSet]       = useState(new Set());
  const [progress, setProgress]     = useState(0);
  const [logLines, setLogLines]     = useState([]);
  const [blink, setBlink]           = useState(true);
  const [orbs, setOrbs]             = useState([]);
  const logRef = useRef(null);

  // Cursor blink
  useEffect(() => {
    const t = setInterval(() => setBlink(b => !b), 530);
    return () => clearInterval(t);
  }, []);

  // Step progression
  useEffect(() => {
    if (stepIndex >= BUILD_STEPS.length) return;
    const step = BUILD_STEPS[stepIndex];
    const t = setTimeout(() => {
      setDoneSet(prev => new Set([...prev, stepIndex]));
      setStepIndex(i => i + 1);
    }, step.dur);
    return () => clearTimeout(t);
  }, [stepIndex]);

  // Progress bar
  useEffect(() => {
    const target = Math.min(((doneSet.size) / BUILD_STEPS.length) * 100, 99);
    const t = setInterval(() => {
      setProgress(p => {
        if (p >= target) { clearInterval(t); return p; }
        return Math.min(p + 0.8, target);
      });
    }, 16);
    return () => clearInterval(t);
  }, [doneSet]);

  // Log lines
  useEffect(() => {
    LOG_LINES.forEach((line, i) => {
      setTimeout(() => {
        setLogLines(prev => [...prev.slice(-7), line]);
      }, 600 + i * 1100);
    });
  }, []);

  // Auto scroll log
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [logLines]);

  // Floating orbs init
  useEffect(() => {
    setOrbs(Array.from({ length: 9 }, (_, i) => ({
      id: i,
      x: 10 + Math.random() * 80,
      y: 10 + Math.random() * 80,
      size: 60 + Math.random() * 120,
      dur: 6 + Math.random() * 8,
      delay: Math.random() * 5,
    })));
  }, []);

  const filledCols = Math.round((progress / 100) * BAR_COLS);
  const isComplete = doneSet.size === BUILD_STEPS.length;

  return (
    <div style={{
      minHeight: 260,
      background: "#050810",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      fontFamily: "'JetBrains Mono', 'Fira Code', 'Cascadia Code', monospace",
      position: "relative",
      overflow: "hidden",
      borderRadius: 16,
    }}>

      {/* Ambient orbs */}
      {orbs.map(orb => (
        <div key={orb.id} style={{
          position: "absolute",
          left: `${orb.x}%`, top: `${orb.y}%`,
          width: orb.size, height: orb.size,
          borderRadius: "50%",
          background: orb.id % 3 === 0
            ? "radial-gradient(circle, rgba(99,102,241,0.18) 0%, transparent 70%)"
            : orb.id % 3 === 1
            ? "radial-gradient(circle, rgba(139,92,246,0.13) 0%, transparent 70%)"
            : "radial-gradient(circle, rgba(34,211,238,0.10) 0%, transparent 70%)",
          animation: `orbFloat ${orb.dur}s ease-in-out ${orb.delay}s infinite alternate`,
          pointerEvents: "none",
        }}/>
      ))}

      {/* Subtle grid */}
      <div style={{
        position: "absolute", inset: 0,
        backgroundImage: `
          linear-gradient(rgba(99,102,241,0.04) 1px, transparent 1px),
          linear-gradient(90deg, rgba(99,102,241,0.04) 1px, transparent 1px)
        `,
        backgroundSize: "40px 40px",
        pointerEvents: "none",
      }}/>

      {/* Main card */}
      <div style={{
        width: "100%",
        maxWidth: 540,
        background: "rgba(10,13,28,0.92)",
        border: "1px solid rgba(99,102,241,0.22)",
        borderRadius: 20,
        boxShadow: "0 0 0 1px rgba(99,102,241,0.08), 0 32px 80px rgba(0,0,0,0.7), 0 0 60px rgba(99,102,241,0.08)",
        overflow: "hidden",
        position: "relative",
        backdropFilter: "blur(20px)",
      }}>

        {/* Title bar */}
        <div style={{
          display: "flex", alignItems: "center", gap: 8,
          padding: "14px 20px",
          borderBottom: "1px solid rgba(99,102,241,0.14)",
          background: "rgba(99,102,241,0.05)",
        }}>
          {["#ff5f57","#ffbd2e","#28c840"].map((c,i) => (
            <div key={i} style={{ width: 11, height: 11, borderRadius: "50%", background: c, opacity: 0.85 }}/>
          ))}
          <span style={{ marginLeft: 8, color: "#6366f1", fontSize: 11, letterSpacing: 2, textTransform: "uppercase", opacity: 0.7 }}>
            guru / build
          </span>
        </div>

        {/* Body */}
        <div style={{ padding: "28px 28px 24px" }}>

          {/* Header */}
          <div style={{ marginBottom: 28 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 8 }}>
              {/* Spinning hex logo */}
              <div style={{ position: "relative", width: 36, height: 36 }}>
                <svg viewBox="0 0 36 36" width="36" height="36" style={{ animation: "spinSlow 4s linear infinite" }}>
                  <polygon points="18,2 32,10 32,26 18,34 4,26 4,10"
                    fill="none" stroke="url(#hexGrad)" strokeWidth="2"/>
                </svg>
                <div style={{
                  position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 13, color: "#a5b4fc",
                }}>⬡</div>
                <defs>
                  <linearGradient id="hexGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#6366f1"/>
                    <stop offset="100%" stopColor="#22d3ee"/>
                  </linearGradient>
                </defs>
              </div>

              <div>
                <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                  <span style={{ fontSize: 20, fontWeight: 700, color: "#e0e7ff", letterSpacing: -0.5 }}>
                    Guru
                  </span>
                  <span style={{ fontSize: 13, color: "#6366f1", opacity: 0.7 }}>v2.4.1</span>
                </div>
                <div style={{ fontSize: 12, color: "#64748b", marginTop: 1 }}>build pipeline active</div>
              </div>

              {/* Status badge */}
              <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 6,
                background: isComplete ? "rgba(34,197,94,0.1)" : "rgba(99,102,241,0.12)",
                border: `1px solid ${isComplete ? "rgba(34,197,94,0.3)" : "rgba(99,102,241,0.25)"}`,
                borderRadius: 20, padding: "4px 10px",
              }}>
                <div style={{
                  width: 6, height: 6, borderRadius: "50%",
                  background: isComplete ? "#22c55e" : "#6366f1",
                  boxShadow: `0 0 6px ${isComplete ? "#22c55e" : "#6366f1"}`,
                  animation: isComplete ? "none" : "pulseDot 1.2s ease-in-out infinite",
                }}/>
                <span style={{ fontSize: 10, color: isComplete ? "#22c55e" : "#818cf8",
                  textTransform: "uppercase", letterSpacing: 1 }}>
                  {isComplete ? "Complete" : "Building"}
                </span>
              </div>
            </div>

            {/* Main message */}
            <div style={{ marginTop: 16, paddingLeft: 2 }}>
              <span style={{ fontSize: 15, color: "#94a3b8", fontWeight: 400 }}>
                Guru is building your project
              </span>
              {!isComplete && (
                <span style={{ opacity: blink ? 1 : 0, color: "#6366f1", transition: "opacity 0.1s", marginLeft: 2 }}>▋</span>
              )}
              {isComplete && (
                <span style={{ color: "#22c55e", marginLeft: 8, fontSize: 13 }}>✓ Done</span>
              )}
            </div>
          </div>

          {/* Progress bar */}
          <div style={{ marginBottom: 24 }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
              <span style={{ fontSize: 10, color: "#475569", letterSpacing: 1, textTransform: "uppercase" }}>progress</span>
              <span style={{ fontSize: 10, color: "#6366f1", fontWeight: 600 }}>{Math.round(progress)}%</span>
            </div>
            {/* ASCII-style block bar */}
            <div style={{ fontSize: 13, letterSpacing: 1, color: "#1e293b", lineHeight: 1 }}>
              <span style={{ color: "#4f46e5" }}>{"█".repeat(filledCols)}</span>
              <span style={{ color: "#1e293b" }}>{"░".repeat(BAR_COLS - filledCols)}</span>
            </div>
          </div>

          {/* Step list */}
          <div style={{ marginBottom: 22, display: "flex", flexDirection: "column", gap: 7 }}>
            {BUILD_STEPS.map((step, i) => {
              const done = doneSet.has(i);
              const active = stepIndex === i && !isComplete;
              return (
                <div key={step.id} style={{
                  display: "flex", alignItems: "center", gap: 10,
                  opacity: done ? 1 : active ? 1 : 0.28,
                  transition: "opacity 0.4s",
                }}>
                  {/* Icon */}
                  <div style={{
                    width: 18, height: 18, borderRadius: 4,
                    display: "flex", alignItems: "center", justifyContent: "center",
                    fontSize: 10,
                    background: done ? "rgba(34,197,94,0.12)" : active ? "rgba(99,102,241,0.18)" : "transparent",
                    border: `1px solid ${done ? "rgba(34,197,94,0.35)" : active ? "rgba(99,102,241,0.4)" : "rgba(99,102,241,0.1)"}`,
                    transition: "all 0.3s",
                    flexShrink: 0,
                  }}>
                    {done
                      ? <span style={{ color: "#22c55e", fontSize: 9 }}>✓</span>
                      : active
                      ? <span style={{ color: "#818cf8", animation: "spinSlow 1.5s linear infinite", display: "block" }}>◈</span>
                      : <span style={{ color: "#334155", fontSize: 9 }}>○</span>
                    }
                  </div>
                  <span style={{
                    fontSize: 12, color: done ? "#94a3b8" : active ? "#e0e7ff" : "#334155",
                    transition: "color 0.3s",
                  }}>
                    {step.label}
                  </span>
                  {active && (
                    <span style={{ marginLeft: "auto", fontSize: 10, color: "#4f46e5",
                      animation: "fadeInOut 1.5s ease-in-out infinite" }}>
                      running
                    </span>
                  )}
                  {done && (
                    <span style={{ marginLeft: "auto", fontSize: 10, color: "#166534" }}>done</span>
                  )}
                </div>
              );
            })}
          </div>

          {/* Terminal log */}
          <div style={{
            background: "#020409",
            border: "1px solid rgba(99,102,241,0.12)",
            borderRadius: 10,
            padding: "12px 14px",
            maxHeight: 90,
            overflowY: "auto",
            scrollbarWidth: "none",
          }} ref={logRef}>
            {logLines.map((line, i) => (
              <div key={i} style={{
                fontSize: 10, color: i === logLines.length - 1 ? "#818cf8" : "#334155",
                lineHeight: 1.7,
                animation: i === logLines.length - 1 ? "slideUp 0.3s ease-out" : "none",
              }}>
                {line}
              </div>
            ))}
            <div style={{ fontSize: 10, color: "#4f46e5", opacity: blink ? 0.8 : 0, transition: "opacity 0.1s" }}>
              ▋
            </div>
          </div>

        </div>

        {/* Bottom glow bar */}
        <div style={{
          height: 3,
          background: `linear-gradient(90deg, transparent, #6366f1 ${progress}%, #22d3ee ${Math.min(progress + 8, 100)}%, transparent)`,
          transition: "background 0.3s",
        }}/>
      </div>

      <style>{`
        @keyframes orbFloat {
          from { transform: translate(0, 0) scale(1); }
          to   { transform: translate(12px, -16px) scale(1.08); }
        }
        @keyframes spinSlow {
          from { transform: rotate(0deg); }
          to   { transform: rotate(360deg); }
        }
        @keyframes pulseDot {
          0%, 100% { opacity: 1; transform: scale(1); }
          50%       { opacity: 0.5; transform: scale(0.8); }
        }
        @keyframes fadeInOut {
          0%, 100% { opacity: 0.4; }
          50%       { opacity: 1; }
        }
        @keyframes slideUp {
          from { opacity: 0; transform: translateY(4px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        ::-webkit-scrollbar { display: none; }
      `}</style>
    </div>
  );
}
