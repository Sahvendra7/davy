/* The record's hash chain. Each line ends " #SEQ SESSION HASH": SEQ counts lines, one more each time; SESSION is new
 * each time the recorder starts; HASH is the first 16 hex digits of SHA-256 over the previous line's HASH and this
 * line up to " #". So a line changed, added or taken out, other than at the end, shows.
 * What it does not do: anybody who can write the file can rewrite the whole chain, since there is no secret key, and
 * a key kept on the same machine would not stop root. Lines cut from the end show only against a copy kept elsewhere:
 * davy-record --check prints the last SEQ and HASH, for an official to write down. */
#ifndef CHAIN_H
#define CHAIN_H
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>

#define CHAIN_START "0000000000000000"
void sha256(const void *data, size_t n, uint8_t out[32]);
void chain_hash(const char prev[17], const char *text, size_t n, char out[17]);
/* Reads a record. Returns how many places the chain is broken (0: whole) and the first; leaves the last HASH and SEQ,
 * so that new lines chain on. Lines before the first chained one (an older Davy wrote them) are counted, not checked. */
struct chain { long lines, unchained, breaks, first_break, seq; char hash[17]; };
long chain_check(FILE *f, struct chain *c);
#endif
