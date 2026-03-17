FROM oven/bun:1-alpine

RUN apk add --no-cache git curl

# Install Go runtime
RUN apk add --no-cache go
ENV GOPATH=/root/go
ENV PATH=$PATH:/usr/local/go/bin:$GOPATH/bin

# Install Air for Go hot reload
RUN go install github.com/air-verse/air@v1.61.7

# Install PostgreSQL 16 client tools (psql, pg_dump, pg_restore)
RUN apk add --no-cache postgresql16-client

# Install golang-migrate CLI for database migrations
RUN go install -tags 'postgres' github.com/golang-migrate/migrate/v4/cmd/migrate@latest

# Go module cache
ENV GOMODCACHE=/root/go/pkg/mod

WORKDIR /workspaces
EXPOSE 3000 4000 8080
