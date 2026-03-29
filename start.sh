#!/bin/bash

echo "Starting backend server..."
cd backend && bun src/index.ts &

echo "Starting frontend server..."
cd frontend && bun dev &

echo "Both servers are starting..."
echo "Backend: http://localhost:4000"
echo "Frontend: http://localhost:3000"
echo "Press Ctrl+C to stop both servers"

wait
