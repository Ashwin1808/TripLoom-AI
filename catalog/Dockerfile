FROM eclipse-temurin:21-jdk-alpine AS build
COPY Catalog.java .
RUN javac Catalog.java
FROM eclipse-temurin:21-jre-alpine
RUN apk --no-cache upgrade
WORKDIR /app
COPY --from=build /Catalog.class .
RUN mkdir -p catalog && chmod 755 catalog
COPY --chmod=0444 *.json catalog/
USER 10001
CMD ["java","Catalog"]
