# AISystemArchitecture Component Usage Guide

## Overview
Unified component that displays AI system architecture visualization with three rendering modes. Replaces the deprecated `GuruBuilding` component.

## Props

```typescript
interface AISystemArchitectureProps {
  compact?: boolean;      // Compact mode for streaming indicators
  fullscreen?: boolean;   // Fullscreen mode for build pages
}
```

## Modes

### 1. Default Mode (No Props)
```tsx
<AISystemArchitecture />
```
- Full height/width SVG diagram
- Shows complete system architecture
- Best for standalone pages

**Use cases:**
- Dedicated architecture visualization pages
- Full-screen build progress displays

---

### 2. Compact Mode (`compact={true}`)
```tsx
<AISystemArchitecture compact />
```
- Smaller SVG with 8 particles instead of 20
- Loading indicator with 3 animated dots at bottom
- Perfect for inline/embedded use
- Height-optimized for chat interfaces

**Use cases:**
- Chat streaming indicator (ChatMessage component)
- Sidebar widgets
- Modal dialogs
- Small preview cards

**Features:**
- Gradient background: `from-slate-900 via-blue-950/90 to-slate-900`
- Bottom status text: "Guru is building your project..."
- Smooth fade-in/out animations on dots

---

### 3. Fullscreen Mode (`fullscreen={true}`)
```tsx
<AISystemArchitecture fullscreen />
```
- Complete page layout replacement
- Centered SVG with ambient orb backdrop
- Large heading and status text
- Replaces old `GuruBuilding` component

**Use cases:**
- Build progress pages
- Project initialization screens
- Loading overlays
- Build pipeline displays

**Features:**
- Rich background with 3 animated orbs
- Large "Guru" heading (text-5xl)
- "Build Pipeline Active" subtitle
- Scaled SVG (75%) for better fit
- Enhanced particle animations with opacity variation

---

## Styling Integration

All modes use **Tailwind CSS** with custom color variables:
- `from-slate-950`, `via-blue-950`, `to-slate-950` (fullscreen)
- `from-slate-900`, `via-blue-950/90` (compact)
- `bg-blue-400` (animated dots)
- `text-blue-300/80` (status text)

## Animation Details

### Compact Dots
- Duration: 0.6s per cycle
- Vertical translation: 0 → -6px → 0
- Staggered delays: 0ms, 150ms, 300ms

### Fullscreen Dots
- Duration: 0.8s per cycle
- Animations: vertical movement + opacity fade
- Opacity: 0.6 → 1 → 0.6
- Enhanced visual impact

### SVG Elements
- Data flow particles with 2s animation paths
- Node pulse animations (1-1.5s cycles)
- Rotating gear icon (4s)
- Blinking connection lines

---

## Migration from GuruBuilding

**Old:**
```tsx
import GuruBuilding from './GuruBuilding'

export default function BuildPage() {
  return <GuruBuilding />
}
```

**New:**
```tsx
import AISystemArchitecture from './AISystemArchitecture'

export default function BuildPage() {
  return <AISystemArchitecture fullscreen />
}
```

---

## Color Palette

| Element | Color | Usage |
|---------|-------|-------|
| Primary Nodes | `#6366f1` | AI Processing, Storage |
| AI Hub | `#8b5cf6` | AI-specific nodes |
| Accent | `#22d3ee` | LED indicators, connections |
| Success | `#22c55e` | Completion status |
| Error | `#ef4444` | Alert states |
| Muted | `#94a3b8` | Labels, secondary text |

---

## Performance Notes

- SVG particles capped at 20 (default) / 8 (compact)
- Framer Motion animations optimized with GPU acceleration
- No unnecessary re-renders with memoization
- Smooth transitions via `ease-in-out` / `easeInOut`

---

## Future Enhancements

- [ ] Add `showLabels` prop to toggle architecture labels
- [ ] Expose SVG viewBox scaling for responsive behavior
- [ ] Add `duration` prop to customize animation speeds
- [ ] Support for custom color themes via CSS variables
- [ ] Export static SVG snapshot functionality
