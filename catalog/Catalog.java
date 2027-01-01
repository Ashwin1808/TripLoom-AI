import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.Executors;
import static java.nio.charset.StandardCharsets.UTF_8;

class Catalog {
    static final String endpoint = System.getenv("OTEL_EXPORTER_OTLP_ENDPOINT");
    static final HttpClient exporter = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(1)).build();

    // Minimal OTLP/HTTP JSON. Paths, user input and credentials stay out of spans.
    static void emit(String parent, String operation, long start, int status) {
        if (endpoint == null || endpoint.isBlank() || parent == null ||
            !parent.matches("00-[a-f0-9]{32}-[a-f0-9]{16}-01")) return;
        String[] ids = parent.split("-");
        String span = UUID.randomUUID().toString().replace("-", "").substring(0,16);
        String payload = """
            {"resourceSpans":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"catalog"}}]},
             "scopeSpans":[{"spans":[{"traceId":"%s","spanId":"%s","parentSpanId":"%s","name":"%s","kind":2,
             "startTimeUnixNano":"%d000000","endTimeUnixNano":"%d000000",
             "attributes":[{"key":"http.response.status_code","value":{"intValue":"%d"}}]}]}]}]}
            """.formatted(ids[1],span,ids[2],operation,start,System.currentTimeMillis(),status);
        var request = HttpRequest.newBuilder(URI.create(endpoint+"/v1/traces"))
            .timeout(Duration.ofSeconds(2)).header("Content-Type","application/json")
            .POST(HttpRequest.BodyPublishers.ofString(payload)).build();
        exporter.sendAsync(request, HttpResponse.BodyHandlers.discarding());
    }

    public static void main(String[] args) throws Exception {
        Map<String,byte[]> routes = new HashMap<>();
        routes.put("/healthz","ok".getBytes(UTF_8));
        for (String city : List.of("kyoto","rome","paris","tokyo","london","barcelona","ooty","jaipur","munnar","goa",
                "bengaluru","chennai","mumbai","delhi","hyderabad","kochi","kolkata","pune","coimbatore","mysuru","madurai","ahmedabad")) {
            var data = Files.readAllBytes(Path.of("catalog",city+".json"));
            routes.put("/cities/"+city,data);
        }
        routes.put("/tips", Files.readAllBytes(Path.of("catalog","tips.json")));
        var server = HttpServer.create(new InetSocketAddress(
            System.getenv().getOrDefault("HOST","127.0.0.1"),8082),128);
        server.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
        server.createContext("/", exchange -> {
            long start = System.currentTimeMillis();
            String path = exchange.getRequestURI().getPath();
            if (!exchange.getRequestMethod().equals("GET")) {
                exchange.sendResponseHeaders(405,-1);
                exchange.close();
                return;
            }
            byte[] body = routes.get(path);
            int status = body == null ? 404 : 200;
            if (body == null) body = "{}".getBytes(UTF_8);
            exchange.getResponseHeaders().set("Content-Type",
                path.equals("/healthz") ? "text/plain" : "application/json");
            exchange.sendResponseHeaders(status,body.length);
            emit(exchange.getRequestHeaders().getFirst("traceparent"), path.equals("/tips")?"GET /tips":"GET /cities/{city}", start, status);
            try (var out = exchange.getResponseBody()) { out.write(body); }
        });
        server.start();
        System.out.println("Catalog listening on 8082");
    }
}
