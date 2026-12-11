FROM node:22-alpine
ENV NODE_ENV=production TZ=Asia/Seoul DATA_DIR=/data PORT=8080
RUN apk add --no-cache tzdata
WORKDIR /app
COPY package.json server.js ./
COPY public ./public
VOLUME /data
EXPOSE 8080
CMD ["node", "--disable-warning=ExperimentalWarning", "server.js"]
