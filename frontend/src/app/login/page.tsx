'use client';

import { LoginForm } from '@/components/auth/LoginForm';
import AISystemArchitecture from '@/app/create/components/AISystemArchitecture';
import { motion } from 'framer-motion';

export default function LoginPage() {
  return (
    <div className="min-h-screen flex relative overflow-hidden">
      <div className="hidden lg:flex lg:w-[55%] xl:w-[60%] relative items-center justify-center bg-[#0a0e1f]">
        <div className="absolute inset-0">
          <div className="absolute top-0 left-1/4 w-[600px] h-[600px] bg-[var(--guru-accent)]/[0.07] rounded-full blur-[120px]" />
          <div className="absolute bottom-0 right-1/4 w-[500px] h-[500px] bg-[var(--guru-glow)]/[0.05] rounded-full blur-[100px]" />
        </div>

        <div className="absolute inset-0 bg-gradient-to-r from-transparent to-[#0a0e1f]/60 z-10 pointer-events-none" />
        <div className="absolute inset-0 bg-gradient-to-b from-[#0a0e1f]/40 via-transparent to-[#0a0e1f]/40 z-10 pointer-events-none" />

        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }}
          className="relative z-0 w-full h-full flex items-center justify-center"
        >
          <div className="w-full h-[100vh] relative">
            <AISystemArchitecture />
          </div>
        </motion.div>

        <div className="absolute bottom-12 left-12 z-20 max-w-md">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.8, duration: 0.6 }}
          >
            <div className="flex items-center gap-3 mb-4">
              <div className="h-[1px] w-8 bg-gradient-to-r from-[var(--guru-glow)] to-transparent" />
              <span className="text-xs font-semibold tracking-[0.2em] uppercase text-[var(--guru-light)]">Powered by AI</span>
            </div>
            <h2 className="text-2xl font-bold text-white/90 leading-tight mb-2">
              Build Smarter, Ship Faster
            </h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              GURU orchestrates AI agents to architect, code, and deploy your projects with enterprise-grade precision.
            </p>
          </motion.div>
        </div>

       
      </div>

      <div className="w-full lg:w-[45%] xl:w-[40%] flex items-center justify-center relative z-20 px-6 sm:px-12 lg:px-16 bg-white">
        <div className="absolute inset-0 bg-white lg:hidden" />

        <div className="absolute inset-0 opacity-[0.03] pointer-events-none" style={{
          backgroundImage: `radial-gradient(circle at 1px 1px, rgba(79,91,213,0.4) 1px, transparent 0)`,
          backgroundSize: '32px 32px',
        }} />

        <div className="absolute top-0 right-0 w-[400px] h-[400px] bg-[var(--guru-glow)]/[0.04] rounded-full blur-[100px] pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-[300px] h-[300px] bg-[var(--guru-accent)]/[0.03] rounded-full blur-[80px] pointer-events-none" />

        <div className="w-full max-w-md relative z-10">

          <LoginForm />

          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 1.2, duration: 0.5 }}
            className="mt-12 flex items-center justify-center gap-6"
          >
            {['Architecture', 'Code Gen', 'Deploy'].map((label, i) => (
              <div key={label} className="flex items-center gap-2">
                <div className="w-1.5 h-1.5 rounded-full bg-[var(--guru-glow)]" style={{ opacity: 0.5 + i * 0.2 }} />
                <span className="text-[11px] text-slate-400 font-medium tracking-wide">{label}</span>
              </div>
            ))}
          </motion.div>
        </div>
      </div>

      <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-[var(--guru-glow)]/15 to-transparent" />
    </div>
  );
}
