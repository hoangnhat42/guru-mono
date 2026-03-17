import { Routes, Route, Navigate } from "react-router-dom";
import { Sidebar } from "./components/layout/Sidebar";

// Import your pages here:
// import Dashboard from "./pages/Dashboard";
// import ProductList from "./pages/ProductList";

function App() {
  return (
    <div className="flex h-screen bg-gray-50">
      <Sidebar />
      <main className="flex-1 overflow-auto">
        <Routes>
          {/* Define your routes here: */}
          {/* <Route path="/dashboard" element={<Dashboard />} /> */}
          {/* <Route path="/products" element={<ProductList />} /> */}
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </main>
    </div>
  );
}

export default App;
