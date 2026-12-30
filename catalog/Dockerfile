FROM eclipse-temurin:21-jdk-alpine AS build
COPY Catalog.java .
RUN javac Catalog.java
FROM eclipse-temurin:21-jre-alpine
WORKDIR /app
COPY --from=build /Catalog.class .
COPY *.json catalog/
USER 10001
CMD ["java","Catalog"]
