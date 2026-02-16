# Next.js Examples

## When to Use This File
- User requests Next.js project creation or routing
- App Router implementation and file-based routing
- Client components with interactivity
- Next.js optimization features

## ⚠️ IMPORTANT RULES FOR ALL EXAMPLES
1. **No mock/seed data**: Do NOT hardcode arrays of fake data. Use empty state + user input forms.
2. **No API routes**: Do NOT create `src/app/api/.../route.ts` unless the user explicitly asks.
3. **Frontend-only**: Focus on UI components, state management via `useState`, and user-driven data.
4. **All content at root `/`**: Always render primary UI at `src/app/page.tsx`.

## Example 1: Task Manager App (Frontend-Only, No Mock Data)

**User Message:**
Create a task management application.

**AI Response:**
I'll create a task management app with add/delete/toggle functionality. All data is managed in client state — no mock data, no backend.

<guru-write file_path="src/app/page.tsx">
import { TaskManager } from '@/components/TaskManager';

export default function Home() {
  return (
    <main className="min-h-screen bg-gray-50">
      <TaskManager />
    </main>
  );
}
</guru-write>

<guru-write file_path="src/components/TaskManager.tsx">
'use client';
import React, { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Plus, Trash2, CheckCircle2, Circle } from 'lucide-react';

interface Task {
  id: string;
  title: string;
  completed: boolean;
  createdAt: Date;
}

