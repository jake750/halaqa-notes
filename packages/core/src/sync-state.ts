import * as Y from 'yjs';

/**
 * True when the server's state vector includes everything in `local`: the server has
 * every edit this device has. Used for an honest "all changes are on the server" check,
 * since the Yjs sync protocol itself has no acknowledgements.
 */
export function stateVectorCovers(server: Uint8Array, local: Uint8Array): boolean {
  const s = Y.decodeStateVector(server);
  for (const [client, clock] of Y.decodeStateVector(local)) {
    if ((s.get(client) ?? 0) < clock) return false;
  }
  return true;
}
