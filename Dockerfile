FROM node:22.24.0-alpine3.25@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400
WORKDIR /app

RUN apk update
RUN apk add git

RUN git config --global user.name "Docker Tester"
RUN git config --global user.email "docker@example.com"

# Copy relevent monorepo package.json files
COPY package.json /app/package.json
COPY pnpm-workspace.yaml /app/pnpm-workspace.yaml
COPY pnpm-lock.yaml /app/pnpm-lock.yaml
COPY packages/cms/package.json /app/packages/cms/package.json
COPY packages/auth/package.json /app/packages/auth/package.json
COPY packages/menus-collection/package.json /app/packages/menus-collection/package.json
COPY packages/pages-collection/package.json /app/packages/pages-collection/package.json
COPY packages/timers/package.json /app/packages/timers/package.json
COPY packages/todo-collection/package.json /app/packages/todo-collection/package.json
COPY packages/component-library/package.json /app/packages/component-library/package.json
COPY packages/next-static-image/package.json /app/packages/next-static-image/package.json
COPY packages/projects-collection/package.json /app/packages/projects-collection/package.json
COPY packages/publish/package.json /app/packages/publish/package.json
COPY packages/url-guard/package.json /app/packages/url-guard/package.json
COPY websites/recipe-website/common/package.json /app/websites/recipe-website/common/package.json
COPY websites/recipe-website/editor/package.json /app/websites/recipe-website/editor/package.json
COPY websites/recipe-website/export/package.json /app/websites/recipe-website/export/package.json

# Enable pnpm
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable
RUN PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 pnpm install --frozen-lockfile
COPY . .
CMD ["sh"]
