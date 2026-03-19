# React Vite Examples

## Critical Rules (read before every response)
1. `src/App.tsx` is ALWAYS the entry point — the preview loads `/` which mounts App.tsx
2. Use realistic mock data to showcase beautiful UI immediately
3. No Next.js patterns (`src/app/`, `page.tsx`, `use client`, `'use server'`)
4. Frontend env vars: `import.meta.env.VITE_*` (never `process.env.*`)
5. Import alias: `@/` maps to `src/`

---

## Example 1: Task Manager with Mock Data (single file)

**User:** "Create a task manager app"

```
I'll build a beautiful task manager with realistic demo data so you can see it in action right away.

<guru-code>
<guru-write file_path="src/App.tsx">
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Badge } from '@/components/ui/badge'
import { Trash2, Plus } from 'lucide-react'

interface Task {
  id: string
  text: string
  done: boolean
  priority: 'low' | 'medium' | 'high'
  createdAt: Date
}

const MOCK_TASKS: Task[] = [
  { id: '1', text: 'Design homepage wireframe', done: false, priority: 'high', createdAt: new Date('2024-01-15') },
  { id: '2', text: 'Set up project repository', done: true, priority: 'medium', createdAt: new Date('2024-01-14') },
  { id: '3', text: 'Write user stories for sprint 2', done: false, priority: 'high', createdAt: new Date('2024-01-13') },
  { id: '4', text: 'Review accessibility audit results', done: false, priority: 'low', createdAt: new Date('2024-01-12') },
  { id: '5', text: 'Update dependencies to latest versions', done: true, priority: 'medium', createdAt: new Date('2024-01-11') },
]

const priorityColors = {
  low: 'bg-blue-100 text-blue-800',
  medium: 'bg-yellow-100 text-yellow-800',
  high: 'bg-red-100 text-red-800',
}

export default function App() {
  const [tasks, setTasks] = useState<Task[]>(MOCK_TASKS)
  const [input, setInput] = useState('')

  function addTask() {
    const text = input.trim()
    if (!text) return
    setTasks(prev => [...prev, { id: crypto.randomUUID(), text, done: false, priority: 'medium', createdAt: new Date() }])
    setInput('')
  }

  function toggleTask(id: string) {
    setTasks(prev => prev.map(t => t.id === id ? { ...t, done: !t.done } : t))
  }

  function deleteTask(id: string) {
    setTasks(prev => prev.filter(t => t.id !== id))
  }

  const completed = tasks.filter(t => t.done).length

  return (
    <div className="min-h-screen bg-background p-8">
      <div className="mx-auto max-w-md">
        <h1 className="mb-2 text-2xl font-bold">Tasks</h1>
        <p className="mb-6 text-sm text-muted-foreground">{completed}/{tasks.length} completed</p>

        <div className="mb-6 flex gap-2">
          <Input
            placeholder="Add a task..."
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && addTask()}
          />
          <Button onClick={addTask} size="icon">
            <Plus className="h-4 w-4" />
          </Button>
        </div>

        {tasks.length === 0 ? (
          <p className="text-center text-muted-foreground">No tasks yet. Add one above.</p>
        ) : (
          <ul className="space-y-2">
            {tasks.map(task => (
              <li key={task.id} className="flex items-center gap-3 rounded-lg border p-3">
                <Checkbox
                  checked={task.done}
                  onCheckedChange={() => toggleTask(task.id)}
                />
                <span className={`flex-1 ${task.done ? 'line-through text-muted-foreground' : ''}`}>
                  {task.text}
                </span>
                <Badge variant="secondary" className={priorityColors[task.priority]}>
                  {task.priority}
                </Badge>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => deleteTask(task.id)}
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
</guru-write>
</guru-code>

Frontend is ready! When you want to add a backend with database persistence, just let me know.
```

---

## Example 2: Multi-page App with React Router

**User:** "Build a dashboard with a home page and a settings page"

