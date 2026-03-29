import { Plus } from "lucide-react";

export default function Home() {
  return (
    <main className="min-h-screen flex flex-col items-center p-8">
      <h1 className="text-4xl font-bold mb-8 text-zinc-100">Task MGMT</h1>

      {/* Todo Form */}
      <div className="flex w-full max-w-md mb-8">
        <input
          type="text"
          placeholder="Add a new todo..."
          className="flex-grow rounded-l-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
        />
        <button className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-r-lg font-medium text-sm flex items-center">
          <Plus className="w-4 h-4 mr-1" />
          Add
        </button>
      </div>

      {/* Todo List */}
      <div className="w-full max-w-md">
        <h2 className="text-2xl font-semibold mb-4 text-zinc-200">Tasks</h2>
        {/* Placeholder for Todo Items */}
        <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-4 mb-4 flex justify-between items-center">
          <span className="text-zinc-300 line-through">Buy groceries</span>
          <div className="flex space-x-2">
            <button className="text-blue-500 hover:text-blue-400 text-sm">Edit</button>
            <button className="text-red-500 hover:text-red-400 text-sm">Delete</button>
          </div>
        </div>
        <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-4 mb-4 flex justify-between items-center">
          <span className="text-zinc-300">Walk the dog</span>
          <div className="flex space-x-2">
            <button className="text-blue-500 hover:text-blue-400 text-sm">Edit</button>
            <button className="text-red-500 hover:text-red-400 text-sm">Delete</button>
          </div>
        </div>
        {/* Add more todo items here */}
      </div>
    </main>
  );
}