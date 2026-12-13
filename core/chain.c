#include "chain.h"
#include <stdbool.h>
#include <string.h>

/* SHA-256, FIPS 180-4. Small and slow, which is plenty for a line every few seconds. */
static uint32_t ror(uint32_t x, int n) { return x >> n | x << (32 - n); }

void sha256(const void *data, size_t n, uint8_t out[32])
{
    static const uint32_t k[64] = {
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01,
        0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
        0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
        0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08,
        0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
        0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2 };
    uint32_t h[8] = { 0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19 };
    const uint8_t *p = data;
    uint64_t bits = (uint64_t)n * 8;
    size_t total = (n + 9 + 63) / 64 * 64;
    for (size_t at = 0; at < total; at += 64) {
        uint8_t b[64];
        for (int i = 0; i < 64; i++) {
            size_t j = at + (size_t)i;
            b[i] = j < n ? p[j] : j == n ? 0x80 : j >= total - 8 ? (uint8_t)(bits >> (8 * (total - 1 - j))) : 0;
        }
        uint32_t w[64], v[8];
        for (int i = 0; i < 16; i++) w[i] = (uint32_t)b[4 * i] << 24 | (uint32_t)b[4 * i + 1] << 16 | (uint32_t)b[4 * i + 2] << 8 | b[4 * i + 3];
        for (int i = 16; i < 64; i++)
            w[i] = w[i - 16] + (ror(w[i - 15], 7) ^ ror(w[i - 15], 18) ^ w[i - 15] >> 3) + w[i - 7] +
                   (ror(w[i - 2], 17) ^ ror(w[i - 2], 19) ^ w[i - 2] >> 10);
        memcpy(v, h, sizeof v);
        for (int i = 0; i < 64; i++) {
            uint32_t t1 = v[7] + (ror(v[4], 6) ^ ror(v[4], 11) ^ ror(v[4], 25)) + ((v[4] & v[5]) ^ (~v[4] & v[6])) + k[i] + w[i];
            uint32_t t2 = (ror(v[0], 2) ^ ror(v[0], 13) ^ ror(v[0], 22)) + ((v[0] & v[1]) ^ (v[0] & v[2]) ^ (v[1] & v[2]));
            memmove(v + 1, v, 7 * sizeof *v);
            v[4] += t1;
            v[0] = t1 + t2;
        }
        for (int i = 0; i < 8; i++) h[i] += v[i];
    }
    for (int i = 0; i < 32; i++) out[i] = (uint8_t)(h[i / 4] >> (24 - 8 * (i % 4)));
}

void chain_hash(const char prev[17], const char *text, size_t n, char out[17])
{
    uint8_t buf[16 + 512], d[32];
    if (n > 512) n = 512; /* the recorder's lines are far shorter */
    memcpy(buf, prev, 16);
    memcpy(buf + 16, text, n);
    sha256(buf, 16 + n, d);
    for (int i = 0; i < 8; i++) snprintf(out + 2 * i, 3, "%02x", d[i]);
}

long chain_check(FILE *f, struct chain *c)
{
    char line[600];
    *c = (struct chain){ .first_break = 0 };
    memcpy(c->hash, CHAIN_START, 17);
    bool started = false;
    while (fgets(line, sizeof line, f)) {
        c->lines++;
        size_t len = strlen(line);
        bool whole = len && line[len - 1] == '\n'; /* a power cut can leave the last line cut short */
        char *mark = strstr(line, " #"), hash[17] = "", want[17];
        long seq = 0;
        if (!mark && !started && whole) { c->unchained++; continue; }
        bool ok = whole && mark && sscanf(mark + 2, "%ld %*8s %16s", &seq, hash) == 2 && strlen(hash) == 16;
        if (ok) {
            chain_hash(c->hash, line, (size_t)(mark - line), want);
            ok = !strcmp(want, hash) && (!started || seq == c->seq + 1);
        }
        if (!ok && !c->breaks++) c->first_break = c->lines;
        started = true;
        if (mark && seq) { c->seq = seq; if (strlen(hash) == 16) memcpy(c->hash, hash, 17); } /* carry on from what it says */
    }
    return c->breaks;
}