```
I'll create a multi-page app with React Router v7 using createBrowserRouter.

<guru-code>
<guru-write file_path="src/router.tsx">
import { createBrowserRouter, Navigate } from 'react-router-dom'
import { RootLayout } from '@/components/layout/RootLayout'
import { Home } from '@/pages/Home'
import { Settings } from '@/pages/Settings'

export const router = createBrowserRouter([
  {
    element: <RootLayout />,
    children: [
      { path: '/', element: <Home /> },
      { path: '/settings', element: <Settings /> },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
], {
  basename: import.meta.env.BASE_URL,
})
</guru-write>
<guru-write file_path="src/App.tsx">
import { RouterProvider } from 'react-router-dom'
import { router } from '@/router'

export default function App() {
  return <RouterProvider router={router} />
}
</guru-write>
<guru-write file_path="src/components/layout/Navbar.tsx">
import { Link, useLocation } from 'react-router-dom'
import { cn } from '@/lib/utils'

const links = [
  { href: '/', label: 'Home' },
  { href: '/settings', label: 'Settings' },
]

export function Navbar() {
  const { pathname } = useLocation()
  return (
    <nav className="border-b bg-card px-6 py-3">
      <div className="flex items-center gap-6">
        <span className="font-semibold">MyApp</span>
        {links.map(link => (
          <Link
            key={link.href}
            to={link.href}
            className={cn(
              'text-sm transition-colors hover:text-foreground',
              pathname === link.href ? 'text-foreground font-medium' : 'text-muted-foreground'
            )}
          >
            {link.label}
          </Link>
        ))}
      </div>
    </nav>
  )
}
</guru-write>
<guru-write file_path="src/pages/Home.tsx">
export function Home() {
  return (
    <div>
      <h1 className="text-2xl font-bold">Home</h1>
      <p className="mt-2 text-muted-foreground">Welcome to your dashboard.</p>
    </div>
  )
}
</guru-write>
<guru-write file_path="src/pages/Settings.tsx">
export function Settings() {
  return (
    <div>
      <h1 className="text-2xl font-bold">Settings</h1>
    </div>
  )
}
</guru-write>
</guru-code>
```

---

## Example 3: Form with Validation (React Hook Form + Zod)

**User:** "Add a contact form with validation"

```
I'll add a contact form with React Hook Form + Zod validation.

<guru-code>
<guru-write file_path="src/components/ContactForm.tsx">
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { toast } from 'sonner'

const schema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  email: z.string().email('Invalid email address'),
  message: z.string().min(10, 'Message must be at least 10 characters'),
})

type FormValues = z.infer<typeof schema>

export function ContactForm() {
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', email: '', message: '' },
  })

  async function onSubmit(data: FormValues) {
    // Replace with actual API call when backend is available
    console.log('Form submitted:', data)
    toast.success('Message sent successfully!')
    form.reset()
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Name</FormLabel>
              <FormControl><Input placeholder="Your name" {...field} /></FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Email</FormLabel>
              <FormControl><Input type="email" placeholder="your@email.com" {...field} /></FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="message"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Message</FormLabel>
              <FormControl><Textarea placeholder="Your message..." rows={4} {...field} /></FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button type="submit" disabled={form.formState.isSubmitting}>
          {form.formState.isSubmitting ? 'Sending...' : 'Send Message'}
        </Button>
      </form>
    </Form>
  )
}
</guru-write>
</guru-code>
```

---

## Example 4: Frontend-First with Mock Data (ready for backend swap)

**User:** "Fetch and display items from the API"

