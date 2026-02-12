import AISystemArchitecture from './AISystemArchitecture';

/**
 * Examples of AISystemArchitecture component usage in different contexts
 */

// 1. Streaming Indicator in Chat (COMPACT MODE)
// Used in: ChatMessage.tsx
export function ChatStreamingIndicator() {
  return (
    <div className="w-full">
      <AISystemArchitecture compact />
    </div>
  );
}

// 2. Build Page - Full Screen (FULLSCREEN MODE)
// Use case: Project build progress page
export function BuildProgressPage() {
  return (
    <div className="w-screen h-screen">
      <AISystemArchitecture fullscreen />
    </div>
  );
}

// 3. Architecture Visualization Page (DEFAULT MODE)
// Use case: System architecture documentation
export function ArchitectureDocPage() {
  return (
    <div className="w-full h-screen flex flex-col">
      <header className="bg-slate-900 border-b border-slate-700 px-8 py-6">
        <h1 className="text-3xl font-bold text-slate-100">System Architecture</h1>
        <p className="text-slate-400 mt-2">AI Processing Pipeline</p>
      </header>
      
      <main className="flex-1 overflow-auto">
        <AISystemArchitecture />
      </main>
    </div>
  );
}

// 4. Modal/Dialog - Compact Mode
// Use case: Build status modal
export function BuildStatusModal({ isOpen }: { isOpen: boolean }) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50">
      <div className="bg-slate-900 rounded-xl border border-slate-700 w-full max-w-md h-96">
        <AISystemArchitecture compact />
      </div>
    </div>
  );
}

// 5. Loading State - Compact Mode
// Use case: Page loading overlay
export function PageLoadingOverlay() {
  return (
    <div className="fixed inset-0 bg-slate-950/90 backdrop-blur flex items-center justify-center z-40">
      <div className="w-96 h-48">
        <AISystemArchitecture compact />
      </div>
    </div>
  );
}

// 6. Sidebar Widget - Compact Mode
// Use case: Build status widget in sidebar
export function BuildStatusWidget() {
  return (
    <div className="w-full bg-slate-900 rounded-lg border border-slate-700 overflow-hidden">
      <div className="p-4 border-b border-slate-700">
        <h3 className="text-sm font-semibold text-slate-100">Build Status</h3>
      </div>
      <div className="h-40">
        <AISystemArchitecture compact />
      </div>
    </div>
  );
}

// 7. Card Layout - Multiple Compact Instances
// Use case: Build queue display
export function BuildQueueCards() {
  const builds = [
    { id: 1, name: 'Frontend Build', progress: 45 },
    { id: 2, name: 'Backend Build', progress: 78 },
    { id: 3, name: 'Documentation', progress: 12 },
  ];

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 p-6">
      {builds.map((build) => (
        <div
          key={build.id}
          className="bg-slate-900 rounded-lg border border-slate-700 overflow-hidden"
        >
          <div className="p-4 border-b border-slate-700">
            <h4 className="font-semibold text-slate-100">{build.name}</h4>
            <p className="text-xs text-slate-400 mt-1">{build.progress}% Complete</p>
          </div>
          <div className="h-32">
            <AISystemArchitecture compact />
          </div>
        </div>
      ))}
    </div>
  );
}

// 8. Responsive Full-Width - Default Mode
// Use case: Hero section or landing page
export function HeroArchitectureSection() {
  return (
    <section className="w-full py-16 bg-gradient-to-br from-slate-950 via-blue-950 to-slate-950">
      <div className="max-w-7xl mx-auto px-4">
        <div className="text-center mb-12">
          <h2 className="text-4xl font-bold text-slate-100 mb-2">
            Advanced AI Architecture
          </h2>
          <p className="text-lg text-slate-400">
            Scalable system design for modern applications
          </p>
        </div>

        <div className="h-96 rounded-xl overflow-hidden border border-slate-700">
          <AISystemArchitecture />
        </div>
      </div>
    </section>
  );
}

/**
 * IMPLEMENTATION CHECKLIST
 * 
 * When adding AISystemArchitecture to your page:
 * 
 * [ ] Choose the correct mode:
 *     - compact: Chat indicators, modals, sidebars, widgets
 *     - fullscreen: Build pages, initialization screens
 *     - default: Architecture docs, hero sections
 * 
 * [ ] Set appropriate container dimensions:
 *     - Compact: height 32-48 (128-192px)
 *     - Fullscreen: min-h-screen
 *     - Default: h-screen or h-96+
 * 
 * [ ] Ensure background compatibility:
 *     - Component includes own background in fullscreen mode
 *     - Compact mode uses transparent bg, needs parent bg
 *     - Default mode has standard gradient bg
 * 
 * [ ] Test animations on different devices:
 *     - Check frame rate on mobile (60fps target)
 *     - Verify overflow handling
 *     - Test dark/light theme compatibility
 * 
 * [ ] Performance considerations:
 *     - Lazy load component if off-screen
 *     - Use React.memo for static prop implementations
 *     - Monitor SVG rendering performance
 */
