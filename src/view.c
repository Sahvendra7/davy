/* The screen. Serves the web UI and the current readings. It cannot change anything. */
#include "port.h"
#include <arpa/inet.h>
#include <netinet/in.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <unistd.h>

static void put(int c, const char *p, size_t n)
{
    for (ssize_t w; n > 0; p += w, n -= (size_t)w)
        if ((w = write(c, p, n)) <= 0) return;
}

static void reply(int c, const char *status, const char *type, const char *body, size_t n)
{
    char head[256];
    int h = snprintf(head, sizeof head,
                     "HTTP/1.0 %s\r\nContent-Type: %s\r\nContent-Length: %zu\r\nCache-Control: no-store\r\n\r\n",
                     status, type, n);
    put(c, head, (size_t)h);
    put(c, body, n);
}

static const char *mime_type(const char *path)
{
    const char *dot = strrchr(path, '.');
    if (!dot) return "application/octet-stream";
    if (!strcmp(dot, ".html")) return "text/html; charset=utf-8";
    if (!strcmp(dot, ".js") || !strcmp(dot, ".mjs")) return "text/javascript";
    if (!strcmp(dot, ".css")) return "text/css";
    if (!strcmp(dot, ".json")) return "application/json";
    if (!strcmp(dot, ".glb")) return "model/gltf-binary";
    if (!strcmp(dot, ".svg")) return "image/svg+xml";
    if (!strcmp(dot, ".png")) return "image/png";
    if (!strcmp(dot, ".jpg") || !strcmp(dot, ".jpeg")) return "image/jpeg";
    if (!strcmp(dot, ".md") || !strcmp(dot, ".txt")) return "text/plain; charset=utf-8";
    return "application/octet-stream";
}

static void file(int c, const char *path, const char *type)
{
    struct stat st;
    if (stat(path, &st) != 0 || !S_ISREG(st.st_mode)) {
        reply(c, "404 Not Found", "text/plain", "not found", 9);
        return;
    }
    FILE *f = fopen(path, "rb");
    if (!f) { reply(c, "500 Error", "text/plain", "missing page", 12); return; }
    if (fseek(f, 0, SEEK_END) != 0) { fclose(f); reply(c, "500 Error", "text/plain", "missing page", 12); return; }
    long len = ftell(f);
    if (len < 0) { fclose(f); reply(c, "500 Error", "text/plain", "missing page", 12); return; }
    rewind(f);
    char head[256];
    int h = snprintf(head, sizeof head,
                     "HTTP/1.0 200 OK\r\nContent-Type: %s\r\nContent-Length: %ld\r\nCache-Control: no-store\r\n\r\n",
                     type, len);
    put(c, head, (size_t)h);
    char buf[8192];
    size_t n;
    while ((n = fread(buf, 1, sizeof buf, f)) > 0) put(c, buf, n);
    fclose(f);
}

/* The last part of the record. The page skips a first line that is cut short. */
static void record(int c, const char *path)
{
    char buf[2048];
    FILE *f = fopen(path, "rb");
    size_t n = 0;
    if (f) {
        if (fseek(f, -(long)sizeof buf, SEEK_END) != 0) rewind(f);
        n = fread(buf, 1, sizeof buf, f);
        fclose(f);
    }
    reply(c, "200 OK", "text/plain", buf, n);
}

static void readings(int c)
{
    struct interlock_status i = { 0 };
    struct rig_status r = { 0 };
    int64_t now = now_ms();
    bool alive = shm_peek(INTERLOCK, &i, sizeof i) && now - i.at < STALE_MS;
    bool rig = shm_peek(RIG, &r, sizeof r) && now - r.at < STALE_MS;
    char b[384];
    int n = snprintf(b, sizeof b,
                     "{\"state\":\"%s\",\"why\":\"%s\",\"rig\":%s,\"gas\":%d,\"motor\":%s,\"simple\":%s,\"tested\":%s,\"who\":%d,\"guarded\":%s,\"test_left\":%d,\"sensors\":[%d,%d],\"coal\":%s}",
                     alive ? davy_name(i.state) : "DEAD", davy_why(i.fault), rig ? "true" : "false", r.gas,
                     rig && r.motor ? "true" : "false", rig && r.simple ? "true" : "false",
                     alive && i.tested ? "true" : "false", i.who,
                     !alive || i.guarded ? "true" : "false", alive ? i.test_left : -1, r.sensor, r.other, alive && i.coal ? "true" : "false");
    reply(c, "200 OK", "application/json", b, (size_t)n);
}

static void serve_static(int c, const char *req)
{
    char path[512];
    const char *p = req + 4; /* after "GET " */
    size_t len = 0;
    while (p[len] && p[len] != ' ' && p[len] != '\r' && p[len] != '\n' && p[len] != '?' && len < sizeof path - 1)
        len++;
    memcpy(path, p, len);
    path[len] = 0;

    const char *rel = path[0] == '/' ? path + 1 : path;
    if (!rel[0]) rel = "index.html";
    if (rel[0] == '/' || strstr(rel, "..") || strchr(rel, '\\')) {
        reply(c, "403 Forbidden", "text/plain", "forbidden", 9);
        return;
    }
    file(c, rel, mime_type(rel));
}

int main(int argc, char **argv)
{
    int port = argc > 2 ? atoi(argv[2]) : 8077, yes = 1;
    if (argc < 2 || chdir(argv[1]) != 0) { fputs("davy-view WEB_FOLDER [PORT [RECORD]]\n", stderr); return 2; }
    signal(SIGPIPE, SIG_IGN);
    int s = socket(AF_INET, SOCK_STREAM, 0);
    setsockopt(s, SOL_SOCKET, SO_REUSEADDR, &yes, sizeof yes);
    struct sockaddr_in a = { .sin_family = AF_INET, .sin_port = htons((uint16_t)port),
                             .sin_addr.s_addr = htonl(INADDR_LOOPBACK) };
    if (s < 0 || bind(s, (struct sockaddr *)&a, sizeof a) != 0 || listen(s, 8) != 0) { perror("davy-view"); return 1; }

    for (;;) {
        char q[2048];
        int c = accept(s, NULL, NULL);
        if (c < 0) { usleep(10000); continue; }
        struct timeval t = { .tv_sec = 2 };
        setsockopt(c, SOL_SOCKET, SO_RCVTIMEO, &t, sizeof t);
        setsockopt(c, SOL_SOCKET, SO_SNDTIMEO, &t, sizeof t);
        ssize_t n = recv(c, q, sizeof q - 1, 0);
        q[n > 0 ? n : 0] = 0;
        if (!strncmp(q, "GET /status.json ", 17) || !strncmp(q, "GET /status.json?", 17)) readings(c);
        else if (!strncmp(q, "GET /record ", 12) || !strncmp(q, "GET /record?", 12)) record(c, argc > 3 ? argv[3] : "");
        else if (!strncmp(q, "GET /", 5)) serve_static(c, q);
        else reply(c, "404 Not Found", "text/plain", "not found", 9);
        close(c);
    }
}