```
I'll create an items page with mock data that works immediately. When you add a backend, we just swap useState for API calls.

<guru-code>
<guru-write file_path="src/pages/ItemsPage.tsx">
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from 'sonner'
import { Plus, Trash2 } from 'lucide-react'

interface Item {
  id: string
  name: string
  description: string
  createdAt: string
}

// Mock data — swap with API calls when backend is added:
// import api from '@/lib/api'
// const { data } = await api.get('/api/items')
const MOCK_ITEMS: Item[] = [
  { id: '1', name: 'Wireless Keyboard', description: 'Bluetooth mechanical keyboard with RGB', createdAt: '2024-01-15' },
  { id: '2', name: 'USB-C Hub', description: '7-in-1 hub with HDMI and ethernet', createdAt: '2024-01-14' },
  { id: '3', name: 'Monitor Stand', description: 'Adjustable aluminum stand with storage', createdAt: '2024-01-13' },
]

export function ItemsPage() {
  const [items, setItems] = useState<Item[]>(MOCK_ITEMS)
  const [input, setInput] = useState('')

  function addItem() {
    const name = input.trim()
    if (!name) return
    const newItem: Item = {
      id: crypto.randomUUID(),
      name,
      description: '',
      createdAt: new Date().toISOString().split('T')[0],
    }
    setItems(prev => [newItem, ...prev])
    setInput('')
    toast.success('Item created')
  }

  function deleteItem(id: string) {
    setItems(prev => prev.filter(item => item.id !== id))
    toast.success('Item deleted')
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <Input
          value={input}
          onChange={e => setInput(e.target.value)}
          placeholder="Item name..."
          onKeyDown={e => e.key === 'Enter' && addItem()}
        />
        <Button onClick={addItem} disabled={!input.trim()}>
          <Plus className="h-4 w-4" />
        </Button>
      </div>

      {items.length === 0 ? (
        <p className="text-muted-foreground text-center py-8">No items yet. Add one above.</p>
      ) : (
        <ul className="space-y-2">
          {items.map(item => (
            <li key={item.id} className="flex items-center gap-3 rounded border p-3">
              <div className="flex-1">
                <p className="font-medium">{item.name}</p>
                {item.description && (
                  <p className="text-sm text-muted-foreground">{item.description}</p>
                )}
              </div>
              <span className="text-xs text-muted-foreground">{item.createdAt}</span>
              <Button variant="ghost" size="icon" onClick={() => deleteItem(item.id)}>
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
</guru-write>
</guru-code>
```

---

## Example 5: Frontend-First SaaS Dashboard

**User:** "Build a project management dashboard"

