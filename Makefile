# Variables
VPS_USER = root
VPS_IP = your-vps-ip
VPS_DIR = /root/guru-ai
FRONTEND_IMAGE = guru-ai-frontend
BACKEND_IMAGE = guru-ai-backend
PLATFORM_PROD = linux/amd64
PLATFORM_LOCAL = linux/arm64 # Change to linux/amd64 if on Intel Mac

.PHONY: build-local deploy-local build-prod deploy-prod help check-docker

help:
	@echo "Usage:"
	@echo "  make build-local    - Build images for local development"
	@echo "  make deploy-local   - Build and run locally (checks Docker status)"
	@echo "  make build-prod     - Build images for production ($(PLATFORM_PROD))"
	@echo "  make deploy-prod    - Build, sync and deploy to VPS (with retries)"

check-docker:
	@docker info > /dev/null 2>&1 || (echo "❌ Docker is not running locally. Please start Docker and try again." && exit 1)

build-local: check-docker
	@echo "🏗️ Building images for local..."
	docker build -t $(FRONTEND_IMAGE):latest ./frontend-react
	docker build -t $(BACKEND_IMAGE):latest ./backend-go
	@echo "✅ Local build complete!"

deploy-local: check-docker build-local
	@echo "🚀 Deploying locally..."
	docker compose up -d
	@echo "✅ Local deployment complete!"

build-prod: check-docker
	@echo "🏗️ Building images for production ($(PLATFORM_PROD))..."
	docker build --platform $(PLATFORM_PROD) -t $(FRONTEND_IMAGE):latest ./frontend-react
	docker build --platform $(PLATFORM_PROD) -t $(BACKEND_IMAGE):latest ./backend-go
	@echo "✅ Production build complete!"

deploy-prod: build-prod
	@echo "🚀 Deploying to production ($VPS_IP)..."
	@echo "📤 Syncing files..."
	ssh $(VPS_USER)@$(VPS_IP) "mkdir -p $(VPS_DIR)"
	rsync -avz --exclude 'node_modules' --exclude '.next' --exclude '.git' ./ $(VPS_USER)@$(VPS_IP):$(VPS_DIR)
	@echo "🔧 Running deployment script on VPS..."
	ssh $(VPS_USER)@$(VPS_IP) "cd $(VPS_DIR) && chmod +x deploy.sh && ./deploy.sh"
	@echo "✅ Production deployment complete!"
