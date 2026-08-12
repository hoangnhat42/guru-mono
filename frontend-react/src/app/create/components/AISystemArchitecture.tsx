import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";

interface AISystemArchitectureProps {
  compact?: boolean;
  fullscreen?: boolean;
}

const AISystemArchitecture: React.FC<AISystemArchitectureProps> = ({
  compact = false,
  fullscreen = false,
}) => {
  const [dataFlow, setDataFlow] = useState<Array<{ id: number; start: number }>>(
    []
  );
  const [activeNodes, setActiveNodes] = useState<Set<number>>(new Set());

  useEffect(() => {
    const interval = setInterval(() => {
      const randomNode = Math.floor(Math.random() * 7);
      setActiveNodes((prev) => {
        const next = new Set(prev);
        next.add(randomNode);
        setTimeout(() => {
          setActiveNodes((current) => {
            const updated = new Set(current);
            updated.delete(randomNode);
            return updated;
          });
        }, 1000);
        return next;
      });

      setDataFlow((prev) => [...prev, { id: Date.now(), start: randomNode }]);
    }, 800);

    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (dataFlow.length > 10) {
      setDataFlow((prev) => prev.slice(-10));
    }
  }, [dataFlow]);

  const particleCount = compact ? 8 : 20;

  const svgContent = (
    <svg viewBox="0 0 1400 800" className={compact ? "w-full h-full" : "w-full h-full max-w-7xl"}>
      <defs>
        <linearGradient id="serverGrad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#1e3a8a" />
          <stop offset="100%" stopColor="#0f172a" />
        </linearGradient>
        <linearGradient id="nodeGrad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#e0e7ff" />
          <stop offset="100%" stopColor="#c7d2fe" />
        </linearGradient>
        <linearGradient id="aiGrad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#a78bfa" />
          <stop offset="100%" stopColor="#6366f1" />
        </linearGradient>

        <filter id="glow">
          <feGaussianBlur stdDeviation="4" result="coloredBlur" />
          <feMerge>
            <feMergeNode in="coloredBlur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>

        <filter id="shadow">
          <feDropShadow dx="0" dy="8" stdDeviation="6" floodOpacity="0.3" />
        </filter>

        <marker
          id="arrowhead"
          markerWidth="10"
          markerHeight="10"
          refX="9"
          refY="3"
          orient="auto"
        >
          <polygon points="0 0, 10 3, 0 6" fill="#60a5fa" />
        </marker>
      </defs>

      {dataFlow.map((flow) => (
        <g key={flow.id}>
          <circle r="4" fill="#60a5fa" filter="url(#glow)">
            <animateMotion
              dur="2s"
              path="M 200 380 L 330 380 L 330 340 L 480 340 L 480 200"
              fill="freeze"
            />
            <animate attributeName="opacity" from="1" to="0" dur="2s" />
          </circle>
        </g>
      ))}

      <g
        stroke="#60a5fa"
        strokeWidth="2"
        fill="none"
        markerEnd="url(#arrowhead)"
      >
        <path
          d="M 200 380 L 280 380 L 280 360"
          opacity="0.6"
          strokeDasharray="5,5"
        >
          <animate
            attributeName="stroke-dashoffset"
            values="0;-10"
            dur="0.5s"
            repeatCount="indefinite"
          />
        </path>

        <path
          d="M 380 340 L 480 340 L 480 200"
          opacity="0.6"
          strokeDasharray="5,5"
        >
          <animate
            attributeName="stroke-dashoffset"
            values="0;-10"
            dur="0.5s"
            repeatCount="indefinite"
          />
        </path>

        <path
          d="M 630 180 L 660 180 L 660 150 L 720 150"
          opacity="0.5"
        />
        <path
          d="M 620 200 L 660 200 L 660 250 L 720 250"
          opacity="0.5"
        />
        <path
          d="M 610 210 L 650 210 L 650 350 L 720 350"
          opacity="0.5"
        />

        <path
          d="M 770 150 L 860 150 L 860 350 L 920 350"
          opacity="0.6"
          strokeDasharray="5,5"
        >
          <animate
            attributeName="stroke-dashoffset"
            values="0;-10"
            dur="0.6s"
            repeatCount="indefinite"
          />
        </path>
        <path
          d="M 770 250 L 850 250 L 850 360 L 920 360"
          opacity="0.6"
        />
        <path
          d="M 770 350 L 850 350 L 850 370 L 920 370"
          opacity="0.6"
        />

        <path
          d="M 1020 350 L 1070 350 L 1070 240 L 1120 240"
          opacity="0.6"
          strokeDasharray="5,5"
        >
          <animate
            attributeName="stroke-dashoffset"
            values="0;-10"
            dur="0.7s"
            repeatCount="indefinite"
          />
        </path>
        <path
          d="M 1020 370 L 1070 370 L 1070 350 L 1120 350"
          opacity="0.6"
        />
        <path
          d="M 1020 380 L 1060 380 L 1060 450 L 1120 450"
          opacity="0.6"
        />
        <path
          d="M 1020 360 L 1100 360 L 1100 300 L 1220 300"
          opacity="0.5"
        />
      </g>

      <g transform="translate(120, 320)" filter="url(#shadow)">
        <rect
          x="0"
          y="0"
          width="80"
          height="120"
          rx="8"
          fill="url(#serverGrad)"
          stroke="#1e40af"
          strokeWidth="2"
        />
        <rect
          x="5"
          y="5"
          width="70"
          height="110"
          rx="6"
          fill="#0f172a"
          opacity="0.5"
        />
        {[0, 1, 2, 3].map((i) => (
          <g key={i} transform={`translate(0, ${i * 25})`}>
            <rect
              x="10"
              y="15"
              width="60"
              height="18"
              rx="2"
              fill="#1e3a8a"
              stroke="#3b82f6"
              strokeWidth="1"
            />
            <circle cx="20" cy="24" r="2" fill="#22d3ee">
              <animate
                attributeName="opacity"
                values="0.3;1;0.3"
                dur="1s"
                repeatCount="indefinite"
                begin={`${i * 0.25}s`}
              />
            </circle>
            <circle cx="28" cy="24" r="2" fill="#22d3ee">
              <animate
                attributeName="opacity"
                values="1;0.3;1"
                dur="1s"
                repeatCount="indefinite"
                begin={`${i * 0.25}s`}
              />
            </circle>
          </g>
        ))}
      </g>

      <g transform="translate(280, 300)" filter="url(#shadow)">
        <rect
          x="0"
          y="20"
          width="100"
          height="80"
          rx="8"
          fill="#1e3a8a"
          stroke="#3b82f6"
          strokeWidth="2"
        />
        <rect
          x="5"
          y="0"
          width="90"
          height="80"
          rx="6"
          fill="url(#serverGrad)"
        />
        <g
          transform="translate(50, 40)"
          fill="none"
          stroke="#60a5fa"
          strokeWidth="2"
        >
          <circle cx="0" cy="0" r="18" opacity="0.3" />
          <path d="M -12 -8 Q -6 -12 0 -8 Q 6 -12 12 -8" />
          <path d="M -12 0 Q -6 -4 0 0 Q 6 -4 12 0" />
          <path d="M -12 8 Q -6 4 0 8 Q 6 4 12 8" />
          <circle cx="0" cy="0" r="20" opacity="0.6">
            <animate
              attributeName="r"
              values="20;24;20"
              dur="1.5s"
              repeatCount="indefinite"
            />
            <animate
              attributeName="opacity"
              values="0.6;0.2;0.6"
              dur="1.5s"
              repeatCount="indefinite"
            />
          </circle>
        </g>
      </g>

      <g transform="translate(480, 120)" filter="url(#shadow)">
        <ellipse cx="50" cy="60" rx="55" ry="20" fill="#1e3a8a" opacity="0.3" />
        <path
          d="M 20 40 Q 15 25 30 20 Q 35 10 50 15 Q 65 10 75 20 Q 90 25 85 40 L 85 55 Q 85 65 75 65 L 25 65 Q 15 65 15 55 Z"
          fill="url(#nodeGrad)"
          stroke="#6366f1"
          strokeWidth="2"
        />
        <g
          transform="translate(50, 40)"
          fill="none"
          stroke="#4f46e5"
          strokeWidth="2"
        >
          <path d="M -8 -5 L 8 -5">
            <animate
              attributeName="d"
              values="M -8 -5 L 8 -5;M -12 -5 L 12 -5;M -8 -5 L 8 -5"
              dur="1s"
              repeatCount="indefinite"
            />
          </path>
          <path d="M 6 -8 L 10 -5 L 6 -2" />
          <path d="M -8 5 L 8 5">
            <animate
              attributeName="d"
              values="M -8 5 L 8 5;M -12 5 L 12 5;M -8 5 L 8 5"
              dur="1s"
              repeatCount="indefinite"
              begin="0.5s"
            />
          </path>
          <path d="M -6 2 L -10 5 L -6 8" />
        </g>
      </g>

      {[
        { y: 120, icon: "clock", label: "Schedule" },
        { y: 230, icon: "gear", label: "Config" },
        { y: 340, icon: "doc", label: "Docs" },
      ].map((node, i) => (
        <g
          key={i}
          transform={`translate(720, ${node.y})`}
          filter="url(#shadow)"
        >
          <ellipse
            cx="25"
            cy="45"
            rx="30"
            ry="10"
            fill="#1e3a8a"
            opacity="0.3"
          />
          <rect
            x="0"
            y="10"
            width="50"
            height="40"
            rx="6"
            fill="url(#nodeGrad)"
            stroke="#6366f1"
            strokeWidth="2"
          />
          <rect x="2" y="0" width="46" height="35" rx="5" fill="#e0e7ff" />

          {node.icon === "clock" && (
            <g
              transform="translate(25, 17)"
              fill="none"
              stroke="#4f46e5"
              strokeWidth="2"
            >
              <circle cx="0" cy="0" r="8" />
              <path d="M 0 -5 L 0 0 L 4 4" />
            </g>
          )}

          {node.icon === "gear" && (
            <g
              transform="translate(25, 17)"
              fill="none"
              stroke="#4f46e5"
              strokeWidth="2"
            >
              <circle cx="0" cy="0" r="6" />
              <path d="M 0 -8 L 0 -10 M 0 8 L 0 10 M -8 0 L -10 0 M 8 0 L 10 0 M -6 -6 L -7 -7 M 6 6 L 7 7 M 6 -6 L 7 -7 M -6 6 L -7 7" />
              <animate
                attributeName="transform"
                values="translate(25, 17) rotate(0);translate(25, 17) rotate(360)"
                dur="4s"
                repeatCount="indefinite"
              />
            </g>
          )}

          {node.icon === "doc" && (
            <g
              transform="translate(25, 17)"
              fill="none"
              stroke="#4f46e5"
              strokeWidth="2"
            >
              <rect x="-6" y="-8" width="12" height="16" rx="1" />
              <path d="M -3 -4 L 3 -4 M -3 0 L 3 0 M -3 4 L 3 4" />
            </g>
          )}

          {activeNodes.has(i) && (
            <circle
              cx="25"
              cy="25"
              r="25"
              fill="none"
              stroke="#60a5fa"
              strokeWidth="2"
              opacity="0"
            >
              <animate
                attributeName="r"
                values="25;35;25"
                dur="1s"
                repeatCount="1"
              />
              <animate
                attributeName="opacity"
                values="0.8;0;0.8"
                dur="1s"
                repeatCount="1"
              />
            </circle>
          )}
        </g>
      ))}

      <g transform="translate(920, 310)" filter="url(#shadow)">
        <ellipse
          cx="50"
          cy="70"
          rx="70"
          ry="25"
          fill="#1e3a8a"
          opacity="0.3"
        />
        <rect
          x="0"
          y="20"
          width="100"
          height="60"
          rx="12"
          fill="url(#aiGrad)"
          stroke="#8b5cf6"
          strokeWidth="3"
        />
        <rect x="5" y="0" width="90" height="55" rx="10" fill="#e0e7ff" />
        <g
          transform="translate(50, 27)"
          fill="none"
          stroke="#6366f1"
          strokeWidth="2.5"
        >
          <path d="M -15 0 Q -18 -8 -10 -12 Q -8 -16 0 -14 Q 8 -16 10 -12 Q 18 -8 15 0 Q 18 8 10 12 Q 8 16 0 14 Q -8 16 -10 12 Q -18 8 -15 0 Z" />
          <circle cx="0" cy="0" r="5" fill="#6366f1">
            <animate
              attributeName="r"
              values="5;7;5"
              dur="1s"
              repeatCount="indefinite"
            />
          </circle>
          <circle cx="-8" cy="-4" r="2" fill="#8b5cf6">
            <animate
              attributeName="opacity"
              values="1;0.3;1"
              dur="0.8s"
              repeatCount="indefinite"
            />
          </circle>
          <circle cx="8" cy="-4" r="2" fill="#8b5cf6">
            <animate
              attributeName="opacity"
              values="0.3;1;0.3"
              dur="0.8s"
              repeatCount="indefinite"
            />
          </circle>
          <circle cx="-8" cy="4" r="2" fill="#8b5cf6">
            <animate
              attributeName="opacity"
              values="0.5;1;0.5"
              dur="0.9s"
              repeatCount="indefinite"
            />
          </circle>
          <circle cx="8" cy="4" r="2" fill="#8b5cf6">
            <animate
              attributeName="opacity"
              values="1;0.5;1"
              dur="0.9s"
              repeatCount="indefinite"
            />
          </circle>
        </g>
      </g>

      {[
        { x: 1120, y: 210, icon: "chart", label: "Analytics" },
        { x: 1120, y: 330, icon: "file", label: "Reports" },
        { x: 1120, y: 430, icon: "api", label: "API" },
        { x: 1220, y: 280, icon: "db", label: "Database" },
      ].map((node, i) => (
        <g
          key={i + 3}
          transform={`translate(${node.x}, ${node.y})`}
          filter="url(#shadow)"
        >
          <ellipse
            cx="30"
            cy="50"
            rx="35"
            ry="12"
            fill="#1e3a8a"
            opacity="0.3"
          />
          <rect
            x="0"
            y="10"
            width="60"
            height="45"
            rx="8"
            fill="url(#nodeGrad)"
            stroke="#6366f1"
            strokeWidth="2"
          />
          <rect x="3" y="0" width="54" height="40" rx="6" fill="#e0e7ff" />

          {node.icon === "chart" && (
            <g
              transform="translate(30, 20)"
              fill="none"
              stroke="#4f46e5"
              strokeWidth="2"
            >
              <path d="M -10 8 L -10 -8 L 10 -8" />
              <path d="M -8 4 L -4 0 L 0 2 L 4 -4 L 8 -2" />
            </g>
          )}

          {node.icon === "file" && (
            <g
              transform="translate(30, 20)"
              fill="none"
              stroke="#4f46e5"
              strokeWidth="2"
            >
              <path d="M -6 -8 L -6 8 L 6 8 L 6 -4 L 2 -8 Z" />
              <path d="M 2 -8 L 2 -4 L 6 -4" />
              <path d="M -3 0 L 3 0 M -3 3 L 3 3" />
            </g>
          )}

          {node.icon === "api" && (
            <g
              transform="translate(30, 20)"
              fill="#4f46e5"
              stroke="none"
            >
              <text
                textAnchor="middle"
                fontSize="12"
                fontWeight="bold"
                y="4"
              >
                API
              </text>
            </g>
          )}

          {node.icon === "db" && (
            <g
              transform="translate(30, 20)"
              fill="none"
              stroke="#4f46e5"
              strokeWidth="2"
            >
              <ellipse cx="0" cy="-4" rx="8" ry="4" />
              <path d="M -8 -4 L -8 4 M 8 -4 L 8 4" />
              <ellipse cx="0" cy="4" rx="8" ry="4" />
            </g>
          )}

          {activeNodes.has(i + 3) && (
            <circle
              cx="30"
              cy="30"
              r="30"
              fill="none"
              stroke="#60a5fa"
              strokeWidth="2"
              opacity="0"
            >
              <animate
                attributeName="r"
                values="30;40;30"
                dur="1s"
                repeatCount="1"
              />
              <animate
                attributeName="opacity"
                values="0.8;0;0.8"
                dur="1s"
                repeatCount="1"
              />
            </circle>
          )}
        </g>
      ))}

      {Array.from({ length: particleCount }, (_, i) => (
        <circle
          key={`particle-${i}`}
          cx={150 + i * (compact ? 120 : 60)}
          cy={120 + (i % 4) * 150}
          r="2.5"
          fill="#60a5fa"
          opacity="0.5"
        >
          <animate
            attributeName="cy"
            values={`${120 + (i % 4) * 150};${100 + (i % 4) * 150};${120 + (i % 4) * 150}`}
            dur={`${1.5 + (i % 2) * 0.5}s`}
            repeatCount="indefinite"
          />
          <animate
            attributeName="opacity"
            values="0.5;0.15;0.5"
            dur={`${1.2 + (i % 2) * 0.3}s`}
            repeatCount="indefinite"
          />
        </circle>
      ))}

      {!compact && (
        <>
          <text x="160" y="470" textAnchor="middle" fill="#94a3b8" fontSize="11" fontWeight="500">Data Source</text>
          <text x="330" y="420" textAnchor="middle" fill="#94a3b8" fontSize="11" fontWeight="500">AI Processing</text>
          <text x="550" y="230" textAnchor="middle" fill="#94a3b8" fontSize="11" fontWeight="500">Storage</text>
          <text x="745" y="410" textAnchor="middle" fill="#94a3b8" fontSize="11" fontWeight="500">Services</text>
          <text x="970" y="430" textAnchor="middle" fill="#94a3b8" fontSize="11" fontWeight="500">AI Hub</text>
          <text x="1150" y="520" textAnchor="middle" fill="#94a3b8" fontSize="11" fontWeight="500">Output</text>
        </>
      )}
    </svg>
  );

  if (fullscreen) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-950 via-blue-950 to-slate-950 flex items-center justify-center overflow-hidden relative">
        {/* Ambient orbs backdrop */}
        <div className="absolute inset-0 pointer-events-none">
          {[
            { x: "10%", y: "20%", size: "400px", color: "rgba(99,102,241,0.15)" },
            { x: "80%", y: "60%", size: "500px", color: "rgba(139,92,246,0.12)" },
            { x: "50%", y: "80%", size: "450px", color: "rgba(34,211,238,0.10)" },
          ].map((orb, i) => (
            <div
              key={i}
              style={{
                position: "absolute",
                left: orb.x,
                top: orb.y,
                width: orb.size,
                height: orb.size,
                borderRadius: "50%",
                background: `radial-gradient(circle, ${orb.color} 0%, transparent 70%)`,
                filter: "blur(40px)",
              }}
            />
          ))}
        </div>

        <div className="relative z-10 flex flex-col items-center gap-8 w-full max-w-6xl px-8">
          <div className="text-center space-y-4">
            <h1 className="text-5xl font-bold text-slate-100 tracking-tight">Guru</h1>
            <p className="text-lg text-blue-300/80 font-medium">Build Pipeline Active</p>
          </div>

          <div className="w-full scale-75 origin-top">
            {svgContent}
          </div>

          <div className="flex items-center justify-center gap-3">
            <div className="flex gap-1.5">
              {[0, 150, 300].map((delay) => (
                <motion.div
                  key={delay}
                  className="w-2 h-2 bg-blue-400 rounded-full"
                  animate={{ y: [0, -8, 0], opacity: [0.6, 1, 0.6] }}
                  transition={{
                    duration: 0.8,
                    repeat: Infinity,
                    delay: delay / 1000,
                    ease: "easeInOut",
                  }}
                />
              ))}
            </div>
            <span className="text-sm text-blue-300/80 font-medium tracking-wide">
              Guru is building your project...
            </span>
          </div>
        </div>
      </div>
    );
  }

  if (compact) {
    return (
      <div className="w-full h-full overflow-hidden relative bg-gradient-to-br from-slate-900 via-blue-950/90 to-slate-900 flex flex-col">
        <div className="flex-1 flex items-center justify-center min-h-0">
          {svgContent}
        </div>

        <div className="absolute inset-0 bg-gradient-to-t from-slate-900/80 via-transparent to-transparent pointer-events-none" />

        <div className="absolute bottom-0 left-0 right-0 flex items-center justify-center gap-2.5 pb-5">
          <div className="flex gap-1">
            {[0, 150, 300].map((delay) => (
              <motion.span
                key={delay}
                className="w-1.5 h-1.5 bg-blue-400 rounded-full"
                animate={{ y: [0, -6, 0] }}
                transition={{
                  duration: 0.6,
                  repeat: Infinity,
                  delay: delay / 1000,
                  ease: "easeInOut",
                }}
              />
            ))}
          </div>
          <span className="text-xs text-blue-300/80 font-medium tracking-wide">
            Guru is building your project...
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full h-screen bg-gradient-to-br from-slate-900 via-blue-900 to-slate-800 flex items-center justify-center overflow-hidden">
      {svgContent}
    </div>
  );
};

export default AISystemArchitecture;
