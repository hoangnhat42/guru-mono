import { Package, BarChart3, Truck, Users } from "lucide-react";

export default function Home() {
  return (
    <div className="flex min-h-screen">
      <aside className="w-64 bg-zinc-900 border-r border-zinc-800 p-4">
        <h2 className="text-lg font-bold mb-6">{{PROJECT_NAME}}</h2>
        <nav className="space-y-2">
          {[
            { icon: BarChart3, label: "Dashboard" },
            { icon: Package, label: "Inventory" },
            { icon: Truck, label: "Shipments" },
            { icon: Users, label: "Suppliers" },
          ].map(({ icon: Icon, label }) => (
            <a key={label} href="#" className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-zinc-800 text-zinc-400 hover:text-white transition-colors">
              <Icon size={18} />
              <span className="text-sm">{label}</span>
            </a>
          ))}
        </nav>
      </aside>
      <main className="flex-1 p-8">
        <h1 className="text-2xl font-bold mb-6">Dashboard</h1>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            { label: "Total Products", value: "0", color: "blue" },
            { label: "Pending Orders", value: "0", color: "yellow" },
            { label: "Shipments", value: "0", color: "green" },
          ].map(({ label, value }) => (
            <div key={label} className="bg-zinc-900 border border-zinc-800 rounded-lg p-6">
              <p className="text-zinc-400 text-sm">{label}</p>
              <p className="text-3xl font-bold mt-2">{value}</p>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
