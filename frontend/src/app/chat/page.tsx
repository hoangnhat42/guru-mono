"use client";

import { useState } from "react";
import { LeftSidebar } from "@/components/layout/LeftSidebar";
import {
  FiMessageSquare,
  FiUsers,
  FiBarChart2,
  FiTool,
  FiHelpCircle,
  FiGrid,
  FiDollarSign,
  FiLink,
  FiPlus,
  FiMenu,
  FiClock,
  FiArrowUp,
} from "react-icons/fi";

interface TabItem {
  id: string;
  label: string;
  icon: React.ReactNode;
}

interface QuickAction {
  id: string;
  question: string;
  icon: React.ReactNode;
  iconBg: string;
}

const tabs: TabItem[] = [
  { id: "ask-guru", label: "Ask GURU", icon: <FiMessageSquare /> },
  { id: "expert-minds", label: "Expert Minds", icon: <FiUsers /> },
  { id: "optimize-ops", label: "Optimize Ops", icon: <FiBarChart2 /> },
  { id: "tech-support", label: "Tech Support", icon: <FiTool /> },
];

const quickActions: QuickAction[] = [
  {
    id: "1",
    question: "How do I create a new project?",
    icon: <FiHelpCircle />,
    iconBg: "bg-blue-100 text-blue-600",
  },
  {
    id: "2",
    question: "What industries does GURU support?",
    icon: <FiGrid />,
    iconBg: "bg-purple-100 text-purple-600",
  },
  {
    id: "3",
    question: "How much does GURU cost?",
    icon: <FiDollarSign />,
    iconBg: "bg-green-100 text-green-600",
  },
  {
    id: "4",
    question: "Can GURU integrate with my ERP / accounting?",
    icon: <FiLink />,
    iconBg: "bg-indigo-100 text-indigo-600",
  },
];

export default function ChatPage() {
  const [activeTab, setActiveTab] = useState("ask-guru");
  const [inputValue, setInputValue] = useState("");

  const handleSendMessage = () => {
    if (inputValue.trim()) {
      console.log("Sending message:", inputValue);
      setInputValue("");
    }
  };

  const handleQuickAction = (question: string) => {
    setInputValue(question);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  return (
    <div className="flex h-screen bg-background text-foreground overflow-hidden">
      {/* Left Sidebar */}
      <LeftSidebar />

      {/* Main Content */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Ambient gradient background */}
        <div className="fixed inset-0 pointer-events-none overflow-hidden">
          <div className="absolute -top-1/2 -left-1/4 w-[800px] h-[800px] rounded-full bg-[var(--guru-accent)]/5 blur-[120px] animate-gradient" />
          <div className="absolute -bottom-1/4 -right-1/4 w-[600px] h-[600px] rounded-full bg-[var(--guru-mid)]/10 blur-[100px] animate-gradient animation-delay-2000" />
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto relative">
          <div className="max-w-3xl mx-auto px-6 py-12 flex flex-col items-center">
            {/* GURU Icon */}
            <div className="w-20 h-20 rounded-2xl bg-[var(--guru-accent)] flex items-center justify-center mb-8 shadow-lg shadow-[var(--guru-accent)]/25">
              <svg
                width="40"
                height="40"
                viewBox="0 0 24 24"
                fill="none"
                stroke="white"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                <path d="M8 10h.01" />
                <path d="M12 10h.01" />
                <path d="M16 10h.01" />
              </svg>
            </div>

            {/* Heading */}
            <h1 className="text-3xl font-bold text-foreground mb-3 text-center">
              How can I help you today?
            </h1>
            <p className="text-[var(--muted-foreground)] text-center mb-8 max-w-xl">
              Ask me about GURU, get operations advice from expert minds, or learn how to optimize your workflows
            </p>

            {/* Tabs */}
            <div className="flex items-center gap-1 p-1.5 bg-[var(--glass-bg)] rounded-xl mb-6">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2 px-4 py-3 rounded-lg transition-all duration-200 ${
                    activeTab === tab.id
                      ? "bg-[var(--guru-accent)] text-white shadow-lg shadow-[var(--guru-accent)]/25"
                      : "text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--glass-bg)]"
                  }`}
                >
                  <span className="text-lg">{tab.icon}</span>
                  <span className="text-sm font-medium">{tab.label}</span>
                </button>
              ))}
            </div>

            {/* Description Bar */}
            <div className="w-full glass rounded-xl px-5 py-4 mb-8 flex items-center gap-3">
              <FiMessageSquare className="w-5 h-5 text-[var(--muted-foreground)]" />
              <span className="text-[var(--muted-foreground)] text-sm">
                Product questions, feature guides, pricing, onboarding, and general GURU inquiries.
              </span>
            </div>

            {/* Quick Actions Grid */}
            <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
              {quickActions.map((action) => (
                <button
                  key={action.id}
                  onClick={() => handleQuickAction(action.question)}
                  className="flex items-center gap-4 p-5 glass rounded-xl hover:bg-[var(--glass-bg-strong)] transition-all duration-200 text-left group cursor-pointer"
                >
                  <div
                    className={`w-10 h-10 rounded-lg flex items-center justify-center ${action.iconBg}`}
                  >
                    <span className="text-lg">{action.icon}</span>
                  </div>
                  <span className="text-[var(--foreground)] text-sm font-medium group-hover:text-[var(--guru-accent)] transition-colors">
                    {action.question}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Chat Input - Fixed at Bottom */}
        <div className="relative z-10 px-6 py-4">
          <div className="max-w-3xl mx-auto">
            <div className="glass-strong rounded-2xl border border-[var(--glass-border)] flex items-center gap-2 px-4 py-3">
              {/* Action Buttons */}
              <button className="p-2 text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--glass-bg)] rounded-lg transition-colors">
                <FiPlus className="w-5 h-5" />
              </button>
              <button className="p-2 text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--glass-bg)] rounded-lg transition-colors">
                <FiMenu className="w-5 h-5" />
              </button>
              <button className="p-2 text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--glass-bg)] rounded-lg transition-colors">
                <FiClock className="w-5 h-5" />
              </button>

              {/* Divider */}
              <div className="w-px h-6 bg-[var(--glass-border)]" />

              {/* Input */}
              <input
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="How can I help you today?"
                className="flex-1 bg-transparent border-none outline-none text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] text-sm"
              />

              {/* Send Button */}
              <button
                onClick={handleSendMessage}
                disabled={!inputValue.trim()}
                className={`p-2.5 rounded-xl transition-all duration-200 ${
                  inputValue.trim()
                    ? "bg-[var(--guru-accent)] text-white shadow-lg shadow-[var(--guru-accent)]/25 hover:shadow-xl"
                    : "bg-[var(--glass-bg)] text-[var(--muted-foreground)]"
                }`}
              >
                <FiArrowUp className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
