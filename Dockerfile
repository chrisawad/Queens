FROM node:22-alpine AS dependencies
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
COPY src/leaderboard/package.json ./src/leaderboard/
RUN pnpm install --frozen-lockfile

FROM dependencies AS build
COPY . .
ARG VITE_BASE_PATH=/
ARG PAGES_BASE_URL
ARG VITE_LEADERBOARD_API
RUN pnpm test && pnpm build

FROM node:24-bookworm-slim AS leaderboard
COPY --from=dependencies /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
WORKDIR /app/leaderboard
RUN corepack enable
COPY leaderboard/package.json leaderboard/pnpm-lock.yaml leaderboard/pnpm-workspace.yaml ./
COPY src/leaderboard/package.json /app/src/leaderboard/
RUN corepack pnpm@10.34.9 install --frozen-lockfile
COPY leaderboard ./
COPY src/puzzle.ts src/queensRules.ts /app/src/
COPY src/leaderboard /app/src/leaderboard
ENV PATH="/app/leaderboard/node_modules/.bin:${PATH}"
ENV QUEENS_D1_ID=00000000-0000-4000-8000-000000000001
RUN cf workers types && tsc --noEmit && cf build
CMD ["sh", "-ec", "cf d1 migrations apply \"$QUEENS_D1_ID\" --local && exec cf dev -- --host 0.0.0.0 --port 8787"]

FROM scratch AS pages
COPY --from=build /app/dist/client/ /

FROM dependencies AS browser-test
RUN apk add --no-cache chromium
COPY . .
ENV CHROMIUM_PATH=/usr/bin/chromium
CMD ["pnpm", "test:browser"]

FROM nginx:1.27-alpine AS runtime
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/client/ /usr/share/nginx/html/
EXPOSE 80
