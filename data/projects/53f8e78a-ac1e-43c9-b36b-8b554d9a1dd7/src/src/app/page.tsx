"use client";

import React, { useState, useEffect } from 'react';
import { TodoForm } from '@/components/TodoForm';
import { TodoList } from '@/components/TodoList';
import { Todo } from '@/types';
import { v4 as uuidv4 } from 'uuid'; // Import UUID generator

// Ensure uuid is installed: npm install uuid @types/uuid
// If you encounter issues with uuid, you might need to configure next.config.js for webcrypto or use a different identifier.
// For simplicity, we'll assume uuid works directly.

export default function HomePage() {
  const [todos, setTodos] = useState<Todo[]>([]);

  // Load todos from localStorage on initial render
  useEffect(() => {
    try {
      const storedTodos = localStorage.getItem('todos');
      if (storedTodos) {
        setTodos(JSON.parse(storedTodos));
      }
    } catch (error) {
      console.error("Failed to load todos from localStorage:", error);
    }
  }, []);

  // Save todos to localStorage whenever they change
  useEffect(() => {
    try {
      localStorage.setItem('todos', JSON.stringify(todos));
    } catch (error) {
      console.error("Failed to save todos to localStorage:", error);
    }
  }, [todos]);


  const addTodo = (text: string) => {
    const newTodo: Todo = {
      id: uuidv4(), // Generate a unique ID
      text: text,
      completed: false,
    };
    setTodos((prevTodos) => [...prevTodos, newTodo]);
  };

  const toggleComplete = (id: string) => {
    setTodos((prevTodos) =>
      prevTodos.map((todo) =>
        todo.id === id ? { ...todo, completed: !todo.completed } : todo
      )
    );
  };

  const deleteTodo = (id: string) => {
    setTodos((prevTodos) => prevTodos.filter((todo) => todo.id !== id));
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-white flex flex-col items-center p-4 sm:p-8">
      <h1 className="text-4xl font-bold mb-8 text-center">My To-Do List</h1>
      <TodoForm onAddTodo={addTodo} />
      <div className="mt-8 w-full flex flex-col items-center">
        <TodoList
          todos={todos}
          onToggleComplete={toggleComplete}
          onDelete={deleteTodo}
        />
      </div>
    </div>
  );
}