/* The screen. Serves one page and the current readings. It cannot change anything. */
#include "port.h"
#include <arpa/inet.h>
#include <netinet/in.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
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

static void file(int c, const char *path, const char *type)
{
    static char buf[65536];
    FILE *f = fopen(path, "rb");
    size_t n = f ? fread(buf, 1, sizeof buf, f) : 0;
    if (f) fclose(f);
    if (n > 0 && n < sizeof buf) reply(c, "200 OK", type, buf, n);
    else reply(c, "500 Error", "text/plain", "missing page", 12);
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
        if (!strncmp(q, "GET /status.json ", 17)) readings(c);
        else if (!strncmp(q, "GET /record ", 12)) record(c, argc > 3 ? argv[3] : "");
        else if (!strncmp(q, "GET /davy.js ", 13)) file(c, "davy.js", "text/javascript");
        else if (!strncmp(q, "GET / ", 6)) file(c, "index.html", "text/html; charset=utf-8");
        else reply(c, "404 Not Found", "text/plain", "not found", 9);
        close(c);
    }
}
