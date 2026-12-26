/**
 * Where guests at home reach the bar: this machine's own address on the home
 * network. Only a private address ever counts, so the bar can't be opened
 * where the internet would reach it.
 */
import { isIPv4 } from "node:net";
import { networkInterfaces } from "node:os";
import { ValidationError } from "../curation/errors";

/** 10/8, 172.16/12 and 192.168/16; not Tailscale's 100.64/10, nor 169.254. */
const HOME = /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/;
const THIS_MACHINE = /^127\./;

/** Networks inside the machine, or to somewhere else. */
const NOT_THE_WIFI =
  /^(?:docker|br-|veth|virbr|podman|cni|flannel|lxc|vmnet|vboxnet|tun|tap|wg|tailscale|zt)/i;

/** Who may be answered: a phone on this network, or this machine. */
export function isAtHome(address: string | undefined): boolean {
  const bare = (address ?? "").replace(/^::ffff:/i, "");
  return isIPv4(bare) && (HOME.test(bare) || THIS_MACHINE.test(bare));
}

export type Interfaces = ReturnType<typeof networkInterfaces>;

/**
 * This machine's home addresses, the likeliest first (a home router gives
 * 192.168 more often than the others). `RECIPE_BAR_HOST` names the one to use.
 */
export function barPlaces(
  interfaces: Interfaces = networkInterfaces(),
  named = process.env.RECIPE_BAR_HOST?.trim(),
): string[] {
  if (named) {
    if (!isAtHome(named)) {
      throw new ValidationError(
        "RECIPE_BAR_HOST must be this machine's address on your home network, like 192.168.1.20.",
      );
    }
    return [named];
  }
  const rank = (address: string) =>
    address.startsWith("192.168.") ? 0 : address.startsWith("10.") ? 1 : 2;
  return Object.entries(interfaces)
    .flatMap(([name, addresses]) =>
      NOT_THE_WIFI.test(name) ? [] : (addresses ?? []),
    )
    .filter(({ internal, address }) => !internal && HOME.test(address))
    .map(({ address }) => address)
    .sort((a, b) => rank(a) - rank(b));
}

export const DEFAULT_BAR_PORT = 3080;

/** The port guests' phones use; `RECIPE_BAR_PORT` changes it (0: any free). */
export function barPort(named = process.env.RECIPE_BAR_PORT?.trim()): number {
  if (!named) return DEFAULT_BAR_PORT;
  const port = Number(named);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new ValidationError("RECIPE_BAR_PORT must be a port number.");
  }
  return port;
}
