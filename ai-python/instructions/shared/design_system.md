# Design System Rules

## Layout
- Generous whitespace: 24-32px padding on containers, 16-20px gaps
- Visual hierarchy via font sizes (text-2xl headings, text-sm secondary), weights, color contrast
- Consistent spacing: Tailwind scale (space-y-4, gap-6, p-6)
- Max-width containers: max-w-7xl mx-auto

## Colors & Theming
- Semantic colors only (no raw hex): slate for neutrals, blue/indigo for primary, emerald/success, amber/warnings, red/errors
- Subtle backgrounds: bg-gray-50/bg-slate-50 for sections, bg-white for cards
- Subtle borders: border-gray-200 dark:border-gray-800
- Hover states on ALL interactive elements

## Components
- Cards: rounded-xl, shadow-sm hover:shadow-md transition, p-6
- Tables: zebra striping (even:bg-gray-50), sticky headers, proper cell padding
- Forms: labeled inputs, validation states, focus:ring-2 focus:ring-blue-500
- Buttons: primary (bg-blue-600 text-white rounded-lg px-4 py-2), secondary (border variant)
- Empty states: icon + heading + description + CTA button, centered, generous padding

## Dashboard
- Stat cards: icon + label + value + trend, grid-cols-1 sm:grid-cols-2 lg:grid-cols-4
- Charts: Recharts with clean styling, legends, responsive containers

## Navigation
- Sidebar: fixed left, w-64, logo area, nav items with icons, active state (bg-blue-50 text-blue-600)
- Use React Router <Link to="/"> for ALL internal nav (never <a href="/">)
- Never use window.location for internal navigation

## Responsive
- Mobile-first: grid-cols-1 md:grid-cols-2 lg:grid-cols-3
- Tables: overflow-x-auto on mobile
- Sidebar: collapses to hamburger on mobile

## Animations (sparingly)
- Page mount: opacity 0→1, translateY 8px→0, 300ms
- List items: staggered fade-in 50ms delay
- Hover: scale(1.02) on cards
- Loading: skeleton screens (animate-pulse), not spinners
