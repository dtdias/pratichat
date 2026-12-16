FROM node:20-bookworm-slim AS build

WORKDIR /app

COPY package*.json ./
RUN npm install --legacy-peer-deps --ignore-scripts --no-audit --no-fund

COPY . .

# VITE_* vêm de frontend/.env (copiado no contexto: ver .dockerignore).
# Não defina VITE_* aqui com ARG/ENV: valor de ENV sobrescreveria o .env.
RUN npm run build

FROM nginx:1.27-alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/build /usr/share/nginx/html

EXPOSE 3001
