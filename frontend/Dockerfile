FROM node:20-bookworm-slim AS build

WORKDIR /app

COPY package*.json ./
RUN npm install --legacy-peer-deps --ignore-scripts --no-audit --no-fund

COPY . .

ARG VITE_BACKEND_URL=http://localhost:8081
ARG VITE_HOURS_CLOSE_TICKETS_AUTO=24
ENV VITE_BACKEND_URL=${VITE_BACKEND_URL}
ENV VITE_HOURS_CLOSE_TICKETS_AUTO=${VITE_HOURS_CLOSE_TICKETS_AUTO}

RUN npm run build

FROM nginx:1.27-alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/build /usr/share/nginx/html

EXPOSE 3001
