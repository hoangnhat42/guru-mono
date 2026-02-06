FROM oven/bun:1

RUN apt-get update && apt-get install -y lsof curl && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .

EXPOSE 9933

CMD ["bun", "run", "src/index.ts"]
