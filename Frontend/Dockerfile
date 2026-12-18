FROM node:22-alpine AS build

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM nginx:alpine AS runtime

ENV VITE_API_PROXY_TARGET=https://keepai.seagate.com:16800 \
    VITE_AUTH_PROXY_TARGET=https://keepai.seagate.com:16800 \
    VITE_QUOTA_PROXY_TARGET=https://keepai.seagate.com:16800 \
    VITE_RESERVATION_PROXY_TARGET=https://keepai.seagate.com:16800 \
    VITE_SERVING_QUOTA_PROXY_TARGET=https://keepai.seagate.com:16800 \
    NGINX_ENVSUBST_FILTER=^VITE_.*_PROXY_TARGET$

COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
