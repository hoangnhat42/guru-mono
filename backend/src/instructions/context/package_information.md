# Package Information

## Frontend — Pre-installed Packages

### Core Framework
- `react` ^19.0.0 — React 19
- `react-dom` ^19.0.0 — DOM renderer
- `typescript` ^5 — TypeScript
- `vite` ^6 — build tool and dev server
- `@vitejs/plugin-react` — React plugin for Vite
- `@tailwindcss/vite` — Tailwind CSS v4 via Vite plugin

### UI & Styling
- `tailwindcss` ^4 — utility-first CSS
- `tailwind-merge` ^3 — merge Tailwind classes safely: `cn(clsx(...), twMerge(...))`
- `clsx` ^2 — conditional class names
- `class-variance-authority` ^0.7 — variant-based component styling
- `tw-animate-css` — CSS animation utilities

### shadcn/ui Components (in `src/components/ui/`)
All components follow the shadcn/ui pattern — import from `@/components/ui/<name>`:
`accordion`, `alert`, `alert-dialog`, `avatar`, `badge`, `breadcrumb`, `button`, `calendar`, `card`, `carousel`, `chart`, `checkbox`, `collapsible`, `command`, `context-menu`, `dialog`, `drawer`, `dropdown-menu`, `form`, `hover-card`, `input`, `input-otp`, `label`, `menubar`, `navigation-menu`, `pagination`, `popover`, `progress`, `radio-group`, `resizable`, `scroll-area`, `select`, `separator`, `sheet`, `sidebar`, `skeleton`, `slider`, `sonner`, `switch`, `table`, `tabs`, `textarea`, `toast`, `toggle`, `toggle-group`, `tooltip`

```tsx
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
```

### Routing
- `react-router-dom` ^7 — client-side routing
```tsx
import { BrowserRouter, Routes, Route, Link, useNavigate, useParams } from 'react-router-dom'
```

### Server State / Data Fetching
- `@tanstack/react-query` ^5 — async state management
- `@tanstack/react-table` ^8 — headless table logic
```tsx
import { useQuery, useMutation, useQueryClient, QueryClient, QueryClientProvider } from '@tanstack/react-query'
```

### Forms & Validation
- `react-hook-form` ^7 — form state management
- `@hookform/resolvers` ^5 — adapter for Zod
- `zod` ^3 — schema validation
```tsx
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
const schema = z.object({ name: z.string().min(1), email: z.string().email() })
```

### Date Handling
- `date-fns` ^4 — date manipulation
- `react-day-picker` 8.10 — date picker UI
```tsx
import { format, parseISO, addDays } from 'date-fns'
```

### Icons
- `lucide-react` ^0.513 — SVG icon library
```tsx
import { Plus, Trash2, Edit, Search, ChevronDown } from 'lucide-react'
```

### Notifications & Toasts
- `sonner` ^2 — toast notifications (via shadcn/ui's `<Toaster />`)
```tsx
import { toast } from 'sonner'
toast.success('Saved!') | toast.error('Failed!') | toast.promise(promise, { loading: '...', success: '...', error: '...' })
```

### Charts
- `recharts` ^2 — React chart library
```tsx
import { LineChart, BarChart, PieChart, AreaChart, Line, Bar, Pie, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts'
```

### Theme
- `next-themes` ^0.4 — dark/light/system theme switching
```tsx
import { ThemeProvider } from 'next-themes'
import { useTheme } from 'next-themes'
```

### Other
- `xlsx` — Excel/CSV import-export
- `cmdk` ^1 — command palette (`<Command />` from shadcn)
- `embla-carousel-react` ^8 — carousel component

---

## Backend — Pre-installed Packages (in `backend/`)

### Framework
- `express` ^5.1 — web framework
- `cors` ^2.8 — CORS middleware
- `helmet` ^8 — security headers
- `morgan` ^1.10 — HTTP request logger
- `dotenv` ^16 — env file loading

### Database
- `drizzle-orm` ^0.43 — TypeScript ORM
- `postgres` ^3.4 — PostgreSQL driver
- `drizzle-kit` ^0.31 — `db:push` CLI tool

### Validation
- `zod` ^3 — schema validation (same as frontend)

### Types
- `@types/express` ^5, `@types/cors`, `@types/morgan`, `@types/node` ^20
- `typescript` ^5

---

## Installing New Packages

### Frontend package
```xml
<guru-add-dependency package="axios" />
<guru-add-dependency package="@types/lodash" />
```

### Backend package
```xml
<guru-add-dependency package="bcryptjs" scope="backend" />
<guru-add-dependency package="@types/bcryptjs" scope="backend" />
```

### Rules
- NEVER modify `package.json` directly
- NEVER modify `bun.lock`
- NEVER add packages that are already installed (check this list first)
- Prefer packages already listed above before adding new ones

---

## Common Package Combinations

### Authentication (backend)
```xml
<guru-add-dependency package="jsonwebtoken" scope="backend" />
<guru-add-dependency package="bcryptjs" scope="backend" />
<guru-add-dependency package="@types/jsonwebtoken" scope="backend" />
<guru-add-dependency package="@types/bcryptjs" scope="backend" />
```

### File upload (backend)
```xml
<guru-add-dependency package="multer" scope="backend" />
<guru-add-dependency package="@types/multer" scope="backend" />
```

### Email (backend)
```xml
<guru-add-dependency package="nodemailer" scope="backend" />
<guru-add-dependency package="@types/nodemailer" scope="backend" />
```

### PDF generation (backend)
```xml
<guru-add-dependency package="pdfkit" scope="backend" />
```
