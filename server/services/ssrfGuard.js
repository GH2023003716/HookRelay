/**
 * SSRF destination validator with DNS resolution checks.
 *
 * Mitigates SSRF against localhost, RFC 1918 private ranges, loopback,
 * link-local / cloud metadata endpoints, multicast, and unspecified ranges.
 *
 * Residual limitation: Even with pre-flight DNS resolution and socket-level
 * IP pinning, advanced dual-stack/proxy environments or changing DNS records
 * outside the pinned lookup remain documented risks; production deployments
 * should also enforce egress firewall rules.
 */
import dns from 'dns/promises';
import net from 'net';
import { isPrivateOrReservedIp, validateWebhookUrl } from '../utils/urlValidator.js';

export class SsrfBlockedError extends Error {
  constructor(message, code = 'SSRF_BLOCKED') {
    super(message);
    this.name = 'SsrfBlockedError';
    this.code = code;
  }
}

export async function resolveAndValidateDestination(
  rawUrl,
  { allowLocalTargets = false, resolver = dns.lookup } = {}
) {
  const urlCheck = validateWebhookUrl(rawUrl, { allowLocalTargets });
  if (!urlCheck.valid) {
    throw new SsrfBlockedError(urlCheck.reason, 'SSRF_BLOCKED');
  }

  const url = urlCheck.url;
  const rawHost = url.hostname.toLowerCase();
  const bareHost = rawHost.startsWith('[') && rawHost.endsWith(']')
    ? rawHost.slice(1, -1)
    : rawHost;

  // Literal IP address
  const literalFamily = net.isIP(bareHost);
  if (literalFamily) {
    if (!allowLocalTargets && isPrivateOrReservedIp(bareHost)) {
      throw new SsrfBlockedError(
        'Private, loopback, link-local, or reserved IP targets are blocked.',
        'SSRF_BLOCKED'
      );
    }
    return {
      url,
      resolvedAddress: bareHost,
      resolvedFamily: literalFamily,
    };
  }

  // Domain name: resolve DNS and check every returned record
  let records;
  try {
    records = await resolver(bareHost, { all: true, verbatim: true });
  } catch (err) {
    throw new SsrfBlockedError(
      `DNS resolution failed for host "${bareHost}": ${err.code || err.message}`,
      'DNS_RESOLUTION_FAILED'
    );
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new SsrfBlockedError(
      `DNS returned no addresses for host "${bareHost}".`,
      'DNS_RESOLUTION_FAILED'
    );
  }

  if (!allowLocalTargets) {
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        throw new SsrfBlockedError(
          `Destination host "${bareHost}" resolved to a restricted IP address.`,
          'SSRF_BLOCKED'
        );
      }
    }
  }

  const chosen = records[0];
  return {
    url,
    resolvedAddress: chosen.address,
    resolvedFamily: chosen.family || net.isIP(chosen.address) || 4,
  };
}
