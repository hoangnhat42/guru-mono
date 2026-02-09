#!/bin/bash

# ==========================================================
# 1. CẤU HÌNH KẾT NỐI
# ==========================================================
REMOTE_IP="52.77.64.187"
REMOTE_USER="ubuntu"
PEM_KEY="saty-ims-qr-awd-journey.pem"
EMAIL_SSL="hoangnhat.contact@gmail.com"

# 2. DANH SÁCH DOMAIN & PORT (Thêm/Sửa tại đây)
# Định dạng: "subdomain:port"
SITES=(
    "app.beguru.ai:3399"
    "api-demo.beguru.ai:9933"
)

# ==========================================================
# XỬ LÝ LOGIC TRÊN SERVER
# ==========================================================

# Chuyển mảng thành chuỗi để truyền vào SSH
SITES_STR="${SITES[*]}"

echo ">>> Bắt đầu kết nối tới $REMOTE_IP để cập nhật cấu hình..."

ssh -i "$PEM_KEY" -o StrictHostKeyChecking=no "$REMOTE_USER@$REMOTE_IP" bash -s << REMOTE_EOF
    set -e

    # Cài đặt Nginx & Certbot nếu chưa có
    if ! command -v nginx &> /dev/null; then
        echo ">>> Đang cài đặt Nginx và Certbot..."
        sudo apt update -y && sudo apt install -y nginx certbot python3-certbot-nginx
    fi

    # 1. Đảm bảo nginx.conf có block 'map' cho WebSocket (chỉ chạy 1 lần)
    # Lệnh này kiểm tra xem đã có cấu hình connection_upgrade chưa, nếu chưa thì mới ghi đè
    if ! grep -q "connection_upgrade" /etc/nginx/nginx.conf; then
        echo ">>> Đang cấu hình map block cho WebSocket trong nginx.conf..."
        sudo tee /etc/nginx/nginx.conf > /dev/null <<'NGINX_MAIN'
user www-data;
worker_processes auto;
pid /run/nginx.pid;
include /etc/nginx/modules-enabled/*.conf;
events { worker_connections 768; }
http {
    sendfile on;
    tcp_nopush on;
    types_hash_max_size 2048;
    include /etc/nginx/mime.types;
    default_type application/octet-stream;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers on;
    access_log /var/log/nginx/access.log;
    error_log /var/log/nginx/error.log;
    gzip on;
    map \$http_upgrade \$connection_upgrade {
        default upgrade;
        '' close;
    }
    include /etc/nginx/conf.d/*.conf;
    include /etc/nginx/sites-enabled/*;
}
NGINX_MAIN
    fi

    # 2. Xử lý từng Site trong danh sách
    SITES_LIST=($SITES_STR)
    DOMAINS_FOR_CERT=""

    for item in "\${SITES_LIST[@]}"; do
        DOMAIN=\$(echo \$item | cut -d':' -f1)
        PORT=\$(echo \$item | cut -d':' -f2)
        DOMAINS_FOR_CERT="\$DOMAINS_FOR_CERT -d \$DOMAIN"

        echo "-----------------------------------------------"
        echo ">>> Kiểm tra cấu hình cho: \$DOMAIN"

        # Kiểm tra và xóa file cũ nếu đã tồn tại để replace sạch sẽ
        if [ -f "/etc/nginx/sites-available/\$DOMAIN" ]; then
            echo ">>> Phát hiện config trùng tên. Đang tiến hành ghi đè (replace)..."
            sudo rm -f "/etc/nginx/sites-available/\$DOMAIN"
            sudo rm -f "/etc/nginx/sites-enabled/\$DOMAIN"
        fi

        # Tạo file cấu hình mới
        sudo tee /etc/nginx/sites-available/\$DOMAIN > /dev/null <<CONF
server {
    listen 80;
    server_name \$DOMAIN;

    location / {
        proxy_pass http://127.0.0.1:\$PORT;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \\\$http_upgrade;
        proxy_set_header Connection \\\$connection_upgrade;
        proxy_set_header Host \\\$host;
        proxy_cache_bypass \\\$http_upgrade;
        proxy_set_header X-Real-IP \\\$remote_addr;
        proxy_set_header X-Forwarded-For \\\$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \\\$scheme;

        proxy_buffering off;
        proxy_read_timeout 86400s;
        proxy_send_timeout 86400s;
    }
}
CONF
        # Tạo symlink để kích hoạt site
        sudo ln -sf /etc/nginx/sites-available/\$DOMAIN /etc/nginx/sites-enabled/
        echo ">>> Đã tạo xong config cho \$DOMAIN (Port \$PORT)"
    done

    # 3. Kiểm tra và Reload Nginx
    echo ">>> Đang kiểm tra cú pháp Nginx..."
    sudo nginx -t

    echo ">>> Đang Reload Nginx..."
    sudo systemctl reload nginx

    # 4. Chạy Certbot lấy SSL (Sử dụng --expand để cập nhật nếu thêm domain mới)
    echo ">>> Đang đăng ký/cập nhật SSL cho các domain..."
    sudo certbot --nginx \$DOMAINS_FOR_CERT --non-interactive --agree-tos -m "$EMAIL_SSL" --expand

    sudo systemctl reload nginx
    echo ">>> Mọi thứ đã sẵn sàng và được bảo mật bằng SSL!"
REMOTE_EOF

echo ">>> Hoàn tất quy trình Deploy!"