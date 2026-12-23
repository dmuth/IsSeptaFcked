
FROM node:26-alpine 

RUN apk --no-cache add aws-cli bash sqlite

ARG GIT_SHA=unknown
ARG BUILD_TIME=unknown
ARG NODE_ENV=development

ENV GIT_SHA=$GIT_SHA
ENV BUILD_TIME=$BUILD_TIME
ENV NODE_ENV=$NODE_ENV

WORKDIR /mnt

# Copy in our code
COPY . /app/

WORKDIR /app/

RUN npm ci

ENTRYPOINT ["/app/bin/entrypoint.sh"]

