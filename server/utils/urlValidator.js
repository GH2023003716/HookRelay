/**
 * URL syntax and baseline SSRF validation helper shared by endpoint registration
 * and outbound webhook delivery (Phase 3 extends this with live DNS IP checks).
 */
import net from 'net';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata.goog',
  'ip6-localhost',
  'ip6-loopback',
]);

/**
 * Returns true if the given IPv4/IPv6 literal falls inside loopback, private,
 * link-local, multicast, unspecified, or cloud-metadata address space.
 */
export function isPrivateOrReservedIp(ip) {
  if (!ip) return true;
  const normalized = ip.trim().toLowerCase();

  // Strip brackets from IPv6 literals
  const bare = normalized.startsWith('[') && normalized.endsWith(']')
    ? normalized.slice(1, -1)
    : normalized;

  const family = net.isIP(bare);
  if (family === 4) {
    const parts = bare.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8 unspecified
    if (a === 10) return true; // 10.0.0.0/8 private
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
    if (a === 192 && b === 0) return true; // 192.0.0.0/24 IETF protocol assignments
    if (a === 198 && b === 18) return true; // 198.18.0.0/15 benchmarking
    if (a === 198 && b === 19) return true;
    if (a === 198 && b === 51 && bare.split('.')[2] === '100') return true; // 198.51.100.0/24 documentation
    if (a === 203 && b === 0 && bare.split('.')[2] === '113') return true; // 203.0.113.0/24 documentation
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (family === 6) {
    // Convert dotted-quad embedded IPv4 suffixes to two hexadecimal groups.
    let expanded = bare;
    const dottedSuffix = bare.match(/:((?:\d{1,3}\.){3}\d{1,3})$/);
    if (dottedSuffix) {
      const ipv4 = dottedSuffix[1];
      const parts = ipv4.split('.').map(Number);
      if (parts.every((part) => Number.isInteger(part) && part >= 0 && part <= 255)) {
        const hi = ((parts[0] << 8) | parts[1]).toString(16);
        const lo = ((parts[2] << 8) | parts[3]).toString(16);
        expanded = `${bare.slice(0, bare.length - ipv4.length)}${hi}:${lo}`;
      }
    }

    const expandIpv6 = (address) => {
      const halves = address.split('::');
      const left = halves[0] ? halves[0].split(':').filter(Boolean) : [];
      const right = halves.length === 2 && halves[1]
        ? halves[1].split(':').filter(Boolean)
        : [];
      if (halves.length === 1) {
        return left.length === 8 ? left.map((group) => Number.parseInt(group, 16)) : null;
      }
      const missing = 8 - left.length - right.length;
      if (missing < 1) return null;
      return [...left, ...Array(missing).fill('0'), ...right]
        .map((group) => Number.parseInt(group, 16));
    };

    const words = expandIpv6(expanded);
    if (!words || words.some((word) => !Number.isInteger(word))) {
      return true;
    }

    const ipv4FromWords = (hi, lo) =>
      `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;

    // IPv4-mapped and IPv4-compatible addresses embed IPv4 in the final 32 bits.
    if (
      words.slice(0, 5).every((word) => word === 0) &&
      (words[5] === 0xffff || words[5] === 0)
    ) {
      return isPrivateOrReservedIp(ipv4FromWords(words[6], words[7]));
    }

    // IPv4-translatable addresses use an embedded 32-bit IPv4 suffix after ::ffff:0:
    // for example ::ffff:0:7f00:1.
    if (
      words.slice(0, 4).every((word) => word === 0) &&
      words[4] === 0xffff &&
      words[5] === 0
    ) {
      return isPrivateOrReservedIp(ipv4FromWords(words[6], words[7]));
    }

    // NAT64 well-known prefix 64:ff9b::/96: IPv4 is in the final 32 bits.
    if (
      words[0] === 0x0064 &&
      words[1] === 0xff9b &&
      words.slice(2, 6).every((word) => word === 0)
    ) {
      return isPrivateOrReservedIp(ipv4FromWords(words[6], words[7]));
    }

    // NAT64 local-use prefix 64:ff9b:1::/48. RFC 6052 reserves byte 8 as
    // the zero u octet, so the embedded IPv4 bytes span groups 3-4 and 5.
    if (
      words[0] === 0x0064 &&
      words[1] === 0xff9b &&
      words[2] === 0x0001
    ) {
      if ((words[4] >> 8) !== 0) return true;
      const ipv4Low = ((words[4] & 0xff) << 8) | (words[5] >> 8);
      return isPrivateOrReservedIp(ipv4FromWords(words[3], ipv4Low));
    }

    // 6to4 embeds the IPv4 address in the second and third 16-bit groups.
    if (words[0] === 0x2002) {
      return isPrivateOrReservedIp(ipv4FromWords(words[1], words[2]));
    }

    // Teredo embeds the server IPv4 in groups 2-3 and the obscured client IPv4 in groups 6-7.
    if (words[0] === 0x2001 && words[1] === 0) {
      if (isPrivateOrReservedIp(ipv4FromWords(words[2], words[3]))) return true;
      const clientHi = words[6] ^ 0xffff;
      const clientLo = words[7] ^ 0xffff;
      return isPrivateOrReservedIp(ipv4FromWords(clientHi, clientLo));
    }

    if (bare === '::' || bare === '::1') return true; // unspecified / loopback
    if (bare.startsWith('fc') || bare.startsWith('fd')) return true; // fc00::/7 ULA
    if (bare.startsWith('fe8') || bare.startsWith('fe9') || bare.startsWith('fea') || bare.startsWith('feb')) {
      return true; // fe80::/10 link-local
    }
    if (bare.startsWith('ff')) return true; // multicast
    return false;
  }

  return false;
}

/**
 * Validates a webhook destination URL string.
 * Returns { valid: true, url: URL } or { valid: false, reason: string }.
 */
export function validateWebhookUrl(rawUrl, { allowLocalTargets = false } = {}) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { valid: false, reason: 'Webhook URL is required.' };
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, reason: 'Webhook URL must be a valid absolute URL.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Only http:// and https:// webhook URLs are allowed.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'Webhook URL must not embed credentials.' };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) {
    return { valid: false, reason: 'Webhook URL must include a valid hostname.' };
  }

  if (!allowLocalTargets) {
    if (BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith('.localhost') || hostname.endsWith('.local')) {
      return { valid: false, reason: 'Local and internal hostnames are not permitted.' };
    }

    const bareHost = hostname.startsWith('[') && hostname.endsWith(']')
      ? hostname.slice(1, -1)
      : hostname;

    if (net.isIP(bareHost) && isPrivateOrReservedIp(bareHost)) {
      return { valid: false, reason: 'Private, loopback, and reserved IP targets are not permitted.' };
    }
  }

  return { valid: true, url: parsed };
}
