# State Management Examples

## When to Use This File
- User requests data flow or state updates
- React Query usage and server state management
- Local state management with useState/useContext
- Global state management patterns
- State synchronization between components

## ⚠️ IMPORTANT: No Mock Data
- Do NOT create fake API functions that return hardcoded data
- Use `useState` with empty initial state and let users add data via forms
- Only use React Query when the user explicitly asks to connect to a real API
- Use Dexie (IndexedDB) for client-side data persistence when needed

## Example 1: Local State Management with User Input

**User Message:**
Create a user management interface with state management.

**AI Response:**
I'll create a user management interface using local state. Users can add and manage entries directly — no mock data or fake API.

<guru-code>
Let's create a user management component with proper state management:

<guru-write file_path="src/components/UserManager.tsx">
'use client';
import React, { useState, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { Plus, Trash2, Search } from 'lucide-react';

interface User {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'user' | 'editor';
  createdAt: Date;
}

export function UserManager() {
  const [users, setUsers] = useState<User[]>([]);
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [newUser, setNewUser] = useState({ name: '', email: '', role: 'user' as const });

  const filteredUsers = useMemo(() => {
    if (!search.trim()) return users;
    const q = search.toLowerCase();
    return users.filter(u =>
      u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)
    );
  }, [users, search]);

  const addUser = () => {
    if (!newUser.name.trim() || !newUser.email.trim()) return;

    const exists = users.some(u => u.email === newUser.email);
    if (exists) {
      toast.error('A user with this email already exists');
      return;
    }

    console.log('Adding user:', newUser);
    setUsers(prev => [...prev, { ...newUser, id: crypto.randomUUID(), createdAt: new Date() }]);
    setNewUser({ name: '', email: '', role: 'user' });
    setShowForm(false);
    toast.success('User added successfully');
  };

  const removeUser = (id: string) => {
    console.log('Removing user:', id);
    setUsers(prev => prev.filter(u => u.id !== id));
    toast.success('User removed');
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="relative w-64">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
          <Input placeholder="Search users..." value={search} onChange={e => setSearch(e.target.value)} className="pl-9" />
        </div>
        <Button onClick={() => setShowForm(!showForm)}>
          <Plus className="h-4 w-4 mr-1" /> Add User
        </Button>
      </div>

      {showForm && (
        <Card>
          <CardContent className="pt-6 grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
            <div className="space-y-1">
              <Label>Name</Label>
              <Input value={newUser.name} onChange={e => setNewUser(p => ({ ...p, name: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <Label>Email</Label>
              <Input type="email" value={newUser.email} onChange={e => setNewUser(p => ({ ...p, email: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <Label>Role</Label>
              <Select value={newUser.role} onValueChange={v => setNewUser(p => ({ ...p, role: v as User['role'] }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="user">User</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                  <SelectItem value="editor">Editor</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button onClick={addUser} disabled={!newUser.name.trim() || !newUser.email.trim()}>Save</Button>
          </CardContent>
        </Card>
      )}

      {filteredUsers.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-gray-500">
            {users.length === 0
              ? <><p className="text-lg mb-1">No users yet</p><p className="text-sm">Click "Add User" to get started</p></>
              : <p>No users match your search</p>
            }
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {filteredUsers.map(user => (
            <Card key={user.id}>
              <CardContent className="py-3 flex items-center justify-between">
                <div>
                  <p className="font-medium">{user.name}</p>
                  <p className="text-sm text-gray-500">{user.email}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={user.role === 'admin' ? 'default' : 'secondary'}>{user.role}</Badge>
                  <Button variant="ghost" size="sm" onClick={() => removeUser(user.id)}>
                    <Trash2 className="h-4 w-4 text-red-400" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
</guru-write>
</guru-code>

I've created a user management component with local state, search filtering, and form-based data entry — no mock data.

## Example 2: Global State with Context

**User Message:**
Create a shopping cart context for managing cart state across the application.

**AI Response:**
I'll create a shopping cart context with comprehensive state management for cart operations.

<guru-code>
Let's create a shopping cart context:

<guru-write file_path="src/contexts/CartContext.tsx">
'use client';
import React, { createContext, useContext, useReducer, useEffect } from 'react';
import { toast } from 'sonner';

export interface CartItem {
  id: string;
  name: string;
  price: number;
  quantity: number;
}

interface CartState {
  items: CartItem[];
  total: number;
  itemCount: number;
}

type CartAction =
  | { type: 'ADD_ITEM'; payload: Omit<CartItem, 'quantity'> & { quantity?: number } }
  | { type: 'REMOVE_ITEM'; payload: string }
  | { type: 'UPDATE_QUANTITY'; payload: { id: string; quantity: number } }
  | { type: 'CLEAR_CART' };

const initialState: CartState = {
  items: [],
  total: 0,
  itemCount: 0,
};

const calculateTotals = (items: CartItem[]) => {
  const total = items.reduce((sum, item) => sum + (item.price * item.quantity), 0);
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  return { total, itemCount };
};

const cartReducer = (state: CartState, action: CartAction): CartState => {
  switch (action.type) {
    case 'ADD_ITEM': {
      const { quantity = 1, ...item } = action.payload;
      const existingItemIndex = state.items.findIndex(i => i.id === item.id);
      
      let newItems: CartItem[];
      
      if (existingItemIndex >= 0) {
        newItems = state.items.map((item, index) =>
          index === existingItemIndex
            ? { ...item, quantity: item.quantity + quantity }
            : item
        );
      } else {
        newItems = [...state.items, { ...item, quantity }];
      }
      
      const { total, itemCount } = calculateTotals(newItems);
      
      return { ...state, items: newItems, total, itemCount };
    }
    
    case 'REMOVE_ITEM': {
      const newItems = state.items.filter(item => item.id !== action.payload);
      const { total, itemCount } = calculateTotals(newItems);
      
      return { ...state, items: newItems, total, itemCount };
    }
    
    case 'CLEAR_CART': {
      return { ...state, items: [], total: 0, itemCount: 0 };
    }
    
    default:
      return state;
  }
};

interface CartContextType extends CartState {
  addItem: (item: Omit<CartItem, 'quantity'> & { quantity?: number }) => void;
  removeItem: (id: string) => void;
  clearCart: () => void;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, dispatch] = useReducer(cartReducer, initialState);

  const addItem = (item: Omit<CartItem, 'quantity'> & { quantity?: number }) => {
    dispatch({ type: 'ADD_ITEM', payload: item });
    toast.success(`${item.name} added to cart`);
  };

  const removeItem = (id: string) => {
    dispatch({ type: 'REMOVE_ITEM', payload: id });
    toast.success('Item removed from cart');
  };

  const clearCart = () => {
    dispatch({ type: 'CLEAR_CART' });
    toast.success('Cart cleared');
  };

  const value: CartContextType = {
    ...state,
    addItem,
    removeItem,
    clearCart,
  };

  return (
    <CartContext.Provider value={value}>
      {children}
    </CartContext.Provider>
  );
};

export const useCart = () => {
  const context = useContext(CartContext);
  if (context === undefined) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return context;
};

</guru-write>
</guru-code>

I've created a shopping cart context with state management and toast notifications.

## Best Practices

- **React Query for Server State**: Use React Query for API data and caching
- **Context for Global State**: Use React Context for app-wide state like user auth or cart
- **Local State for UI**: Use useState for component-specific state
- **Proper Error Handling**: Implement error boundaries and error states
- **Loading States**: Always show loading indicators for async operations
- **Optimistic Updates**: Update UI immediately, then sync with server
- **State Normalization**: Keep state flat and normalized for complex data
- **Memoization**: Use useMemo and useCallback to prevent unnecessary re-renders