export function TaskManager() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [newTaskTitle, setNewTaskTitle] = useState('');

  const addTask = () => {
    if (!newTaskTitle.trim()) return;
    console.log('Adding task:', newTaskTitle);
    const task: Task = {
      id: crypto.randomUUID(),
      title: newTaskTitle.trim(),
      completed: false,
      createdAt: new Date(),
    };
    setTasks(prev => [task, ...prev]);
    setNewTaskTitle('');
  };

  const toggleTask = (id: string) => {
    console.log('Toggling task:', id);
    setTasks(prev =>
      prev.map(t => (t.id === id ? { ...t, completed: !t.completed } : t))
    );
  };

  const deleteTask = (id: string) => {
    console.log('Deleting task:', id);
    setTasks(prev => prev.filter(t => t.id !== id));
  };

  const completedCount = tasks.filter(t => t.completed).length;

  return (
    <div className="container mx-auto px-4 py-8 max-w-2xl">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between">
            <span>Task Manager</span>
            {tasks.length > 0 && (
              <Badge variant="secondary">
                {completedCount}/{tasks.length} done
              </Badge>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Add task form */}
          <div className="flex gap-2">
            <Input
              placeholder="Enter a new task..."
              value={newTaskTitle}
              onChange={e => setNewTaskTitle(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && addTask()}
            />
            <Button onClick={addTask} disabled={!newTaskTitle.trim()}>
              <Plus className="h-4 w-4 mr-1" /> Add
            </Button>
          </div>

          {/* Empty state */}
          {tasks.length === 0 ? (
            <div className="text-center py-12 text-gray-500">
              <p className="text-lg mb-1">No tasks yet</p>
              <p className="text-sm">Add your first task above to get started</p>
            </div>
          ) : (
            <ul className="space-y-2">
              {tasks.map(task => (
                <li
                  key={task.id}
                  className="flex items-center gap-3 p-3 rounded-lg border hover:bg-gray-50 transition-colors"
                >
                  <button onClick={() => toggleTask(task.id)} className="shrink-0">
                    {task.completed ? (
                      <CheckCircle2 className="h-5 w-5 text-green-500" />
                    ) : (
                      <Circle className="h-5 w-5 text-gray-300" />
                    )}
                  </button>
                  <span className={`flex-1 ${task.completed ? 'line-through text-gray-400' : ''}`}>
                    {task.title}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => deleteTask(task.id)}
                  >
                    <Trash2 className="h-4 w-4 text-red-400" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
</guru-write>

## Example 2: Contact Form (Frontend-Only, No Backend)

**User Message:**
Create a contact form page.

**AI Response:**
I'll create a contact form with validation, all frontend-only. No API route — the form collects data and shows a success state.

<guru-write file_path="src/app/page.tsx">
import { ContactForm } from '@/components/ContactForm';

export default function Home() {
  return (
    <main className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <ContactForm />
    </main>
  );
}
</guru-write>

<guru-write file_path="src/components/ContactForm.tsx">
'use client';
import React, { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { CheckCircle2, Send } from 'lucide-react';

interface FormData {
  name: string;
  email: string;
  message: string;
}

export function ContactForm() {
  const [formData, setFormData] = useState<FormData>({ name: '', email: '', message: '' });
  const [submitted, setSubmitted] = useState(false);
  const [errors, setErrors] = useState<Partial<FormData>>({});

  const validate = (): boolean => {
    const newErrors: Partial<FormData> = {};
    if (!formData.name.trim()) newErrors.name = 'Name is required';
    if (!formData.email.trim()) newErrors.email = 'Email is required';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) newErrors.email = 'Invalid email';
    if (!formData.message.trim()) newErrors.message = 'Message is required';
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    console.log('Form submitted:', formData);
    setSubmitted(true);
  };

  if (submitted) {
    return (
      <Card className="w-full max-w-md">
        <CardContent className="pt-6 text-center space-y-4">
          <CheckCircle2 className="h-12 w-12 text-green-500 mx-auto" />
          <h3 className="text-xl font-semibold">Message Sent!</h3>
          <p className="text-gray-500">Thank you, {formData.name}. We'll get back to you soon.</p>
          <Button variant="outline" onClick={() => { setSubmitted(false); setFormData({ name: '', email: '', message: '' }); }}>
            Send Another
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>Contact Us</CardTitle>
        <CardDescription>Fill out the form below and we'll get back to you.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="name">Name</Label>
            <Input id="name" value={formData.name} onChange={e => setFormData(prev => ({ ...prev, name: e.target.value }))} />
            {errors.name && <p className="text-sm text-red-500">{errors.name}</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" value={formData.email} onChange={e => setFormData(prev => ({ ...prev, email: e.target.value }))} />
            {errors.email && <p className="text-sm text-red-500">{errors.email}</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="message">Message</Label>
            <Textarea id="message" rows={4} value={formData.message} onChange={e => setFormData(prev => ({ ...prev, message: e.target.value }))} />
            {errors.message && <p className="text-sm text-red-500">{errors.message}</p>}
          </div>
          <Button type="submit" className="w-full"><Send className="h-4 w-4 mr-2" /> Send Message</Button>
        </form>
      </CardContent>
    </Card>
  );
}
</guru-write>

## Example 3: Dashboard with Client Components (No Mock Data)

**User Message:**
Create a dashboard with stats and a data table.

**AI Response:**
I'll create a dashboard with stats cards and an interactive data table. Users can add entries via a form — no hardcoded mock data.

<guru-write file_path="src/app/page.tsx">
import { Dashboard } from '@/components/Dashboard';

export default function Home() {
  return (
    <main className="min-h-screen bg-gray-50">
      <Dashboard />
    </main>
  );
}
</guru-write>

<guru-write file_path="src/components/Dashboard.tsx">
'use client';
import React, { useState, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Users, DollarSign, TrendingUp, Plus, Trash2 } from 'lucide-react';

interface Entry {
  id: string;
  name: string;
  email: string;
  role: string;
  status: 'active' | 'inactive';
}

export function Dashboard() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [newEntry, setNewEntry] = useState({ name: '', email: '', role: '', status: 'active' as const });

  const stats = useMemo(() => ({
    total: entries.length,
    active: entries.filter(e => e.status === 'active').length,
    inactive: entries.filter(e => e.status === 'inactive').length,
  }), [entries]);

  const addEntry = () => {
    if (!newEntry.name.trim() || !newEntry.email.trim()) return;
    console.log('Adding entry:', newEntry);
    setEntries(prev => [...prev, { ...newEntry, id: crypto.randomUUID() }]);
    setNewEntry({ name: '', email: '', role: '', status: 'active' });
    setShowForm(false);
  };

  const removeEntry = (id: string) => {
    console.log('Removing entry:', id);
    setEntries(prev => prev.filter(e => e.id !== id));
  };

  return (
    <div className="container mx-auto px-4 py-8 space-y-6">
      <h1 className="text-3xl font-bold">Dashboard</h1>

      {/* Stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Total</CardTitle>
            <Users className="h-4 w-4 text-gray-500" />
          </CardHeader>
          <CardContent><div className="text-2xl font-bold">{stats.total}</div></CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Active</CardTitle>
            <TrendingUp className="h-4 w-4 text-green-500" />
          </CardHeader>
          <CardContent><div className="text-2xl font-bold text-green-600">{stats.active}</div></CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Inactive</CardTitle>
            <DollarSign className="h-4 w-4 text-red-500" />
          </CardHeader>
          <CardContent><div className="text-2xl font-bold text-red-600">{stats.inactive}</div></CardContent>
        </Card>
      </div>

      {/* Add form */}
      <div className="flex justify-end">
        <Button onClick={() => setShowForm(!showForm)}>
          <Plus className="h-4 w-4 mr-1" /> Add Entry
        </Button>
      </div>

      {showForm && (
        <Card>
          <CardContent className="pt-6">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
              <div className="space-y-2">
                <Label>Name</Label>
                <Input value={newEntry.name} onChange={e => setNewEntry(prev => ({ ...prev, name: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label>Email</Label>
                <Input type="email" value={newEntry.email} onChange={e => setNewEntry(prev => ({ ...prev, email: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label>Role</Label>
                <Input value={newEntry.role} onChange={e => setNewEntry(prev => ({ ...prev, role: e.target.value }))} />
              </div>
              <Button onClick={addEntry} disabled={!newEntry.name.trim() || !newEntry.email.trim()}>Save</Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Table */}
      {entries.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-gray-500">
            <p className="text-lg mb-1">No entries yet</p>
            <p className="text-sm">Click "Add Entry" to get started</p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-[50px]" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.map(entry => (
                  <TableRow key={entry.id}>
                    <TableCell className="font-medium">{entry.name}</TableCell>
                    <TableCell>{entry.email}</TableCell>
                    <TableCell>{entry.role}</TableCell>
                    <TableCell>
                      <Badge variant={entry.status === 'active' ? 'default' : 'secondary'}>
                        {entry.status}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Button variant="ghost" size="sm" onClick={() => removeEntry(entry.id)}>
                        <Trash2 className="h-4 w-4 text-red-400" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
</guru-write>

## Best Practices

### Frontend-Only Patterns (Default)
- Use `useState` with empty initial state — let the user populate data via forms
- Always show **empty states** with helpful messages
- Use client components (`'use client'`) for interactive UIs
- Use **Dexie (IndexedDB)** if the user needs client-side data persistence without a backend

### When User Asks for Backend
- Only then create API routes (`src/app/api/.../route.ts`)
- Only then use React Query for server state fetching
- Only then include seed/mock data if explicitly requested

### Key Guidelines
1. **All primary UI at `src/app/page.tsx`** — preview iframe always loads `/`
2. **No mock/seed data** — use empty state + user input
3. **No API routes by default** — only when explicitly requested
4. **Client components for interactivity** — most apps need `'use client'`
5. **Extract components** to `src/components/` to keep page.tsx clean