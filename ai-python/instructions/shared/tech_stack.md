# Tech Stack Constraints

## Frontend (FIXED)
- React 19 + TypeScript + Vite
- TailwindCSS v4 for styling
- shadcn/ui components from @/components/ui/ (READ-ONLY, never modify)
- React Router v7 (createBrowserRouter with basename: import.meta.env.BASE_URL)
- Zustand for client state, React Query for server state, useState for local state
- Axios instance from @/lib/api for ALL API calls
- lucide-react for icons, framer-motion for animations, recharts for charts
- zod + react-hook-form for form validation, date-fns for dates, sonner for toasts

## Pre-installed Frontend Packages (DO NOT add others)
react, react-dom, react-router-dom, tailwindcss, @tailwindcss/vite, tailwind-merge, clsx,
lucide-react, framer-motion, sonner, axios, @tanstack/react-query, zustand,
date-fns, zod, react-hook-form, @hookform/resolvers, recharts

## Backend (FIXED)
- Go (Gin framework) + PostgreSQL (pgx/v5)
- gin-contrib/cors for CORS
- joho/godotenv for env loading
- UUID primary keys with gen_random_uuid()
- time.Time for all timestamp fields (NEVER string)
- Parameterized SQL queries only (NEVER string concatenation)

## Pre-installed Backend Packages
github.com/gin-gonic/gin, github.com/gin-contrib/cors,
github.com/jackc/pgx/v5, github.com/joho/godotenv

## Environment
- Frontend: import.meta.env.VITE_* (never process.env)
- Backend: os.Getenv("PORT"), os.Getenv("DATABASE_URL"), os.Getenv("DATABASE_SCHEMA")
- Preview runs under proxy prefix: /containers/{id}/preview/
- React Router basename must use import.meta.env.BASE_URL
