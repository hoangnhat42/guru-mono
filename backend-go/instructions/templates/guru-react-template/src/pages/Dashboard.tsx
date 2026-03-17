import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";
import {
  Package,
  Users,
  ShoppingCart,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";

// Customize your stat cards:
interface StatCard {
  title: string;
  value: string | number;
  icon: LucideIcon;
  change?: string;
  color: string;
}

export default function Dashboard() {
  const [stats, setStats] = useState<StatCard[]>([
    { title: "Total Products", value: "—", icon: Package, color: "text-blue-600 bg-blue-100" },
    { title: "Total Customers", value: "—", icon: Users, color: "text-green-600 bg-green-100" },
    { title: "Total Orders", value: "—", icon: ShoppingCart, color: "text-purple-600 bg-purple-100" },
    { title: "Revenue", value: "—", icon: TrendingUp, color: "text-amber-600 bg-amber-100" },
  ]);

  useEffect(() => {
    // Fetch dashboard stats from API:
    // api.get("/dashboard/stats").then(res => {
    //   if (res.data) {
    //     setStats([...]);
    //   }
    // });
  }, []);

  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Dashboard</h1>
        <p className="text-gray-500 mt-1">Welcome back! Here&apos;s an overview.</p>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {stats.map((stat, index) => (
          <Card key={index}>
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-500 mb-1">{stat.title}</p>
                  <p className="text-2xl font-bold text-gray-900">{stat.value}</p>
                  {stat.change && (
                    <p className="text-xs text-green-600 mt-1">{stat.change}</p>
                  )}
                </div>
                <div className={`p-3 rounded-lg ${stat.color}`}>
                  <stat.icon className="w-6 h-6" />
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Add charts or recent activity here */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Recent Orders</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-gray-500 text-sm">No orders yet.</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Top Products</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-gray-500 text-sm">No data available.</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
