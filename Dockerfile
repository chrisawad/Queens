FROM node:22-alpine AS dependencies
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

FROM dependencies AS build
COPY . .
ARG VITE_BASE_PATH=/
ARG PAGES_BASE_URL
RUN pnpm test && pnpm build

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
