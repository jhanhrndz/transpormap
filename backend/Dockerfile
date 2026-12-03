FROM maven:3.10.2-eclipse-temurin-25-alpine AS build
WORKDIR /src
COPY pom.xml ./
COPY src/main src/main
RUN --mount=type=cache,target=/root/.m2 \
    for attempt in 1 2 3; do mvn -B -DskipTests package && exit 0; [ "$attempt" = 3 ] && exit 1; sleep $((attempt * 10)); done

FROM eclipse-temurin:25-jre-alpine
WORKDIR /app
COPY --from=build /src/target/*.jar app.jar
RUN mkdir -p /app/var/photos && chown 10001:10001 /app/var/photos
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "app.jar"]
