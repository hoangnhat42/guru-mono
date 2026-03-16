FROM oven/bun:1-alpine

RUN apk add --no-cache git curl

# Install Go runtime
RUN apk add --no-cache go
ENV GOPATH=/root/go
ENV PATH=$PATH:/usr/local/go/bin:$GOPATH/bin

# Install Air for Go hot reload
RUN go install github.com/air-verse/air@v1.61.7

# Go module cache
ENV GOMODCACHE=/root/go/pkg/mod

WORKDIR /workspaces
EXPOSE 3000 4000 8080
