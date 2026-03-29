"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";

interface Todo {
  id: number;
  text: string;
  completed: boolean;
}

export default function Home() {
  const [todos, setTodos] = useState<Todo[]>([]);
  const [newTodo, setNewTodo] = useState("");

  const handleAddTodo = () => {
    if (newTodo.trim()) {
      const newTodoItem: Todo = {
        id: Date.now(),
        text: newTodo,
        completed: false,
      };
      setTodos([...todos, newTodoItem]);
      setNewTodo("");
    }
  };

  const handleToggleComplete = (id: number) => {
    setTodos(
      todos.map((todo) =>
        todo.id === id ? { ...todo, completed: !todo.completed } : todo
      )
    );
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-white p-8 flex flex-col items-center font-sans">
      <h1 className="text-4xl font-bold mb-8">Todo App</h1>
      <div className="flex w-full max-w-lg mb-8">
        <Input
          type="text"
          placeholder="Thêm công việc mới..."
          value={newTodo}
          onChange={(e) => setNewTodo(e.target.value)}
          className="flex-grow mr-2 rounded-md border border-zinc-800 bg-zinc-900 text-white focus-visible:ring-blue-500"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              handleAddTodo();
            }
          }}
        />
        <Button
          onClick={handleAddTodo}
          className="bg-blue-600 hover:bg-blue-500 rounded-md font-medium"
        >
          Thêm
        </Button>
      </div>
      <div className="w-full max-w-lg space-y-2">
        {todos.length === 0 ? (
          <p className="text-center text-zinc-500">Chưa có công việc nào!</p>
        ) : (
          todos.map((todo) => (
            <div
              key={todo.id}
              className="flex items-center justify-between p-4 rounded-lg bg-zinc-900 border border-zinc-800"
            >
              <div className="flex items-center">
                <Checkbox
                  id={`todo-${todo.id}`}
                  checked={todo.completed}
                  onCheckedChange={() => handleToggleComplete(todo.id)}
                  className="mr-3 data-[state=checked]:bg-blue-500 data-[state=checked]:border-blue-500"
                />
                <label
                  htmlFor={`todo-${todo.id}`}
                  className={`text-sm ${
                    todo.completed ? "line-through text-zinc-500" : ""
                  }`}
                >
                  {todo.text}
                </label>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}