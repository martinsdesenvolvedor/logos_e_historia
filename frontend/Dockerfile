FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Pré-visualização do modelo da Home: só o ensaio passa 1; o padrão 0 exclui dados e imagens demonstrativas do pacote.
ARG VITE_HOME_DEMO=0
ENV VITE_HOME_DEMO=$VITE_HOME_DEMO
# Google Analytics 4 (gravado no pacote durante o build). Desligado por padrão: só o build de produção passa "true".
ARG VITE_GA_MEASUREMENT_ID=
ARG VITE_GOOGLE_TAG_ID=
ARG VITE_ANALYTICS_ENABLED=false
ARG VITE_ANALYTICS_SIMULATE=false
# reCAPTCHA: somente a chave pública entra no pacote; a secreta existe apenas no ambiente do backend.
ARG VITE_RECAPTCHA_SITE_KEY=
ARG VITE_RECAPTCHA_ENABLED=false
ENV VITE_GA_MEASUREMENT_ID=$VITE_GA_MEASUREMENT_ID VITE_GOOGLE_TAG_ID=$VITE_GOOGLE_TAG_ID VITE_ANALYTICS_ENABLED=$VITE_ANALYTICS_ENABLED VITE_ANALYTICS_SIMULATE=$VITE_ANALYTICS_SIMULATE VITE_RECAPTCHA_SITE_KEY=$VITE_RECAPTCHA_SITE_KEY VITE_RECAPTCHA_ENABLED=$VITE_RECAPTCHA_ENABLED
RUN npm run build

FROM nginx:1.30.8-alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY proxy_headers.inc /etc/nginx/conf.d/proxy_headers.inc
