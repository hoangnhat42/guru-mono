# React Vite Examples

## Critical Rules (read before every response)
1. `src/App.tsx` is ALWAYS the entry point — the preview loads `/` which mounts App.tsx
2. No mock data — empty state + user input forms only
3. No Next.js patterns (`src/app/`, `page.tsx`, `use client`, `'use server'`)
4. Frontend env vars: `import.meta.env.VITE_*` (never `process.env.*`)
5. Import alias: `@/` maps to `src/`

---

## Example 1: Simple Task Manager (single file)

**User:** "Create a task manager app"

```
I'll build a task manager with add, complete, and delete functionality in App.tsx.

<guru-code>
<guru-write file_path="src/App.tsx">
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Trash2, Plus } from 'lucide-react'

interface Task {
  id: string
  text: string
  done: boolean
  createdAt: Date
}

export default function App() {
  const [tasks, setTasks] = useState<Task[]>([])
  const [input, setInput] = useState('')

  function addTask() {
    const text = input.trim()
    if (!text) return
    setTasks(prev => [...prev, { id: crypto.randomUUID(), text, done: false, createdAt: new Date() }])
    setInput('')
  }

  function toggleTask(id: string) {
    setTasks(prev => prev.map(t => t.id === id ? { ...t, done: !t.done } : t))
  }

  function deleteTask(id: string) {
    setTasks(prev => prev.filter(t => t.id !== id))
  }

  return (
    <div className="min-h-screen bg-background p-8">
      <div className="mx-auto max-w-md">
        <h1 className="mb-6 text-2xl font-bold">Tasks</h1>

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
```

---

## Example 2: Multi-page App with React Router

**User:** "Build a dashboard with a home page and a settings page"

```
I'll create a multi-page app with React Router v7.

<guru-code>
<guru-write file_path="src/App.tsx">
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Navbar } from '@/components/layout/Navbar'
import { Home } from '@/pages/Home'
import { Settings } from '@/pages/Settings'

export default function App() {
  return (
    <BrowserRouter>
      <div className="min-h-screen bg-background">
        <Navbar />
        <main className="container mx-auto px-4 py-8">
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  )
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

## Example 4: TanStack Query (when backend exists)

**User:** "Fetch and display items from the API"

```
I'll use TanStack Query to fetch items from /api/v1/items with loading and error states.

<guru-code>
<guru-write file_path="src/pages/ItemsPage.tsx">
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from 'sonner'
import { Loader2, Plus, Trash2 } from 'lucide-react'

interface Item {
  id: string
  name: string
  createdAt: string
}

const API_BASE = import.meta.env.VITE_API_BASE ?? ''

async function fetchItems(): Promise<Item[]> {
  const res = await fetch(`${API_BASE}/api/v1/items`)
  if (!res.ok) throw new Error('Failed to fetch items')
  const json = await res.json()
  return json.data
}

async function createItem(name: string): Promise<Item> {
  const res = await fetch(`${API_BASE}/api/v1/items`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  })
  if (!res.ok) throw new Error('Failed to create item')
  const json = await res.json()
  return json.data
}

export function ItemsPage() {
  const [input, setInput] = useState('')
  const queryClient = useQueryClient()

  const { data: items = [], isLoading, error } = useQuery({
    queryKey: ['items'],
    queryFn: fetchItems,
  })

  const createMutation = useMutation({
    mutationFn: createItem,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['items'] })
      setInput('')
      toast.success('Item created')
    },
    onError: () => toast.error('Failed to create item'),
  })

  if (isLoading) return <div className="flex justify-center p-8"><Loader2 className="animate-spin" /></div>
  if (error) return <p className="text-destructive p-4">Error loading items</p>

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <Input
          value={input}
          onChange={e => setInput(e.target.value)}
          placeholder="Item name..."
          onKeyDown={e => e.key === 'Enter' && createMutation.mutate(input.trim())}
        />
        <Button
          onClick={() => createMutation.mutate(input.trim())}
          disabled={!input.trim() || createMutation.isPending}
        >
          <Plus className="h-4 w-4" />
        </Button>
      </div>

      {items.length === 0 ? (
        <p className="text-muted-foreground text-center py-8">No items yet.</p>
      ) : (
        <ul className="space-y-2">
          {items.map(item => (
            <li key={item.id} className="flex items-center gap-3 rounded border p-3">
              <span className="flex-1">{item.name}</span>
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

## Patterns to Always Follow

- `useState<Type[]>([])` — typed empty initial state
- `toast.success()` / `toast.error()` from `sonner` for user feedback
- Show `{items.length === 0 && <EmptyState />}` — never hide empty state
- `disabled={isLoading || isPending}` on submit buttons
- Always include `onKeyDown={e => e.key === 'Enter' && handler()}` on inputs
