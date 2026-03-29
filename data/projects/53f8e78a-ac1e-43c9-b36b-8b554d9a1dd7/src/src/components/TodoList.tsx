"use client";

import React from 'react';
import { TodoItem } from './TodoItem';
import { Todo } from '@/types';

type TodoListProps = {
  todos: Todo[];
  onToggleComplete: (id: string) => void;
  onDelete: (id: string) => void;
};

export const TodoList = ({ todos, onToggleComplete, onDelete }: TodoListProps) => {
  if (todos.length === 0) {
    return <p className="text-muted-foreground text-center">No tasks yet. Add one above!</p>;
  }

  return (
    <div className="w-full max-w-md rounded-lg border border-zinc-700 overflow-hidden">
      {todos.map((todo) => (
        <TodoItem
          key={todo.id}
          todo={todo}
          onToggleComplete={onToggleComplete}
          onDelete={onDelete}
        />
      ))}
    </div>
  );
};