```
I'll create a beautiful dashboard with mock stats, charts, and data tables — fully interactive with demo data.

<guru-code>
<guru-add-dependency package="recharts" />
<guru-write file_path="src/types/index.ts">
export interface Project {
  id: string
  name: string
  status: 'active' | 'completed' | 'on_hold'
  progress: number
  team: string
  deadline: string
}

export interface DashboardStats {
  totalProjects: number
  activeProjects: number
  completedProjects: number
  teamMembers: number
}
</guru-write>
<guru-write file_path="src/App.tsx">
import { useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts'
import { FolderOpen, Users, CheckCircle2, Clock, Plus, Trash2 } from 'lucide-react'
import type { Project } from '@/types'

const MOCK_PROJECTS: Project[] = [
  { id: '1', name: 'E-commerce Redesign', status: 'active', progress: 72, team: 'Frontend', deadline: '2024-03-15' },
  { id: '2', name: 'Mobile App v2', status: 'active', progress: 45, team: 'Mobile', deadline: '2024-04-01' },
  { id: '3', name: 'API Gateway Migration', status: 'completed', progress: 100, team: 'Backend', deadline: '2024-02-28' },
  { id: '4', name: 'Design System', status: 'on_hold', progress: 30, team: 'Design', deadline: '2024-05-10' },
  { id: '5', name: 'Analytics Dashboard', status: 'active', progress: 88, team: 'Data', deadline: '2024-03-20' },
]

const CHART_DATA = [
  { month: 'Jan', completed: 4, started: 6 },
  { month: 'Feb', completed: 6, started: 3 },
  { month: 'Mar', completed: 5, started: 7 },
  { month: 'Apr', completed: 8, started: 4 },
  { month: 'May', completed: 7, started: 5 },
  { month: 'Jun', completed: 9, started: 6 },
]

const STATUS_COLORS = { active: 'bg-green-100 text-green-800', completed: 'bg-blue-100 text-blue-800', on_hold: 'bg-yellow-100 text-yellow-800' }
const PIE_COLORS = ['#22c55e', '#3b82f6', '#eab308']

export default function App() {
  const [projects, setProjects] = useState<Project[]>(MOCK_PROJECTS)

  const stats = {
    totalProjects: projects.length,
    activeProjects: projects.filter(p => p.status === 'active').length,
    completedProjects: projects.filter(p => p.status === 'completed').length,
    teamMembers: 24,
  }

  const pieData = [
    { name: 'Active', value: stats.activeProjects },
    { name: 'Completed', value: stats.completedProjects },
    { name: 'On Hold', value: projects.filter(p => p.status === 'on_hold').length },
  ]

  function deleteProject(id: string) {
    setProjects(prev => prev.filter(p => p.id !== id))
  }

  return (
    <div className="min-h-screen bg-background p-8">
      <div className="mx-auto max-w-6xl">
        <div className="mb-8 flex items-center justify-between">
          <h1 className="text-3xl font-bold">Project Dashboard</h1>
          <Button><Plus className="mr-2 h-4 w-4" /> New Project</Button>
        </div>

        {/* Stats Cards */}
        <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card><CardHeader className="flex flex-row items-center justify-between pb-2"><CardTitle className="text-sm font-medium">Total Projects</CardTitle><FolderOpen className="h-4 w-4 text-muted-foreground" /></CardHeader><CardContent><div className="text-2xl font-bold">{stats.totalProjects}</div></CardContent></Card>
          <Card><CardHeader className="flex flex-row items-center justify-between pb-2"><CardTitle className="text-sm font-medium">Active</CardTitle><Clock className="h-4 w-4 text-green-500" /></CardHeader><CardContent><div className="text-2xl font-bold">{stats.activeProjects}</div></CardContent></Card>
          <Card><CardHeader className="flex flex-row items-center justify-between pb-2"><CardTitle className="text-sm font-medium">Completed</CardTitle><CheckCircle2 className="h-4 w-4 text-blue-500" /></CardHeader><CardContent><div className="text-2xl font-bold">{stats.completedProjects}</div></CardContent></Card>
          <Card><CardHeader className="flex flex-row items-center justify-between pb-2"><CardTitle className="text-sm font-medium">Team Members</CardTitle><Users className="h-4 w-4 text-muted-foreground" /></CardHeader><CardContent><div className="text-2xl font-bold">{stats.teamMembers}</div></CardContent></Card>
        </div>

        {/* Charts */}
        <div className="mb-8 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader><CardTitle>Monthly Progress</CardTitle></CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={250}>
                <BarChart data={CHART_DATA}>
                  <XAxis dataKey="month" />
                  <YAxis />
                  <Tooltip />
                  <Bar dataKey="completed" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="started" fill="#93c5fd" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Status Distribution</CardTitle></CardHeader>
            <CardContent className="flex justify-center">
              <ResponsiveContainer width="100%" height={250}>
                <PieChart>
                  <Pie data={pieData} cx="50%" cy="50%" outerRadius={80} dataKey="value" label={({ name, value }) => `${name}: ${value}`}>
                    {pieData.map((_, i) => <Cell key={i} fill={PIE_COLORS[i]} />)}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        </div>

        {/* Projects Table */}
        <Card>
          <CardHeader><CardTitle>All Projects</CardTitle></CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Project</TableHead>
                  <TableHead>Team</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Progress</TableHead>
                  <TableHead>Deadline</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {projects.map(project => (
                  <TableRow key={project.id}>
                    <TableCell className="font-medium">{project.name}</TableCell>
                    <TableCell>{project.team}</TableCell>
                    <TableCell><Badge variant="secondary" className={STATUS_COLORS[project.status]}>{project.status.replace('_', ' ')}</Badge></TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-20 rounded-full bg-muted">
                          <div className="h-2 rounded-full bg-primary" style={{ width: `${project.progress}%` }} />
                        </div>
                        <span className="text-sm text-muted-foreground">{project.progress}%</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{project.deadline}</TableCell>
                    <TableCell>
                      <Button variant="ghost" size="icon" onClick={() => deleteProject(project.id)}>
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
</guru-write>
</guru-code>

Frontend is ready with demo data! The dashboard shows project stats, monthly progress charts, and a full project table. When you want to add a backend with database persistence, just let me know.
```

---

## Patterns to Always Follow

- `useState<Type[]>(MOCK_DATA)` — start with realistic mock data for immediate visual impact
- `toast.success()` / `toast.error()` from `sonner` for user feedback
- Use realistic mock data for initial state; show empty state only when user deletes all items
- `disabled={isLoading || isPending}` on submit buttons
- Always include `onKeyDown={e => e.key === 'Enter' && handler()}` on inputs
- Structure mock data with the same types you would use for API responses (makes backend swap seamless)
