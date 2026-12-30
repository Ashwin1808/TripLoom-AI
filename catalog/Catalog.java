import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.Executors;
import static java.nio.charset.StandardCharsets.UTF_8;

class Catalog {
    public static void main(String[] args) throws Exception {
        Map<String,byte[]> routes = new HashMap<>();
        routes.put("/healthz","ok".getBytes(UTF_8));
        for (String city : List.of("kyoto","rome","paris","tokyo","london","barcelona")) {
            var data = Files.readAllBytes(Path.of("catalog",city+".json"));
            routes.put("/cities/"+city,data);
        }
        routes.put("/tips", Files.readAllBytes(Path.of("catalog","tips.json")));
        var server = HttpServer.create(new InetSocketAddress(
            System.getenv().getOrDefault("HOST","127.0.0.1"),8082),128);
        server.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
        server.createContext("/", exchange -> {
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
            try (var out = exchange.getResponseBody()) { out.write(body); }
        });
        server.start();
        System.out.println("Catalog listening on 8082");
    }
}
