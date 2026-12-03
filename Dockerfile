FROM node:24-bookworm-slim AS frontend
WORKDIR /frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --fetch-retries=4 --fetch-retry-mintimeout=5000 --fetch-retry-maxtimeout=60000
COPY frontend/ ./
RUN npm run build

FROM maven:3.10.2-eclipse-temurin-25-alpine AS backend
WORKDIR /backend
COPY backend/pom.xml ./
COPY backend/src/main src/main
COPY --from=frontend /frontend/dist/ src/main/resources/static/
RUN --mount=type=cache,target=/root/.m2 \
    for attempt in 1 2 3; do mvn -B -DskipTests package && exit 0; [ "$attempt" = 3 ] && exit 1; sleep $((attempt * 10)); done

FROM eclipse-temurin:25-jre-alpine
WORKDIR /app
COPY --from=backend /backend/target/*.jar app.jar
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["sh", "-c", "exec java -Dserver.port=${PORT:-8080} -jar /app/app.jar"]
